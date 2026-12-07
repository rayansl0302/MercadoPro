-- Redefinição de senha do cliente: link de uso único enviado por e-mail (só o hash do token fica guardado).
CREATE TABLE IF NOT EXISTS painel.pz_cliente_reset (
  id_hash text PRIMARY KEY,
  cliente_id bigint NOT NULL REFERENCES painel.pz_clientes(id) ON DELETE CASCADE,
  criado_em timestamptz NOT NULL DEFAULT now(),
  expira_em timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS pz_cliente_reset_cliente ON painel.pz_cliente_reset (cliente_id, criado_em DESC);
