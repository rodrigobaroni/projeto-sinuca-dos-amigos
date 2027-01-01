# Design — Time de agentes em 6 papéis (2027-01-01)

> Aprovado pelo Rodrigo em 2027-01-01. Evolui o desenho de 9 janelas em
> [`2026-08-26-time-maestri-sinuca-design.md`](2026-08-26-time-maestri-sinuca-design.md).
> Notas no vault: `vault/Agentes/`.

## Por que consolidar
Nove papéis geram overhead para um app React + Supabase de um grupo de amigos.
Os 6 papéis mantêm separação entre quem especifica, quem planeja, quem implementa
e quem revisa.

## Os 6 papéis

| Papel | Origem nos 9 | Entrega |
| --- | --- | --- |
| Orquestrador | Orquestrador | Brief, fases, pedido de aprovação |
| Produto & UX | PM/PO + UI/UX | Mini-PRD, mockup, `DESIGN-SYSTEM.md` |
| Arquiteto & Dados | Arquiteto + Dev Back (plano/SQL) | ADR, migration, rollback |
| Engenharia | Dev Front + Dev Back (código) | Diff + testes |
| Revisor & QA | Revisor + QA | APROVADO/BLOQUEADO, vitest, HML |
| Documentador | Documentador | Vault, Kanban |

## Travas
- Sem push na `main`.
- Sem SQL em produção.
- Sem deploy de produção no Netlify.
- Homologação é o único ambiente de teste com escrita.
- Layout só muda com mockup aprovado pelo Rodrigo.

## Fluxo
Brainstorm → Produto & UX → Arquiteto & Dados → Revisor audita o plano →
Engenharia (TDD) → Revisor & QA → Documentador.
