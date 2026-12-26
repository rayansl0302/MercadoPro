import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { COOKIE_CLIENTE, redefinirSenhaCliente, clienteDaSessao, criarConta, entrarConta, minhaConta, sairConta, salvarDados, solicitarRedefinicao } from './pizzacliente.js';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { z } from 'zod';
import { entrar, horasDaSessao, lojaDoToken, sair, usuarioDaSessao } from './auth.js';
import { cancelarCiclo, concluirCiclo, ErroHttp, iniciarCiclo, receberLote } from './ciclo.js';
import { cancelarPedido, criarPedido, entregarPedidos, listarPedidos, registrarResultado, FORMAS_PAGAMENTO } from './pedidos.js';
import { registrarRotasConsulta } from './consultas.js';
import { registrarMcp } from './mcp.js';
import * as pz from './pizzaria.js';
import { lerMetas, removerDespesa, salvarConfig, salvarDespesa } from './metas.js';
import { alterarMinhaSenha, atualizarUsuario, criarUsuario, listarUsuarios, redefinirDoisFatores, redefinirSenha } from './usuarios.js';

const COOKIE = 'sid';

export function criarApp({ pool, config }) {
  const app = Fastify({ logger: config.ambiente !== 'test', bodyLimit: 5 * 1024 * 1024, trustProxy: true });

  app.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'] } } });
  app.register(cookie);

  // erros viram JSON com mensagem em português; erro inesperado nunca vaza detalhe interno
  app.setErrorHandler((erro, req, resp) => {
    if (erro instanceof ErroHttp) return resp.code(erro.status).send({ mensagem: erro.message, detalhe: erro.detalhe });
    if (erro instanceof z.ZodError) {
      const msg = erro.issues.map((i) => `${i.path.join('.') || 'requisição'}: ${i.message}`).join('; ');
      return resp.code(422).send({ mensagem: `Dados inválidos — ${msg}` });
    }
    if (erro.validation || erro.statusCode === 400) return resp.code(400).send({ mensagem: 'Requisição inválida.' });
    if (erro.statusCode === 413) return resp.code(413).send({ mensagem: 'Requisição grande demais.' });
    req.log.error(erro);
    return resp.code(500).send({ mensagem: 'Erro interno. Tente novamente em instantes.' });
  });

  // ------------------------------------------------------------------ rotas da loja (token da loja)
  app.register(async (loja) => {
    loja.addHook('preHandler', async (req) => {
      const auth = req.headers.authorization ?? '';
      const l = await lojaDoToken(pool, auth.startsWith('Bearer ') ? auth.slice(7) : '');
      if (!l) throw new ErroHttp(401, 'Chave da loja inválida.');
      req.loja = l;
    });

    loja.get('/api/loja/ping', async (req) => ({ ok: true, loja: req.loja.nome }));

    loja.post('/api/loja/heartbeat', async (req) => {
      const b = req.body ?? {};
      await pool.query(
        `UPDATE painel.lojas SET ultimo_sinal = now(), terminal = $2, versao_app = $3, contrato_versao = $4, empresa_ativa = $5 WHERE id = $1`,
        [req.loja.id, String(b.terminal ?? '').slice(0, 100), String(b.versaoApp ?? '').slice(0, 50), Number.isInteger(b.contratoVersao) ? b.contratoVersao : null,
         Number.isInteger(b.empresaAtiva) ? b.empresaAtiva : null],
      );
      return { ok: true };
    });

    loja.get('/api/loja/pedidos', async (req) => ({ pedidos: await entregarPedidos(pool, req.loja) }));
    loja.post('/api/loja/pedidos/:id/resultado', async (req) => registrarResultado(pool, req.loja, req.params.id, req.body));

    loja.post('/api/loja/ciclo/iniciar', async (req) => ({ cicloId: await iniciarCiclo(pool, req.loja, req.body ?? {}) }));
    loja.put('/api/loja/ciclo/:id/tabela/:tabela', async (req) => receberLote(pool, req.loja, req.params.id, req.params.tabela, req.body ?? {}));
    loja.post('/api/loja/ciclo/:id/concluir', async (req) => ({ ok: true, ...(await concluirCiclo(pool, req.loja, req.params.id)) }));
    loja.post('/api/loja/ciclo/:id/cancelar', async (req) => cancelarCiclo(pool, req.loja, req.params.id));
  });

  // ------------------------------------------------------------------ rotas do painel (sessão por cookie)
  app.register(async (painel) => {
    // O painel só aceita requisições que mudam dados vindas da própria página (cookie SameSite + este cabeçalho)
    painel.addHook('preHandler', async (req) => {
      if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'painel') throw new ErroHttp(403, 'Requisição não permitida.');
    });
    // com senha temporária, só dá para ver quem é e trocar a senha
    const exigirSessao = async (req, { permitirTroca = false } = {}) => {
      const u = await usuarioDaSessao(pool, req.cookies[COOKIE]);
      if (!u) throw new ErroHttp(401, 'Entre para continuar.');
      if (u.trocarSenha && !permitirTroca) throw new ErroHttp(403, 'Defina uma nova senha para continuar.', { codigo: 'TROCAR_SENHA' });
      req.usuario = u;
    };
    const exigirGerente = async (req) => {
      await exigirSessao(req);
      if (!['gerente', 'admin'].includes(req.usuario.perfil)) throw new ErroHttp(403, 'Seu perfil só permite consultar.');
    };
    const exigirAdmin = async (req) => {
      await exigirSessao(req);
      if (req.usuario.perfil !== 'admin') throw new ErroHttp(403, 'Só administradores podem fazer isso.');
    };
    const lojaUnica = async (req) => {
      const r = await pool.query('SELECT id, nome, fuso FROM painel.lojas WHERE ativa ORDER BY id LIMIT 1');
      if (!r.rowCount) throw new ErroHttp(404, 'Nenhuma loja cadastrada.');
      req.loja = r.rows[0];
    };

    painel.post('/api/painel/login', async (req, resp) => {
      const corpo = z.object({ email: z.string().max(200), senha: z.string().max(200).default(''), codigo: z.string().max(10).optional(), lembrar: z.boolean().optional() }).parse(req.body ?? {});
      const r = await entrar(pool, config, { ...corpo, ip: req.ip });
      // "manter conectado" guarda o cookie por 30 dias; sem marcar, ele some quando o navegador fecha
      resp.setCookie(COOKIE, r.token, { httpOnly: true, sameSite: 'strict', secure: config.cookieSeguro, path: '/', ...(r.lembrar ? { maxAge: r.horas * 3600 } : {}) });
      return { usuario: r.usuario };
    });
    painel.post('/api/painel/logout', async (req, resp) => {
      await sair(pool, req.cookies[COOKIE]);
      resp.clearCookie(COOKIE, { path: '/' });
      return { ok: true };
    });
    painel.get('/api/painel/eu', async (req) => {
      await exigirSessao(req, { permitirTroca: true });
      return { usuario: req.usuario, formasPagamento: FORMAS_PAGAMENTO };
    });

    painel.post('/api/painel/senha', async (req) => {
      await exigirSessao(req, { permitirTroca: true });
      const corpo = z.object({ atual: z.string().max(200), nova: z.string().max(200) }).parse(req.body ?? {});
      return alterarMinhaSenha(pool, req.usuario, req.cookies[COOKIE], corpo, req.ip);
    });

    // ---- usuários (só admin)
    painel.get('/api/painel/usuarios', async (req) => {
      await exigirAdmin(req);
      return { usuarios: await listarUsuarios(pool) };
    });
    painel.post('/api/painel/usuarios', async (req) => {
      await exigirAdmin(req);
      const corpo = z.object({ nome: z.string().max(200), email: z.string().max(200), perfil: z.string().max(20) }).parse(req.body ?? {});
      return criarUsuario(pool, req.usuario, corpo, req.ip);
    });
    painel.post('/api/painel/usuarios/:id', async (req) => {
      await exigirAdmin(req);
      const corpo = z.object({ nome: z.string().max(200).optional(), perfil: z.string().max(20).optional(), ativo: z.boolean().optional() }).parse(req.body ?? {});
      return atualizarUsuario(pool, req.usuario, req.params.id, corpo, req.ip);
    });
    painel.post('/api/painel/usuarios/:id/redefinir-senha', async (req) => {
      await exigirAdmin(req);
      return redefinirSenha(pool, req.usuario, req.params.id, req.ip);
    });
    painel.post('/api/painel/usuarios/:id/redefinir-2fa', async (req) => {
      await exigirAdmin(req);
      return redefinirDoisFatores(pool, req.usuario, req.params.id, req.ip);
    });

    painel.get('/api/painel/loja', async (req) => {
      await exigirSessao(req);
      await lojaUnica(req);
      const l = await pool.query('SELECT nome, ultimo_sinal, terminal, versao_app, fuso FROM painel.lojas WHERE id = $1', [req.loja.id]);
      const c = await pool.query("SELECT concluido_em, linhas FROM painel.ciclos WHERE loja_id = $1 AND status = 'CONCLUIDO' ORDER BY concluido_em DESC LIMIT 1", [req.loja.id]);
      const p = await pool.query("SELECT count(*)::int AS n FROM painel.pedidos WHERE loja_id = $1 AND status IN ('PENDENTE','ENTREGUE')", [req.loja.id]);
      const sinal = l.rows[0].ultimo_sinal;
      return {
        nome: l.rows[0].nome,
        online: Boolean(sinal) && Date.now() - sinal.getTime() < config.lojaOfflineMinutos * 60 * 1000,
        ultimoSinal: sinal,
        terminal: l.rows[0].terminal,
        versaoApp: l.rows[0].versao_app,
        atualizadoEm: c.rows[0]?.concluido_em ?? null,
        linhasNoEspelho: c.rows[0]?.linhas ?? null,
        pedidosPendentes: p.rows[0].n,
      };
    });

    painel.get('/api/painel/pedidos', async (req) => {
      await exigirSessao(req);
      await lojaUnica(req);
      return { pedidos: await listarPedidos(pool, req.loja) };
    });
    painel.post('/api/painel/pedidos', async (req) => {
      await exigirGerente(req);
      await lojaUnica(req);
      const corpo = z.object({ tipo: z.string(), payload: z.record(z.any()), chave: z.string().max(100).optional() }).parse(req.body ?? {});
      const r = await criarPedido(pool, config, { loja: req.loja, usuario: req.usuario, ...corpo });
      return { pedido: r.pedido, repetido: r.repetido };
    });
    painel.post('/api/painel/pedidos/:id/cancelar', async (req) => {
      await exigirGerente(req);
      return cancelarPedido(pool, req.usuario, req.params.id);
    });

    // ---- metas: despesas fixas e ponto de equilíbrio (ver: qualquer usuário; editar: gerente/administrador)
    painel.get('/api/painel/metas', async (req) => {
      await exigirSessao(req);
      await lojaUnica(req);
      return lerMetas(pool, req.loja);
    });
    painel.post('/api/painel/metas/despesas', async (req) => {
      await exigirGerente(req);
      await lojaUnica(req);
      return salvarDespesa(pool, req.loja, req.body ?? {});
    });
    painel.post('/api/painel/metas/despesas/:id/remover', async (req) => {
      await exigirGerente(req);
      await lojaUnica(req);
      return removerDespesa(pool, req.loja, req.params.id);
    });
    painel.post('/api/painel/metas/config', async (req) => {
      await exigirGerente(req);
      await lojaUnica(req);
      return salvarConfig(pool, req.loja, req.body ?? {});
    });

    // ---- pizzaria online (cadastro e pedidos): ver = qualquer usuário; mudar = gerente/administrador
    painel.get('/api/painel/pizzaria', async (req) => { await exigirSessao(req); await lojaUnica(req); return pz.lerAdmin(pool, config, req.loja); });
    painel.post('/api/painel/pizzaria/mp-modo', async (req) => { await exigirGerente(req); await lojaUnica(req); return pz.salvarModoMp(pool, config, req.loja, req.body?.modo); });
    painel.post('/api/painel/pizzaria/config', async (req) => { await exigirGerente(req); await lojaUnica(req); return pz.salvarConfig(pool, req.loja, req.body ?? {}); });
    painel.post('/api/painel/pizzaria/tamanhos', async (req) => { await exigirGerente(req); await lojaUnica(req); return pz.salvarTamanho(pool, req.loja, req.body ?? {}); });
    painel.post('/api/painel/pizzaria/tamanhos/:id/remover', async (req) => { await exigirGerente(req); await lojaUnica(req); return pz.removerTamanho(pool, req.loja, req.params.id); });
    painel.post('/api/painel/pizzaria/itens', async (req) => { await exigirGerente(req); await lojaUnica(req); return pz.salvarItem(pool, req.loja, req.body ?? {}); });
    painel.post('/api/painel/pizzaria/itens/:id/remover', async (req) => { await exigirGerente(req); await lojaUnica(req); return pz.removerItem(pool, req.loja, req.params.id); });
    painel.post('/api/painel/pizzaria/bairros', async (req) => { await exigirGerente(req); await lojaUnica(req); return pz.salvarBairro(pool, req.loja, req.body ?? {}); });
    painel.post('/api/painel/pizzaria/bairros/:id/remover', async (req) => { await exigirGerente(req); await lojaUnica(req); return pz.removerBairro(pool, req.loja, req.params.id); });
    painel.get('/api/painel/pizzaria/pedidos', async (req) => { await exigirSessao(req); await lojaUnica(req); return pz.listarPedidos(pool, req.loja); });
    painel.post('/api/painel/pizzaria/pedidos/:id/status', async (req) => { await exigirGerente(req); await lojaUnica(req); return pz.mudarStatus(pool, req.loja, req.params.id, (req.body ?? {}).status); });
    painel.post('/api/painel/pizzaria/pedidos/:id/pago', async (req) => { await exigirGerente(req); await lojaUnica(req); return pz.marcarPago(pool, req.loja, req.params.id); });

    registrarRotasConsulta(painel, { pool, config, exigirSessao, lojaUnica });
  });

  // ------------------------------------------------------------------ site (React compilado), se existir
  if (config.pastaWeb && existsSync(config.pastaWeb)) {
    app.register(fastifyStatic, { root: config.pastaWeb, wildcard: false });
    app.setNotFoundHandler((req, resp) => {
      if (req.url.startsWith('/api/')) return resp.code(404).send({ mensagem: 'Rota não encontrada.' });
      return resp.sendFile('index.html');
    });
  }

  // ---- etiqueta de balança (/balanca): rota ABERTA, sem login, de propósito (só leitura; devolve apenas
  // id, nome, unidade e preço de UM produto achado pelo código de barras exato; nada de custo, estoque ou vendas)
  const tentativas = new Map();   // ip -> { inicio, n }: limite simples contra varredura do cadastro
  const limitarConsultas = (req, maximo = 60) => {
    const agora = Date.now();
    const t = tentativas.get(req.ip);
    if (!t || agora - t.inicio > 60000) tentativas.set(req.ip, { inicio: agora, n: 1 });
    else if (++t.n > maximo) throw new ErroHttp(429, 'Muitas consultas seguidas. Aguarde um minuto.');
    if (tentativas.size > 5000) for (const [ip, v] of tentativas) if (agora - v.inicio > 60000) tentativas.delete(ip);
  };

  // busca por nome para a balança: só produtos vendidos por kg, no máximo 8, só nome e código (preço vem na
  // consulta por código, depois de escolher o produto)
  app.get('/api/publico/balanca/busca', async (req) => {
    limitarConsultas(req, 120);
    const q = z.object({ q: z.string().trim().min(2).max(60) }).parse(req.query ?? {});
    const l = await pool.query('SELECT id FROM painel.lojas WHERE ativa ORDER BY id LIMIT 1');
    if (!l.rowCount) throw new ErroHttp(404, 'Nenhuma loja cadastrada.');
    const r = await pool.query(
      `SELECT id, descricao, codigo_barras, un_comercial FROM espelho.produtos
       WHERE loja_id = $1 AND upper(trim(coalesce(un_comercial, ''))) IN ('KG', 'KGS', 'QUILO', 'QUILOS')
         AND codigo_barras IS NOT NULL
         AND painel.sem_acento(descricao) ILIKE '%' || painel.sem_acento($2) || '%'
       ORDER BY descricao LIMIT 8`,
      [l.rows[0].id, q.q],
    );
    return { produtos: r.rows.map((x) => ({ id: Number(x.id), descricao: x.descricao, codigoBarras: x.codigo_barras, unidade: x.un_comercial })) };
  });

  app.get('/api/publico/balanca/produto', async (req) => {
    limitarConsultas(req);
    const q = z.object({ codigo: z.string().trim().min(1).max(50) }).parse(req.query ?? {});
    const l = await pool.query('SELECT id FROM painel.lojas WHERE ativa ORDER BY id LIMIT 1');
    if (!l.rowCount) throw new ErroHttp(404, 'Nenhuma loja cadastrada.');
    const r = await pool.query(
      `SELECT id, descricao, codigo_barras, un_comercial, preco FROM espelho.produtos
       WHERE loja_id = $1 AND codigo_barras = $2 ORDER BY id LIMIT 2`,
      [l.rows[0].id, q.codigo],
    );
    if (!r.rowCount) throw new ErroHttp(404, 'Produto não encontrado com esse código.');
    if (r.rowCount > 1) throw new ErroHttp(409, 'Há mais de um produto com esse código de barras: corrija o cadastro na loja.');
    const x = r.rows[0];
    // preço com a taxa da maquininha mais cara (ativa): o mesmo valor que o PDV cobra e a etiqueta A4 imprime
    const mq = await pool.query(
      `SELECT coalesce(max(greatest(coalesce(taxa_debito, 0), coalesce(taxa_credito, 0))), 0) AS taxa
       FROM espelho.maquinas_cartao WHERE loja_id = $1 AND ativa`, [l.rows[0].id]);
    const taxa = Number(mq.rows[0].taxa ?? 0);
    const base = Number(x.preco ?? 0);
    const comTaxa = base > 0 && taxa > 0 && taxa < 100 ? base / (1 - taxa / 100) : base;
    return { produto: { id: Number(x.id), descricao: x.descricao, codigoBarras: x.codigo_barras, unidade: x.un_comercial, precoKg: Math.round(comTaxa * 100) / 100, taxaMaquina: taxa } };
  });

  // ---- preços de gôndola (/precos): rota ABERTA como a da balança; devolve só nome, unidade e o preço da prateleira
  app.get('/api/publico/precos/busca', async (req) => {
    limitarConsultas(req, 120);
    const q = z.object({ q: z.string().trim().min(2).max(60) }).parse(req.query ?? {});
    const l = await pool.query('SELECT id FROM painel.lojas WHERE ativa ORDER BY id LIMIT 1');
    if (!l.rowCount) throw new ErroHttp(404, 'Nenhuma loja cadastrada.');
    const r = await pool.query(
      `SELECT id, descricao, un_comercial, preco FROM espelho.produtos
       WHERE loja_id = $1 AND preco > 0
         AND (codigo_barras = $2 OR painel.sem_acento(descricao) ILIKE '%' || painel.sem_acento($2) || '%')
       ORDER BY descricao LIMIT 30`,
      [l.rows[0].id, q.q],
    );
    const mq = await pool.query(
      `SELECT coalesce(max(greatest(coalesce(taxa_debito, 0), coalesce(taxa_credito, 0))), 0) AS taxa
       FROM espelho.maquinas_cartao WHERE loja_id = $1 AND ativa`, [l.rows[0].id]);
    const taxa = Number(mq.rows[0].taxa ?? 0);
    const comTaxa = (base) => Math.round((taxa > 0 && taxa < 100 ? base / (1 - taxa / 100) : base) * 100) / 100;
    return { produtos: r.rows.map((x) => ({ id: Number(x.id), descricao: x.descricao, unidade: x.un_comercial, preco: comTaxa(Number(x.preco)) })) };
  });

  // ---- pedidos online da pizzaria (/pizza): rota ABERTA de propósito (o cliente não tem login). O cardápio só devolve o que o
  // cliente precisa ver; o pedido é revalidado e recalculado no servidor; o status só é consultado pelo código sorteado do pedido.
  // a loja vem do endereço da página (/pizza/<slug> -> ?loja=<slug>); sem isso, vale a primeira loja ativa (endereço antigo /pizza)
  const lojaPublica = async (req) => {
    const slug = String(req?.query?.loja ?? '').trim().toLowerCase();
    if (slug) {
      const l = await pool.query('SELECT l.id, l.nome, c.slug FROM painel.pz_config c JOIN painel.lojas l ON l.id = c.loja_id WHERE lower(c.slug) = $1 AND l.ativa', [slug]);
      if (!l.rowCount) throw new ErroHttp(404, 'Pizzaria não encontrada. Confira o endereço.');
      return l.rows[0];
    }
    const l = await pool.query('SELECT l.id, l.nome, c.slug FROM painel.lojas l LEFT JOIN painel.pz_config c ON c.loja_id = l.id WHERE l.ativa ORDER BY l.id LIMIT 1');
    if (!l.rowCount) throw new ErroHttp(404, 'Nenhuma loja cadastrada.');
    return l.rows[0];
  };
  app.get('/api/publico/pizza/cardapio', async (req) => { limitarConsultas(req, 120); const l = await lojaPublica(req); return pz.cardapioPublico(pool, await pz.configComModo(pool, config, l), l); });
  // conta do cliente (e-mail + senha), sessão em cookie httpOnly (um cookie por loja: a conta de uma pizzaria não vale em outra)
  const nomeCookie = (loja) => `${COOKIE_CLIENTE}_${loja.id}`;
  const cookieCliente = (resp, loja, sessao) => resp.setCookie(nomeCookie(loja), sessao.token, { httpOnly: true, sameSite: 'lax', secure: config.cookieSeguro, path: '/', maxAge: sessao.maxAgeSeg });
  const clienteLogado = async (req, loja) => {
    const c = await clienteDaSessao(pool, req.cookies[nomeCookie(loja)]);
    return c && Number(c.loja_id) === Number(loja.id) ? c : null;
  };
  const exigirCliente = async (req, loja) => { const c = await clienteLogado(req, loja); if (!c) throw new ErroHttp(401, 'Entre na sua conta.'); return c; };
  app.get('/api/publico/pizza/conta', async (req) => { limitarConsultas(req, 120); const l = await lojaPublica(req); const c = await clienteLogado(req, l); return c ? minhaConta(pool, c) : { cliente: null, pedidos: [] }; });
  app.post('/api/publico/pizza/conta/criar', async (req, resp) => { limitarConsultas(req, 10); const l = await lojaPublica(req); const r = await criarConta(pool, l, req.body, req.ip); cookieCliente(resp, l, r.sessao); return { cliente: r.cliente }; });
  app.post('/api/publico/pizza/conta/entrar', async (req, resp) => { limitarConsultas(req, 10); const l = await lojaPublica(req); const r = await entrarConta(pool, l, req.body, req.ip); cookieCliente(resp, l, r.sessao); return { cliente: r.cliente }; });
  app.post('/api/publico/pizza/conta/esqueci', async (req) => { limitarConsultas(req, 5); return solicitarRedefinicao(pool, config, await lojaPublica(req), req.body); });
  app.post('/api/publico/pizza/conta/redefinir', async (req) => { limitarConsultas(req, 10); return redefinirSenhaCliente(pool, req.body); });
  app.post('/api/publico/pizza/conta/sair', async (req, resp) => { const l = await lojaPublica(req); await sairConta(pool, req.cookies[nomeCookie(l)]); resp.clearCookie(nomeCookie(l), { path: '/' }); return { ok: true }; });
  app.post('/api/publico/pizza/conta/dados', async (req) => { limitarConsultas(req, 30); const l = await lojaPublica(req); return salvarDados(pool, await exigirCliente(req, l), req.body); });
  app.post('/api/publico/pizza/pedido', async (req) => { limitarConsultas(req, 10); const l = await lojaPublica(req); const cli = await clienteLogado(req, l); return pz.criarPedidoPublico(pool, await pz.configComModo(pool, config, l), l, req.body ?? {}, cli?.id ?? null); });
  app.get('/api/publico/pizza/pedido/:codigo', async (req) => { limitarConsultas(req, 120); const l = await lojaPublica(req); return pz.statusPublico(pool, await pz.configComModo(pool, config, l), l, req.params.codigo); });
  app.post('/api/publico/pizza/pedido/:codigo/pagar', async (req) => { limitarConsultas(req, 10); const l = await lojaPublica(req); return pz.refazerLinkMp(pool, await pz.configComModo(pool, config, l), l, req.params.codigo); });
  // o aviso do Mercado Pago não diz de qual loja é: consulta o pagamento com o token do modo da loja padrão e, se não achar, com o outro token
  app.post('/api/publico/pizza/mp-webhook', async (req) => {
    const corpo = req.body ?? {};
    const principal = await pz.configComModo(pool, config, await lojaPublica(req));
    const outro = principal.mpModo === 'producao' ? { ...config, mpModo: 'teste', mpAccessToken: config.mpTokenTeste } : { ...config, mpModo: 'producao', mpAccessToken: config.mpTokenProd };
    return pz.receberAvisoMp(pool, [principal, outro], corpo?.data?.id ?? req.query?.['data.id'] ?? req.query?.id);
  });

  registrarMcp(app, { pool, config });

  app.get('/saude', async () => ({ ok: true }));
  return app;
}
