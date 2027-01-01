---
tags: [agentes]
---
# Time de Agentes

Os 6 agentes da Sinuca dos Amigos **rodam no Orca**. Decisão do Rodrigo em 01/01/2027 (ajuste de escopo às 18h10). Detalhe da consolidação: [[ADR-003 Estrutura de Agentes com Superpowers]].

Os agentes do Maestri **continuam existindo** até o Rodrigo decidir o contrário. Esta nota não substitui, não desliga e não reescreve o time Maestri.

| Papel | Função |
| --- | --- |
| [[Orquestrador]] | Único interlocutor do Rodrigo; coordena fases |
| [[Produto e UX]] | Escopo, layout, `DESIGN-SYSTEM.md` |
| [[Arquiteto e Dados]] | Planos, ADRs, schema, migrações reversíveis |
| [[Engenharia]] | Implementação com TDD em branch isolada |
| [[Revisor e QA]] | Revisão de diff, vitest, validação em HML |
| [[Documentador]] | Vault, Kanban, `scripts/validar-vault.mjs` |

## Onde cada um roda
- **Orca:** estes 6 papéis, quando o Rodrigo montar o time lá.
- **Maestri:** o desenho de 9 janelas de 2026-08-26 permanece como está, até nova decisão.

Limites de todos: nunca push na `main`, nunca SQL em produção, nunca deploy de produção sem OK do Rodrigo.

Relacionado: [[Kanban]] · [[Home]]
