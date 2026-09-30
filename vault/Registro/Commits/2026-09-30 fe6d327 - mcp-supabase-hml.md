---
tags: [registro, commit, operação]
sha: fe6d327bef5c59807b9cd9e6d3995b64a482885b
data: 2026-09-30
autor: Rodrigo Baroni
card: AUTH-01
---
# chore: adiciona MCP supabase-hml

```
chore: adiciona MCP supabase-hml

Nova entrada supabase-hml em .mcp.json apontando para o projeto de
homologacao (project_ref sqkfyhjealdvjbzkdbrg). A entrada supabase
continua apontando para producao. Sem segredo: so o project_ref.
```

## Por quê
O QA da Fase 1a do [[AUTH-01 Login por usuário e papéis]] precisa aplicar a migration `20260930_add_user_roles.sql` no [[Banco de Homologação|banco de homologação]] e chamar cada RPC com os 3 papéis. Até aqui os agentes só tinham o MCP do Supabase apontando para **produção**, o que tornava fácil rodar SQL de teste no banco errado. Agora existe uma entrada separada `supabase-hml`, e a de produção continua como estava. O `project_ref` não é segredo (é o identificador público do projeto); a autenticação continua sendo feita pelo MCP.

## O que entrou
| Arquivo | O que é |
| --- | --- |
| `.mcp.json` (+4) | Nova entrada `supabase-hml`, tipo `http`, apontando para o projeto de homologação. |

## O que fecha
Nada por si só. Prepara o QA do Efeito na Fase 1a ([[2026-09-30 9bea6d6 - papeis-e-rpcs-1a]]).

## O que ficou de fora e por quê
- A migration **não foi aplicada** em hml nem em produção por este commit. Aplicar é ação do QA, não de código.

Relacionado: [[2026-09-30 9bea6d6 - papeis-e-rpcs-1a]] · [[Ambientes]] · [[Banco de Homologação]] · [[Diario de Trabalho]]
