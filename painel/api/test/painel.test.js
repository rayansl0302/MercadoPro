import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { configTeste, criarAppTeste, criarLoja, criarUsuario, enviarCiclo, limpar, linha, prepararBanco } from './ajuda.js';
import { codigoTotp, gerarSegredoTotp } from '../src/seguranca.js';
import { contrato } from '../src/contrato.js';
import { interpretarQuantidade, lerLinha } from '../src/orcamento.js';

let pool;
let app;
let loja;

beforeAll(async () => {
  ({ pool } = await prepararBanco());
  app = criarAppTeste(pool);
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(async () => {
  await limpar(pool);
  loja = await criarLoja(pool);
});

const H = { 'x-requested-with': 'painel' };

async function login(appUsado, usuario, extra = {}) {
  const r = await appUsado.inject({ method: 'POST', url: '/api/painel/login', headers: H, payload: { email: usuario.email, senha: usuario.senha, ...extra } });
  const cookie = (r.cookies ?? []).find((c) => c.name === 'sid');
  return { r, cookie: cookie ? `sid=${cookie.value}` : null };
}

describe('entrada no painel', () => {
  it('entra com senha certa, guarda a sessão em cookie httpOnly e reconhece o usuário', async () => {
    const u = await criarUsuario(pool);
    const { r, cookie } = await login(app, u);
    expect(r.statusCode).toBe(200);
    const sid = r.cookies.find((c) => c.name === 'sid');
    expect(sid.httpOnly).toBe(true);
    expect(sid.sameSite).toBe('Strict');
    const eu = await app.inject({ method: 'GET', url: '/api/painel/eu', headers: { cookie } });
    expect(eu.json().usuario).toMatchObject({ nome: 'Maria', perfil: 'gerente' });
    // o token da sessão nunca fica no banco em texto puro
    const guardado = await pool.query('SELECT id_hash FROM painel.sessoes');
    expect(guardado.rows[0].id_hash).not.toBe(sid.value);
    // sair apaga a sessão
    await app.inject({ method: 'POST', url: '/api/painel/logout', headers: { ...H, cookie } });
    expect((await app.inject({ method: 'GET', url: '/api/painel/eu', headers: { cookie } })).statusCode).toBe(401);
  });

  it('responde igual para e-mail errado e senha errada, e bloqueia depois de várias tentativas', async () => {
    const u = await criarUsuario(pool);
    const semUsuario = await login(app, { email: 'ninguem@exemplo.com', senha: 'x' });
    const senhaErrada = await login(app, { ...u, senha: 'errada-errada-1' });
    expect(semUsuario.r.statusCode).toBe(401);
    expect(senhaErrada.r.statusCode).toBe(401);
    expect(semUsuario.r.json().mensagem).toBe(senhaErrada.r.json().mensagem);

    for (let i = 0; i < 4; i++) await login(app, { ...u, senha: 'errada-errada-1' });
    const bloqueado = await login(app, u);                                 // até a senha certa fica bloqueada
    expect(bloqueado.r.statusCode).toBe(423);
    const eventos = await pool.query("SELECT acao FROM painel.auditoria WHERE acao = 'LOGIN_FALHOU'");
    expect(eventos.rowCount).toBeGreaterThanOrEqual(5);
  });

  it('com 2FA obrigatório exige o código certo', async () => {
    const appComDuasEtapas = criarAppTeste(pool, configTeste({ exigir2fa: true }));
    const segredo = gerarSegredoTotp();
    const u = await criarUsuario(pool);
    await pool.query('UPDATE painel.usuarios SET totp_segredo = $1, totp_ativo = true WHERE id = $2', [segredo, u.id]);

    expect((await login(appComDuasEtapas, u)).r.statusCode).toBe(401);                              // sem código
    expect((await login(appComDuasEtapas, u, { codigo: '000000' })).r.statusCode).toBe(401);       // código errado
    const ok = await login(appComDuasEtapas, u, { codigo: codigoTotp(segredo) });
    expect(ok.r.statusCode).toBe(200);
    // só e-mail + código do aplicativo: não precisa de senha
    const r1 = await appComDuasEtapas.inject({ method: 'POST', url: '/api/painel/login', headers: H, payload: { email: u.email, codigo: codigoTotp(segredo) } });
    expect(r1.statusCode).toBe(200);
    const r2 = await appComDuasEtapas.inject({ method: 'POST', url: '/api/painel/login', headers: H, payload: { email: u.email, codigo: '000000' } });
    expect(r2.statusCode).toBe(401);

    const semConfig = await criarUsuario(pool, { email: 'sem2fa@exemplo.com', nome: 'Sem2fa' });
    const r = await login(appComDuasEtapas, semConfig, { codigo: '123456' });
    expect(r.r.statusCode).toBe(403);
    expect(r.r.json().mensagem).toContain('duas etapas');
    await appComDuasEtapas.close();
  });

  it('exige o cabeçalho de origem nas mudanças e sessão nas consultas', async () => {
    const u = await criarUsuario(pool);
    const semCabecalho = await app.inject({ method: 'POST', url: '/api/painel/login', payload: { email: u.email, senha: u.senha } });
    expect(semCabecalho.statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/painel/resumo' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/painel/vendas', headers: { cookie: 'sid=inventado' } })).statusCode).toBe(401);
  });

  it('perfil "consulta" só consulta: não cria nem cancela pedido', async () => {
    const consulta = await criarUsuario(pool, { email: 'c@exemplo.com', nome: 'Só consulta', perfil: 'consulta' });
    const { cookie } = await login(app, consulta);
    const r = await app.inject({ method: 'POST', url: '/api/painel/pedidos', headers: { ...H, cookie }, payload: { tipo: 'CONTA_PAGAR_BAIXAR', payload: {} } });
    expect(r.statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/painel/pedidos', headers: { cookie } })).statusCode).toBe(200);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Consultas: um conjunto de dados pequeno, com números conferidos à mão
// ---------------------------------------------------------------------------------------------------------

async function hojeLoja() {
  return (await pool.query("SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date AS d")).rows[0].d;
}
const dia = (base, delta) => {
  const d = new Date(base);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
};

async function carregarDados({ semVendas = [] } = {}) {
  const h = await hojeLoja();
  const hoje = new Date(Date.UTC(h.getFullYear(), h.getMonth(), h.getDate())).toISOString().slice(0, 10);
  const t = (delta, hora = '10:00:00') => `${dia(hoje, delta)} ${hora}`;
  const dados = {
    empresas: [linha('empresas', { id: 1, apelido: 'Emassa', cnpj: '69133888000137', ativa: 1 }), linha('empresas', { id: 2, apelido: 'Studio', ativa: 1 })],
    operadores: [linha('operadores', { id: 1, nome: 'Nalva', ativo: 1, gerente: 1 }), linha('operadores', { id: 2, nome: 'Maria', ativo: 1, gerente: 0 })],
    clientes: [
      linha('clientes', { id: 2, nome: 'Maria da Silva', telefone: '7188887777', limite_credito: '200.00', ativo: 1 }),
      linha('clientes', { id: 3, nome: 'João Pereira', ativo: 1 }),
    ],
    vendas2: [
      linha('vendas2', { id: 1, data_hora: t(0), total: '100.00', valor_final: '100.00', forma_pagamento: 'Pix', esta_pago: 1, id_empresa: 1, id_operador_sessao: 2, id_caixa: 1 }),
      linha('vendas2', { id: 2, data_hora: t(0, '11:00:00'), total: '50.00', valor_final: '50.00', forma_pagamento: 'Dinheiro', esta_pago: 1, id_empresa: 1, id_operador_sessao: 2, id_caixa: 1 }),
      linha('vendas2', { id: 3, data_hora: t(-15), total: '180.00', valor_final: '180.00', forma_pagamento: 'Prazo', esta_pago: 0, id_cliente: 3, id_empresa: 1, id_operador_sessao: 1, id_caixa: 1 }),
      linha('vendas2', { id: 4, data_hora: t(-1), total: '70.00', valor_final: '70.00', forma_pagamento: 'Pix', esta_pago: 1, id_empresa: 1, id_operador_sessao: 2, id_caixa: 2 }),
      linha('vendas2', { id: 5, data_hora: t(0, '15:00:00'), total: '40.00', valor_final: '40.00', forma_pagamento: 'Cartão', esta_pago: 1, id_empresa: 2, id_operador_sessao: 1, id_caixa: 1 }),
    ],
    entradas_vendas: [linha('entradas_vendas', { id: 1, id_venda: 3, total: '80.00', data_hora: t(0, '12:00:00'), forma_pagamento: 'Pix' })],
    dividas: [
      linha('dividas', { id: 1, id_cliente: 2, id_empresa: 1, data_compra: dia(hoje, -20), descricao: 'Compras do mês', valor_total: '320.50', status: 'ABERTA' }),
      linha('dividas', { id: 2, id_cliente: 2, id_empresa: 1, data_compra: dia(hoje, -3), descricao: 'Arroz', valor_total: '90.00', status: 'ABERTA' }),
      linha('dividas', { id: 3, id_cliente: 3, id_empresa: 1, data_compra: dia(hoje, -5), descricao: 'Cancelada', valor_total: '999.00', status: 'CANCELADA' }),
    ],
    pagamentos_divida: [
      linha('pagamentos_divida', { id: 1, id_divida: 1, data_pagamento: t(0, '09:00:00'), valor: '100.00', forma_pagamento: 'Pix', cancelado: 0 }),
      linha('pagamentos_divida', { id: 2, id_divida: 2, data_pagamento: t(0, '09:30:00'), valor: '500.00', forma_pagamento: 'Pix', cancelado: 1 }),
    ],
    contas_pagar: [
      linha('contas_pagar', { id: 1, id_empresa: 1, descricao: 'Mercadoria', categoria: 'Fornecedor', valor: '1250.50', vencimento: dia(hoje, -4), status: 'ABERTA' }),
      linha('contas_pagar', { id: 2, id_empresa: 1, descricao: 'Aluguel', categoria: 'Aluguel', valor: '2800.00', vencimento: dia(hoje, 0), status: 'ABERTA' }),
      linha('contas_pagar', { id: 3, id_empresa: 1, descricao: 'Energia', categoria: 'Energia', valor: '430.90', vencimento: dia(hoje, 3), status: 'ABERTA' }),
      linha('contas_pagar', { id: 4, id_empresa: 1, descricao: 'Parcela', categoria: 'Fornecedor', valor: '500.00', vencimento: dia(hoje, 30), status: 'ABERTA' }),
      linha('contas_pagar', { id: 5, id_empresa: 1, descricao: 'Internet', valor: '150.00', vencimento: dia(hoje, -10), status: 'PAGA', valor_pago: '150.00', forma_pagamento: 'Pix' }),
      linha('contas_pagar', { id: 6, id_empresa: 2, descricao: 'Cosméticos', categoria: 'Fornecedor', valor: '900.00', vencimento: dia(hoje, -1), status: 'ABERTA' }),
    ],
    caixas: [
      linha('caixas', { id: 1, id_operador: 2, terminal: 'CAIXA-1', status: 'ABERTO', aberto_em: t(0, '08:00:00'), troco_inicial: '50.00' }),
      linha('caixas', { id: 2, id_operador: 1, terminal: 'CAIXA-2', status: 'FECHADO', aberto_em: t(-1, '08:00:00'), fechado_em: t(-1, '18:00:00'), troco_inicial: '20.00' }),
    ],
    fechamentos_caixa: [linha('fechamentos_caixa', { id: 1, id_caixa: 2, forma_pagamento: 'Dinheiro', valor_esperado: '100.00', valor_informado: '105.50', diferenca: '5.50' })],
    movimentacoes_caixa: [
      linha('movimentacoes_caixa', { id: 1, id_caixa: 1, tipo: 'CANCELAMENTO', valor: '25.00', id_operador_sessao: 2, data_hora: t(0, '13:00:00') }),
      linha('movimentacoes_caixa', { id: 2, id_caixa: 1, tipo: 'SANGRIA', valor: '30.00', data_hora: t(0, '14:00:00') }),
    ],
    sessoes_operador: [linha('sessoes_operador', { id: 1, id_operador: 2, nome_operador: 'Maria', terminal: 'CAIXA-1', entrada_em: t(0, '08:00:00'), saida_em: t(0, '12:00:00') })],
    auditoria_acesso: [linha('auditoria_acesso', { id: 1, data_hora: t(0, '13:00:00'), nome_operador: 'Nalva', terminal: 'CAIXA-2', acao: 'LIMITE_LIBERADO', detalhe: 'Cliente X' })],
    produtos: [
      linha('produtos', { id: 1, descricao: 'SEM ESTOQUE', quantidade: '0', preco: '10.00' }),
      linha('produtos', { id: 2, descricao: 'CAFÉ', quantidade: '3', preco: '20.00', preco_fornecedor: '12.00' }),
      linha('produtos', { id: 3, descricao: 'PARADO', quantidade: '10', preco: '5.00', preco_fornecedor: '2.00' }),
    ],
    produtos_vendidos: [linha('produtos_vendidos', { id: 1, id_produto: 2, id_venda: 1, quantidade: '2', preco_vendido: '20.00' })],
    notas_fiscais: [
      linha('notas_fiscais', { id: 1, cstat: '100', nnf: 1, serie: '1', modelo: '65', tp_amb: 1, valor_total: '100.00', dhemi: t(0), finalidade: 'NORMAL' }),
      linha('notas_fiscais', { id: 2, cstat: 'CONTINGENCIA', nnf: 2, serie: '1', modelo: '65', tp_amb: 1, valor_total: '50.00', dhemi: t(0, '11:00:00'), finalidade: 'NORMAL' }),
    ],
  };
  if (semVendas.length) { // simula a loja cancelando vendas: a venda e os itens dela saem do que é enviado
    const iv = contrato.tabela('vendas2').colunas.findIndex((c) => c.nome === 'id');
    const ip = contrato.tabela('produtos_vendidos').colunas.findIndex((c) => c.nome === 'id_venda');
    dados.vendas2 = dados.vendas2.filter((l) => !semVendas.includes(Number(l[iv])));
    dados.produtos_vendidos = dados.produtos_vendidos.filter((l) => !semVendas.includes(Number(l[ip])));
  }
  const r = await enviarCiclo(app, loja.token, dados);
  expect(r.resp.statusCode, JSON.stringify(r.resp.json())).toBe(200);
  return { hoje };
}

async function sessao() {
  const u = await criarUsuario(pool);
  return { cookie: (await login(app, u)).cookie };
}
const obter = async (cookie, url) => {
  const r = await app.inject({ method: 'GET', url, headers: { cookie } });
  expect(r.statusCode, `${url}: ${r.body}`).toBe(200);
  return r.json();
};

describe('consultas do painel', () => {
  it('visão geral: números conferidos à mão', async () => {
    await carregarDados();
    const { cookie } = await sessao();
    const r = await obter(cookie, '/api/painel/resumo');
    expect(r.vendasHoje).toMatchObject({ qtd: 3, total: 190, aPrazo: 0 });        // vendas 1, 2 e 5 (hoje)
    expect(r.vendasMes.qtd).toBeGreaterThanOrEqual(3);
    expect(r.recebidoHoje).toBe(370);          // à vista 190 + entrada a prazo 80 + pagamento de dívida 100 (o estornado não conta)
    expect(r.aReceber).toEqual({ total: 410.5, clientes: 2 });   // dívidas 220,50 + 90 e venda a prazo 180-80=100
    expect(r.aPagar.vencidas).toEqual({ qtd: 2, valor: 2150.5 });
    expect(r.aPagar.hoje).toEqual({ qtd: 1, valor: 2800 });
    expect(r.aPagar.proximos7Dias).toEqual({ qtd: 1, valor: 430.9 });
    expect(r.aPagar.abertas).toEqual({ qtd: 5, valor: 5881.4 });
    expect(r.caixasAbertos).toHaveLength(1);
    expect(r.caixasAbertos[0]).toMatchObject({ terminal: 'CAIXA-1', operador: 'Maria' });
    expect(r.produtosSemEstoque).toBe(1);

    const emp1 = await obter(cookie, '/api/painel/resumo?empresa=1');
    expect(emp1.vendasHoje).toMatchObject({ qtd: 2, total: 150 });
    expect(emp1.aPagar.vencidas).toEqual({ qtd: 1, valor: 1250.5 });
    expect(emp1.aPagar.abertas.qtd).toBe(4);
    const emp2 = await obter(cookie, '/api/painel/resumo?empresa=2');
    expect(emp2.vendasHoje).toMatchObject({ qtd: 1, total: 40 });
    expect(emp2.aReceber.total).toBe(0);
  });

  it('vendas por dia, forma, operador e hora', async () => {
    const { hoje } = await carregarDados();
    const { cookie } = await sessao();
    const porDia = await obter(cookie, `/api/painel/vendas?agrupar=dia&de=${dia(hoje, -30)}&ate=${hoje}`);
    const hojeItem = porDia.serie.find((x) => x.chave === hoje);
    expect(hojeItem).toMatchObject({ qtd: 3, total: 190 });
    const porForma = await obter(cookie, `/api/painel/vendas?agrupar=forma&de=${dia(hoje, -30)}&ate=${hoje}`);
    expect(porForma.serie.find((x) => x.chave === 'Prazo')).toMatchObject({ qtd: 1, total: 180, aPrazo: 180 });
    const porOperador = await obter(cookie, `/api/painel/vendas?agrupar=operador&de=${dia(hoje, -30)}&ate=${hoje}`);
    expect(porOperador.serie.find((x) => x.chave === 'Maria')).toMatchObject({ qtd: 3, total: 220 });
    const porHora = await obter(cookie, `/api/painel/vendas?agrupar=hora&de=${hoje}&ate=${hoje}`);
    expect(porHora.serie.map((x) => x.chave)).toEqual(['10', '11', '15']);
    const lista = await obter(cookie, `/api/painel/vendas/lista?de=${hoje}&ate=${hoje}`);
    expect(lista.vendas).toHaveLength(3);
    const ruim = await app.inject({ method: 'GET', url: '/api/painel/vendas?agrupar=nada', headers: { cookie } });
    expect(ruim.statusCode).toBe(422);
  });

  it('operadores: vendas, cancelamentos, horas logado e diferença de caixa', async () => {
    const { hoje } = await carregarDados();
    const { cookie } = await sessao();
    const r = await obter(cookie, `/api/painel/operadores?de=${dia(hoje, -30)}&ate=${hoje}`);
    const maria = r.operadores.find((o) => o.nome === 'Maria');
    expect(maria).toMatchObject({ vendas: 3, total: 220, cancelamentos: 1, valorCancelado: 25, entradas: 1, horasLogado: 4 });
    expect(maria.ticketMedio).toBeCloseTo(73.33, 2);
    const nalva = r.operadores.find((o) => o.nome === 'Nalva');
    expect(nalva).toMatchObject({ vendas: 2, total: 220, diferencaCaixas: 5.5, caixasFechados: 1 });
  });

  it('caixas: horários, vendas e diferença', async () => {
    const { hoje } = await carregarDados();
    const { cookie } = await sessao();
    const r = await obter(cookie, `/api/painel/caixas?de=${dia(hoje, -3)}&ate=${hoje}`);
    expect(r.caixas).toHaveLength(2);
    const aberto = r.caixas.find((c) => c.id === '1' || c.id === 1);
    expect(aberto).toMatchObject({ status: 'ABERTO', operador: 'Maria', vendas: 190, qtd_vendas: 4, sangrias: 30, troco_inicial: 50 });
    const fechado = r.caixas.find((c) => c.id === '2' || c.id === 2);
    expect(fechado).toMatchObject({ status: 'FECHADO', operador: 'Nalva', esperado: 100, contado: 105.5, diferenca: 5.5, minutos: 600 });
  });

  it('devedores: total por cliente, idade e faixas', async () => {
    await carregarDados();
    const { cookie } = await sessao();
    const r = await obter(cookie, '/api/painel/devedores');
    expect(r.total).toBe(410.5);
    expect(r.devedores.map((d) => d.nome)).toEqual(['Maria da Silva', 'João Pereira']);
    const maria = r.devedores[0];
    expect(maria).toMatchObject({ total: 310.5, limite: 200, acimaDoLimite: true, idadeDias: 20, telefone: '7188887777' });
    expect(maria.faixas).toMatchObject({ ate30: 310.5, de31a60: 0, mais90: 0 });
    const joao = r.devedores[1];
    expect(joao).toMatchObject({ total: 100, acimaDoLimite: false, idadeDias: 15 });
    expect(r.faixas.ate30).toBe(410.5);
  });

  it('contas a pagar: filtros e resumo por categoria', async () => {
    await carregarDados();
    const { cookie } = await sessao();
    const abertas = await obter(cookie, '/api/painel/contas-pagar?status=ABERTA');
    expect(abertas.contas).toHaveLength(5);
    expect(abertas.contas[0].descricao).toBe('Mercadoria');                   // ordenado por vencimento
    const vencidas = await obter(cookie, '/api/painel/contas-pagar?status=VENCIDA');
    expect(vencidas.contas.map((c) => c.descricao).sort()).toEqual(['Cosméticos', 'Mercadoria']);
    const pagas = await obter(cookie, '/api/painel/contas-pagar?status=PAGA');
    expect(pagas.contas[0]).toMatchObject({ descricao: 'Internet', valor_pago: 150 });
    expect((await obter(cookie, '/api/painel/contas-pagar?status=TODAS')).contas).toHaveLength(6);
    expect((await obter(cookie, '/api/painel/contas-pagar?status=ABERTA&empresa=2')).contas).toHaveLength(1);
    expect(abertas.porCategoria[0]).toMatchObject({ categoria: 'Aluguel', total: 2800 });
  });

  it('contas a pagar: período, tipo e pesquisa', async () => {
    await carregarDados();
    const { cookie } = await sessao();
    const base = '/api/painel/contas-pagar?status=TODAS&empresa=1';
    const { hoje } = await obter(cookie, base);
    const periodo = await obter(cookie, `${base}&de=${dia(hoje, 0)}&ate=${dia(hoje, 3)}`);
    expect(periodo.contas.map((c) => c.descricao)).toEqual(['Aluguel', 'Energia']);
    expect(periodo.totalFiltrado).toBe(3230.9);
    expect((await obter(cookie, `${base}&categoria=Fornecedor`)).contas.map((c) => c.descricao).sort()).toEqual(['Mercadoria', 'Parcela']);
    expect((await obter(cookie, `${base}&categoria=__sem__`)).contas.map((c) => c.descricao)).toEqual(['Internet']);
    expect((await obter(cookie, `${base}&busca=ALUG`)).contas.map((c) => c.descricao)).toEqual(['Aluguel']);
    const todas = await obter(cookie, base);
    expect(todas.categorias).toEqual(expect.arrayContaining(['Aluguel', 'Fornecedor', '__sem__']));
  });

  it('fluxo, estoque, fiscal, segurança, empresas e sincronização', async () => {
    const { hoje } = await carregarDados();
    const { cookie } = await sessao();
    const fluxo = await obter(cookie, '/api/painel/fluxo?dias=30');
    expect(fluxo.aReceberTotal).toBe(410.5);
    expect(fluxo.aPagarNoPeriodo).toBe(5881.4);                              // as 5 abertas (a de +30 dias cabe na janela)
    const estoque = await obter(cookie, '/api/painel/estoque?limite=5');
    expect(estoque.baixoEstoque.map((p) => p.descricao)).toEqual(['SEM ESTOQUE', 'CAFÉ']);
    expect(estoque.parados60Dias.map((p) => p.descricao)).toEqual(['PARADO']);
    expect(estoque.maisVendidos30Dias[0]).toMatchObject({ descricao: 'CAFÉ', quantidade: 2, total: 40 });
    expect(estoque.resumo.valorACusto).toBe(36 + 20);                       // 3x12 + 10x2
    const fiscal = await obter(cookie, `/api/painel/fiscal?de=${hoje}&ate=${hoje}`);
    expect(fiscal.emContingencia).toBe(1);
    expect(fiscal.grupos.find((g) => g.cstat === '100')).toMatchObject({ qtd: 1, total: 100 });
    const seg = await obter(cookie, `/api/painel/seguranca?de=${hoje}&ate=${hoje}`);
    expect(seg.cancelamentos).toEqual({ qtd: 1, total: 25 });
    expect(seg.eventos[0].acao).toBe('LIMITE_LIBERADO');
    const emp = await obter(cookie, '/api/painel/empresas');
    expect(emp.empresas.map((e) => e.apelido)).toEqual(['Emassa', 'Studio']);
    const sinc = await obter(cookie, '/api/painel/sincronizacao');
    expect(sinc.ciclos[0].status).toBe('CONCLUIDO');
  });

  it('status da loja: online pelo sinal recente, pedidos pendentes e hora da última atualização', async () => {
    await carregarDados();
    const { cookie } = await sessao();
    let st = await obter(cookie, '/api/painel/loja');
    expect(st.online).toBe(false);                                           // ainda sem sinal
    expect(st.atualizadoEm).not.toBeNull();
    await app.inject({ method: 'POST', url: '/api/loja/heartbeat', headers: { authorization: `Bearer ${loja.token}` }, payload: { terminal: 'CAIXA-1', versaoApp: '1.0', contratoVersao: 1 } });
    st = await obter(cookie, '/api/painel/loja');
    expect(st).toMatchObject({ online: true, terminal: 'CAIXA-1', pedidosPendentes: 0 });
  });
});

describe('busca de produtos', () => {
  it('acha por parte do nome (sem acento) ou código de barras e mostra os detalhes', async () => {
    await carregarDados();
    await pool.query("UPDATE espelho.produtos SET codigo_barras = '7891000100103', un_comercial = 'UN' WHERE id = 2");
    const { cookie } = await sessao();
    expect((await obter(cookie, '/api/painel/produtos?q=cafe')).produtos.map((p) => p.descricao)).toEqual(['CAFÉ']);
    expect((await obter(cookie, '/api/painel/produtos?q=7891000100103')).produtos[0].id).toBe('2');
    expect((await obter(cookie, '/api/painel/produtos?q=x')).produtos).toEqual([]);
    const d = await obter(cookie, '/api/painel/produtos?id=2');
    expect(d.produto).toMatchObject({ descricao: 'CAFÉ', quantidade: 3, preco: 20, custo: 12, margemPercentual: 66.7, valorEmEstoque: 60, codigoBarras: '7891000100103' });
    expect(d.vendas).toMatchObject({ qtd30: 2, total30: 40 });
    expect((await app.inject({ method: 'GET', url: '/api/painel/produtos?id=999', headers: { cookie } })).statusCode).toBe(404);
  });
});

describe('itens de lanche (códigos 200 a 500) ficam fora do estoque', () => {
  it('não entram em valor de estoque, estoque baixo, parados nem "sem estoque", e aparecem à parte', async () => {
    const { hoje } = await carregarDados();
    const L = loja.id;
    // um lanche com estoque de mentira (9999) vendido 3x, e outro lanche com quantidade 0
    await pool.query(
      `INSERT INTO espelho.produtos (loja_id, id, descricao, quantidade, preco, codigo_barras, preco_fornecedor) VALUES
         ($1, 50, 'X-BURGUER', '9999', '10.00', '205', '4.00'), ($1, 51, 'CAFE PRETO', '0', '2.50', '300', '1.00'), ($1, 52, 'PRODUTO COMUM 200L', '5', '3.00', '2000', '1.00')`, [L]);
    await pool.query(
      `INSERT INTO espelho.produtos_vendidos (loja_id, id, id_produto, id_venda, quantidade, preco_vendido) VALUES ($1, 90, 50, 1, '3', '10.00')`, [L]);
    const { cookie } = await sessao();

    const e = await obter(cookie, '/api/painel/estoque?limite=100000');
    expect(e.resumo.produtos).toBe(4);                              // os 3 de antes + o "2000" (não é lanche); lanches não contam
    expect(e.resumo.valorACusto).toBe(36 + 20 + 5);                  // sem os 9999 × 4,00 do lanche; o produto comum de 5 un. a 1,00 entra
    expect(e.baixoEstoque.map((p) => p.descricao)).not.toContain('X-BURGUER');
    expect(e.baixoEstoque.map((p) => p.descricao)).not.toContain('CAFE PRETO');
    expect(e.parados60Dias.map((p) => p.descricao)).not.toContain('X-BURGUER');
    expect(e.maisVendidos30Dias.map((p) => p.descricao)).not.toContain('X-BURGUER');
    expect(e.lanches.produtos).toBe(2);
    expect(e.lanches.faixa).toEqual({ de: 200, ate: 500 });
    expect(e.lanches.faturamento30Dias).toBe(30);
    expect(e.lanches.maisVendidos30Dias[0]).toMatchObject({ descricao: 'X-BURGUER', codigoBarras: '205', quantidade: 3, total: 30 });

    const resumo = await obter(cookie, '/api/painel/resumo');
    expect(resumo.produtosSemEstoque).toBe(1);                       // só o "SEM ESTOQUE" de antes; o lanche com 0 não conta

    const porTipo = await obter(cookie, `/api/painel/vendas?agrupar=tipo&de=${dia(hoje, -30)}&ate=${hoje}`);
    expect(porTipo.serie.find((x) => x.chave === 'Lanches')).toMatchObject({ total: 30 });
    expect(porTipo.serie.find((x) => x.chave === 'Mercadorias')).toMatchObject({ total: 40 });

    const detalhe = await obter(cookie, '/api/painel/produtos?id=50');
    expect(detalhe.produto.lanche).toBe(true);
    expect((await obter(cookie, '/api/painel/produtos?id=52')).produto.lanche).toBe(false);   // "2000" está fora da faixa
  });
});

describe('detalhe da venda e venda cancelada', () => {
  it('mostra os itens vendidos de uma venda, e a venda cancelada some no envio seguinte', async () => {
    const { hoje } = await carregarDados();
    const { cookie } = await sessao();
    const d = await obter(cookie, '/api/painel/vendas/1');
    expect(d.venda).toMatchObject({ id: '1', forma_pagamento: 'Pix', valor_final: 100, operador: 'Maria' });
    expect(d.itens).toHaveLength(1);
    expect(d.itens[0]).toMatchObject({ produto: 'CAFÉ', quantidade: 2, precoVendido: 20, total: 40, lanche: false });
    expect((await app.inject({ method: 'GET', url: '/api/painel/vendas/9999', headers: { cookie } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/painel/vendas/abc', headers: { cookie } })).statusCode).toBe(422);
    expect((await obter(cookie, `/api/painel/vendas/lista?de=${hoje}&ate=${hoje}`)).vendas.map((x) => String(x.id))).toContain('1');

    // a loja cancela a venda 1 (apaga venda e itens) e envia o ciclo seguinte: sai do painel
    await carregarDados({ semVendas: [1] });
    expect((await app.inject({ method: 'GET', url: '/api/painel/vendas/1', headers: { cookie } })).statusCode).toBe(404);
    expect((await obter(cookie, `/api/painel/vendas/lista?de=${hoje}&ate=${hoje}`)).vendas.map((x) => String(x.id))).not.toContain('1');
  });
});

describe('produto marcado "sem controle de estoque" (ovos)', () => {
  it('sai dos números de estoque, aparece em seção própria e não é confundido com lanche', async () => {
    await carregarDados();
    const L = loja.id;
    await pool.query(
      `INSERT INTO espelho.produtos (loja_id, id, descricao, quantidade, preco, codigo_barras, preco_fornecedor, sem_controle_estoque) VALUES
         ($1, 60, 'OVOS BRANCOS', '300', '0.80', '7898000000011', '0.50', true),
         ($1, 61, 'OVOS SEM ESTOQUE', '0', '0.80', '7898000000028', '0.50', true),
         ($1, 62, 'PRODUTO NORMAL', '4', '5.00', '7898000000035', '3.00', false)`, [L]);
    await pool.query(
      `INSERT INTO espelho.produtos_vendidos (loja_id, id, id_produto, id_venda, quantidade, preco_vendido) VALUES ($1, 91, 60, 1, '12', '0.80')`, [L]);
    const { cookie } = await sessao();

    const e = await obter(cookie, '/api/painel/estoque?limite=100000');
    expect(e.resumo.produtos).toBe(4);                              // CAFÉ, SEM ESTOQUE, PARADO + PRODUTO NORMAL; os ovos não contam
    expect(e.resumo.valorACusto).toBe(36 + 20 + 12);                 // + 4 x 3,00 do produto normal; os 300 ovos (150,00) ficam de fora
    for (const lista of [e.baixoEstoque, e.parados60Dias, e.maisVendidos30Dias])
      expect(lista.map((x) => x.descricao)).not.toContain('OVOS BRANCOS');
    expect(e.baixoEstoque.map((x) => x.descricao)).not.toContain('OVOS SEM ESTOQUE');
    expect(e.semControle.produtos).toBe(2);
    expect(e.semControle.itens[0]).toMatchObject({ descricao: 'OVOS BRANCOS', quantidade30Dias: 12, total30Dias: 9.6 });
    expect(e.lanches.produtos).toBe(0);                              // ovos não são lanche

    expect((await obter(cookie, '/api/painel/resumo')).produtosSemEstoque).toBe(1);   // só o "SEM ESTOQUE" de antes
    const detalhe = await obter(cookie, '/api/painel/produtos?id=60');
    expect(detalhe.produto).toMatchObject({ semControleEstoque: true, lanche: false });
    expect((await obter(cookie, '/api/painel/produtos?id=62')).produto.semControleEstoque).toBe(false);
  });
});

describe('produto marcado "uso da loja"', () => {
  it('sai dos números de estoque, aparece em seção própria e continua com o estoque controlado', async () => {
    await carregarDados();
    const L = loja.id;
    await pool.query(
      `INSERT INTO espelho.produtos (loja_id, id, descricao, quantidade, preco, codigo_barras, preco_fornecedor, uso_loja) VALUES
         ($1, 70, 'SACOLA PLASTICA', '500', '0.10', '7898000000042', '0.05', true),
         ($1, 71, 'DESINFETANTE USO LOJA', '0', '9.00', '7898000000059', '6.00', true),
         ($1, 72, 'PRODUTO NORMAL DE NOVO', '4', '5.00', '7898000000066', '3.00', false)`, [L]);
    const { cookie } = await sessao();

    const e = await obter(cookie, '/api/painel/estoque?limite=100000');
    expect(e.resumo.produtos).toBe(4);                              // CAFÉ, SEM ESTOQUE, PARADO + PRODUTO NORMAL; os de uso da loja não contam
    expect(e.resumo.valorACusto).toBe(36 + 20 + 12);                 // + 4 x 3,00; a sacola (25,00) fica de fora
    for (const lista of [e.baixoEstoque, e.parados60Dias, e.maisVendidos30Dias])
      expect(lista.map((x) => x.descricao)).not.toContain('SACOLA PLASTICA');
    expect(e.baixoEstoque.map((x) => x.descricao)).not.toContain('DESINFETANTE USO LOJA');
    expect(e.usoLoja.produtos).toBe(2);
    expect(e.usoLoja.itens.map((x) => x.descricao)).toEqual(['DESINFETANTE USO LOJA', 'SACOLA PLASTICA']);
    expect(e.usoLoja.itens[1]).toMatchObject({ quantidade: 500, preco: 0.1 });
    expect(e.semControle.itens.map((x) => x.descricao)).not.toContain('SACOLA PLASTICA');   // não vai para a seção dos ovos
    expect((await obter(cookie, '/api/painel/produtos?id=70')).produto).toMatchObject({ usoLoja: true, lanche: false });
    expect((await obter(cookie, '/api/painel/produtos?id=72')).produto.usoLoja).toBe(false);
  });
});

describe('saídas de estoque para uso próprio', () => {
  it('somam o custo do momento da saída, por motivo, só dos últimos 30 dias, e não mexem nos números de estoque', async () => {
    await carregarDados();
    const L = loja.id;
    const { cookie } = await sessao();
    const antes = await obter(cookie, '/api/painel/estoque?limite=100000');
    const h = await hojeLoja();
    const hoje = new Date(Date.UTC(h.getFullYear(), h.getMonth(), h.getDate())).toISOString().slice(0, 10);
    await pool.query(
      `INSERT INTO espelho.saidas_uso_proprio (loja_id, id, id_produto, descricao_produto, quantidade, motivo, observacao, custo_unitario, preco_venda, nome_operador, data_hora) VALUES
         ($1, 1, 1, 'CAFE', '2', 'Consumo próprio', 'equipe', '6.00', '9.00', 'Maria', $2),
         ($1, 2, 1, 'CAFE', '1', 'Consumo próprio', null, '6.00', '9.00', 'Maria', $2),
         ($1, 3, 2, 'DETERGENTE', '4', 'Limpeza / uso na loja', null, '2.50', '4.00', 'Nalva', $2),
         ($1, 4, 2, 'DETERGENTE', '10', 'Doação', null, '2.50', '4.00', 'Nalva', $3)`,
      [L, `${hoje} 08:00:00`, `${dia(hoje, -45)} 08:00:00`]);

    const e = await obter(cookie, '/api/painel/estoque?limite=100000');
    expect(e.usoProprio.saidas30Dias).toBe(3);                       // a doação de 45 dias atrás fica de fora
    expect(e.usoProprio.custo30Dias).toBe(18 + 10);                  // 3 x 6,00 + 4 x 2,50
    expect(e.usoProprio.porMotivo).toEqual([
      { motivo: 'Consumo próprio', saidas: 2, custo: 18 },
      { motivo: 'Limpeza / uso na loja', saidas: 1, custo: 10 },
    ]);
    expect(e.usoProprio.itens).toHaveLength(3);
    expect(e.usoProprio.itens[0]).toMatchObject({ descricao: expect.any(String), operador: expect.any(String) });
    expect(e.resumo).toEqual(antes.resumo);                          // a saída já baixou o estoque na loja: o painel não desconta de novo
  });

  it('sem nenhuma saída, a seção vem vazia', async () => {
    await carregarDados();
    const e = await obter((await sessao()).cookie, '/api/painel/estoque?limite=100000');
    expect(e.usoProprio).toMatchObject({ saidas30Dias: 0, porMotivo: [], itens: [] });
  });
});

describe('rastreabilidade das saídas de um produto', () => {
  it('separa o que saiu em venda (por forma de pagamento) e em uso da loja (por motivo), com quantidade decimal', async () => {
    const { hoje } = await carregarDados();
    const L = loja.id;
    const { cookie } = await sessao();
    await pool.query(`INSERT INTO espelho.produtos (loja_id, id, descricao, quantidade, preco, codigo_barras, un_comercial) VALUES ($1, 50, 'QUEIJO', '12.250', '40.00', '789', 'KG')`, [L]);
    await pool.query(
      `INSERT INTO espelho.produtos_vendidos (loja_id, id, id_produto, id_venda, quantidade, preco_vendido) VALUES
         ($1, 90, 50, 1, '3', '40.00'), ($1, 91, 50, 2, '1.500', '40.00'), ($1, 92, 50, 3, '0.141', '40.00')`, [L]);
    await pool.query(
      `INSERT INTO espelho.saidas_uso_proprio (loja_id, id, id_produto, descricao_produto, quantidade, motivo, custo_unitario, preco_venda, nome_operador, data_hora)
       VALUES ($1, 1, 50, 'QUEIJO', '0.250', 'Consumo próprio', '30.00', '40.00', 'Maria', $2)`, [L, `${hoje} 09:00:00`]);

    const r = await obter(cookie, '/api/painel/produto-saidas?id=50&dias=30');
    expect(r.produto).toMatchObject({ id: '50', descricao: 'QUEIJO', quantidade: 12.25 });
    expect(r.vendas.porForma).toEqual([
      { forma: 'Pix', quantidade: 3, total: 120, vendas: 1 },
      { forma: 'Dinheiro', quantidade: 1.5, total: 60, vendas: 1 },
      { forma: 'Prazo', quantidade: 0.141, total: 5.64, vendas: 1 },
    ]);
    expect(r.vendas.quantidade).toBe(4.641);
    expect(r.usoProprio.porMotivo).toEqual([{ motivo: 'Consumo próprio', quantidade: 0.25, custo: 7.5, registros: 1 }]);
    expect(r.saidaTotal).toBe(4.891);
    expect(r.movimentos).toHaveLength(4);
    expect(r.movimentos.map((m) => m.tipo)).toContain('Uso da loja');
    // produto que não existe
    const nao = await app.inject({ method: 'GET', url: '/api/painel/produto-saidas?id=999', headers: { cookie } });
    expect(nao.statusCode).toBe(404);
  });
});

describe('venda no cartão com maquininha', () => {
  it('mostra a máquina e o custo da taxa no detalhe da venda, sem somar a taxa ao valor pago', async () => {
    const { hoje } = await carregarDados();
    const L = loja.id;
    await pool.query("INSERT INTO espelho.maquinas_cartao (loja_id, id, nome, taxa_debito, taxa_credito, ativa) VALUES ($1, 1, 'Stone', '1.50', '3.00', true)", [L]);
    await pool.query("INSERT INTO espelho.vendas2 (loja_id, id, cliente, data_hora, forma_pagamento, total, valor_final, taxa, id_maquina, taxa_maquina, esta_pago) VALUES ($1, 500, 'Balcão', $2, 'Crédito', '200.00', '200.00', '0', 1, '3.00', true)", [L, `${hoje} 11:00:00`]);
    const { cookie } = await sessao();
    const d = await obter(cookie, '/api/painel/vendas/500');
    expect(d.venda).toMatchObject({ valor_final: 200, taxa: 0, maquina: 'Stone', taxa_maquina: 3, custo_taxa: 6 });
    const semMaquina = await obter(cookie, '/api/painel/vendas/1');
    expect(semMaquina.venda).toMatchObject({ maquina: null, taxa_maquina: null, custo_taxa: null });
  });
});

describe('produto para a etiqueta de balança', () => {
  it('acha pelo código de barras exato e devolve id, nome, unidade e preço por kg', async () => {
    await carregarDados();
    const L = loja.id;
    await pool.query(
      `INSERT INTO espelho.produtos (loja_id, id, descricao, quantidade, preco, codigo_barras, un_comercial) VALUES
         ($1, 80, 'QUEIJO MUSSARELA', '10', '39.90', '4521', 'KG'),
         ($1, 81, 'DUPLICADO A', '1', '5.00', '9999', 'UN'),
         ($1, 82, 'DUPLICADO B', '1', '6.00', '9999', 'UN')`, [L]);
    const ok = (await app.inject({ method: 'GET', url: '/api/publico/balanca/produto?codigo=4521' })).json();
    expect(ok.produto).toEqual({ id: 80, descricao: 'QUEIJO MUSSARELA', codigoBarras: '4521', unidade: 'KG', precoKg: 39.9, taxaMaquina: 0 });
    // com maquininha cadastrada, o preço por kg já leva a maior taxa (3%): 39,90 ÷ 0,97
    await pool.query("INSERT INTO espelho.maquinas_cartao (loja_id, id, nome, taxa_debito, taxa_credito, ativa) VALUES ($1, 1, 'Stone', '1.50', '3.00', true), ($1, 2, 'Velha', '9.00', '9.00', false)", [L]);
    const comTaxa = (await app.inject({ method: 'GET', url: '/api/publico/balanca/produto?codigo=4521' })).json();
    expect(comTaxa.produto).toMatchObject({ precoKg: 41.13, taxaMaquina: 3 });
    expect((await app.inject({ method: 'GET', url: '/api/publico/balanca/produto?codigo=000' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/publico/balanca/produto?codigo=9999' })).statusCode).toBe(409);
    expect((await app.inject({ method: 'GET', url: '/api/publico/balanca/produto' })).statusCode).toBe(422);
  });

  it('busca por nome só entre os produtos em kg, sem acento, e devolve nome e código (sem preço)', async () => {
    await carregarDados();
    const L = loja.id;
    await pool.query(
      `INSERT INTO espelho.produtos (loja_id, id, descricao, quantidade, preco, codigo_barras, un_comercial) VALUES
         ($1, 90, 'QUEIJO MUSSARELA', '10', '39.90', '4521', 'KG'),
         ($1, 91, 'QUEIJO PRATO', '10', '45.00', '4522', 'kg'),
         ($1, 92, 'QUEIJO RALADO PACOTE', '10', '9.00', '7001', 'UN')`, [L]);
    const r = (await app.inject({ method: 'GET', url: '/api/publico/balanca/busca?q=queijo' })).json();
    expect(r.produtos.map((x) => x.codigoBarras)).toEqual(['4521', '4522']);
    expect(r.produtos[0]).toEqual({ id: 90, descricao: 'QUEIJO MUSSARELA', codigoBarras: '4521', unidade: 'KG' });
    expect((await app.inject({ method: 'GET', url: '/api/publico/balanca/busca?q=q' })).statusCode).toBe(422);
  });

  it('é aberta (sem login), mas o resto do painel continua exigindo', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/publico/balanca/produto?codigo=1' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/painel/estoque' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/painel/balanca/produto?codigo=1' })).statusCode).toBe(404);
  });
});

describe('preços de gôndola', () => {
  it('busca qualquer produto por nome ou código, sem login, com o preço da prateleira', async () => {
    await carregarDados();
    await pool.query(
      `INSERT INTO espelho.produtos (loja_id, id, descricao, quantidade, preco, codigo_barras, un_comercial) VALUES
         ($1, 95, 'BROÃO DE MILHO 350G', '5', '8.12', '7777', 'UN')`, [loja.id]);
    const porNome = (await app.inject({ method: 'GET', url: '/api/publico/precos/busca?q=broao' })).json();
    expect(porNome.produtos).toEqual([{ id: 95, descricao: 'BROÃO DE MILHO 350G', unidade: 'UN', preco: 8.12 }]);
    const porCodigo = (await app.inject({ method: 'GET', url: '/api/publico/precos/busca?q=7777' })).json();
    expect(porCodigo.produtos.map((x) => x.id)).toEqual([95]);
  });
});

describe('ranking de mais vendidos', () => {
  it('ordena por quantidade ou valor, em qualquer período', async () => {
    await carregarDados();
    const { cookie } = await sessao();
    const qtd = await obter(cookie, '/api/painel/mais-vendidos?dias=0&limite=10&ordem=qtd');
    const val = await obter(cookie, '/api/painel/mais-vendidos?dias=30&ordem=valor');
    expect(Array.isArray(qtd.itens)).toBe(true);
    expect(qtd.itens.length).toBeLessThanOrEqual(10);
    for (let i = 1; i < qtd.itens.length; i++) expect(qtd.itens[i - 1].quantidade).toBeGreaterThanOrEqual(qtd.itens[i].quantidade);
    for (let i = 1; i < val.itens.length; i++) expect(val.itens[i - 1].total).toBeGreaterThanOrEqual(val.itens[i].total);
  });
});

describe('lucro líquido do mês', () => {
  it('fecha a conta: vendas - custos - taxas - uso - fixas + diferença de caixa', async () => {
    await carregarDados();
    const { cookie } = await sessao();
    const r = await obter(cookie, '/api/painel/resumo');
    const l = r.lucroMes;
    expect(l.receita).toBe(r.vendasMes.total);
    const esperado = Math.round((l.receita - l.custoMercadoria - l.taxasMaquininha - l.usoDaLoja - l.despesasFixas - l.contasPagas - l.sangrias - l.despesaDiariaTotal - l.diariaDomingoTotal + l.diferencaCaixa) * 100) / 100;
    expect(l.lucroLiquido).toBe(esperado);
    expect(r.aReceber).toBeDefined();
  });
});

describe('detalhe do caixa', () => {
  it('mostra esperado x contado por forma e as sangrias', async () => {
    await carregarDados();
    const { cookie } = await sessao();
    const lista = await obter(cookie, '/api/painel/caixas?de=2000-01-01&ate=2999-01-01');
    if (lista.caixas.length) {
      const r = await obter(cookie, `/api/painel/caixa-detalhe?id=${lista.caixas[0].id}`);
      expect(Array.isArray(r.porForma)).toBe(true);
      expect(Array.isArray(r.movimentos)).toBe(true);
    }
    const nao = await app.inject({ method: 'GET', url: '/api/painel/caixa-detalhe?id=999999', headers: { cookie } });
    expect(nao.statusCode).toBe(404);
  });
});

describe('diferença de caixa sem sangria em Pix/cartão', () => {
  it('não conta no esperado a sangria feita em Pix (nem no card, nem na lista, nem no detalhe)', async () => {
    const { hoje } = await carregarDados();
    const L = loja.id;
    const { cookie } = await sessao();
    const antes = await obter(cookie, '/api/painel/resumo');
    await pool.query(`INSERT INTO espelho.caixas (loja_id, id, terminal, status, aberto_em, fechado_em, troco_inicial) VALUES ($1, 900, 'T9', 'FECHADO', $2, $3, '0.00')`, [L, `${hoje} 06:00:00`, `${hoje} 21:00:00`]);
    await pool.query(
      `INSERT INTO espelho.fechamentos_caixa (loja_id, id, id_caixa, forma_pagamento, valor_esperado, valor_informado, diferenca) VALUES
        ($1, 901, 900, 'Dinheiro', '100.00', '100.00', '0.00'), ($1, 902, 900, 'Pix', '-58.78', '135.77', '194.55')`, [L]);
    await pool.query(
      `INSERT INTO espelho.movimentacoes_caixa (loja_id, id, id_caixa, tipo, valor, forma_pagamento, motivo, data_hora) VALUES
        ($1, 901, 900, 'SANGRIA', '140.27', 'Pix', 'farinha', $2)`, [L, `${hoje} 11:00:00`]);
    const d = await obter(cookie, '/api/painel/resumo');
    expect(Math.round((d.diferencaCaixaMes - antes.diferencaCaixaMes) * 100) / 100).toBe(54.28);
    const det = await obter(cookie, '/api/painel/caixa-detalhe?id=900');
    const pix = det.porForma.find((f) => f.forma === 'Pix');
    expect(pix.diferenca).toBe(54.28);
    expect(pix.esperado).toBe(81.49);
    const lista = await obter(cookie, '/api/painel/caixas?de=2000-01-01&ate=2999-01-01');
    const cx = lista.caixas.find((c) => String(c.id) === '900');
    expect(cx.diferenca).toBe(54.28);
    expect(cx.diferencaOriginal).toBe(194.55);
  });
});

describe('orçamento de entrega', () => {
  it('lê linhas coladas em vários formatos', () => {
    expect(lerLinha('Sal.   100')).toMatchObject({ numero: 100, unidade: null, tokens: ['sal'] });
    expect(lerLinha('250 Paes')).toMatchObject({ numero: 250, tokens: ['pao'] });
    expect(lerLinha('- Milho 1,5 kg')).toMatchObject({ numero: 1.5, unidade: 'kg', tokens: ['milho'] });
    expect(lerLinha('2 pacotes de leite')).toMatchObject({ numero: 2, tokens: ['leite'] });
    expect(lerLinha('   ')).toBeNull();
    expect(interpretarQuantidade(100, null, 'KG')).toMatchObject({ unidade: 'g', adivinhado: true });
    expect(interpretarQuantidade(10, null, 'KG')).toMatchObject({ unidade: 'kg', adivinhado: true });
    expect(interpretarQuantidade(10, null, 'un')).toMatchObject({ unidade: 'un', adivinhado: false });
  });

  it('tudo que é colado é pão ou lanche da tabela de entrega, sem olhar o estoque', async () => {
    const L = loja.id;
    await pool.query(
      `INSERT INTO espelho.produtos (loja_id, id, descricao, quantidade, preco, un_comercial) VALUES
         ($1, 71, 'SAL REFINADO', '5', '3.00', 'KG'), ($1, 72, 'LEITE INTEGRAL', '5', '5.00', 'UN')`, [L]);
    const { cookie } = await sessao();
    const texto = 'Sal 100\nMilho 50\nLeite 50\nCacau 20\nCebola 10\nCenoura 10\nOrégano 10\n250 Paes\n2 mini esfirra';
    const r = await app.inject({ method: 'POST', url: '/api/painel/orcamento/interpretar', headers: { ...H, cookie }, payload: { texto } });
    expect(r.statusCode, r.body).toBe(200);
    const ls = r.json().linhas;
    expect(ls.length).toBe(9);
    // sal, milho, leite... são sabores de pão caseiro (0,40; 0,30 com 150+), nunca produtos do estoque
    for (const l of [ls[0], ls[1], ls[2], ls[7]]) {
      expect(l.candidatos[l.escolhido]).toMatchObject({ origem: 'entrega', id: 'e1', preco: 0.4, qtdFaixa: 150, precoFaixa: 0.3 });
      expect(l.unidadeQtd).toBe('un');
    }
    // cacau, cebola, cenoura e orégano são especiais: R$ 0,50 sempre, sem faixa
    for (const l of ls.slice(3, 7)) expect(l.candidatos[l.escolhido]).toMatchObject({ id: 'e9', preco: 0.5, qtdFaixa: null });
    expect(ls[0]).toMatchObject({ sabor: 'sal', quantidade: 100 });
    expect(ls[2]).toMatchObject({ sabor: 'leite', quantidade: 50 });
    expect(ls[6].sabor).toBe('orégano');
    expect(ls[7]).toMatchObject({ sabor: '', quantidade: 250 });
    expect(ls[8].candidatos[0]).toMatchObject({ id: 'e4', preco: 4.5 });
    expect(ls[8].quantidade).toBe(2);
    const b = await obter(cookie, '/api/painel/orcamento/buscar?q=esfirra');
    expect(b.candidatos[0].id).toBe('e4');
    // tabela de revenda (aba Revenda): os mesmos preços da entrega
    const t = await obter(cookie, '/api/painel/revenda/tabela');
    expect(t.itens.find((i) => i.id === 'e1')).toMatchObject({ preco: 0.4, qtdFaixa: 150, precoFaixa: 0.3 });
    expect(t.itens.find((i) => i.id === 'e9')).toMatchObject({ preco: 0.5 });
    expect(t.itens.find((i) => i.id === 'e4')).toMatchObject({ preco: 4.5 });
    expect(t.especiais).toContain('cacau');
    expect(Array.isArray(t.cadastro)).toBe(true);
  });
});
