// Conta do cliente da página de pedidos (/pizza): cadastro, login por e-mail + senha, dados salvos e histórico.
// A sessão fica num cookie httpOnly; no banco só o hash do token.
import { z } from 'zod';
import { ErroHttp } from './ciclo.js';
import { enviarEmail, emailDisponivel } from './email.js';
import { conferirSenha, gerarToken, hashSenha, hashToken } from './seguranca.js';

export const COOKIE_CLIENTE = 'nsp_cliente';
const SESSAO_DIAS = 60;
const MAX_FALHAS = 5;
const BLOQUEIO_MIN = 15;

let falso;
const hashFalso = () => (falso ??= hashSenha('senha-falsa-para-igualar-o-tempo'));

const esqSenha = z.string().min(8, 'A senha precisa de pelo menos 8 caracteres.').max(200).refine((s) => /[a-z]/i.test(s) && /\d/.test(s), 'A senha precisa de letras e números.');
const esqTelefone = z.string().transform((v) => v.replace(/\D/g, '')).pipe(z.string().regex(/^\d{10,11}$/, 'Telefone inválido (com DDD)'));
const esqConta = z.object({
  nome: z.string().trim().min(2, 'Informe seu nome.').max(100),
  email: z.string().trim().toLowerCase().email('E-mail inválido.').max(120),
  telefone: esqTelefone,
  senha: esqSenha,
});
const esqDados = z.object({
  nome: z.string().trim().min(2).max(100),
  telefone: esqTelefone,
  endereco: z.string().trim().max(200).default(''),
  bairroId: z.number().int().positive().nullable().optional(),
});

const perfil = (c) => ({ id: Number(c.id), nome: c.nome, email: c.email, telefone: c.telefone, endereco: c.endereco, bairroId: c.bairro_id ? Number(c.bairro_id) : null });

async function abrirSessao(pool, clienteId, ip) {
  void ip;
  const token = gerarToken(32);
  await pool.query("INSERT INTO painel.pz_cliente_sessoes (id_hash, cliente_id, expira_em) VALUES ($1, $2, now() + make_interval(days => $3))", [hashToken(token), clienteId, SESSAO_DIAS]);
  return { token, maxAgeSeg: SESSAO_DIAS * 86400 };
}

