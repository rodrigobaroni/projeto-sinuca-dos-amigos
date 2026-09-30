---
tags: [registro, sessão, segurança]
data: 2026-09-30
card: AUTH-01
fase: 1b
status: concluida-aguardando-commit
---
# 2026-09-30 — Fase 1b do AUTH-01: client migra as escritas para RPC

Segunda fase do [[AUTH-01 Login por usuário e papéis]], conforme o contrato em [[2026-09-30 - Plano AUTH-01 login e papeis]]: o client para de fazer INSERT/UPDATE/DELETE direto nas tabelas e passa a chamar as RPCs criadas na Fase 1a ([[2026-09-30 9bea6d6 - papeis-e-rpcs-1a]]). O banco não muda de comportamento: as policies antigas continuam intactas até a Fase 1c.

> [!note] Implementado na árvore, SEM commit (2026-09-30)
> Aguarda revisão do Prumo, QA do Efeito e commit do Rack. A migração de ajustes foi aplicada no HML (3x). **Nada em produção.**

## O que o Tabela fez

### Migration nova: `docs/migrations/20260930_rpc_ajustes_1b.sql` (+ mesmo bloco no `schema.sql`)
Três ajustes nas RPCs antes de o client depender delas, todos aditivos:
1. **`iniciar_partida` devolve `matches`**, não só o `uuid`, como toda RPC de escrita. Postgres não deixa `create or replace` trocar o tipo de retorno, então é `drop` da assinatura antiga + `create`, com os grants refeitos no fim do arquivo.
2. **Índice único parcial `matches_table_live_idx`** (`table_id where status = 'live'`): uma partida ao vivo por mesa, garantida **no banco**. Três toques rápidos em "iniciar partida" não criam mais três partidas na mesma mesa. `iniciar_partida` captura a `unique_violation` e levanta `mesa_ocupada`. Partida sem mesa fica fora do índice (não é regressão: hoje também não há trava nesse caso; o client cobre com a trava síncrona do botão). Isso responde à **observação B** do QA da 1a (ver [[AUD-07 Duplo clique cria partida duplicada|AUD-07]]).
3. **`remover_bola` recebe o valor da bola**, não o índice no array. O índice local do client pode estar desatualizado (outro gestor anotou ou desfez algo no meio) e removeria a entrada errada em silêncio. Como `registrar_bola` garante que uma bola 1-15 nunca se repete no `ball_log` de uma partida ao vivo, o valor já é chave estável. Erro novo: `bola_nao_encontrada`. `desfazer_jogada` continua existindo, sem chamador no client. Fecha a pendência "índice base 0" da [[2026-09-30 - Retomada AUTH-01 passo 1a|retomada da 1a]].
4. **`updated_at` com `clock_timestamp()`** (item acrescentado na 2ª rodada do Prumo): `touch_matches_updated_at` e `touch_updated_at` trocam `now()` por `clock_timestamp()`, com `search_path` fixo. Lição registrada em [[Tempo Real]].

> [!bug] Achado durante a aplicação em HML
> A primeira versão da migration **não era idempotente**: `drop` da assinatura antiga + `create` seco falhava na segunda rodada com "already exists". Corrigido com `create or replace`; o `drop if exists` derruba só a assinatura antiga. Aplicada 3x no HML para provar.

