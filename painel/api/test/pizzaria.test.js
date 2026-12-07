import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { criarApp } from '../src/app.js';
import { configTeste, criarLoja, criarUsuario, limpar, prepararBanco } from './ajuda.js';

const H = { 'x-requested-with': 'painel' };
let pool; let app; let cookie; let pagamentosMp; let chamadasMp; let buscaMp;

const fakeMp = async (url, opcoes = {}) => {
  chamadasMp.push({ url, opcoes });
  if (url.includes('/checkout/preferences')) {
    const b = JSON.parse(opcoes.body);
    return { ok: true, json: async () => ({ id: 'pref', init_point: `https://mp.test/pagar/${b.external_reference}?t=${chamadasMp.length}` }) };
  }
  if (url.includes('/v1/payments/search')) {
    const ref = new URL(url).searchParams.get('external_reference');
    return { ok: true, json: async () => ({ results: buscaMp[ref] ?? [] }) };
  }
  if (opcoes.method === 'POST') {
    const b = JSON.parse(opcoes.body);
    return { ok: true, json: async () => ({ id: 777, point_of_interaction: { transaction_data: { qr_code: `PIX-${b.external_reference}`, qr_code_base64: 'QUJD' } } }) };
  }
  const id = url.split('/').pop();
  if (!pagamentosMp[id]) return { ok: false, json: async () => ({ message: 'not found' }) };
  return { ok: true, json: async () => pagamentosMp[id] };
};

const painelPost = (url, payload) => app.inject({ method: 'POST', url, headers: { ...H, cookie }, payload });
const painelGet = (url) => app.inject({ method: 'GET', url, headers: { cookie } });

beforeAll(async () => {
  ({ pool } = await prepararBanco());
});
afterAll(async () => { await pool.end(); });

beforeEach(async () => {
  await limpar(pool);
  chamadasMp = [];
  pagamentosMp = {};
  buscaMp = {};
  app = criarApp({ pool, config: configTeste({ mpTokenTeste: 'TESTE', mpTokenProd: 'PROD', mpFetch: fakeMp }) });
  await criarLoja(pool);
  const u = await criarUsuario(pool);
  const r = await app.inject({ method: 'POST', url: '/api/painel/login', headers: H, payload: { email: u.email, senha: u.senha } });
  cookie = r.headers['set-cookie'].split(';')[0];
});

async function montarCardapio() {
  const med = (await painelPost('/api/painel/pizzaria/tamanhos', { nome: 'Média', ordem: 1, maxSabores: 2 })).json().id;
  const gra = (await painelPost('/api/painel/pizzaria/tamanhos', { nome: 'Grande', ordem: 2, maxSabores: 4 })).json().id;
  const pizza = (await painelPost('/api/painel/pizzaria/itens', { tipo: 'pizza', nome: 'Calabresa', precos: [{ tamanhoId: med, preco: 40 }, { tamanhoId: gra, preco: 55.5 }] })).json().id;
  const mus = (await painelPost('/api/painel/pizzaria/itens', { tipo: 'pizza', nome: 'Mussarela', precos: [{ tamanhoId: med, preco: 36 }, { tamanhoId: gra, preco: 50 }] })).json().id;
  const port = (await painelPost('/api/painel/pizzaria/itens', { tipo: 'pizza', nome: 'Portuguesa', precos: [{ tamanhoId: gra, preco: 60 }] })).json().id;
  const refri = (await painelPost('/api/painel/pizzaria/itens', { tipo: 'bebida', nome: 'Refri 2L', precos: [{ tamanhoId: null, preco: 12 }] })).json().id;
  const bairro = (await painelPost('/api/painel/pizzaria/bairros', { nome: 'Centro', taxa: 6 })).json().id;
  await painelPost('/api/painel/pizzaria/config', {
    aberta: true, nome: 'Pizza da Casa', aviso: '', retirada: true, entrega: true, pagPix: true, pagDinheiro: true, pagCartao: true, pedidoMinimo: 30, tempoEstimado: '40 min',
  });
  return { med, gra, pizza, mus, port, refri, bairro };
}

