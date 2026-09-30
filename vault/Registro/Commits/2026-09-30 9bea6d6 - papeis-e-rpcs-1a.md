---
tags: [registro, commit, segurança]
sha: 9bea6d6e609f810f20e86dd55d01a9aa3b725429
data: 2026-09-30
autor: Rodrigo Baroni
card: AUTH-01
---
# feat: papeis por usuario (profiles) e RPCs de escrita - AUTH-01 passo 1a

```
feat: papeis por usuario (profiles) e RPCs de escrita - AUTH-01 passo 1a

Migration aditiva: nenhuma policy existente alterada.

- tabela profiles (membro/gestor_partida/admin) com leitura autenticada
  e sem escrita direta
- has_role/require_role; trigger de cadastro -> membro
- 20 RPCs security definer com audit_logs gravado no servidor
- set_user_role serializado por advisory lock
- indice unico players lower(btrim(name))
- backfill das contas existentes como admin

NAO foi aplicada em nenhum banco ainda. Inclui as notas do vault do
AUTH-01 escritas pelo Talco.
```

> [!warning] Commitado, não aplicado
> A migration está no repositório mas **não rodou em nenhum banco** (nem hml, nem produção). Enquanto não rodar, o app continua exatamente como antes: as policies antigas seguem intactas e nenhuma RPC é chamada por ninguém. A aplicação em hml é parte do QA do Efeito.

## Por quê
Primeiro passo do [[AUTH-01 Login por usuário e papéis]], aprovado pelo Rodrigo (plano v3) e pelo Prumo na reconferência de 2026-09-30 (ver [[2026-09-30 - Plano AUTH-01 login e papeis]]). A Fase 1a foi desenhada para ser **só soma**: cria a tabela de papéis, os helpers e as RPCs sem mexer em nada que já existe, para poder entrar em produção sem risco e ser revertida sozinha. Os passos que de fato mudam o comportamento vêm depois: **1b** (client passa a chamar as RPCs) e **1c** (remove as policies antigas, fechando o [[AUD-01 Cadastro aberto concede escrita total|AUD-01]]).

Dois pontos deste commit existem por causa da revisão do Prumo, que bloqueou a primeira versão:
- `set_user_role` toma um advisory lock global antes do `require_role`, senão dois admins se rebaixando ao mesmo tempo deixavam o sistema com zero admins.
- Índice único em `lower(btrim(name))` em `players`, senão `criar_jogador('Rafa')` e `('RAFA')` simultâneos criavam duas linhas.

## O que entrou
| Arquivo | O que é |
| --- | --- |
| `docs/migrations/20260930_add_user_roles.sql` (+1270) | A migration. Tabela `profiles`, 14 helpers internos (`_papel_nivel`, `_game_day`, `_ator_email`, `_registrar_auditoria`, `_renumerar_log`, `_partida_ao_vivo` etc.), `has_role`/`require_role`, trigger `handle_new_user` → `membro`, 20 RPCs `security definer`, `revoke`/`grant` de todas, índice único de nome, backfill das contas existentes como `admin`. |
| `schema.sql` (+1245) | Mesmo bloco, para quem sobe o banco do zero. Prumo confirmou que os dois são idênticos. |
| `vault/Produto/AUTH-01 Login por usuário e papéis.md` (novo) | Nota do card. |
| `vault/Registro/2026-09-30 - Plano AUTH-01 login e papeis.md` (novo) | Contrato: plano v3, decisões do Rodrigo, revisões do Prumo. |
| `vault/Arquitetura/Segurança e RLS.md`, `vault/Auditoria/AUD-01 ...md`, `vault/Home.md`, `vault/Operação/Kanban.md`, `vault/Registro/Diario de Trabalho.md` | Cruzamentos do vault com o AUTH-01. |

As 20 RPCs: `claim_player`, `skip_player_claim`, `admin_set_player_link`, `set_user_role`, `criar_jogador`, `editar_jogador`, `criar_mesa`, `editar_mesa`, `apagar_mesa`, `ativar_mesa`, `marcar_chegada`, `marcar_saida`, `iniciar_partida`, `registrar_bola`, `registrar_falta`, `remover_bola`, `desfazer_jogada`, `finalizar_partida`, `cancelar_partida`, `apagar_partida`. O plano falava em 19; a vigésima é `registrar_falta`, o atalho de `registrar_bola` com `type = 'foul'` definido no adendo pós-aprovação.

Detalhe que muda a arquitetura da auditoria: os `audit_logs` passam a ser gravados **pelo servidor**, dentro de cada RPC, com `actor_email` vindo do JWT. Hoje o client grava o log e escolhe quem assina.

## O que fecha
- **AUTH-01 passo 1a**: implementação. Falta o QA do Efeito em hml (aplicar a migration e chamar cada RPC com os 3 papéis contra a matriz).
- **Não fecha o AUD-01**: as policies antigas continuam valendo até a Fase 1c.

## O que ficou de fora e por quê
- **Passo 1b** (client migra para RPCs) e **1c** (remove policies antigas): por desenho, cada um entra em commit próprio e reversível.
- **Aplicar a migration** em hml/produção: é ação de operação, não de código. Vai acontecer no QA.
- **`SPEC.md`**: continua dizendo "admin = um usuário" e "leitura pública". Reescrever na Fase 2, quando a leitura fechar de verdade.

Relacionado: [[2026-09-30 - Plano AUTH-01 login e papeis]] · [[AUTH-01 Login por usuário e papéis]] · [[Segurança e RLS]] · [[Modelo de Dados]] · [[Diario de Trabalho]]
