import { ErroHttp } from './ciclo.js';

// Pix pelo Mercado Pago (API de pagamentos). O token vem do ambiente (MP_ACCESS_TOKEN) e nunca é gravado no banco.
// config.mpFetch permite trocar o fetch nos testes.

const BASE = 'https://api.mercadopago.com';

const chamar = async (config, caminho, opcoes = {}) => {
  const f = config.mpFetch ?? fetch;
  const resp = await f(`${BASE}${caminho}`, {
    ...opcoes,
    headers: { Authorization: `Bearer ${config.mpAccessToken}`, 'Content-Type': 'application/json', ...(opcoes.headers ?? {}) },
  });
  let dados = null;
  try { dados = await resp.json(); } catch { /* sem corpo */ }
  if (!resp.ok) throw new ErroHttp(502, 'O Mercado Pago recusou a cobrança.', { status: resp.status });
  return dados;
};

export const pixDisponivel = (config) => Boolean(config.mpAccessToken);

// Cria a cobrança Pix; devolve o código "copia e cola" e o QR (imagem base64)
export async function criarPix(config, { codigo, valor, descricao }) {
  const expira = new Date(Date.now() + 30 * 60 * 1000).toISOString().replace('Z', '+00:00');
  const d = await chamar(config, '/v1/payments', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': `pizza-${codigo}` },
    body: JSON.stringify({
      transaction_amount: Number(valor),
      description: descricao,
      payment_method_id: 'pix',
      payer: { email: config.mpEmailPadrao },
      external_reference: codigo,
      date_of_expiration: expira,
      ...(config.urlPublica ? { notification_url: `${config.urlPublica.replace(/[/]+$/, '')}/api/publico/pizza/mp-webhook` } : {}),
    }),
  });
  const t = d?.point_of_interaction?.transaction_data;
  if (!d?.id || !t?.qr_code) throw new ErroHttp(502, 'O Mercado Pago não devolveu o código Pix.');
  return { id: String(d.id), copiaECola: t.qr_code, qrBase64: t.qr_code_base64 ?? null };
}

// O webhook só avisa "mudou o pagamento X": a verdade vem sempre da consulta direta ao Mercado Pago
export async function consultarPagamento(config, id) {
  const d = await chamar(config, `/v1/payments/${encodeURIComponent(id)}`);
  return { id: String(d.id), status: d.status, valor: Number(d.transaction_amount), referencia: d.external_reference ?? null };
}

// ---- Checkout Pro: o cliente paga numa página do Mercado Pago e volta para a loja
const publico = (u) => Boolean(u) && !/^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(u);

export async function criarPreferencia(config, { codigo, itens, nomeLoja, caminho = '/pizza' }) {
  const base = (config.urlPublica ?? '').replace(/[/]+$/, '');
  const volta = (r) => `${base}${caminho}?pedido=${codigo}&mp=${r}`;
  const d = await chamar(config, '/checkout/preferences', {
    method: 'POST',
    body: JSON.stringify({
      items: itens.map((i) => ({ title: String(i.titulo).slice(0, 120), quantity: i.qtd, unit_price: Number(i.preco), currency_id: 'BRL' })),
      external_reference: codigo,
      statement_descriptor: String(nomeLoja ?? 'NSP').slice(0, 22),
      // o retorno automático só é aceito com endereço público (em teste local o cliente volta pelo botão do Mercado Pago)
      ...(base ? { back_urls: { success: volta('ok'), pending: volta('pendente'), failure: volta('erro') } } : {}),
      ...(publico(base) ? { auto_return: 'approved' } : {}),
      ...(publico(base) ? { notification_url: `${base}/api/publico/pizza/mp-webhook` } : {}),
      expires: true,
      expiration_date_to: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString().replace('Z', '+00:00'),
    }),
  });
  if (!d?.init_point) throw new ErroHttp(502, 'O Mercado Pago não devolveu o link de pagamento.');
  return { url: d.init_point };
}

// pagamentos do pedido (o Mercado Pago guarda cada tentativa): serve de conferência quando o aviso (webhook) não chegou
export async function pagamentosDoPedido(config, codigo) {
  const d = await chamar(config, `/v1/payments/search?external_reference=${encodeURIComponent(codigo)}&sort=date_created&criteria=desc&limit=10`);
  return (d?.results ?? []).map((x) => ({ id: String(x.id), status: x.status, valor: Number(x.transaction_amount) }));
}