const pedidoBase = (c, extra = {}) => ({
  nome: 'Ana', telefone: '(77) 99999-1234', tipo: 'ENTREGA', endereco: 'Rua A, 10', bairroId: c.bairro, pagamento: 'DINHEIRO',
  itens: [{ itemId: c.pizza, tamanhoId: c.gra, qtd: 2 }, { itemId: c.refri, qtd: 1 }], ...extra,
});

describe('pizzaria online', () => {
  it('o cadastro exige login e o cardápio público mostra só o necessário', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/painel/pizzaria' })).statusCode).toBe(401);
    const c = await montarCardapio();
    const r = await app.inject({ method: 'GET', url: '/api/publico/pizza/cardapio' });
    expect(r.statusCode).toBe(200);
    const d = r.json();
    expect(d.aberta).toBe(true);
    expect(d.itens.map((i) => i.nome)).toEqual(['Calabresa', 'Mussarela', 'Portuguesa', 'Refri 2L']);
    expect(d.itens[0].precos).toHaveLength(2);
    expect(d.pagamentos.pix).toBe(true);
    expect(d.bairros[0]).toEqual({ id: c.bairro, nome: 'Centro', taxa: 6 });
    expect(JSON.stringify(d)).not.toMatch(/loja_id|token/i);
  });

  it('calcula o total no servidor (itens + taxa) e guarda o pedido', async () => {
    const c = await montarCardapio();
    const r = await app.inject({ method: 'POST', url: '/api/publico/pizza/pedido', payload: pedidoBase(c, { trocoPara: 200, preco: 1, total: 1 }) });
    expect(r.statusCode).toBe(200);
    expect(r.json().total).toBe(2 * 55.5 + 12 + 6);
    const lista = (await painelGet('/api/painel/pizzaria/pedidos')).json().pedidos;
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ status: 'NOVO', nome: 'Ana', telefone: '77999991234', bairro: 'Centro', taxaEntrega: 6, total: 129, pago: false, trocoPara: 200 });
    expect(lista[0].itens[0]).toMatchObject({ nome: 'Calabresa', tamanho: 'Grande', qtd: 2, preco: 55.5 });
  });

  it('sabores: o tamanho limita quantos, e o preço é o do maior sabor (ou a média, se configurado)', async () => {
    const c = await montarCardapio();
    const post = (itens) => app.inject({ method: 'POST', url: '/api/publico/pizza/pedido', payload: pedidoBase(c, { tipo: 'RETIRADA', endereco: '', bairroId: undefined, itens }) });
    // grande com 3 sabores (Calabresa 55,50 / Mussarela 50 / Portuguesa 60): maior = 60
    const g = await post([{ sabores: [c.pizza, c.mus, c.port], tamanhoId: c.gra, qtd: 1 }]);
    expect(g.statusCode).toBe(200);
    expect(g.json().total).toBe(60);
    const lista = (await painelGet('/api/painel/pizzaria/pedidos')).json().pedidos;
    expect(lista[0].itens[0]).toMatchObject({ nome: 'Calabresa + Mussarela + Portuguesa', tamanho: 'Grande', sabores: ['Calabresa', 'Mussarela', 'Portuguesa'], preco: 60 });
    // média aceita 2, não 3; sabor sem preço no tamanho; repetido conta uma vez
    expect((await post([{ sabores: [c.pizza, c.mus, c.port], tamanhoId: c.med, qtd: 1 }])).json().mensagem).toMatch(/até 2 sabores/);
    expect((await post([{ sabores: [c.pizza, c.port], tamanhoId: c.med, qtd: 1 }])).json().mensagem).toMatch(/não está disponível/);
    expect((await post([{ sabores: [c.pizza, c.pizza], tamanhoId: c.med, qtd: 1 }])).json().total).toBe(40);
    // média de preços
    await painelPost('/api/painel/pizzaria/config', {
      aberta: true, nome: 'Pizza da Casa', aviso: '', retirada: true, entrega: true, pagPix: true, pagDinheiro: true, pagCartao: true, pedidoMinimo: 0, tempoEstimado: '', precoSabores: 'MEDIA',
    });
    expect((await post([{ sabores: [c.pizza, c.mus], tamanhoId: c.med, qtd: 2 }])).json().total).toBe(76);   // (40+36)/2 = 38 × 2
    expect((await app.inject({ method: 'GET', url: '/api/publico/pizza/cardapio' })).json().tamanhos.find((t) => t.id === c.gra).maxSabores).toBe(4);
  });

  it('quem pede entra na fila de cadastro de clientes da loja, uma vez por telefone', async () => {
    const c = await montarCardapio();
    const post = (extra = {}) => app.inject({ method: 'POST', url: '/api/publico/pizza/pedido', payload: pedidoBase(c, extra) });
    expect((await post()).statusCode).toBe(200);
    expect((await post()).statusCode).toBe(200);   // mesmo telefone: não duplica
    const fila = await pool.query("SELECT tipo, payload, solicitante_nome FROM painel.pedidos WHERE tipo = 'CLIENTE_CADASTRAR'");
    expect(fila.rowCount).toBe(1);
    expect(fila.rows[0].payload).toEqual({ nome: 'Ana', telefone: '77999991234', endereco: 'Rua A, 10', bairro: 'Centro' });
    // cliente que a loja já tem (mesmo telefone, com máscara) não é pedido de novo
    const lojaId = (await pool.query('SELECT id FROM painel.lojas LIMIT 1')).rows[0].id;
    await pool.query("INSERT INTO espelho.clientes (loja_id, id, nome, telefone) VALUES ($1, 5, 'Bia', '(77) 98888-0000')", [lojaId]);
    await post({ nome: 'Bia', telefone: '77988880000' });
    expect((await pool.query("SELECT 1 FROM painel.pedidos WHERE tipo = 'CLIENTE_CADASTRAR'")).rowCount).toBe(1);
  });

  it('recusa pedido inválido (loja fechada, sem tamanho, mínimo, bairro, troco, Pix desligado)', async () => {
    const c = await montarCardapio();
    const post = (p) => app.inject({ method: 'POST', url: '/api/publico/pizza/pedido', payload: p });
    expect((await post(pedidoBase(c, { itens: [{ itemId: c.pizza, qtd: 1 }] }))).statusCode).toBe(422);          // pizza sem tamanho
    expect((await post(pedidoBase(c, { itens: [{ itemId: c.refri, qtd: 1 }] }))).json().mensagem).toMatch(/mínimo/i);   // 12 < 30
    expect((await post(pedidoBase(c, { bairroId: undefined }))).json().mensagem).toMatch(/bairro/i);
    expect((await post(pedidoBase(c, { trocoPara: 50 }))).json().mensagem).toMatch(/troco/i);
    expect((await post(pedidoBase(c, { telefone: '123' }))).statusCode).toBe(422);
    expect((await post(pedidoBase(c, { itens: [{ itemId: 99999, qtd: 1 }] }))).statusCode).toBe(422);
    await painelPost('/api/painel/pizzaria/config', {
      aberta: false, nome: 'Pizza da Casa', aviso: '', retirada: true, entrega: true, pagPix: true, pagDinheiro: true, pagCartao: true, pedidoMinimo: 0, tempoEstimado: '',
    });
    expect((await post(pedidoBase(c))).statusCode).toBe(409);
  });

  it('retirada não cobra taxa nem pede endereço', async () => {
    const c = await montarCardapio();
    const r = await app.inject({ method: 'POST', url: '/api/publico/pizza/pedido', payload: pedidoBase(c, { tipo: 'RETIRADA', endereco: '', bairroId: undefined, pagamento: 'CARTAO' }) });
    expect(r.json().total).toBe(123);
  });

  it('Pix: cria a cobrança, só marca como pago depois de o Mercado Pago confirmar o mesmo valor', async () => {
    const c = await montarCardapio();
    const r = await app.inject({ method: 'POST', url: '/api/publico/pizza/pedido', payload: pedidoBase(c, { pagamento: 'PIX' }) });
    expect(r.statusCode).toBe(200);
    const { codigo, pix } = r.json();
    expect(pix.copiaECola).toBe(`PIX-${codigo}`);
    const envio = JSON.parse(chamadasMp[0].opcoes.body);
    expect(envio).toMatchObject({ transaction_amount: 129, payment_method_id: 'pix', external_reference: codigo });
    expect(chamadasMp[0].opcoes.headers.Authorization).toBe('Bearer TESTE');

    // aviso falso (pagamento pendente, ou valor diferente) não paga
    pagamentosMp['777'] = { id: 777, status: 'pending', transaction_amount: 129, external_reference: codigo };
    await app.inject({ method: 'POST', url: '/api/publico/pizza/mp-webhook', payload: { type: 'payment', data: { id: '777' } } });
    expect((await app.inject({ method: 'GET', url: `/api/publico/pizza/pedido/${codigo}` })).json().pago).toBe(false);
    pagamentosMp['777'] = { id: 777, status: 'approved', transaction_amount: 1, external_reference: codigo };
    await app.inject({ method: 'POST', url: '/api/publico/pizza/mp-webhook', payload: { data: { id: '777' } } });
    expect((await app.inject({ method: 'GET', url: `/api/publico/pizza/pedido/${codigo}` })).json().pago).toBe(false);

    pagamentosMp['777'] = { id: 777, status: 'approved', transaction_amount: 129, external_reference: codigo };
    const w = await app.inject({ method: 'POST', url: '/api/publico/pizza/mp-webhook', payload: { type: 'payment', data: { id: '777' } } });
    expect(w.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/api/publico/pizza/pedido/${codigo}` })).json().pago).toBe(true);
  });

  it('Checkout Mercado Pago: link com os itens, recusa permite nova tentativa, só o valor certo aprovado paga', async () => {
    const c = await montarCardapio();
    const cardapio = (await app.inject({ method: 'GET', url: '/api/publico/pizza/cardapio' })).json();
    expect(cardapio.pagamentos.mp).toBe(true);

    const r = await app.inject({ method: 'POST', url: '/api/publico/pizza/pedido', payload: pedidoBase(c, { pagamento: 'MP' }) });
    expect(r.statusCode).toBe(200);
    const { codigo, checkoutUrl } = r.json();
    expect(checkoutUrl).toContain(`https://mp.test/pagar/${codigo}`);
    const pref = JSON.parse(chamadasMp.find((x) => x.url.includes('/checkout/preferences')).opcoes.body);
    expect(pref.external_reference).toBe(codigo);
    expect(pref.items.reduce((s, i) => s + i.unit_price * i.quantity, 0)).toBeCloseTo(129, 2);   // itens + entrega = total
    expect(pref.items.at(-1)).toMatchObject({ title: 'Entrega', unit_price: 6 });

    const status = () => app.inject({ method: 'GET', url: `/api/publico/pizza/pedido/${codigo}` }).then((x) => x.json());
    expect(await status()).toMatchObject({ pago: false, mpStatus: null, checkoutUrl });

    buscaMp[codigo] = [{ id: 11, status: 'rejected', transaction_amount: 129 }];
    expect(await status()).toMatchObject({ pago: false, mpStatus: 'rejected' });
    const novo = (await app.inject({ method: 'POST', url: `/api/publico/pizza/pedido/${codigo}/pagar` })).json();
    expect(novo.checkoutUrl).toContain(`https://mp.test/pagar/${codigo}`);

    buscaMp[codigo] = [{ id: 12, status: 'approved', transaction_amount: 1 }, { id: 11, status: 'rejected', transaction_amount: 129 }];
    expect((await status()).pago).toBe(false);                       // aprovado, mas de valor diferente: não vale
    buscaMp[codigo] = [{ id: 13, status: 'approved', transaction_amount: 129 }, { id: 11, status: 'rejected', transaction_amount: 129 }];
    expect(await status()).toMatchObject({ pago: true, mpStatus: 'approved', checkoutUrl: null });
    expect((await app.inject({ method: 'POST', url: `/api/publico/pizza/pedido/${codigo}/pagar` })).statusCode).toBe(409);   // pago: sem novo link
    const admin = (await painelGet('/api/painel/pizzaria/pedidos')).json().pedidos[0];
    expect(admin).toMatchObject({ pagamento: 'MP', pago: true, mpStatus: 'approved' });
  });

  it('aviso (webhook) de pagamento desconhecido, como o de teste do Mercado Pago, responde 200', async () => {
    const w = await app.inject({ method: 'POST', url: '/api/publico/pizza/mp-webhook', payload: { type: 'payment', data: { id: '123456' } } });
    expect(w.statusCode).toBe(200);
  });

  it('Pix sem token configurado fica indisponível', async () => {
    const semMp = criarApp({ pool, config: configTeste({ mpTokenTeste: '', mpTokenProd: '' }) });
    const c = await montarCardapio();
    expect((await semMp.inject({ method: 'GET', url: '/api/publico/pizza/cardapio' })).json().pagamentos.pix).toBe(false);
    expect((await semMp.inject({ method: 'POST', url: '/api/publico/pizza/pedido', payload: pedidoBase(c, { pagamento: 'PIX' }) })).statusCode).toBe(422);
    await semMp.close();
  });

  it('o gerente troca o modo do Mercado Pago (teste/produção) ', async () => {
    await montarCardapio();
    const lerModo = async () => (await painelGet('/api/painel/pizzaria')).json().mp.modo;
    expect(await lerModo()).toBe('teste');
    expect((await painelPost('/api/painel/pizzaria/mp-modo', { modo: 'producao' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/publico/pizza/cardapio' })).json().pagamentos.mp).toBe(true);
    expect(await lerModo()).toBe('producao');
    expect((await painelPost('/api/painel/pizzaria/mp-modo', { modo: 'voando' })).statusCode).toBe(422);
  });

  it('sem modo escolhido e só com token de teste, o Mercado Pago funciona em teste', async () => {
    const soTeste = criarApp({ pool, config: configTeste({ ambiente: 'production', mpModo: 'producao', mpTokenTeste: 'T', mpTokenProd: '', mpFetch: fakeMp }) });
    await montarCardapio();
    expect((await soTeste.inject({ method: 'GET', url: '/api/publico/pizza/cardapio' })).json().pagamentos.mp).toBe(true);
    await soTeste.close();
  });

  it('pedido Pix/Mercado Pago não pago não vai para produção', async () => {
    const c = await montarCardapio();
    await app.inject({ method: 'POST', url: '/api/publico/pizza/pedido', payload: pedidoBase(c) });
    const id = (await painelGet('/api/painel/pizzaria/pedidos')).json().pedidos[0].id;
    await pool.query("UPDATE painel.pz_pedidos SET pagamento = 'MP', pago = false WHERE id = $1", [id]);
    expect((await painelPost(`/api/painel/pizzaria/pedidos/${id}/status`, { status: 'EM_PREPARO' })).statusCode).toBe(409);
    await pool.query('UPDATE painel.pz_pedidos SET pago = true WHERE id = $1', [id]);
    expect((await painelPost(`/api/painel/pizzaria/pedidos/${id}/status`, { status: 'EM_PREPARO' })).statusCode).toBe(200);
  });

  it('o gerente muda o status e confirma o pagamento; consulta por código', async () => {
    const c = await montarCardapio();
    const { codigo } = (await app.inject({ method: 'POST', url: '/api/publico/pizza/pedido', payload: pedidoBase(c) })).json();
    const id = (await painelGet('/api/painel/pizzaria/pedidos')).json().pedidos[0].id;
    expect((await painelPost(`/api/painel/pizzaria/pedidos/${id}/status`, { status: 'EM_PREPARO' })).statusCode).toBe(200);
    expect((await painelPost(`/api/painel/pizzaria/pedidos/${id}/status`, { status: 'VOANDO' })).statusCode).toBe(422);
    await painelPost(`/api/painel/pizzaria/pedidos/${id}/pago`, {});
    const s = (await app.inject({ method: 'GET', url: `/api/publico/pizza/pedido/${codigo.toLowerCase()}` })).json();
    expect(s).toMatchObject({ status: 'EM_PREPARO', pago: true });
    expect((await app.inject({ method: 'GET', url: '/api/publico/pizza/pedido/ZZZZZZ' })).statusCode).toBe(404);
  });

  it('item inativo ou sem preço não aparece no cardápio público', async () => {
    const c = await montarCardapio();
    await painelPost('/api/painel/pizzaria/itens', { id: c.refri, tipo: 'bebida', nome: 'Refri 2L', ativo: false, precos: [{ tamanhoId: null, preco: 12 }] });
    const d = (await app.inject({ method: 'GET', url: '/api/publico/pizza/cardapio' })).json();
    expect(d.itens.map((i) => i.nome)).toEqual(['Calabresa', 'Mussarela', 'Portuguesa']);
  });

  it('cada loja tem o seu endereço público (/pizza/<loja>): cardápio e conta separados', async () => {
    const c = await montarCardapio();
    const adm = (await painelGet('/api/painel/pizzaria')).json();
    expect(adm.config.slug).toBe('loja-de-teste');   // gerado a partir do nome da loja
    const outra = await criarLoja(pool, 'Pizzaria do João');
    await pool.query("INSERT INTO painel.pz_config (loja_id, slug, aberta, nome) VALUES ($1, 'pizzaria-do-joao', true, 'Pizzaria do João')", [outra.id]);

    const nomeDe = async (loja) => (await app.inject({ method: 'GET', url: `/api/publico/pizza/cardapio${loja ? `?loja=${loja}` : ''}` })).json();
    expect((await nomeDe('loja-de-teste')).itens).toHaveLength(4);
    expect((await nomeDe('LOJA-DE-TESTE')).itens).toHaveLength(4);
    expect((await nomeDe('pizzaria-do-joao')).itens).toHaveLength(0);
    expect((await nomeDe()).itens).toHaveLength(4);   // sem endereço: loja padrão (endereço antigo /pizza)
    expect((await app.inject({ method: 'GET', url: '/api/publico/pizza/cardapio?loja=nao-existe' })).statusCode).toBe(404);

    // pedido na loja certa
    const r = await app.inject({ method: 'POST', url: '/api/publico/pizza/pedido?loja=loja-de-teste', payload: pedidoBase(c) });
    expect(r.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/api/publico/pizza/pedido/${r.json().codigo}?loja=pizzaria-do-joao` })).statusCode).toBe(404);

    // conta criada numa loja não vale na outra
    const conta = { nome: 'Joana', email: 'j@exemplo.com', telefone: '71988887777', senha: 'Senha1234' };
    const criada = await app.inject({ method: 'POST', url: '/api/publico/pizza/conta/criar?loja=loja-de-teste', payload: conta });
    const ck = String(criada.headers['set-cookie']).split(';')[0];
    expect((await app.inject({ method: 'GET', url: '/api/publico/pizza/conta?loja=loja-de-teste', headers: { cookie: ck } })).json().cliente).toMatchObject({ email: 'j@exemplo.com' });
    expect((await app.inject({ method: 'GET', url: '/api/publico/pizza/conta?loja=pizzaria-do-joao', headers: { cookie: ck } })).json().cliente).toBeNull();

    // o endereço não pode repetir e só aceita letras, números e hífen
    const cfg = { ...adm.config };
    expect((await painelPost('/api/painel/pizzaria/config', { ...cfg, slug: 'pizzaria-do-joao' })).statusCode).toBe(409);
    expect((await painelPost('/api/painel/pizzaria/config', { ...cfg, slug: 'Nome Inválido!' })).statusCode).toBe(422);
    expect((await painelPost('/api/painel/pizzaria/config', { ...cfg, slug: 'nsp-salvador' })).statusCode).toBe(200);
    expect((await nomeDe('nsp-salvador')).itens).toHaveLength(4);
  });

  describe('conta do cliente', () => {
    const conta = { nome: 'Joana Lima', email: 'Joana@Exemplo.com', telefone: '(71) 98888-7777', senha: 'Senha1234' };
    const pub = (method, url, payload, cookieCli) => app.inject({ method, url, payload, headers: cookieCli ? { cookie: cookieCli } : {} });
    const cookieDe = (r) => String(r.headers['set-cookie']).split(';')[0];

    it('cria a conta, exige senha boa, não repete e-mail, entra e sai', async () => {
      expect((await pub('POST', '/api/publico/pizza/conta/criar', { ...conta, senha: 'curta' })).statusCode).toBe(422);
      const r = await pub('POST', '/api/publico/pizza/conta/criar', conta);
      expect(r.statusCode).toBe(200);
      expect(r.headers['set-cookie']).toMatch(/HttpOnly/i);
      const ck = cookieDe(r);
      expect((await pub('GET', '/api/publico/pizza/conta', undefined, ck)).json().cliente).toMatchObject({ nome: 'Joana Lima', email: 'joana@exemplo.com', telefone: '71988887777' });
      expect((await pub('POST', '/api/publico/pizza/conta/criar', conta)).statusCode).toBe(409);
      expect((await pub('GET', '/api/publico/pizza/conta')).json().cliente).toBeNull();
      expect((await pub('POST', '/api/publico/pizza/conta/entrar', { email: 'joana@exemplo.com', senha: 'errada123' })).statusCode).toBe(401);
      const e = await pub('POST', '/api/publico/pizza/conta/entrar', { email: 'JOANA@exemplo.com', senha: 'Senha1234' });
      expect(e.statusCode).toBe(200);
      const ck2 = cookieDe(e);
      await pub('POST', '/api/publico/pizza/conta/sair', {}, ck2);
      expect((await pub('GET', '/api/publico/pizza/conta', undefined, ck2)).json().cliente).toBeNull();
    });

    it('bloqueia depois de várias senhas erradas', async () => {
      await pub('POST', '/api/publico/pizza/conta/criar', conta);
      let ultimo;
      for (let i = 0; i < 5; i += 1) ultimo = await pub('POST', '/api/publico/pizza/conta/entrar', { email: conta.email, senha: `errada${i}x` });
      expect(ultimo.statusCode).toBe(401);
      expect((await pub('POST', '/api/publico/pizza/conta/entrar', { email: conta.email, senha: 'Senha1234' })).statusCode).toBe(423);
    });

    it('pedido feito logado vai para o histórico, guarda o endereço e pode ser repetido', async () => {
      const c = await montarCardapio();
      const ck = cookieDe(await pub('POST', '/api/publico/pizza/conta/criar', conta));
      const r = await pub('POST', '/api/publico/pizza/pedido', pedidoBase(c, { nome: 'Joana', endereco: 'Rua das Flores, 5' }), ck);
      expect(r.statusCode).toBe(200);
      const m = (await pub('GET', '/api/publico/pizza/conta', undefined, ck)).json();
      expect(m.pedidos).toHaveLength(1);
      expect(m.pedidos[0]).toMatchObject({ codigo: r.json().codigo, repetivel: true });
      expect(m.cliente).toMatchObject({ endereco: 'Rua das Flores, 5', bairroId: c.bairro });
      // pedido sem login não aparece no histórico de ninguém
      await pub('POST', '/api/publico/pizza/pedido', pedidoBase(c));
      expect((await pub('GET', '/api/publico/pizza/conta', undefined, ck)).json().pedidos).toHaveLength(1);
      const d = await pub('POST', '/api/publico/pizza/conta/dados', { nome: 'Joana L.', telefone: '71988887777', endereco: 'Av. B, 9', bairroId: c.bairro }, ck);
      expect(d.json().cliente).toMatchObject({ nome: 'Joana L.', endereco: 'Av. B, 9' });
      expect((await pub('POST', '/api/publico/pizza/conta/dados', { nome: 'X', telefone: '71988887777' })).statusCode).toBe(401);
    });

    it('esqueci a senha: link por e-mail de uso único, derruba as sessões e libera a nova senha', async () => {
      const emails = [];
      const appE = criarApp({ pool, config: configTeste({ resendKey: 'RK', emailRemetente: 'NSP <p@x.com.br>', urlPublica: 'https://loja.exemplo', emailFetch: async (u, o) => { emails.push({ u, corpo: JSON.parse(o.body), auth: o.headers.Authorization }); return { ok: true }; } }) });
      let n = 0;   // cada chamada vem de um IP diferente para não esbarrar no limite por IP
      const post = (url, payload, ck) => appE.inject({ method: 'POST', url, payload, headers: ck ? { cookie: ck } : {}, remoteAddress: `10.0.0.${++n}` });
      const ck = cookieDe(await post('/api/publico/pizza/conta/criar', conta));
      expect((await appE.inject({ method: 'GET', url: '/api/publico/pizza/cardapio' })).json().recuperarSenha).toBe(true);

      // e-mail desconhecido: mesma resposta, nenhum e-mail
      expect((await post('/api/publico/pizza/conta/esqueci', { email: 'ninguem@exemplo.com' })).json()).toEqual({ ok: true });
      expect(emails).toHaveLength(0);

      expect((await post('/api/publico/pizza/conta/esqueci', { email: 'JOANA@exemplo.com' })).json()).toEqual({ ok: true });
      expect(emails).toHaveLength(1);
      expect(emails[0]).toMatchObject({ u: 'https://api.resend.com/emails', auth: 'Bearer RK' });
      expect(emails[0].corpo).toMatchObject({ from: 'NSP <p@x.com.br>', to: ['joana@exemplo.com'] });
      const token = emails[0].corpo.text.match(/redefinir=([\w-]+)/)[1];
      // segundo pedido logo em seguida não manda outro e-mail
      await post('/api/publico/pizza/conta/esqueci', { email: 'joana@exemplo.com' });
      expect(emails).toHaveLength(1);

      expect((await post('/api/publico/pizza/conta/redefinir', { token, senha: 'curta' })).statusCode).toBe(422);
      expect((await post('/api/publico/pizza/conta/redefinir', { token: 'x'.repeat(43), senha: 'NovaSenha99' })).statusCode).toBe(400);
      expect((await post('/api/publico/pizza/conta/redefinir', { token, senha: 'NovaSenha99' })).statusCode).toBe(200);
      expect((await post('/api/publico/pizza/conta/redefinir', { token, senha: 'OutraSenha88' })).statusCode).toBe(400);

      expect((await appE.inject({ method: 'GET', url: '/api/publico/pizza/conta', headers: { cookie: ck }, remoteAddress: '10.0.1.1' })).json().cliente).toBeNull();
      expect((await post('/api/publico/pizza/conta/entrar', { email: conta.email, senha: 'Senha1234' })).statusCode).toBe(401);
      expect((await post('/api/publico/pizza/conta/entrar', { email: conta.email, senha: 'NovaSenha99' })).statusCode).toBe(200);
      await appE.close();
    });

    it('sem e-mail configurado a recuperação fica desligada', async () => {
      expect((await app.inject({ method: 'GET', url: '/api/publico/pizza/cardapio' })).json().recuperarSenha).toBe(false);
      await pub('POST', '/api/publico/pizza/conta/criar', conta);
      expect((await pub('POST', '/api/publico/pizza/conta/esqueci', { email: conta.email })).json()).toEqual({ ok: true });
    });
  });
});
