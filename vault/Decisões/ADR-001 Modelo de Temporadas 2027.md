---
tags: [adr, temporadas]
status: aprovado
---
# ADR-001 Modelo de Temporadas 2027

Aprovado pelo Rodrigo em 01/01/2027. Detalhe em [[Temporadas]].

## Decisão
Opção C: tabela aditiva `public.seasons` com fronteiras em 12h00 BRT, sem alterar `matches`.

## Consequências
- Rollback: `DROP TABLE public.seasons` + revert do front.
- Sem snapshot materializado de ranking.
- Sem CRUD de temporadas no v1: o seed SQL cobre 2026 e 2027.

Relacionado: [[ADR-004 Política de Backup e Produção]] · [[Modelo de Dados]]
