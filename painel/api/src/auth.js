import { conferirSenha, conferirTotp, gerarToken, hashSenha, hashToken } from './seguranca.js';
import { ErroHttp } from './ciclo.js';

// senha de mentira para gastar o mesmo tempo quando o e-mail não existe (não revela quem tem conta)
let senhaFalsa;
async function hashFalso() {
  senhaFalsa ??= await hashSenha('senha-falsa-para-igualar-o-tempo');
  return senhaFalsa;
}

// "manter conectado": 30 dias; sem marcar, a sessão curta (12 h)
export function horasDaSessao(config, lembrar) {
  return lembrar ? config.sessaoLongaDias * 24 : config.sessaoHoras;
}

export async function entrar(pool, config, { email, senha, codigo, lembrar, ip }) {
  const mensagemGenerica = 'E-mail, senha ou código incorretos.';
  const r = await pool.query('SELECT * FROM painel.usuarios WHERE lower(email) = lower($1)', [String(email ?? '').trim()]);
  const usuario = r.rows[0];

  if (usuario?.bloqueado_ate && usuario.bloqueado_ate > new Date()) {
    throw new ErroHttp(423, 'Muitas tentativas. Aguarde alguns minutos e tente de novo.');
  }
  const codigoDigitado = String(codigo ?? '').trim();
  const temTotp = Boolean(usuario?.totp_ativo && usuario?.totp_segredo);
  let ok;
  if (codigoDigitado && temTotp) {
    // com o código do aplicativo autenticador não precisa de senha: só e-mail + código válido (a tentativa errada conta no bloqueio)
    await conferirSenha('', await hashFalso());
    ok = Boolean(usuario) && usuario.ativo && conferirTotp(usuario.totp_segredo, codigoDigitado);
  } else {
    const senhaOk = await conferirSenha(String(senha ?? ''), usuario?.senha_hash ?? (await hashFalso()));
    ok = Boolean(usuario) && usuario.ativo && senhaOk;
    if (ok && config.exigir2fa) {
      if (!temTotp) {
        throw new ErroHttp(403, 'A verificação em duas etapas ainda não foi configurada para este usuário. Peça ao administrador.');
      }
      ok = conferirTotp(usuario.totp_segredo, codigo);
    }
  }

  if (!ok) {
    if (usuario) {
      const falhas = usuario.falhas_login + 1;
      const bloquear = falhas >= config.loginMaxTentativas;
      await pool.query(
        'UPDATE painel.usuarios SET falhas_login = $2, bloqueado_ate = CASE WHEN $3 THEN now() + make_interval(mins => $4) ELSE bloqueado_ate END WHERE id = $1',
        [usuario.id, bloquear ? 0 : falhas, bloquear, config.loginBloqueioMinutos],
      );
      await pool.query('INSERT INTO painel.auditoria (usuario_id, usuario, acao, detalhe, ip) VALUES ($1, $2, $3, $4, $5)', [
        usuario.id, usuario.nome, 'LOGIN_FALHOU', bloquear ? 'Conta bloqueada por tentativas' : 'Senha ou código incorretos', ip ?? null,
      ]);
    }
    throw new ErroHttp(401, mensagemGenerica);
  }

  await pool.query('UPDATE painel.usuarios SET falhas_login = 0, bloqueado_ate = NULL WHERE id = $1', [usuario.id]);
  const token = gerarToken(32);
  await pool.query(
    'INSERT INTO painel.sessoes (id_hash, usuario_id, expira_em, ip) VALUES ($1, $2, now() + make_interval(hours => $3), $4)',
    [hashToken(token), usuario.id, horasDaSessao(config, lembrar), ip ?? null],
  );
  await pool.query('INSERT INTO painel.auditoria (usuario_id, usuario, acao, ip) VALUES ($1, $2, $3, $4)', [usuario.id, usuario.nome, 'LOGIN', ip ?? null]);
  return { token, lembrar: Boolean(lembrar), horas: horasDaSessao(config, lembrar), usuario: { id: usuario.id, nome: usuario.nome, email: usuario.email, perfil: usuario.perfil, trocarSenha: usuario.trocar_senha } };
}

export async function usuarioDaSessao(pool, token) {
  if (!token) return null;
  const r = await pool.query(
    `SELECT u.id, u.nome, u.email, u.perfil, u.trocar_senha AS "trocarSenha" FROM painel.sessoes s JOIN painel.usuarios u ON u.id = s.usuario_id
     WHERE s.id_hash = $1 AND s.expira_em > now() AND u.ativo`,
    [hashToken(token)],
  );
  return r.rows[0] ?? null;
}

export async function sair(pool, token) {
  if (token) await pool.query('DELETE FROM painel.sessoes WHERE id_hash = $1', [hashToken(token)]);
}

export async function lojaDoToken(pool, token) {
  if (!token) return null;
  const r = await pool.query('SELECT id, nome, fuso FROM painel.lojas WHERE token_hash = $1 AND ativa', [hashToken(token)]);
  return r.rows[0] ?? null;
}

export async function limparSessoesVencidas(pool) {
  await pool.query('DELETE FROM painel.sessoes WHERE expira_em < now()');
}
