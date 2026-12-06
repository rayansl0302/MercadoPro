-- Checkout do Mercado Pago (cartão, Pix e saldo numa página do Mercado Pago): forma de pagamento "MP".
ALTER TABLE painel.pz_pedidos DROP CONSTRAINT IF EXISTS pz_pedidos_pagamento_check;
ALTER TABLE painel.pz_pedidos ADD CONSTRAINT pz_pedidos_pagamento_check CHECK (pagamento IN ('PIX', 'DINHEIRO', 'CARTAO', 'MP'));
ALTER TABLE painel.pz_pedidos ADD COLUMN IF NOT EXISTS mp_status text;
ALTER TABLE painel.pz_pedidos ADD COLUMN IF NOT EXISTS mp_checkout_url text;
ALTER TABLE painel.pz_config ADD COLUMN IF NOT EXISTS pag_mp boolean NOT NULL DEFAULT true;
