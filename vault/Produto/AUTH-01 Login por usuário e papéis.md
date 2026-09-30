---
tags: [produto, épico, decisão, segurança, kanban]
card: AUTH-01
status: fase-1a-aprovada-aguardando-commit-e-qa
pedido-em: 2026-09-30
responsável: Mira
prazo: não definido
---
# AUTH-01 — Login por usuário e papéis

**Status:** Fase 1a APROVADA pelo Prumo na reconferência de 2026-09-30; aguardando commit (Rack) e QA em hml (Efeito) · **Responsável:** Mira (plano) · **Pedido por:** Rodrigo em 2026-09-30 · **Prazo:** não definido

> [!note] Épico de decisão
> Este card ainda não tem prazo nem implementação. O entregável imediato é o **plano da Mira** comparando as duas opções de arquitetura e propondo a matriz de permissões. Nada vai pro código antes de o Rodrigo bater o martelo.

> [!success] Aprovado em 2026-09-30 (plano v3)
> Rodrigo aprovou a v3 ("1 sim, 2 sim, 3 sim, pode seguir"). Arquitetura: **sem backend próprio**; tabela `profiles` + 19 RPCs `SECURITY DEFINER` no Postgres + RLS que fecha escrita direta. Três papéis (`membro`, `gestor_partida`, `admin`), cadastro nasce `membro`, **leitura fechada** (sem login o app não funciona). Próximo: Tabela implementa só a **Fase 1a** e testa em hml → Prumo revisa o diff → Efeito testa. Contrato completo em [[2026-09-30 - Plano AUTH-01 login e papeis]].

> [!success] Fase 1a aprovada na revisão (2026-09-30)
> Prumo bloqueou por dois bugs de concorrência (`set_user_role` cruzado zerava os admins; `criar_jogador` duplicava por caixa), Tabela corrigiu com advisory lock e índice único, Prumo reconferiu e **aprovou**. Detalhes em [[2026-09-30 - Plano AUTH-01 login e papeis]]. Falta commit e QA.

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
- **2026-09-30** — Tabela corrige os dois bloqueios; Prumo reconfere e **aprova** a Fase 1a. Aguarda commit do Rack e QA do Efeito em hml.
- **2026-09-30** — Tabela implementa a Fase 1a na árvore (migration `20260930_add_user_roles.sql` + `schema.sql`). Prumo revisa: **BLOQUEADO**, 2 bugs de concorrência. Ver [[2026-09-30 - Plano AUTH-01 login e papeis]].
- **2026-09-30** — card criado no Backlog pelo Súmula a pedido de Mira/Rodrigo.
- **2026-09-30** — Rodrigo aprova a v3 (6 furos corrigidos) e fecha as decisões: membro só lê, cadastro nasce membro, leitura fechada, backfill das 7 contas como admin, `SELECT` de `profiles` aberto a autenticados, ativar mesa só admin. Tabela encontra 3 lacunas de assinatura nas RPCs, Mira aprova. Tabela implementa a Fase 1a. Ver [[2026-09-30 - Plano AUTH-01 login e papeis]].
- **2026-09-30** — Mira fecha o plano (seções A-F) e envia ao Pessoal. Recomenda Supabase + `profiles` + RLS, sem backend próprio. Sinaliza conflito entre a decisão 1 do Rodrigo e a leitura pública. Próximo: Prumo audita o plano. Ver [[2026-09-30 - Plano AUTH-01 login e papeis]].

Relacionado: [[2026-09-30 - Plano AUTH-01 login e papeis]] · [[Kanban]] · [[AUD-01 Cadastro aberto concede escrita total]] · [[Segurança e RLS]] · [[Visão Geral da Arquitetura]] · [[Diario de Trabalho]]