### Client
- **`src/services/supabaseRepository.js`**: toda escrita vira `supabase.rpc(...)`. Leituras não mudam.
- **`src/services/rpcErrors.js`** (novo): dicionário que traduz os tokens das RPCs (`papel_insuficiente`, `mesa_ocupada`, `bola_ja_anotada` etc.) para mensagem de toast, em duas camadas. Camada 1: token exato do `raise exception`. Camada 2: `23505` cru que escapou sem tratamento próprio, mapeado pelo nome da constraint, com frase genérica se a constraint for desconhecida. O teste `rpcErrors.test.js` cruza o dicionário com o `schema.sql` nos dois sentidos: token sem tradução e tradução sem token quebram o teste. Pela camada 2, o card **`QA-01`** (toast cru do `players_name_lower_idx`) deve ficar coberto; **confirmar no QA**.
- **Trava com `useRef` no "Iniciar partida"** (`src/views/AdminView.jsx`): trava síncrona, no mesmo tick, em vez de só estado React. Complementa o índice do banco para a observação B.
- **`auditLog` do client removido**, exceto `settings_updated`: o log de auditoria agora é gravado pelas RPCs no servidor, com `actor_email` do JWT. Só as configurações, que ainda vivem no `localStorage` ([[AUD-08 Configurações vivem no localStorage|AUD-08]]) e não passam por RPC, continuam logadas pelo client.
- Ajustes de chamada em `App.jsx`, `FinishMatchButton.jsx`, `QueuePanel.jsx`, `TablesAdmin.jsx`, `useQueue.js`, `AdminSettings.jsx`, `AdminView.jsx`.

### Efeito colateral bom: AUD-06 resolvido por construção
Como toda escrita de `ball_log` agora passa por RPC com `for update` em `_partida_ao_vivo`, duas sessões anotando a mesma partida enfileiram em vez de se sobrescrever. Prova em `conc-ball-log.sh` (anexos). O [[AUD-06 Perda de bolas no ball_log|AUD-06]] fica "resolvido no 1b, pendente 1c": a porta de UPDATE direto em `matches` só fecha quando a policy antiga sair.

## Verificação feita pelo Tabela
| O quê | Resultado |
| --- | --- |
| `npm run test` | 197/197 |
| Harness contra o HML real (`hml-rpcs.mjs`, atualizado para o 1b) | 120/120 (repetido com a versão final) |
| Validação pela UI em HML | ok |
| Migration de ajustes no HML | 1ª versão 3x; versão final (com `clock_timestamp()`) aplicada 2x, idempotente |

Anexos em `vault/Registro/anexos/AUTH-01-1a-testes/`: `conc-updated-at.sh` (PG18 local: schema antigo FAIL, novo PASS), `conc-ball-log.sh` (duas sessões de gestores anotando a mesma partida), `corrida-mesa.mjs` (corrida de iniciar partida na mesma mesa, prova o índice), `hml-run-1b-2026-09-30.log` (120 PASS, 0 FAIL); `hml-rpcs.mjs` e `rt-probe.mjs` atualizados para o 1b.

## O que o QA do 1b precisa cobrir (além da regressão)
- **Virada de madrugada**: partida às 02h contando no dia anterior. Item não coberto no QA da 1a; agora o `game_day` do reenfileiramento é calculado no servidor (`America/Sao_Paulo`, 12h-12h) e passa a valer de verdade.
- **`QA-01`**: cadastrar/renomear jogador com variação de caixa a partir de uma aba com lista desatualizada deve mostrar "Já existe um jogador com esse nome", não o erro cru.
- **Duas mesas**: corrida de iniciar partida na mesma mesa devolve `mesa_ocupada` traduzido.
- **`remover_bola`** com duas abas de gestor mexendo na mesma partida.

## Revisão do Prumo — Fase 1b (2026-09-30): BLOQUEADO 2x → ✅ APROVADO

> [!success] APROVADO na 3ª rodada
> Os dois P1 de concorrência (resposta atrasada sobrescrevendo linha mais nova; `updated_at` não causal) foram corrigidos e reconferidos. Liberado para QA do Efeito em HML e commit do Rack.

### 1ª rodada: 🔴 BLOQUEADO

> [!bug] P1 — resposta atrasada da RPC ressuscita partida finalizada
> `src/App.jsx:197`: `matchRpc` aplica **toda** resposta HTTP de RPC com `upsertMatch`, que substitui a linha existente **incondicionalmente**. O caminho de INSERT já é protegido (`addMatchIfAbsent`, coberto por `src/domain/match.test.js:77-90`), mas o caminho novo de UPDATE não tem proteção nenhuma.

