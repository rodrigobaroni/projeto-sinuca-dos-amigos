---
tags: [adr, temporadas]
status: aprovado
---
# ADR-001 Modelo de Temporadas 2027

Aprovado pelo Rodrigo em 01/01/2027. Detalhe em [[Temporadas]].

## Decisão
Cada ano civil é uma temporada. A temporada de uma partida é o ano de `played_at` em `America/Sao_Paulo`. A virada é à **meia-noite de 01/01** no horário de Brasília: 31/12 23:59 BRT ainda é o ano anterior; 01/01 00:00 BRT já é o ano novo.

Não há tabela de temporadas e produção não recebe migração. 2028, 2029 e os anos seguintes começam sozinhos, sem script. O app nunca escreve temporada. `matches` não ganha `season_id`.

O [[Dia de Jogatina]] continua cortando ao meio-dia. Essa regra não vale para a temporada.

## Consequências
- A lista do seletor sai dos anos que têm partida, mais o ano atual mesmo vazio.
- O ranking de cada ano é recalculado no cliente com `computeStats` / `rankedByWilson`. Ver [[ADR-005 Ranking pelo limite inferior de Wilson]].
- Sem snapshot materializado de ranking.
- Os SQL da tentativa com `public.seasons` ficam em `docs/migrations/descartadas/` e não se aplicam.
- Se o HML ainda tiver essa tabela, a limpeza opcional é `docs/migrations/descartadas/20270101_drop_seasons_hml_cleanup.sql`. Agentes não executam SQL.

Relacionado: [[ADR-004 Política de Backup e Produção]] · [[Modelo de Dados]]
