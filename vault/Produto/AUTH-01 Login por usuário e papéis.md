---
tags: [produto, épico, decisão, segurança, kanban]
card: AUTH-01
status: fase-1b-concluida-aguardando-commit
pedido-em: 2026-09-30
responsável: Mira
prazo: não definido
---
# AUTH-01 — Login por usuário e papéis

**Status:** Fase 1b **concluída** (Prumo e Efeito aprovaram em 2026-09-30, em HML), aguardando commit do Rack. Plano do 1c aprovado, aguardando despacho ([[2026-09-30 - Plano AUTH-01 passo 1c]]). Nada em produção. Commits em main, sem push: [[2026-09-30 9bea6d6 - papeis-e-rpcs-1a\|9bea6d6]] e [[2026-09-30 fe6d327 - mcp-supabase-hml\|fe6d327]].

> [!note] Épico de decisão
> Este card ainda não tem prazo nem implementação. O entregável imediato é o **plano da Mira** comparando as duas opções de arquitetura e propondo a matriz de permissões. Nada vai pro código antes de o Rodrigo bater o martelo.

> [!success] Aprovado em 2026-09-30 (plano v3)
> Rodrigo aprovou a v3 ("1 sim, 2 sim, 3 sim, pode seguir"). Arquitetura: **sem backend próprio**; tabela `profiles` + 19 RPCs `SECURITY DEFINER` no Postgres + RLS que fecha escrita direta. Três papéis (`membro`, `gestor_partida`, `admin`), cadastro nasce `membro`, **leitura fechada** (sem login o app não funciona). Próximo: Tabela implementa só a **Fase 1a** e testa em hml → Prumo revisa o diff → Efeito testa. Contrato completo em [[2026-09-30 - Plano AUTH-01 login e papeis]].

> [!success] Fase 1a aprovada na revisão (2026-09-30)
> Prumo bloqueou por dois bugs de concorrência (`set_user_role` cruzado zerava os admins; `criar_jogador` duplicava por caixa), Tabela corrigiu com advisory lock e índice único, Prumo reconferiu e **aprovou**. Detalhes em [[2026-09-30 - Plano AUTH-01 login e papeis]]. Commit [[2026-09-30 9bea6d6 - papeis-e-rpcs-1a]]; falta QA.

**Supersede/absorve:** [[AUD-01 Cadastro aberto concede escrita total]] (risco aceito em 2026-08-20, a ser reaberto por este card).

## Por quê
Hoje o `SPEC.md` diz "admin = um usuário" e "sem servidor próprio" (`SPEC.md:32`); as policies liberam escrita a qualquer `authenticated` e o cadastro está aberto (ver [[AUD-01 Cadastro aberto concede escrita total]] e [[Segurança e RLS]]). Rodrigo quer login por usuário com 3 papéis e avaliar um backend próprio para o app parar de falar direto com o Supabase.

## O que (escopo pedido)
1. Login por usuário (cada amigo com conta própria).
2. Três papéis:
   - **admin** (`admin`) — tudo, inclusive trocar papel e vínculo dos outros.
   - **gestor de partida** (`gestor_partida`) — registra/edita partidas ao vivo e resultados; não administra jogadores/usuários nem mesas nem presença.
   - **membro** (`membro`) — **só leitura** (decisão do Rodrigo em 2026-09-30; presença é marcada só pelo admin). Escreve apenas o próprio vínculo de jogador no primeiro login.
3. Avaliação técnica: **backend próprio** vs. **manter Supabase direto com RLS por papel**. **Decidido:** Supabase, com RPCs no Postgres; backend próprio ficou fora do plano.

## Critérios de aceite (fechados em 2026-09-30)
- ~~Usuário sem login continua lendo tudo.~~ **Invertido pelo Rodrigo (F8): leitura fechada, sem login o app não funciona.** O `SPEC.md:19` precisa ser reescrito na Fase 2.
- Cadastro não pode mais dar escrita: usuário novo entra como `membro` (só leitura) até o admin promover pela tela Usuários.
- Cada papel tem matriz de permissões explícita (tabela ação x papel) escrita no plano e refletida nas RPCs/policies; testada contra o [[Banco de Homologação|banco de homologação]] com os 3 papéis.
- O admin consegue alterar o papel de um usuário pela interface (`set_user_role`, sem poder mudar o próprio).
- Nada do fluxo atual de [[Partida ao Vivo|partida ao vivo]], ranking e histórico regride (QA do Efeito a cada fase).
- Cada fase (1a, 1b, 1c, 2, 3, 4) é deployável e reversível sozinha.
- O app iOS continua gravando clipes (`match_clips` + bucket `match-clips`) com uma conta de papel ≥ `gestor_partida` (`CLIPS-IOS-CONTRACT.md`).

## Perguntas ao Rodrigo: como ficaram
Todas registradas com a resposta na tabela "Decisões do Rodrigo" em [[2026-09-30 - Plano AUTH-01 login e papeis]]. Em resumo: gestor é papel fixo (resolvido pela arquitetura, sem confirmação explícita); membro só lê; backend próprio ficou fora; vínculo usuário ↔ jogador é 1:1 quando existe, mas opcional.

