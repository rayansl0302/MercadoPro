-- modo do Mercado Pago escolhido no painel (teste | producao); nulo = segue o padrão do ambiente
ALTER TABLE painel.pz_config ADD COLUMN IF NOT EXISTS mp_modo text CHECK (mp_modo IN ('teste', 'producao'));
