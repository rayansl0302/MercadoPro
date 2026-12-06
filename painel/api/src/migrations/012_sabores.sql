-- Pizza com vários sabores: cada tamanho aceita até N sabores; o preço da pizza vem do maior sabor ou da média.
ALTER TABLE painel.pz_tamanhos ADD COLUMN IF NOT EXISTS max_sabores int NOT NULL DEFAULT 1 CHECK (max_sabores BETWEEN 1 AND 8);
ALTER TABLE painel.pz_config ADD COLUMN IF NOT EXISTS preco_sabores text NOT NULL DEFAULT 'MAIOR' CHECK (preco_sabores IN ('MAIOR', 'MEDIA'));