## Histórico
- **2026-09-30** — QA do Efeito no 1b: **APROVADO**. Virada de madrugada com `game_day` no servidor, QA-01, corrida na mesma mesa e `remover_bola` em 2 abas ok; `updated_at` monotônico confirmado em HML. Observação intermitente virou `QA-02`. Fase 1b concluída, aguarda commit. Ver [[2026-09-30 - Fase 1b client migra para RPC]].
- **2026-09-30** — Plano do 1c (v2) aprovado pelo Rodrigo: 1c-a aditiva (RPC `registrar_configuracao`) e 1c-b restritiva (remove policies antigas), com troca do `AdminSettings` em commit próprio no mesmo deploy do 1b. Risco aceito: aba antiga leva 403 após a 1c-b, avisar a galera pra recarregar. Sem despacho até o commit do 1b. Ver [[2026-09-30 - Plano AUTH-01 passo 1c]].
- **2026-09-30** — 3ª rodada do Prumo no 1b: **APROVADO**. `clock_timestamp()` + `search_path` fixo nos triggers de `updated_at`, repro independente em PG18 passou para `matches` e `pool_tables`. Aguarda QA do Efeito e commit.
- **2026-09-30** — 2ª rodada do Prumo no 1b: **BLOQUEADO**. `updated_at` carimbado com `now()` (início da transação) deixa a gravação final com carimbo menor e o client a descarta. Tabela troca para `clock_timestamp()` no schema e na migration, com teste concorrente. Aguarda reconferência. Ver [[2026-09-30 - Fase 1b client migra para RPC]].
- **2026-09-30** — Prumo revisa o 1b: **BLOQUEADO**. P1 em `src/App.jsx:197`: `matchRpc` aplica resposta atrasada da RPC por cima da linha mais nova do Realtime e ressuscita partida finalizada. Ver [[2026-09-30 - Fase 1b client migra para RPC]].
- **2026-09-30** — Tabela implementa a Fase 1b (client → RPC, migration de ajustes, dicionário de erros, trava `useRef`). 197/197 testes, 120/120 no HML. Sem commit. Ver [[2026-09-30 - Fase 1b client migra para RPC]].
- **2026-09-30** — QA do Efeito em HML: **APROVADO**. Regressão completa, índice único e papéis ok. Achado menor virou card `QA-01` (traduzir 23505 em jogador, entra no 1b); observação sobre a trava de duplo clique anotada no AUD-07. Fase 1a concluída.
- **2026-09-30** — Tabela aplica a migration no HML (2x, idempotente) e testa contra o banco real: 116/116 nas 20 RPCs × 4 identidades, 4/4 sem profile, realtime ok, app atual ok. Nenhum bug. Ver [[2026-09-30 - Retomada AUTH-01 passo 1a]]. Aguarda QA do Efeito.
- **2026-09-30** — Rack commita a Fase 1a: [[2026-09-30 9bea6d6 - papeis-e-rpcs-1a]] e, em seguida, [[2026-09-30 fe6d327 - mcp-supabase-hml]] (MCP apontando pra hml, pro QA). Ambos em main, sem push. Migration não aplicada em nenhum banco. Súmula move o card pra **QA**: Efeito testa as RPCs em hml com os 3 papéis.
- **2026-09-30** — Tabela corrige os dois bloqueios; Prumo reconfere e **aprova** a Fase 1a. Aguarda commit do Rack e QA do Efeito em hml.
- **2026-09-30** — Tabela implementa a Fase 1a na árvore (migration `20260930_add_user_roles.sql` + `schema.sql`). Prumo revisa: **BLOQUEADO**, 2 bugs de concorrência. Ver [[2026-09-30 - Plano AUTH-01 login e papeis]].
- **2026-09-30** — card criado no Backlog pelo Súmula a pedido de Mira/Rodrigo.
- **2026-09-30** — Rodrigo aprova a v3 (6 furos corrigidos) e fecha as decisões: membro só lê, cadastro nasce membro, leitura fechada, backfill das 7 contas como admin, `SELECT` de `profiles` aberto a autenticados, ativar mesa só admin. Tabela encontra 3 lacunas de assinatura nas RPCs, Mira aprova. Tabela implementa a Fase 1a. Ver [[2026-09-30 - Plano AUTH-01 login e papeis]].
- **2026-09-30** — Mira fecha o plano (seções A-F) e envia ao Pessoal. Recomenda Supabase + `profiles` + RLS, sem backend próprio. Sinaliza conflito entre a decisão 1 do Rodrigo e a leitura pública. Próximo: Prumo audita o plano. Ver [[2026-09-30 - Plano AUTH-01 login e papeis]].

Relacionado: [[2026-09-30 - Plano AUTH-01 login e papeis]] · [[2026-09-30 - Retomada AUTH-01 passo 1a]] · [[2026-09-30 - Fase 1b client migra para RPC]] · [[2026-09-30 - Plano AUTH-01 passo 1c]] · [[Kanban]] · [[AUD-01 Cadastro aberto concede escrita total]] · [[Segurança e RLS]] · [[Visão Geral da Arquitetura]] · [[Diario de Trabalho]]
