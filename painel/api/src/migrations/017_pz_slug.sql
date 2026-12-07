-- endereço público da pizzaria de cada loja: /pizza/<slug> (várias lojas podem usar a mesma plataforma)
ALTER TABLE painel.pz_config ADD COLUMN IF NOT EXISTS slug text;
CREATE UNIQUE INDEX IF NOT EXISTS pz_config_slug ON painel.pz_config (lower(slug)) WHERE slug IS NOT NULL;
