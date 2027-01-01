---
tags: [agentes]
---
# Time de Agentes

Seis papéis, consolidados a partir dos 9 do Maestri. Decisão: [[ADR-003 Estrutura de Agentes com Superpowers]].

| Papel | Função |
| --- | --- |
| [[Orquestrador]] | Único interlocutor do Rodrigo; coordena fases |
| [[Produto e UX]] | Escopo, layout, `DESIGN-SYSTEM.md` |
| [[Arquiteto e Dados]] | Planos, ADRs, schema, migrações reversíveis |
| [[Engenharia]] | Implementação com TDD em branch isolada |
| [[Revisor e QA]] | Revisão de diff, vitest, validação em HML |
| [[Documentador]] | Vault, Kanban, `scripts/validar-vault.mjs` |

Limites de todos: nunca push na `main`, nunca SQL em produção, nunca deploy de produção sem OK do Rodrigo.

Relacionado: [[Kanban]] · [[Home]]
