---
tags: [domínio, temporadas]
---
# Temporadas

A partir de 2027 o ranking zera a cada temporada e o histórico anterior continua consultável. Decisão: [[ADR-001 Modelo de Temporadas 2027]].

## Modelo
Tabela aditiva `public.seasons` (`slug`, `label`, `starts_at`, `ends_at`, `is_current`). **`matches` não ganha `season_id`.** A partida entra na temporada pelo `played_at`.

Virada às **12h00 BRT** (`15:00Z`), a mesma regra do [[Dia de Jogatina]]:
- 2026: `2026-01-01T15:00:00Z` → `2027-01-01T15:00:00Z` (fim exclusivo)
- 2027: `2027-01-01T15:00:00Z` → aberta (`ends_at` nulo), `is_current = true`

Uma partida às 01h30 BRT de 01/01/2027 ainda pertence a 2026.

## No cliente
`src/domain/season.js` filtra partidas e recalcula o ranking com `computeStats` / `rankedFrom`. O seletor global oferece a temporada atual, as encerradas e **Geral**.

Se a tabela ainda não existir no banco, o front cai no seed local `DEFAULT_SEASONS` — o placar não quebra.

## Ranking de 2026
Enquanto todas as partidas históricas estiverem dentro de 2026, o ranking da temporada 2026 coincide com o ranking geral antigo. Coberto por `src/domain/season.test.js`.

## Migração
- HML: `docs/migrations/20270101_add_seasons.sql`
- Produção (pendente de aprovação): `docs/migrations/PRODUCAO-20270101-seasons.md`
- Correção de RLS (bancos que já aplicaram a policy antiga): `docs/migrations/20270101_fix_seasons_rls.sql`
- Rollback: `DROP TABLE public.seasons` + revert do front

Relacionado: [[Estatísticas e Ranking]] · [[Layout 2027]] · [[Modelo de Dados]]