**Repro:** uma resposta antiga R1 (`status = live`, `updated_at = t1`) fica atrasada na rede. Outro gestor finaliza a partida e o Realtime entrega R2 (`status = finished`, `updated_at = t2`). Quando R1 finalmente chega, a linha 197 troca R2 por R1 e a partida **volta a aparecer como ao vivo** até alguém recarregar. O Prumo reproduziu localmente no helper: `finished/t2 → live/t1`. É exatamente o tipo de bug que o [[AUD-05 Realtime quebra a ordem cronológica|AUD-05]] tratou no INSERT, agora reaberto pelo UPDATE.

**Caminho de correção esperado:** o merge da resposta HTTP precisa respeitar a ordem, por exemplo só aplicar a linha se o `updated_at` dela for maior ou igual ao da linha em memória, com teste espelhando o de `match.test.js:77-90` para o caso de UPDATE. A decisão exata é do Tabela.

**O que passou:**
- `npm test` 197/197, build ok, `git diff --check` ok.
- PostgreSQL 18 descartável: HEAD + migration aplicada 2x ok; `schema.sql` novo aplicado 2x ok.
- `remover_bola` por valor e renumeração ok.
- Duas sessões concorrentes iniciando partida na mesma mesa: a segunda recebeu `mesa_ocupada`.

**Não coberto pelo Prumo:** sem acesso a HML nem produção; notas do vault ignoradas na revisão (correto, ele só olha diff de código).

**Correção do Tabela (1ª rodada):** `upsertMatch` passou a comparar versão por `updated_at` (`src/domain/match.js:20`, via `upsertBy` com `newerBy` em `src/domain/collection.js`): linha que chega com `updated_at` menor que a que está em memória é descartada. Vale para os dois canais, HTTP e Realtime. O patch otimista do client não mexe em `updated_at`, então a linha do servidor sempre prevalece sobre ele. Testes subiram para 202.

### 2ª rodada: 🔴 BLOQUEADO

> [!bug] P1 — `updated_at` com `now()` não é monotônico, então a versão pode mentir
> A correção da 1ª rodada faz o client confiar em `matches.updated_at` como versão. Mas o trigger em `schema.sql:133` carimbava com `now()`, que é o **início da transação**, não o momento da gravação. Duas transações concorrentes na mesma linha: quem abriu antes mas esperou o lock grava **por último** com carimbo **menor**. O client então descarta a gravação final, que é o estado real do banco.

**Repro do Prumo em PostgreSQL 18:** T1 abre a transação (carimbo 14:58:12.932426) e espera o lock; T2 grava (14:58:13.452609) e commita; T1 grava por último, e o banco termina com o estado de T1 carimbado 14:58:12.932426. `upsertMatch` mantém T2 em memória, incorretamente.

**Exigido pelo Prumo:** versionamento monotônico por linha no `schema.sql` **e** na migration, mais teste concorrente.

**O que passou nesta rodada:** 202/202 testes, build ok, migration aplicada 2x ok.

**Estado da árvore no momento do registro:** a correção já está presente, ainda sem reconferência do Prumo. `touch_matches_updated_at` usa **`clock_timestamp()`** em vez de `now()` (`schema.sql:128-136` e `docs/migrations/20260930_rpc_ajustes_1b.sql:184-196`, também para `pool_tables`): o trigger roda já com o lock da linha, então o carimbo é monotônico por linha. Teste concorrente novo em `vault/Registro/anexos/AUTH-01-1a-testes/conc-updated-at.sh`, que reproduz o cenário do Prumo e prova que com `clock_timestamp()` o carimbo de T1 sai maior que o de T2. Os comentários em `match.js` e no `schema.sql` explicam o motivo.

