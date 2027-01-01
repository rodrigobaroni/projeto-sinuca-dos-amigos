---
tags: [adr, temporadas]
status: aprovado
---
# ADR-001 Modelo de Temporadas 2027

Aprovado pelo Rodrigo em 01/01/2027. Detalhe em [[Temporadas]].

## Decisão
Opção C: tabela aditiva `public.seasons` com fronteiras em 12h00 BRT, sem alterar `matches`.

O app só lê `seasons`. Leitura pública. Não há policy de insert, update nem delete para `anon` ou `authenticated`. Temporada nova entra só por migração SQL. Produção não tem AUTH-01 (`profiles` / `has_role`), e o AUTH-01 não vai para produção agora.

## Consequências
- Rollback: `DROP TABLE public.seasons` + revert do front.
- Sem snapshot materializado de ranking.
- Sem CRUD de temporadas no app: o seed SQL cobre 2026 e 2027. A de 2028 entra por SQL, descrito em [[Temporadas]].
- Quem já aplicou a policy de escrita usa `docs/migrations/20270101_seasons_readonly.sql`.

Relacionado: [[ADR-004 Política de Backup e Produção]] · [[Modelo de Dados]]
