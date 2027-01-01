---
tags: [domínio, temporadas]
---
# Temporadas

A partir de 2027 o ranking zera a cada temporada e o histórico anterior continua consultável. Decisão: [[ADR-001 Modelo de Temporadas 2027]].

## Modelo
Cada ano civil é uma temporada. **`matches` não ganha `season_id`.** A partida entra na temporada pelo ano de `played_at` em `America/Sao_Paulo`.

Virada à **meia-noite de 01/01** no horário de Brasília (`03:00Z` enquanto o Brasil estiver em UTC−3):
- 31/12/2026 23:59 BRT pertence a 2026
- 01/01/2027 00:00 BRT pertence a 2027
- 01/01/2027 01:30 BRT também pertence a 2027

O [[Dia de Jogatina]] continua das 12h00 às 12h00. A temporada não usa essa regra.

Não há tabela `public.seasons`. A lista do seletor é gerada a partir dos anos que têm partida, mais o ano atual mesmo sem partidas. Em 01/01/2028 à meia-noite BRT, 2028 aparece sozinho.

## No cliente
`src/domain/season.js` deriva o ano, filtra partidas e recalcula o ranking com `computeStats` / `rankedByWilson`. O seletor global oferece a temporada atual, as encerradas e **Geral**. `src/services/supabaseRepository.js` carrega só `players`, `matches` e `match_clips`.

## Ranking de 2026
As 1.955 partidas de HML caem em 2026. A última foi em 01/12/2026 23:22 BRT. O ranking da temporada 2026 coincide com o ranking geral antigo: Felipe Kchevi 564V/378D, Rodrigo Baroni 561V/288D, Anderson Kchevi 189V/238D. Coberto por `src/domain/season.test.js`.

## Banco
Produção não recebe migração. Os SQL da tentativa anterior estão em `docs/migrations/descartadas/` e não se aplicam. Se o HML ainda tiver `public.seasons`, a limpeza opcional é `docs/migrations/descartadas/20270101_drop_seasons_hml_cleanup.sql`. Agentes não executam SQL.

Relacionado: [[Estatísticas e Ranking]] · [[Layout 2027]] · [[Modelo de Dados]]
