import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { ErroHttp } from './ciclo.js';
import { transacao } from './db.js';
import { criarPedido } from './pedidos.js';
import { emailDisponivel } from './email.js';
import { consultarPagamento, criarPix, criarPreferencia, pagamentosDoPedido, pixDisponivel } from './mercadopago.js';

// Pizzaria online: cadastro (só no painel) e página pública de pedidos. Os preços são SEMPRE recalculados aqui,
// a partir do cadastro: nada que o navegador do cliente mande como preço é usado.

const STATUS = ['NOVO', 'EM_PREPARO', 'SAIU', 'ENTREGUE', 'CANCELADO'];
const reais = z.union([z.number(), z.string()]).transform((v) => Number(String(v).replace(',', '.'))).pipe(z.number().min(0).max(99999));
const centavos = (v) => Math.round(Number(v) * 100);
const emReais = (c) => (c / 100).toFixed(2);

const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const novoCodigo = () => Array.from({ length: 6 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');

// ------------------------------------------------------------------ cadastro (painel)

export const slugDe = (texto) => String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

async function garantirConfig(pool, lojaId) {
  await pool.query('INSERT INTO painel.pz_config (loja_id) VALUES ($1) ON CONFLICT DO NOTHING', [lojaId]);
  // toda loja ganha um endereço público (a partir do nome); se já existir outro igual, acrescenta o código da loja
  const atual = await pool.query('SELECT c.slug, l.nome FROM painel.pz_config c JOIN painel.lojas l ON l.id = c.loja_id WHERE c.loja_id = $1', [lojaId]);
  if (atual.rows[0] && !atual.rows[0].slug) {
    const base = slugDe(atual.rows[0].nome) || 'loja';
    const livre = await pool.query('SELECT 1 FROM painel.pz_config WHERE lower(slug) = $1', [base]);
    await pool.query('UPDATE painel.pz_config SET slug = $2 WHERE loja_id = $1 AND slug IS NULL', [lojaId, livre.rowCount ? `${base.slice(0, 34)}-${lojaId}` : base]);
  }
}

const mapConfig = (c) => ({
  aberta: c.aberta, nome: c.nome, aviso: c.aviso, retirada: c.retirada, entrega: c.entrega,
  slug: c.slug, pagPix: c.pag_pix, pagDinheiro: c.pag_dinheiro, pagCartao: c.pag_cartao, pagMp: c.pag_mp, pedidoMinimo: Number(c.pedido_minimo), tempoEstimado: c.tempo_estimado, precoSabores: c.preco_sabores,
});

async function lerCardapio(pool, lojaId, { soAtivos }) {
  const filtro = soAtivos ? 'AND ativo' : '';
  const [tam, itens, precos, bairros] = await Promise.all([
    pool.query(`SELECT id, nome, ordem, ativo, max_sabores FROM painel.pz_tamanhos WHERE loja_id = $1 ${filtro} ORDER BY ordem, id`, [lojaId]),
    pool.query(`SELECT id, tipo, nome, descricao, ordem, ativo FROM painel.pz_itens WHERE loja_id = $1 ${filtro} ORDER BY tipo = 'pizza' DESC, ordem, nome`, [lojaId]),
    pool.query('SELECT p.item_id, p.tamanho_id, p.preco FROM painel.pz_precos p JOIN painel.pz_itens i ON i.id = p.item_id WHERE i.loja_id = $1', [lojaId]),
    pool.query(`SELECT id, nome, taxa, ativo FROM painel.pz_bairros WHERE loja_id = $1 ${filtro} ORDER BY nome`, [lojaId]),
  ]);
  const ativos = new Set(tam.rows.map((t) => Number(t.id)));
  return {
    tamanhos: tam.rows.map((t) => ({ id: Number(t.id), nome: t.nome, ordem: t.ordem, ativo: t.ativo, maxSabores: t.max_sabores })),
    itens: itens.rows.map((i) => ({
      id: Number(i.id), tipo: i.tipo, nome: i.nome, descricao: i.descricao, ordem: i.ordem, ativo: i.ativo,
      precos: precos.rows
        .filter((p) => Number(p.item_id) === Number(i.id) && (p.tamanho_id === null || ativos.has(Number(p.tamanho_id)) || !soAtivos))
        .map((p) => ({ tamanhoId: p.tamanho_id === null ? null : Number(p.tamanho_id), preco: Number(p.preco) })),
    })),
    bairros: bairros.rows.map((b) => ({ id: Number(b.id), nome: b.nome, taxa: Number(b.taxa), ativo: b.ativo })),
  };
}

// Mercado Pago: o modo (teste/produção) é escolhido no painel e vale para a loja toda; sem escolha, segue o padrão do ambiente.
// Os tokens ficam só no ambiente do servidor.
export async function configComModo(pool, config, loja) {
  const r = await pool.query('SELECT mp_modo FROM painel.pz_config WHERE loja_id = $1', [loja.id]);
  const escolhido = r.rows[0]?.mp_modo ?? null;
  let modo = escolhido ?? config.mpModo ?? 'teste';
  const doModo = (m) => (m === 'producao' ? config.mpTokenProd : config.mpTokenTeste) || '';
  // sem escolha no painel e sem token do modo padrão: usa o único token que existir
  if (!escolhido && !doModo(modo)) modo = modo === 'producao' ? 'teste' : 'producao';
  return { ...config, mpModo: modo, mpAccessToken: doModo(modo) };
}

export async function salvarModoMp(pool, config, loja, modo) {
  const m = z.enum(['teste', 'producao']).parse(modo);
  const token = m === 'producao' ? config.mpTokenProd : config.mpTokenTeste;
  if (!token) throw new ErroHttp(409, `Não há chave do Mercado Pago de ${m === 'producao' ? 'produção' : 'teste'} configurada no servidor.`);
  await garantirConfig(pool, loja.id);
  await pool.query('UPDATE painel.pz_config SET mp_modo = $2 WHERE loja_id = $1', [loja.id, m]);
  return { ok: true, modo: m };
}

export async function lerAdmin(pool, config, loja) {
  await garantirConfig(pool, loja.id);
  const c = await pool.query('SELECT * FROM painel.pz_config WHERE loja_id = $1', [loja.id]);
  const efetiva = await configComModo(pool, config, loja);
  return {
    config: mapConfig(c.rows[0]),
    mp: { modo: efetiva.mpModo, teste: Boolean(config.mpTokenTeste), producao: Boolean(config.mpTokenProd) },
    ...(await lerCardapio(pool, loja.id, { soAtivos: false })),
  };
}

const esqConfig = z.object({
  aberta: z.boolean(), nome: z.string().trim().min(2).max(80), aviso: z.string().trim().max(300), retirada: z.boolean(), entrega: z.boolean(),
  pagPix: z.boolean(), pagDinheiro: z.boolean(), pagCartao: z.boolean(), pagMp: z.boolean().default(true), pedidoMinimo: reais, tempoEstimado: z.string().trim().max(60), precoSabores: z.enum(['MAIOR', 'MEDIA']).default('MAIOR'),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use só letras, números e hífen (ex.: pizzaria-do-joao).').min(3, 'Mínimo de 3 caracteres.').max(40).optional(),
});
export async function salvarConfig(pool, loja, corpo) {
  const c = esqConfig.parse(corpo);
  await garantirConfig(pool, loja.id);
  if (c.slug) {
    try { await pool.query('UPDATE painel.pz_config SET slug = $2 WHERE loja_id = $1', [loja.id, c.slug]); } catch (e) {
      if (e.code === '23505') throw new ErroHttp(409, 'Esse endereço já está em uso por outra loja. Escolha outro.');
      throw e;
    }
  }
  await pool.query(
    `UPDATE painel.pz_config SET aberta = $2, nome = $3, aviso = $4, retirada = $5, entrega = $6, pag_pix = $7, pag_dinheiro = $8, pag_cartao = $9,
       pedido_minimo = $10, tempo_estimado = $11, preco_sabores = $12, pag_mp = $13 WHERE loja_id = $1`,
    [loja.id, c.aberta, c.nome, c.aviso, c.retirada, c.entrega, c.pagPix, c.pagDinheiro, c.pagCartao, c.pedidoMinimo, c.tempoEstimado, c.precoSabores, c.pagMp],
  );
  return { ok: true };
}

const esqTamanho = z.object({ id: z.number().int().positive().optional(), nome: z.string().trim().min(1).max(40), ordem: z.number().int().min(0).max(999).default(0), maxSabores: z.number().int().min(1).max(8).default(1), ativo: z.boolean().default(true) });
export async function salvarTamanho(pool, loja, corpo) {
  const t = esqTamanho.parse(corpo);
  if (t.id) {
    const r = await pool.query('UPDATE painel.pz_tamanhos SET nome = $3, ordem = $4, ativo = $5, max_sabores = $6 WHERE id = $1 AND loja_id = $2', [t.id, loja.id, t.nome, t.ordem, t.ativo, t.maxSabores]);
    if (!r.rowCount) throw new ErroHttp(404, 'Tamanho não encontrado.');
    return { id: t.id };
  }
  const r = await pool.query('INSERT INTO painel.pz_tamanhos (loja_id, nome, ordem, ativo, max_sabores) VALUES ($1, $2, $3, $4, $5) RETURNING id', [loja.id, t.nome, t.ordem, t.ativo, t.maxSabores]);
  return { id: Number(r.rows[0].id) };
}
export async function removerTamanho(pool, loja, id) {
  await pool.query('DELETE FROM painel.pz_tamanhos WHERE id = $1 AND loja_id = $2', [Number(id), loja.id]);
  return { ok: true };
}

const esqItem = z.object({
  id: z.number().int().positive().optional(),
  tipo: z.enum(['pizza', 'bebida', 'outro']),
  nome: z.string().trim().min(2).max(100),
  descricao: z.string().trim().max(400).default(''),
  ordem: z.number().int().min(0).max(999).default(0),
  ativo: z.boolean().default(true),
  precos: z.array(z.object({ tamanhoId: z.number().int().positive().nullable(), preco: reais })).max(30),
});
export async function salvarItem(pool, loja, corpo) {
  const i = esqItem.parse(corpo);
  if (i.tipo === 'pizza' && i.precos.some((p) => p.tamanhoId === null)) throw new ErroHttp(422, 'Pizza tem preço por tamanho.');
  if (i.tipo !== 'pizza' && (i.precos.length !== 1 || i.precos[0].tamanhoId !== null)) throw new ErroHttp(422, 'Bebida e outros itens têm um preço único.');
  const precos = i.precos.filter((p) => p.preco > 0);
  return transacao(pool, async (c) => {
    if (precos.length) {
      const t = precos.map((p) => p.tamanhoId).filter((x) => x !== null);
      if (t.length) {
        const ok = await c.query('SELECT count(*)::int AS n FROM painel.pz_tamanhos WHERE loja_id = $1 AND id = ANY($2::bigint[])', [loja.id, t]);
        if (ok.rows[0].n !== new Set(t).size) throw new ErroHttp(422, 'Tamanho inválido.');
      }
    }
    let id = i.id;
    if (id) {
      const r = await c.query('UPDATE painel.pz_itens SET tipo = $3, nome = $4, descricao = $5, ordem = $6, ativo = $7 WHERE id = $1 AND loja_id = $2', [id, loja.id, i.tipo, i.nome, i.descricao, i.ordem, i.ativo]);
      if (!r.rowCount) throw new ErroHttp(404, 'Item não encontrado.');
      await c.query('DELETE FROM painel.pz_precos WHERE item_id = $1', [id]);
    } else {
      const r = await c.query('INSERT INTO painel.pz_itens (loja_id, tipo, nome, descricao, ordem, ativo) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [loja.id, i.tipo, i.nome, i.descricao, i.ordem, i.ativo]);
      id = Number(r.rows[0].id);
    }
    for (const p of precos) await c.query('INSERT INTO painel.pz_precos (item_id, tamanho_id, preco) VALUES ($1, $2, $3)', [id, p.tamanhoId, p.preco]);
    return { id };
  });
}
export async function removerItem(pool, loja, id) {
  await pool.query('DELETE FROM painel.pz_itens WHERE id = $1 AND loja_id = $2', [Number(id), loja.id]);
  return { ok: true };
}

const esqBairro = z.object({ id: z.number().int().positive().optional(), nome: z.string().trim().min(2).max(80), taxa: reais, ativo: z.boolean().default(true) });
export async function salvarBairro(pool, loja, corpo) {
  const b = esqBairro.parse(corpo);
  if (b.id) {
    const r = await pool.query('UPDATE painel.pz_bairros SET nome = $3, taxa = $4, ativo = $5 WHERE id = $1 AND loja_id = $2', [b.id, loja.id, b.nome, b.taxa, b.ativo]);
    if (!r.rowCount) throw new ErroHttp(404, 'Bairro não encontrado.');
    return { id: b.id };
  }
  const r = await pool.query('INSERT INTO painel.pz_bairros (loja_id, nome, taxa, ativo) VALUES ($1, $2, $3, $4) RETURNING id', [loja.id, b.nome, b.taxa, b.ativo]);
  return { id: Number(r.rows[0].id) };
}
export async function removerBairro(pool, loja, id) {
  await pool.query('DELETE FROM painel.pz_bairros WHERE id = $1 AND loja_id = $2', [Number(id), loja.id]);
  return { ok: true };
}

const mapPedido = (p) => ({
  id: Number(p.id), codigo: p.codigo, status: p.status, nome: p.nome, telefone: p.telefone, tipo: p.tipo, endereco: p.endereco, bairro: p.bairro,
  itens: p.itens, subtotal: Number(p.subtotal), taxaEntrega: Number(p.taxa_entrega), total: Number(p.total), pagamento: p.pagamento, mpStatus: p.mp_status,
  trocoPara: p.troco_para === null ? null : Number(p.troco_para), observacao: p.observacao, pago: p.pago, criadoEm: p.criado_em,
  mpPagamentoId: p.mp_payment_id ?? null, comConta: Boolean(p.cliente_id),
});

export async function listarPedidos(pool, loja) {
  // os ativos sempre; dos encerrados, só os das últimas 24 h
  const r = await pool.query(
    `SELECT * FROM painel.pz_pedidos WHERE loja_id = $1 AND (status IN ('NOVO','EM_PREPARO','SAIU') OR criado_em > now() - interval '24 hours')
     ORDER BY criado_em DESC LIMIT 200`, [loja.id]);
  return { pedidos: r.rows.map(mapPedido) };
}

export async function mudarStatus(pool, loja, id, status) {
  const s = z.enum(STATUS).parse(status);
  // pedido Pix/Mercado Pago não pago não pode ir para produção
  const r = await pool.query(
    `UPDATE painel.pz_pedidos SET status = $3 WHERE id = $1 AND loja_id = $2
       AND NOT ($3 IN ('EM_PREPARO','SAIU','ENTREGUE') AND pagamento IN ('PIX','MP') AND NOT pago) RETURNING id`, [Number(id), loja.id, s]);
  if (!r.rowCount) {
    const ex = await pool.query('SELECT 1 FROM painel.pz_pedidos WHERE id = $1 AND loja_id = $2', [Number(id), loja.id]);
    if (!ex.rowCount) throw new ErroHttp(404, 'Pedido não encontrado.');
    throw new ErroHttp(409, 'Este pedido ainda não foi pago. Aguarde a confirmação do pagamento antes de produzir.');
  }
  return { ok: true };
}

// dinheiro/cartão: o gerente confirma o recebimento; Pix é marcado sozinho pelo Mercado Pago
export async function marcarPago(pool, loja, id) {
  const r = await pool.query('UPDATE painel.pz_pedidos SET pago = true WHERE id = $1 AND loja_id = $2 RETURNING id', [Number(id), loja.id]);
  if (!r.rowCount) throw new ErroHttp(404, 'Pedido não encontrado.');
  return { ok: true };
}

// ------------------------------------------------------------------ público

export async function cardapioPublico(pool, config, loja) {
  await garantirConfig(pool, loja.id);
  const c = await pool.query('SELECT * FROM painel.pz_config WHERE loja_id = $1', [loja.id]);
  const cfg = mapConfig(c.rows[0]);
  const cardapio = await lerCardapio(pool, loja.id, { soAtivos: true });
  return {
    nome: cfg.nome, aberta: cfg.aberta, aviso: cfg.aviso, retirada: cfg.retirada, entrega: cfg.entrega, pedidoMinimo: cfg.pedidoMinimo, tempoEstimado: cfg.tempoEstimado, precoSabores: cfg.precoSabores,
    recuperarSenha: emailDisponivel(config),
    pagamentos: { pix: cfg.pagPix && pixDisponivel(config), mp: cfg.pagMp && pixDisponivel(config), dinheiro: cfg.pagDinheiro, cartao: cfg.pagCartao },
    tamanhos: cardapio.tamanhos.map(({ id, nome, maxSabores }) => ({ id, nome, maxSabores })),
    itens: cardapio.itens.filter((i) => i.precos.length).map(({ id, tipo, nome, descricao, precos }) => ({ id, tipo, nome, descricao, precos })),
    bairros: cardapio.bairros.map(({ id, nome, taxa }) => ({ id, nome, taxa })),
  };
}

const esqPedido = z.object({
  nome: z.string().trim().min(2).max(100),
  telefone: z.string().transform((v) => v.replace(/\D/g, '')).pipe(z.string().regex(/^\d{10,11}$/, 'Telefone inválido (com DDD)')),
  tipo: z.enum(['ENTREGA', 'RETIRADA']),
  endereco: z.string().trim().max(200).default(''),
  bairroId: z.number().int().positive().optional(),
  pagamento: z.enum(['PIX', 'MP', 'DINHEIRO', 'CARTAO']),
  trocoPara: reais.optional(),
  observacao: z.string().trim().max(300).default(''),
  // pizza: tamanhoId + sabores (ids das pizzas, até o máximo do tamanho); bebida/outro: itemId
  itens: z.array(z.object({
    itemId: z.number().int().positive().optional(),
    sabores: z.array(z.number().int().positive()).min(1).max(8).optional(),
    tamanhoId: z.number().int().positive().nullable().default(null),
    qtd: z.number().int().min(1).max(20),
    obs: z.string().trim().max(150).default(''),
  })).min(1).max(40),
});

// Quem pede pela página entra no cadastro de clientes da loja: o painel não grava no banco da loja, então
// pede o cadastro pela fila de pedidos (a loja aplica pelo serviço de clientes). Só pede se o telefone ainda não
// consta nos clientes que a loja já enviou, e só uma vez por telefone. Falhar aqui nunca derruba o pedido da pizza.
async function cadastrarClienteNaLoja(pool, config, loja, { nome, telefone, endereco, bairro }) {
  try {
    const ja = await pool.query(
      `SELECT 1 FROM espelho.clientes WHERE loja_id = $1
         AND (regexp_replace(coalesce(telefone, ''), '\\D', '', 'g') = $2 OR regexp_replace(coalesce(whatsapp, ''), '\\D', '', 'g') = $2) LIMIT 1`,
      [loja.id, telefone]);
    if (ja.rowCount) return;
    await criarPedido(pool, config, {
      loja, usuario: { id: null, nome: 'Pedido online (página de pedidos)' }, tipo: 'CLIENTE_CADASTRAR',
      payload: { nome, telefone, endereco, bairro }, chave: `cliente-online-${telefone}`,
    });
  } catch (e) {
    console.error('Cadastro do cliente do pedido online falhou:', e?.message ?? e);
  }
}

export async function criarPedidoPublico(pool, config, loja, corpo, clienteId = null) {
  const p = esqPedido.parse(corpo);
  const cfgR = await pool.query('SELECT * FROM painel.pz_config WHERE loja_id = $1', [loja.id]);
  const cfg = cfgR.rows[0] ? mapConfig(cfgR.rows[0]) : null;
  if (!cfg?.aberta) throw new ErroHttp(409, 'A loja não está recebendo pedidos agora.');
  if (p.tipo === 'ENTREGA' && !cfg.entrega) throw new ErroHttp(422, 'Entrega indisponível. Escolha retirada.');
  if (p.tipo === 'RETIRADA' && !cfg.retirada) throw new ErroHttp(422, 'Retirada indisponível. Escolha entrega.');
  if ((p.pagamento === 'PIX' && !(cfg.pagPix && pixDisponivel(config))) || (p.pagamento === 'MP' && !(cfg.pagMp && pixDisponivel(config))) || (p.pagamento === 'DINHEIRO' && !cfg.pagDinheiro) || (p.pagamento === 'CARTAO' && !cfg.pagCartao)) {
    throw new ErroHttp(422, 'Forma de pagamento indisponível.');
  }

  const cardapio = await lerCardapio(pool, loja.id, { soAtivos: true });
  const tamanhoPorId = new Map(cardapio.tamanhos.map((t) => [t.id, t]));
  const itemPorId = new Map(cardapio.itens.map((i) => [i.id, i]));
  let subtotalC = 0;
  const itens = p.itens.map((x) => {
    const primeiro = itemPorId.get(x.itemId ?? x.sabores?.[0]);
    if (!primeiro) throw new ErroHttp(422, 'Um dos itens saiu do cardápio. Atualize a página.');
    if (primeiro.tipo !== 'pizza') {
      const preco = primeiro.precos.find((pr) => pr.tamanhoId === null);
      if (!preco) throw new ErroHttp(422, `${primeiro.nome} está sem preço.`);
      subtotalC += centavos(preco.preco) * x.qtd;
      return { nome: primeiro.nome, tamanho: '', sabores: [], qtd: x.qtd, preco: preco.preco, obs: x.obs, itemId: primeiro.id };
    }
    // pizza: tamanho válido, sabores distintos e no máximo o que o tamanho aceita
    const tam = tamanhoPorId.get(x.tamanhoId);
    if (!tam) throw new ErroHttp(422, 'Escolha o tamanho da pizza.');
    const ids = [...new Set(x.sabores ?? [x.itemId])];
    if (ids.length > tam.maxSabores) throw new ErroHttp(422, `A pizza ${tam.nome} aceita até ${tam.maxSabores} sabor${tam.maxSabores > 1 ? 'es' : ''}.`);
    const precosC = ids.map((id) => {
      const sabor = itemPorId.get(id);
      const pr = sabor?.tipo === 'pizza' ? sabor.precos.find((q) => q.tamanhoId === tam.id) : null;
      if (!pr) throw new ErroHttp(422, 'Um dos sabores não está disponível neste tamanho. Atualize a página.');
      return centavos(pr.preco);
    });
    const unitC = cfg.precoSabores === 'MEDIA' ? Math.round(precosC.reduce((a, b) => a + b, 0) / precosC.length) : Math.max(...precosC);
    subtotalC += unitC * x.qtd;
    const nomes = ids.map((id) => itemPorId.get(id).nome);
    return { nome: nomes.join(' + '), tamanho: tam.nome, sabores: nomes, qtd: x.qtd, preco: unitC / 100, obs: x.obs, saborIds: ids, tamanhoId: tam.id };
  });
  if (centavos(cfg.pedidoMinimo) > subtotalC) throw new ErroHttp(422, `Pedido mínimo: R$ ${cfg.pedidoMinimo.toFixed(2).replace('.', ',')}.`);

  let taxaC = 0;
  let bairro = '';
  if (p.tipo === 'ENTREGA') {
    const b = cardapio.bairros.find((x) => x.id === p.bairroId);
    if (!b) throw new ErroHttp(422, 'Escolha o bairro da entrega.');
    if (p.endereco.length < 5) throw new ErroHttp(422, 'Informe o endereço da entrega.');
    taxaC = centavos(b.taxa);
    bairro = b.nome;
  }
  const totalC = subtotalC + taxaC;
  if (p.pagamento === 'DINHEIRO' && p.trocoPara !== undefined && p.trocoPara > 0 && centavos(p.trocoPara) < totalC) {
    throw new ErroHttp(422, 'O valor para troco é menor que o total do pedido.');
  }

  let pedido;
  for (let t = 0; t < 5 && !pedido; t += 1) {
    try {
      const r = await pool.query(
        `INSERT INTO painel.pz_pedidos (loja_id, codigo, nome, telefone, tipo, endereco, bairro, itens, subtotal, taxa_entrega, total, pagamento, troco_para, observacao, cliente_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14,$15) RETURNING id, codigo`,
        [loja.id, novoCodigo(), p.nome, p.telefone, p.tipo, p.tipo === 'ENTREGA' ? p.endereco : '', bairro, JSON.stringify(itens), emReais(subtotalC), emReais(taxaC), emReais(totalC),
          p.pagamento, p.pagamento === 'DINHEIRO' && p.trocoPara > 0 ? p.trocoPara : null, p.observacao, clienteId]);
      pedido = r.rows[0];
    } catch (e) {
      if (e.code !== '23505') throw e;   // código repetido: sorteia outro
    }
  }
  if (!pedido) throw new ErroHttp(500, 'Não foi possível registrar o pedido. Tente de novo.');

  // cliente logado: guarda o contato e o último endereço de entrega para o próximo pedido
  if (clienteId) {
    await pool.query(
      `UPDATE painel.pz_clientes SET telefone = $2, endereco = CASE WHEN $3 THEN $4 ELSE endereco END, bairro_id = CASE WHEN $3 THEN $5 ELSE bairro_id END WHERE id = $1`,
      [clienteId, p.telefone, p.tipo === 'ENTREGA', p.endereco, p.bairroId ?? null]).catch(() => {});
  }
  await cadastrarClienteNaLoja(pool, config, loja, { nome: p.nome, telefone: p.telefone, endereco: p.tipo === 'ENTREGA' ? p.endereco : '', bairro });

  const resposta = { codigo: pedido.codigo, total: totalC / 100, pagamento: p.pagamento };
  if (p.pagamento === 'MP') {
    try {
      const link = await gerarLinkMp(pool, config, pedido.id, pedido.codigo, itens, taxaC, cfg.nome);
      resposta.checkoutUrl = link;
    } catch (e) {
      await pool.query("UPDATE painel.pz_pedidos SET status = 'CANCELADO' WHERE id = $1", [pedido.id]);
      throw e instanceof ErroHttp ? new ErroHttp(502, 'Não foi possível abrir o pagamento agora. Escolha outra forma de pagamento.') : e;
    }
  }
  if (p.pagamento === 'PIX') {
    try {
      const pix = await criarPix(config, { codigo: pedido.codigo, valor: emReais(totalC), descricao: `Pedido ${pedido.codigo} - ${cfg.nome}` });
      await pool.query('UPDATE painel.pz_pedidos SET mp_payment_id = $2 WHERE id = $1', [pedido.id, pix.id]);
      resposta.pix = { copiaECola: pix.copiaECola, qrBase64: pix.qrBase64 };
    } catch (e) {
      await pool.query("UPDATE painel.pz_pedidos SET status = 'CANCELADO' WHERE id = $1", [pedido.id]);
      throw e instanceof ErroHttp ? new ErroHttp(502, 'Não foi possível gerar o Pix agora. Escolha outra forma de pagamento.') : e;
    }
  }
  return resposta;
}

async function gerarLinkMp(pool, config, id, codigo, itens, taxaC, nomeLoja) {
  const linhas = itens.map((i) => ({ titulo: i.tamanho ? `${i.nome} (${i.tamanho})` : i.nome, qtd: i.qtd, preco: i.preco }));
  if (taxaC > 0) linhas.push({ titulo: 'Entrega', qtd: 1, preco: taxaC / 100 });
  const caminho = (await pool.query('SELECT c.slug FROM painel.pz_pedidos p JOIN painel.pz_config c ON c.loja_id = p.loja_id WHERE p.id = $1', [id])).rows[0]?.slug;
  const { url } = await criarPreferencia(config, { codigo, itens: linhas, nomeLoja, caminho: caminho ? `/pizza/${caminho}` : '/pizza' });
  await pool.query('UPDATE painel.pz_pedidos SET mp_checkout_url = $2 WHERE id = $1', [id, url]);
  return url;
}

// Confere no Mercado Pago o que aconteceu com o pagamento do pedido (cobre o aviso/webhook que não chegou).
// Pedido pago nunca volta a "não pago".
async function conferirMp(pool, config, x) {
  if (x.pago || !pixDisponivel(config) || !['PIX', 'MP'].includes(x.pagamento)) return x;
  let lista;
  try { lista = await pagamentosDoPedido(config, x.codigo); } catch { return x; }
  if (!lista.length) return x;
  const aprovado = lista.find((q) => q.status === 'approved' && centavos(q.valor) === centavos(x.total));
  const ref = aprovado ?? lista[0];
  await pool.query('UPDATE painel.pz_pedidos SET pago = $2, mp_status = $3, mp_payment_id = $4 WHERE id = $1', [x.id, Boolean(aprovado), ref.status, ref.id]);
  return { ...x, pago: Boolean(aprovado), mp_status: ref.status };
}

export async function statusPublico(pool, config, loja, codigo) {
  const r = await pool.query('SELECT id, codigo, status, pago, total, pagamento, tipo, mp_status, mp_checkout_url FROM painel.pz_pedidos WHERE loja_id = $1 AND codigo = $2', [loja.id, String(codigo).toUpperCase().slice(0, 12)]);
  if (!r.rowCount) throw new ErroHttp(404, 'Pedido não encontrado.');
  const x = await conferirMp(pool, config, r.rows[0]);
  const aberto = x.pagamento === 'MP' && !x.pago && x.status !== 'CANCELADO';
  return { codigo: x.codigo, status: x.status, pago: x.pago, total: Number(x.total), pagamento: x.pagamento, tipo: x.tipo, mpStatus: x.mp_status ?? null, checkoutUrl: aberto ? x.mp_checkout_url : null };
}

// pagamento recusado/expirado: gera um link novo para o mesmo pedido (só pedido do Mercado Pago, não pago e não cancelado)
export async function refazerLinkMp(pool, config, loja, codigo) {
  const r = await pool.query('SELECT id, codigo, status, pago, pagamento, itens, taxa_entrega, total FROM painel.pz_pedidos WHERE loja_id = $1 AND codigo = $2', [loja.id, String(codigo).toUpperCase().slice(0, 12)]);
  const x = r.rows[0];
  if (!x) throw new ErroHttp(404, 'Pedido não encontrado.');
  if (x.pagamento !== 'MP' || x.pago || x.status === 'CANCELADO') throw new ErroHttp(409, 'Este pedido não aceita um novo pagamento.');
  const nome = (await pool.query('SELECT nome FROM painel.pz_config WHERE loja_id = $1', [loja.id])).rows[0]?.nome;
  const url = await gerarLinkMp(pool, config, x.id, x.codigo, x.itens, centavos(x.taxa_entrega), nome);
  return { checkoutUrl: url };
}

// Aviso do Mercado Pago: confere o pagamento direto na API e só então marca como pago
export async function receberAvisoMp(pool, configs, idPagamento) {
  const id = String(idPagamento ?? '');
  const usaveis = (Array.isArray(configs) ? configs : [configs]).filter((c) => pixDisponivel(c));
  if (!/^\d{1,20}$/.test(id) || !usaveis.length) return { ok: true };
  // pagamento que o Mercado Pago não conhece (como o aviso de teste) ou falha passageira: responde 200 mesmo assim,
  // porque a tela do pedido também confere o pagamento por conta própria
  let pg;
  for (const c of usaveis) {
    try { pg = await consultarPagamento(c, id); break; } catch { /* tenta o outro token (teste/produção) */ }
  }
  if (!pg) return { ok: true };
  if (pg.status !== 'approved' || !pg.referencia) return { ok: true };
  await pool.query(
    `UPDATE painel.pz_pedidos SET pago = true, mp_payment_id = $2, mp_status = 'approved'
     WHERE codigo = $1 AND pagamento IN ('PIX', 'MP') AND total = $3::numeric`,
    [pg.referencia, pg.id, emReais(centavos(pg.valor))]);
  return { ok: true };
}
