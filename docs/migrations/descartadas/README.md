# Migrações de `seasons` descartadas

A temporada passou a ser o ano civil de `played_at` em `America/Sao_Paulo`.
Não há tabela `public.seasons` no modelo atual, e produção não recebe migração.

Estes arquivos ficam só como histórico. Não aplicar.

| Arquivo | O que era |
| --- | --- |
| `20270101_add_seasons.sql` | Criava `public.seasons` em HML |
| `20270101_add_seasons.PRODUCAO.sql` | Mesmo SQL, marcado para produção e nunca aplicado |
| `20270101_seasons_readonly.sql` | Deixava a tabela somente leitura |
| `20270101_drop_seasons_rollback.sql` | `DROP TABLE public.seasons` |

Se o HML ainda tiver a tabela da tentativa anterior, o script opcional de limpeza é `20270101_drop_seasons_hml_cleanup.sql`. Agentes não executam esse SQL.