### 3ª rodada: ✅ APROVADO
- P1 do `updated_at` não causal corrigido com **`clock_timestamp()`** e **`search_path` fixo** em `touch_matches_updated_at` e `touch_updated_at`, tanto no `schema.sql` consolidado quanto na migration `20260930_rpc_ajustes_1b.sql`. Funções finais **idênticas** nos dois arquivos.
- Reprodução independente em PostgreSQL 18 passou para `matches` **e** `pool_tables`, nos dois caminhos: HEAD + migration e `schema.sql` novo.
- Vitest 202/202, build ok, `git diff --check` limpo, idempotência confirmada com aplicação 2x. Tabela: harness HML 120/120 com a versão final e migration aplicada 2x no HML.

**Próximo passo:** Efeito faz o QA do 1b em HML (lista do que cobrir acima), depois Rack commita.

## QA do Efeito — Fase 1b em HML: ✅ APROVADO (2026-09-30)

> [!success] APROVADO, com 1 observação intermitente para o Tabela (card `QA-02`, não bloqueia)
> Árvore de trabalho, sem commit, contra o HML. Suíte 202/202. Nenhum código alterado, nada commitado, MCP de produção não usado. Relatório completo foi ao Pessoal.

**Ambiente:** `npm run dev:hml`; Preview Mobile (391x846, admin) e Preview Desktop (1120x929) como "segunda aba", com gestor, depois membro, depois deslogado. Todas as chamadas foram ao projeto de HML.

**Os 4 itens pedidos, todos OK:**
1. **Virada de madrugada:** partida iniciada com data e hora 30/09 02:00 e finalizada às 15:25 apareceu no ranking em "Dias com jogos: 29/09" e na ficha do jogador sob 29/09 (jogatina 29/09 12:00 → 30/09 12:00). O reenfileiramento do perdedor feito pela RPC gravou `attendance` com `game_day` 2026-09-30, o dia da jogatina corrente **no servidor**, e a fila do painel mostrou o jogador. Correto nos dois lados. Ver [[Dia de Jogatina]].
2. **`QA-01`:** com a lista do mobile desatualizada, renomear para nome que já existia em outra sessão mostrou "Já existe um jogador com esse nome." (vindo do servidor, `jogador_ja_existe`). Cadastrar com a lista desatualizada mostrou "cadastrado" e trouxe o existente para a lista, sem duplicar (comportamento aceito, igual ao de antes). Nenhum erro cru do Postgres. Mesas: "Já existe uma mesa com esse nome." em criar e renomear. **Card fechado.**
3. **Corrida na mesma mesa:** gestor iniciou na Mesa 1 e o mobile clicou ~80 ms depois: toast "Essa mesa já tem uma partida ao vivo.", nenhuma partida criada, nenhum card fantasma. No sentido inverso o gestor recebeu `mesa_ocupada` e o banco ficou com uma partida só. Triplo clique síncrono: 1 partida com mesa (índice) e 1 sem mesa (trava `useRef`, mesas desativadas), toast uma vez só.
4. **`remover_bola` em duas abas** (admin no mobile, gestor no desktop, mesma partida): 5 corridas, desktop desfazendo linha do meio e mobile a última, nas duas ordens, ~150 ms de diferença. Em 4 delas painéis e banco convergiram para o log certo. Desfazer de linha do meio isolado removeu só aquela bola, renumerado. Sonda de `updated_at` em HML: 7 pares de escritas concorrentes na mesma linha, **0 violações de monotonicidade** (`clock_timestamp()` valendo). A 1ª corrida gerou a observação abaixo.

**Regressão (mobile 390 como referência):** leitura deslogada, login, 1x1 completo com desfazer do meio e castigo, 2x2 com duplo toque em definir vencedor (1 `match_finished`, os dois perdedores de volta à fila), cancelar, apagar pela ficha, jogador, mesas (criar, renomear, desativar, ativar, remover), presença, realtime em duas abas durante toda a sessão, console limpo, tela Logs com o e-mail do JWT. Concorrência visível: bola anotada e finalização 100 ms depois entram as duas, sem partida ressuscitada; finalização e bola 150 ms depois dá "Essa partida não está mais ao vivo." e o painel fecha sem card fantasma.