export async function criarConta(pool, loja, corpo, ip) {
  const d = esqConta.parse(corpo ?? {});
  const hash = await hashSenha(d.senha);
  try {
    const r = await pool.query(
      'INSERT INTO painel.pz_clientes (loja_id, nome, email, telefone, senha_hash) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [loja.id, d.nome, d.email, d.telefone, hash]);
    return { cliente: perfil(r.rows[0]), sessao: await abrirSessao(pool, r.rows[0].id, ip) };
  } catch (e) {
    if (e.code === '23505') throw new ErroHttp(409, 'Já existe uma conta com este e-mail. Entre com a sua senha.');
    throw e;
  }
}

export async function entrarConta(pool, loja, corpo, ip) {
  const d = z.object({ email: z.string().trim().toLowerCase().max(120), senha: z.string().max(200) }).parse(corpo ?? {});
  const generica = 'E-mail ou senha incorretos.';
  const r = await pool.query('SELECT * FROM painel.pz_clientes WHERE loja_id = $1 AND lower(email) = $2', [loja.id, d.email]);
  const c = r.rows[0];
  if (c?.bloqueado_ate && c.bloqueado_ate > new Date()) throw new ErroHttp(423, 'Muitas tentativas. Aguarde alguns minutos e tente de novo.');
  const ok = await conferirSenha(d.senha, c?.senha_hash ?? (await hashFalso()));
  if (!c || !ok) {
    if (c) {
      const falhas = c.falhas_login + 1;
      const bloquear = falhas >= MAX_FALHAS;
      await pool.query('UPDATE painel.pz_clientes SET falhas_login = $2, bloqueado_ate = CASE WHEN $3 THEN now() + make_interval(mins => $4) ELSE bloqueado_ate END WHERE id = $1', [c.id, bloquear ? 0 : falhas, bloquear, BLOQUEIO_MIN]);
    }
    throw new ErroHttp(401, generica);
  }
  await pool.query('UPDATE painel.pz_clientes SET falhas_login = 0, bloqueado_ate = NULL WHERE id = $1', [c.id]);
  return { cliente: perfil(c), sessao: await abrirSessao(pool, c.id, ip) };
}

export async function sairConta(pool, token) {
  if (token) await pool.query('DELETE FROM painel.pz_cliente_sessoes WHERE id_hash = $1', [hashToken(token)]);
}

// cliente da sessão (ou null)
export async function clienteDaSessao(pool, token) {
  if (!token || typeof token !== 'string') return null;
  const r = await pool.query(
    `SELECT c.* FROM painel.pz_cliente_sessoes s JOIN painel.pz_clientes c ON c.id = s.cliente_id
     WHERE s.id_hash = $1 AND s.expira_em > now()`, [hashToken(token)]);
  return r.rows[0] ?? null;
}

// pedidos que dá para repetir: só quando todos os itens guardam os códigos (pedidos antigos não têm)
const repetivel = (itens) => Array.isArray(itens) && itens.length > 0 && itens.every((i) => i.itemId || (i.saborIds?.length && i.tamanhoId));

export async function minhaConta(pool, cliente) {
  const r = await pool.query(
    `SELECT codigo, status, pago, total, tipo, pagamento, itens, criado_em FROM painel.pz_pedidos
     WHERE cliente_id = $1 ORDER BY criado_em DESC LIMIT 15`, [cliente.id]);
  return {
    cliente: perfil(cliente),
    pedidos: r.rows.map((p) => ({
      codigo: p.codigo, status: p.status, pago: p.pago, total: Number(p.total), tipo: p.tipo, pagamento: p.pagamento,
      criadoEm: p.criado_em, itens: p.itens, repetivel: repetivel(p.itens),
    })),
  };
}

export async function salvarDados(pool, cliente, corpo) {
  const d = esqDados.parse(corpo ?? {});
  let bairroId = d.bairroId ?? null;
  if (bairroId) {
    const b = await pool.query('SELECT 1 FROM painel.pz_bairros WHERE id = $1 AND loja_id = $2', [bairroId, cliente.loja_id]);
    if (!b.rowCount) bairroId = null;
  }
  const r = await pool.query('UPDATE painel.pz_clientes SET nome = $2, telefone = $3, endereco = $4, bairro_id = $5 WHERE id = $1 RETURNING *', [cliente.id, d.nome, d.telefone, d.endereco, bairroId]);
  return { cliente: perfil(r.rows[0]) };
}

export async function limparSessoesClientes(pool) {
  await pool.query('DELETE FROM painel.pz_cliente_sessoes WHERE expira_em < now()');
  await pool.query('DELETE FROM painel.pz_cliente_reset WHERE expira_em < now()');
}

// ---- esqueci a senha: link de uso único por e-mail, válido por 1 hora
const RESET_MIN = 60;
const INTERVALO_MIN = 2;   // no máximo um e-mail a cada 2 minutos por conta

const escapar = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export async function solicitarRedefinicao(pool, config, loja, corpo) {
  const d = z.object({ email: z.string().trim().toLowerCase().email().max(120) }).parse(corpo ?? {});
  // a resposta é sempre a mesma, exista a conta ou não (não revela quem tem cadastro)
  const resposta = { ok: true };
  if (!emailDisponivel(config)) return resposta;
  const r = await pool.query('SELECT id, nome, email FROM painel.pz_clientes WHERE loja_id = $1 AND lower(email) = $2', [loja.id, d.email]);
  const c = r.rows[0];
  if (!c) return resposta;
  const recente = await pool.query("SELECT 1 FROM painel.pz_cliente_reset WHERE cliente_id = $1 AND criado_em > now() - make_interval(mins => $2)", [c.id, INTERVALO_MIN]);
  if (recente.rowCount) return resposta;
  const token = gerarToken(32);
  await pool.query('DELETE FROM painel.pz_cliente_reset WHERE cliente_id = $1', [c.id]);
  await pool.query('INSERT INTO painel.pz_cliente_reset (id_hash, cliente_id, expira_em) VALUES ($1, $2, now() + make_interval(mins => $3))', [hashToken(token), c.id, RESET_MIN]);
  const nomeLoja = (await pool.query('SELECT nome FROM painel.pz_config WHERE loja_id = $1', [loja.id])).rows[0]?.nome ?? 'NSP';
  const link = `${config.urlPublica.replace(/[/]+$/, '')}${loja.slug ? `/pizza/${loja.slug}` : '/pizza'}?redefinir=${token}`;
  try {
    await enviarEmail(config, {
      para: c.email,
      assunto: `${nomeLoja}: redefinir sua senha`,
      texto: `Olá, ${c.nome}!

Recebemos um pedido para redefinir a sua senha. Abra o link abaixo (vale por 1 hora e só pode ser usado uma vez):

${link}

Se não foi você, ignore este e-mail: a sua senha continua a mesma.`,
      html: `<p>Olá, ${escapar(c.nome)}!</p><p>Recebemos um pedido para redefinir a sua senha. O link abaixo vale por 1 hora e só pode ser usado uma vez:</p><p><a href="${escapar(link)}">Criar uma nova senha</a></p><p style="color:#666">Se não foi você, ignore este e-mail: a sua senha continua a mesma.</p>`,
    });
  } catch { /* falha de envio não revela nada ao visitante */ }
  return resposta;
}

export async function redefinirSenhaCliente(pool, corpo) {
  const d = z.object({ token: z.string().min(20).max(100), senha: esqSenha }).parse(corpo ?? {});
  const r = await pool.query('DELETE FROM painel.pz_cliente_reset WHERE id_hash = $1 AND expira_em > now() RETURNING cliente_id', [hashToken(d.token)]);
  if (!r.rowCount) throw new ErroHttp(400, 'Este link venceu ou já foi usado. Peça um novo.');
  const clienteId = r.rows[0].cliente_id;
  await pool.query('UPDATE painel.pz_clientes SET senha_hash = $2, falhas_login = 0, bloqueado_ate = NULL WHERE id = $1', [clienteId, await hashSenha(d.senha)]);
  // quem estava logado com a senha antiga sai de todos os aparelhos
  await pool.query('DELETE FROM painel.pz_cliente_sessoes WHERE cliente_id = $1', [clienteId]);
  return { ok: true };
}
