-- Pizzaria online: cardápio, tamanhos, bairros de entrega, configuração e pedidos feitos pela página pública (/pizza).
CREATE TABLE IF NOT EXISTS painel.pz_config (
  loja_id bigint PRIMARY KEY REFERENCES painel.lojas(id) ON DELETE CASCADE,
  aberta boolean NOT NULL DEFAULT false,
  nome text NOT NULL DEFAULT 'Pizzaria',
  aviso text NOT NULL DEFAULT '',
  retirada boolean NOT NULL DEFAULT true,
  entrega boolean NOT NULL DEFAULT true,
  pag_pix boolean NOT NULL DEFAULT true,
  pag_dinheiro boolean NOT NULL DEFAULT true,
  pag_cartao boolean NOT NULL DEFAULT true,
  pedido_minimo numeric(12,2) NOT NULL DEFAULT 0 CHECK (pedido_minimo >= 0),
  tempo_estimado text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS painel.pz_tamanhos (
  id bigserial PRIMARY KEY,
  loja_id bigint NOT NULL REFERENCES painel.lojas(id) ON DELETE CASCADE,
  nome text NOT NULL,
  ordem int NOT NULL DEFAULT 0,
  ativo boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS painel.pz_itens (
  id bigserial PRIMARY KEY,
  loja_id bigint NOT NULL REFERENCES painel.lojas(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('pizza', 'bebida', 'outro')),
  nome text NOT NULL,
  descricao text NOT NULL DEFAULT '',
  ordem int NOT NULL DEFAULT 0,
  ativo boolean NOT NULL DEFAULT true
);

-- pizza: um preço por tamanho; bebida/outro: um preço só (tamanho_id nulo)
CREATE TABLE IF NOT EXISTS painel.pz_precos (
  id bigserial PRIMARY KEY,
  item_id bigint NOT NULL REFERENCES painel.pz_itens(id) ON DELETE CASCADE,
  tamanho_id bigint REFERENCES painel.pz_tamanhos(id) ON DELETE CASCADE,
  preco numeric(12,2) NOT NULL CHECK (preco > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS pz_precos_unico ON painel.pz_precos (item_id, coalesce(tamanho_id, 0));

CREATE TABLE IF NOT EXISTS painel.pz_bairros (
  id bigserial PRIMARY KEY,
  loja_id bigint NOT NULL REFERENCES painel.lojas(id) ON DELETE CASCADE,
  nome text NOT NULL,
  taxa numeric(12,2) NOT NULL DEFAULT 0 CHECK (taxa >= 0),
  ativo boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS painel.pz_pedidos (
  id bigserial PRIMARY KEY,
  loja_id bigint NOT NULL REFERENCES painel.lojas(id) ON DELETE CASCADE,
  codigo text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'NOVO' CHECK (status IN ('NOVO', 'EM_PREPARO', 'SAIU', 'ENTREGUE', 'CANCELADO')),
  nome text NOT NULL,
  telefone text NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('ENTREGA', 'RETIRADA')),
  endereco text NOT NULL DEFAULT '',
  bairro text NOT NULL DEFAULT '',
  itens jsonb NOT NULL,
  subtotal numeric(12,2) NOT NULL,
  taxa_entrega numeric(12,2) NOT NULL DEFAULT 0,
  total numeric(12,2) NOT NULL,
  pagamento text NOT NULL CHECK (pagamento IN ('PIX', 'DINHEIRO', 'CARTAO')),
  troco_para numeric(12,2),
  observacao text NOT NULL DEFAULT '',
  pago boolean NOT NULL DEFAULT false,
  mp_payment_id text,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pz_pedidos_loja ON painel.pz_pedidos (loja_id, criado_em DESC);