**Papéis pela UI:** gestor opera a partida e leva "Sua conta não tem permissão para isso." em jogador, mesa, presença e apagar partida. Membro leva a mesma mensagem em tudo, sem card fantasma nem histórico local. Nenhum código cru em toast.

**Diferenças de tela:** nenhuma. Só mensagens de erro mudaram, como esperado.

**Limpeza:** estado final igual ao inicial (413 partidas, 2 ao vivo pré-existentes de 15/09, 0 presenças, mesas ativas, 4 profiles). Ficaram só as linhas de `audit_logs` dos testes. Ajustes locais dos portais restaurados.

**Observação intermitente, virou card `QA-02` (Tabela investiga):** na 1ª corrida de desfazer em duas abas (desktop tira a 5, mobile tira a 9 ~150 ms depois, log inicial [3,5,9]), o banco terminou certo ([3]) e o desktop mostrou [3], mas o **mobile ficou mostrando [3,5]**, só o seu patch otimista, por mais de um minuto, até a próxima anotação corrigir a tela. Repetido 5 vezes com fetch instrumentado, não reproduziu: nas repetições a resposta HTTP de `remover_bola` veio com `updated_at` maior e foi aplicada. Suspeitas do Efeito: evento de realtime UPDATE perdido ou ignorado naquela janela, ou resposta HTTP rejeitada pelo `upsertMatch`. Sugestão: logar no `matchRpc` quando a linha do servidor é descartada por `updated_at`, e conferir se o handler de realtime pode perder evento durante escrita concorrente. Não é regressão: na 1a o banco perdia bola; aqui só a tela ficou defasada e se corrigiu.

**Pré-existente, sem mudança no 1b:** aba aberta antes de um jogador novo ser criado mostra "? vs ?" no card ao vivo dele, porque `players` não tem realtime. Efeito sugere card à parte se incomodar; decisão do Súmula.

**Fase 1b concluída.** Próximo: Rack commita (1b, depois a troca do `AdminSettings` em commit próprio), Pessoal despacha o 1c ([[2026-09-30 - Plano AUTH-01 passo 1c]]).

## Próximos passos
1. Rack commita o 1b.
2. Tabela faz a troca do `AdminSettings` (commit próprio, mesmo deploy).
3. Pessoal despacha o 1c.

## Linha do tempo
- **2026-09-30** — Tabela implementa o 1b na árvore, aplica a migration de ajustes no HML (3x) e roda testes, harness e UI. Relatório completo ao Pessoal.
- **2026-09-30** — Prumo revisa: **BLOQUEADO**, P1 em `src/App.jsx:197` (resposta atrasada da RPC sobrescreve linha mais nova e ressuscita partida finalizada). Tabela corrige antes do commit.
- **2026-09-30** — Tabela corrige a ordem por `updated_at` (`upsertBy` com `newerBy`); 202 testes. Prumo revisa de novo: **BLOQUEADO**, `now()` no trigger não é monotônico. Tabela troca por `clock_timestamp()` no schema e na migration e adiciona `conc-updated-at.sh`. Aguarda reconferência.
- **2026-09-30** — 3ª rodada do Prumo: **APROVADO**. `clock_timestamp()` + `search_path` fixo nos dois triggers, idênticos no schema e na migration; repro PG18 passou para `matches` e `pool_tables`; 202/202. Aguarda QA do Efeito e commit do Rack.
- **2026-09-30** — QA do Efeito em HML: **APROVADO**. 4 itens ok (virada de madrugada, QA-01, corrida na mesma mesa, remover_bola em 2 abas). Observação intermitente de tela defasada virou `QA-02`. **Fase 1b concluída**, aguarda commit.

Relacionado: [[2026-09-30 - Plano AUTH-01 login e papeis]] · [[2026-09-30 - Retomada AUTH-01 passo 1a]] · [[AUTH-01 Login por usuário e papéis]] · [[Serviços e Supabase]] · [[Partida ao Vivo]] · [[Diario de Trabalho]]
