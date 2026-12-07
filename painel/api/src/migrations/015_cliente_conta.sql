-- Conta do cliente da página de pedidos (/pizza): e-mail + senha, dados salvos e histórico de pedidos.
CREATE TABLE IF NOT EXISTS painel.pz_clientes (
  id bigserial PRIMARY KEY,
  loja_id bigint NOT NULL REFERENCES painel.lojas(id) ON DELETE CASCADE,
  nome text NOT NULL,
  email text NOT NULL,
  telefone text NOT NULL DEFAULT '',
  senha_hash text NOT NULL,
  endereco text NOT NULL DEFAULT '',
  bairro_id bigint REFERENCES painel.pz_bairros(id) ON DELETE SET NULL,
  falhas_login int NOT NULL DEFAULT 0,
  bloqueado_ate timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS pz_clientes_email_unico ON painel.pz_clientes (loja_id, lower(email));

CREATE TABLE IF NOT EXISTS painel.pz_cliente_sessoes (
  id_hash text PRIMARY KEY,
  cliente_id bigint NOT NULL REFERENCES painel.pz_clientes(id) ON DELETE CASCADE,
  expira_em timestamptz NOT NULL
);

ALTER TABLE painel.pz_pedidos ADD COLUMN IF NOT EXISTS cliente_id bigint REFERENCES painel.pz_clientes(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS pz_pedidos_cliente ON painel.pz_pedidos (cliente_id, criado_em DESC);
