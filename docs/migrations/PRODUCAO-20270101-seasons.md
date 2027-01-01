# Temporadas 2027 — produção sem migração

**Status: DESCARTADA.** Produção não recebe SQL de temporadas.

A temporada é o ano civil da data da partida em `America/Sao_Paulo`. A virada é à meia-noite de 01/01 (`03:00Z` enquanto o Brasil estiver em UTC−3). O app deriva o ano de `played_at` no cliente e nunca escreve temporada.

Não há tabela `public.seasons` neste modelo. `matches` permanece intacta.

Os SQL da tentativa anterior estão em [`descartadas/`](descartadas/README.md) e **não devem ser aplicados**.

## O que conferir no app

- Seletor abre em **2027 (Atual)** com ranking zerado se ainda não houver partida a partir de 01/01/2027 00:00 BRT.
- Trocar para **2026** mostra o ranking daquele ano.
- **Geral** soma as temporadas.
- Partida às 23:59 BRT de 31/12/2026 conta em 2026.
- Partida às 00:00 BRT de 01/01/2027 conta em 2027.
- 2028 entra sozinho na virada, sem script.

## Homologação

HML pode ainda ter `public.seasons` da tentativa anterior. O front novo ignora essa tabela. A limpeza opcional está em [`descartadas/20270101_drop_seasons_hml_cleanup.sql`](descartadas/20270101_drop_seasons_hml_cleanup.sql) e só o Rodrigo aplica, se quiser. Agentes não executam SQL.

Ver [`docs/HOMOLOGACAO.md`](../HOMOLOGACAO.md).
