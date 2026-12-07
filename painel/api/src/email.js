import { ErroHttp } from './ciclo.js';

// Envio de e-mail pela API do Resend. A chave vem do ambiente (RESEND_API_KEY) e o remetente de EMAIL_REMETENTE
// (ex.: "NSP <pedidos@seudominio.com.br>", de um domínio verificado no Resend). config.emailFetch troca o fetch nos testes.
export const emailDisponivel = (config) => Boolean(config.resendKey && config.emailRemetente && config.urlPublica);

export async function enviarEmail(config, { para, assunto, texto, html }) {
  const f = config.emailFetch ?? fetch;
  const resp = await f('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.resendKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: config.emailRemetente, to: [para], subject: assunto, text: texto, html }),
  });
  if (!resp.ok) throw new ErroHttp(502, 'Não foi possível enviar o e-mail agora.');
}
