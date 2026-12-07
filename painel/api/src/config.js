// Configuração lida do ambiente. Nada de segredo no código: tudo vem de variáveis de ambiente.
function inteiro(valor, padrao) {
  const n = Number.parseInt(valor ?? '', 10);
  return Number.isFinite(n) ? n : padrao;
}

// Token do Mercado Pago: MP_MODO=teste|producao escolhe; sem MP_MODO, NODE_ENV=production usa o de produção e o resto (localhost) o de teste.
// MP_ACCESS_TOKEN (antigo) continua valendo quando não há token específico.
export function escolherTokenMp(env) {
  const modo = (env.MP_MODO || (env.NODE_ENV === 'production' ? 'producao' : 'teste')).toLowerCase();
  const doModo = modo.startsWith('prod') ? env.MP_ACCESS_TOKEN_PROD : env.MP_ACCESS_TOKEN_TESTE;
  return { modo: modo.startsWith('prod') ? 'producao' : 'teste', token: doModo || env.MP_ACCESS_TOKEN || '' };
}

export function carregarConfig(env = process.env) {
  const mp = escolherTokenMp(env);
  return {
    porta: inteiro(env.PORT, 3000),
    // conexão do banco PostgreSQL (na Railway: a URL interna, sem porta pública)
    databaseUrl: env.DATABASE_URL || 'postgres://painel:painel@localhost:5432/painel',
    // cookie "Secure" só funciona em HTTPS; em desenvolvimento local (http) fica desligado
    cookieSeguro: (env.COOKIE_SEGURO ?? 'true') === 'true',
    // verificação em duas etapas obrigatória para entrar no painel
    exigir2fa: (env.EXIGIR_2FA ?? 'true') === 'true',
    sessaoHoras: inteiro(env.SESSAO_HORAS, 12),
    // "manter conectado" no login
    sessaoLongaDias: inteiro(env.SESSAO_LONGA_DIAS, 30),
    pedidoValidadeHoras: inteiro(env.PEDIDO_VALIDADE_HORAS, 24),
    cicloValidadeMinutos: inteiro(env.CICLO_VALIDADE_MINUTOS, 30),
    // loja considerada offline se não deu sinal há mais que isso
    lojaOfflineMinutos: inteiro(env.LOJA_OFFLINE_MINUTOS, 3),
    loginMaxTentativas: inteiro(env.LOGIN_MAX_TENTATIVAS, 5),
    loginBloqueioMinutos: inteiro(env.LOGIN_BLOQUEIO_MINUTOS, 15),
    // códigos de barras de lanche (produção): fora do estoque e analisados à parte
    lancheMin: inteiro(env.LANCHE_MIN, 200),
    lancheMax: inteiro(env.LANCHE_MAX, 500),
    // chave do servidor MCP de produtos para a IA de design (vazia = desligado)
    mcpDesignChave: env.MCP_DESIGN_CHAVE || '',
    // Pix da pizzaria pelo Mercado Pago (vazio = Pix online desligado); urlPublica recebe o aviso de pagamento
    mpAccessToken: mp.token,
    mpModo: mp.modo,
    mpTokenTeste: env.MP_ACCESS_TOKEN_TESTE || env.MP_ACCESS_TOKEN || '',
    mpTokenProd: env.MP_ACCESS_TOKEN_PROD || '',
    mpEmailPadrao: env.MP_EMAIL_PADRAO || 'pedido@atlantica-e.com.br',
    urlPublica: env.URL_PUBLICA || '',
    // e-mail (recuperação de senha do cliente) pelo Resend
    resendKey: env.RESEND_API_KEY || '',
    emailRemetente: env.EMAIL_REMETENTE || '',
    pastaWeb: env.PASTA_WEB || '',
    ambiente: env.NODE_ENV || 'development',
  };
}
