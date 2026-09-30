---
tags: [registro, sessão, plano, segurança]
data: 2026-09-30
card: AUTH-01
status: fase-1b-implementada-aguardando-revisao
versão-do-plano: v3
---
# 2026-09-30 — Plano do AUTH-01 (login por usuário e papéis)

Mira fechou o plano do card [[AUTH-01 Login por usuário e papéis]] em três rodadas no mesmo dia (v1 → v3). Esta nota é o **contrato da implementação**: registra as decisões do Rodrigo, o texto integral da **v3 aprovada** e o que ficou de fora.

> [!success] Aprovado pelo Rodrigo em 2026-09-30
> Resposta direta no terminal do Pessoal: *"1 sim, 2 sim, 3 sim, pode seguir"*, referindo-se às três perguntas finais da v3 (backfill, SELECT de `profiles`, `ativar_mesa`). Próximo passo, na ordem que o próprio Rodrigo definiu: **Tabela implementa só a Fase 1a e testa em hml → Prumo revisa o diff → Efeito testa.** Só então se fala em 1b.

## Resumo da decisão
- **Sem backend próprio.** A permissão fica no Postgres: tabela `profiles` (papel por usuário), helpers `has_role`/`require_role`, **19 RPCs `SECURITY DEFINER`** para toda escrita, e RLS que fecha INSERT/UPDATE/DELETE direto do cliente. O browser continua falando com o Supabase; quem decide é o banco.
- **Três papéis, sem "sem papel":** `membro` (só lê), `gestor_partida` (opera a partida ao vivo), `admin` (tudo). Cadastro novo nasce `membro`.
- **Leitura fechada:** sem login o app não funciona. Isso muda o `SPEC.md:19` (leitura pública) e a [[Visão do Produto]].
- **Fecha o [[AUD-01 Cadastro aberto concede escrita total|AUD-01]]** por construção quando a Fase 1c entrar.

## Decisões do Rodrigo (todas em 2026-09-30)
| # | Pergunta | Decisão |
| --- | --- | --- |
| F1 | Gestor de partida é papel fixo ou delegação por jogatina/mesa? | **Resolvida por arquitetura, não confirmada explicitamente.** `profiles.role` é campo estático, trocado só por `set_user_role` (RPC admin). Não existe delegação temporária no desenho aprovado. Se um dia quiser delegação por jogatina, é **mudança de escopo**, não ajuste. |
| F2 | Membro escreve algo (presença, clipes)? | **Membro só lê.** Presença/fila (chegou/saída) só admin marca. Clipes: só leitura no web (upload é só o app iOS). |
| F3 | Motivação pro backend próprio além de permissão? | Sem resposta registrada. A v3 **não tem** fase de backend próprio; a Fase 7 opcional da v1 saiu do plano. Se voltar, é escopo novo. |
| F4 | Vínculo usuário ↔ jogador é 1:1 obrigatório? | Resolvida por arquitetura: **1 jogador = 1 conta** (índice único parcial em `profiles.player_id`), mas o vínculo é **opcional** (`skip_player_claim`). |
| F5 | Papel automático no cadastro? | **Cadastro novo entra como `membro` automaticamente.** Não existe `sem_papel`. |
| F6 | Gestor pode ativar/desativar mesa? | **Só admin.** |
| F7 | 7 contas existentes viram admin? | **Sim, todas `admin` no backfill.** Rodrigo ajusta depois pela tela Usuários. Não precisa mais da lista de e-mails para destravar a 1a. |
| F8 | Leitura fecha ou continua pública? | **Leitura fechada: sem login o app não funciona.** Resolve o conflito com o `SPEC.md`. |
| — | `SELECT` de `profiles` liso pra qualquer logado? | **Sim.** Papel e vínculo de todo mundo ficam visíveis pra quem está logado. |

## ⚠️ Conflito da leitura pública: resolvido
A decisão 1 do Rodrigo ("app inteiro exige login") contradizia o `SPEC.md:19` e o critério provisório do card. Rodrigo confirmou (F8): **leitura fechada**. O link do app deixa de ser público e todo mundo passa por login antes de ver qualquer ranking. É uma mudança de percepção grande pra galera que hoje manda o link direto: **anunciar antes de subir a Fase 2**. O `SPEC.md` (`:19`, `:32`, `:41`) fica desatualizado até a Fase 2 e precisa ser reescrito junto com ela.

## Como o plano evoluiu (v1 → v3)
A v1 recomendava "só `profiles` + RLS, sem função nova" e tinha um quarto papel `sem_papel`, `claim_status` e escolha de jogador no cadastro. A revisão da última rodada trocou por RPCs e corrigiu 6 furos:
1. `has_role()` retornava `NULL` pra conta sem profile (ex.: `anon`), e `if not has_role(...)` com `NULL` não levanta erro. Corrigido com `coalesce(..., false)` + `require_role()` chamado por toda RPC.
2. Função no Postgres nasce com EXECUTE pra `PUBLIC`, e o PostgREST expõe isso pra `anon`. Toda RPC/helper revoga de `public`/`anon` e concede só a `authenticated`; `handle_new_user` não é chamável por ninguém (só trigger).
3. Com leitura fechada, a tela de cadastro (anônima) não pode listar jogadores. Cadastro vira só e-mail/senha; a escolha de jogador vira a tela **"Quem é você?"** no primeiro login, já autenticado.
4. Fase 1+2 juntas era big-bang. Quebrada em **1a / 1b / 1c**, aditivas e reversíveis uma a uma.
5. `storage.objects` do bucket `match-clips` também precisa de policy por papel, não só a tabela `match_clips` (senão o iOS grava a linha e não sobe o arquivo, ou vice-versa).
6. Backfill: todas as 7 contas como `admin` (confirmado pelo Rodrigo, F7).

## Adendo pós-aprovação: 3 assinaturas ajustadas
Depois da aprovação, o Tabela encontrou três diferenças entre as assinaturas das RPCs no plano e o que o código real precisa. A Mira conferiu contra `src/views/AdminView.jsx:776-857` e `src/domain/rules.js:214-224` e aprovou. Estas são as assinaturas que valem para a Fase 1a:

```sql
registrar_bola(
  p_match_id uuid, p_ball text, p_player_id uuid,
  p_type text default 'pot',        -- check: 'pot' | 'foul'
  p_reason text default null,       -- check: 'oponente' | 'trunfo' | null
  p_brk boolean default false
)
```
- O servidor valida: partida está `live`, `p_player_id` participa da partida, bola 1-15 ainda não anotada no `ball_log`.
- O servidor **não reclassifica** pot/foul. Isso continua vindo do client, que já tem a lógica de `GameRules`/grupos (ver [[Partida ao Vivo]]).

```sql
registrar_falta(p_match_id uuid, p_ball text, p_player_id uuid, p_reason text)
```
- Atalho de `registrar_bola` com `p_type` fixo em `'foul'`. Não existe falta sem bola no domínio atual: toda falta é uma entrada do `ball_log`.

```sql
finalizar_partida(
  p_match_id uuid, p_winner_side text,
  p_penalty_ball text default null,
  p_penalty_by uuid default null
)
```
- Sem `p_penalty_ball`: só fecha a partida (`status = 'finished'`, `ended_at = now()`), grava `winner_id` se 1x1 (`null` se 2x2).
- Com `p_penalty_ball`: remove do `ball_log` qualquer entrada daquela bola, anexa `{ball: penalty_ball, by: penalty_by, type: 'pot' se penalty_by é do lado vencedor senão 'foul', reason: 'trunfo'}`, renumera o campo `n` de todas as entradas, e só então fecha a partida.
- Também reenfileira os perdedores em `attendance` (herdado da v3, sem mudança).

**Detalhes mecânicos** que o Tabela aplica sem nova aprovação, por fidelidade ao comportamento atual:
- `iniciar_partida` ganha `p_played_at timestamptz default now()`: o painel permite horário retroativo (ver [[2026-09-16 - Horario congelado no formulario de partida]]).
- O `game_day` do reenfileiramento é calculado **no servidor** com `America/Sao_Paulo` e o recorte 12h-12h, igual ao `gameDayKey()` do client (ver [[Dia de Jogatina]] e o [[AUD-12 Dia de jogatina depende do fuso do navegador|AUD-12]]).
- `actor_email` dos `audit_logs` vem de `auth.jwt()->>'email'` em vez de parâmetro: o client não escolhe mais quem assina o log.

---

## Plano final v3 (texto da Mira, aprovado em 2026-09-30)

**AUTH-01: login por usuário + permissões (RPC no Postgres, sem servidor próprio).** Modo produção. Só plano, nada de código/banco/branch alterado.

### Modelo de dados final

```sql
create table if not exists public.profiles (
  id                    uuid primary key references auth.users(id) on delete cascade,
  role                  text not null default 'membro'
                        check (role in ('membro','gestor_partida','admin')),
  player_id             uuid references public.players(id) on delete set null,
  player_choice_skipped boolean not null default false,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

-- 1 jogador = 1 conta, garantido no banco.
create unique index profiles_player_id_idx on public.profiles (player_id)
  where player_id is not null;
```

Helpers, padrão único usado por todas as RPCs (corrige o furo 1):

```sql
create or replace function public.has_role(min_role text)
returns boolean
language sql
security definer
set search_path = public, pg_temp
stable
as $$
  select coalesce(
    (select case
      when min_role = 'membro' then role in ('membro','gestor_partida','admin')
      when min_role = 'gestor_partida' then role in ('gestor_partida','admin')
      when min_role = 'admin' then role = 'admin'
      else false
    end
    from public.profiles where id = (select auth.uid())),
    false
  );
$$;

create or replace function public.require_role(min_role text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_role(min_role) then
    raise exception 'papel_insuficiente' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.has_role(text) from public, anon;
grant  execute on function public.has_role(text) to authenticated;
revoke execute on function public.require_role(text) from public, anon;
grant  execute on function public.require_role(text) to authenticated;
```

Toda RPC nova segue este padrão de grant (`revoke ... from public, anon; grant execute to authenticated`) e começa o corpo com `perform public.require_role('<papel mínimo>');`. Vale para as 19.

Trigger de cadastro (furo 2 e fluxo 3: sem vínculo de jogador aqui, isso é responsabilidade do `claim_player` no primeiro login):

```sql
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, role) values (new.id, 'membro');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

revoke execute on function public.handle_new_user() from public, anon, authenticated;
```

**Policies:** `SELECT` com `auth.role() = 'authenticated'` em todas as tabelas. **Zero INSERT/UPDATE/DELETE pro cliente**, exceto a exceção abaixo. `audit_logs` SELECT vira `using (public.has_role('admin'))`.

**Exceção justificada (contrato do iOS, `CLIPS-IOS-CONTRACT.md`):** o app iOS grava direto, sem passar pelas RPCs. Precisa de **duas** policies:

```sql
-- tabela match_clips
create policy "escrita gestor match_clips" on public.match_clips for insert
  with check (public.has_role('gestor_partida'));

-- storage.objects do bucket match-clips (o arquivo em si)
drop policy if exists "escrita admin match clip files" on storage.objects;
create policy "escrita gestor match clip files" on storage.objects for all
  using (bucket_id = 'match-clips' and public.has_role('gestor_partida'))
  with check (bucket_id = 'match-clips' and public.has_role('gestor_partida'));
```

Sem a segunda, o iOS grava a linha em `match_clips` mas não consegue subir o arquivo, ou vice-versa. A conta usada pelo iOS precisa ter papel ≥ `gestor_partida`.

### Lista de RPCs

| RPC | Papel mínimo | O que faz |
| --- | --- | --- |
| `claim_player(p_player_id uuid)` | qualquer logado | Vincula o próprio profile a um jogador disponível. Chamada na tela "Quem é você?" no primeiro login. Erro `jogador_ja_vinculado` se perder a corrida. |
| `skip_player_claim()` | qualquer logado | Marca `player_choice_skipped = true`: "ainda não tenho jogador"; a tela não pergunta de novo. |
| `admin_set_player_link(p_user_id uuid, p_player_id uuid)` | admin | Corrige/desfaz vínculo de qualquer conta. |
| `set_user_role(p_user_id uuid, p_role text)` | admin | Troca papel de outra conta; recusa se `p_user_id = auth.uid()`. |
| `criar_jogador(p_nome text)` | admin | |
| `editar_jogador(p_player_id uuid, p_nome text)` | admin | |
| `criar_mesa` / `editar_mesa` / `apagar_mesa` / `ativar_mesa` | admin | CRUD de `pool_tables`. `ativar_mesa` só admin (decisão F6). |
| `marcar_chegada` / `marcar_saida` | admin | Folha de presença (decisão F2: membro não marca). |
| `iniciar_partida(..., p_played_at default now())` → `uuid` | gestor_partida | Substitui INSERT em `matches` com `status = 'live'`; aceita horário retroativo. |
| `registrar_bola` / `registrar_falta` / `remover_bola` / `desfazer_jogada` | gestor_partida | `registrar_bola` e `registrar_falta` com as assinaturas do adendo acima. |
| `finalizar_partida(p_match_id, p_winner_side, p_penalty_ball default null, p_penalty_by default null)` | gestor_partida | Fecha a partida, aplica o castigo se houver e reenfileira perdedores em `attendance` (efeito automático, confirmado no código). Assinatura final no adendo. |
| `cancelar_partida` | gestor_partida | |
| `apagar_partida` | admin | Só `status = 'finished'`. |

### Matriz papel × ação (final, já com F2, F5 e F6)

| Ação | membro | gestor_partida | admin |
| --- | --- | --- | --- |
| Ler ranking/histórico/records/regras/perfil/clipes (logado) | ✔ | ✔ | ✔ |
| Login / logout / esqueci senha | ✔ | ✔ | ✔ |
| Escolher o próprio jogador no primeiro login (`claim_player` / `skip_player_claim`) | ✔ | ✔ | ✔ |
| Trocar "jogador atual" local (cosmético) | ✔ | ✔ | ✔ |
| Entrar/sair da fila de presença | ✖ | ✖ | ✔ |
| Ver logs de auditoria | ✖ | ✖ | ✔ |
| Iniciar partida ao vivo | ✖ | ✔ | ✔ |
| Registrar bola / falta | ✖ | ✔ | ✔ |
| Remover bola / desfazer jogada | ✖ | ✔ | ✔ |
| Finalizar partida (com/sem castigo) | ✖ | ✔ | ✔ |
| Cancelar partida ao vivo | ✖ | ✔ | ✔ |
| Apagar partida já finalizada | ✖ | ✖ | ✔ |
| Adicionar/editar jogador | ✖ | ✖ | ✔ |
| Ativar/desativar mesa | ✖ | ✖ | ✔ |
| Criar/renomear/apagar mesa | ✖ | ✖ | ✔ |
| Configurações do jogo (AdminSettings) | ✖ | ✖ | ✔ |
| Gerenciar usuários/papéis (tela Usuários) | ✖ | ✖ | ✔ |
| Corrigir vínculo jogador ↔ usuário | ✖ | ✖ | ✔ |
| Upload de clipe (app iOS, fora do web) | — | ✔ (conta do iOS) | ✔ |

### Fases, em passos aditivos

| Fase | O quê | Como testar em hml | Esforço | Risco |
| --- | --- | --- | --- | --- |
| **0** (Rodrigo, manual) | Fechar cadastro público no Supabase (prod + hml) se ainda estiver aberto. Só reabre na Fase 2. | — | P | nenhum, reversível |
| **1a** Migration só aditiva | `profiles`, `has_role`/`require_role`, trigger, as 19 RPCs, backfill (7 contas → `admin`). **Policies antigas continuam intactas**: o app roda como hoje, as RPCs existem mas ninguém chama. | Chamar cada RPC via `supabase.rpc(...)` cru com os 3 papéis; conferir sucesso/erro por célula da matriz; app antigo segue funcionando em paralelo. | G | baixo: é só soma |
| **1b** Client migra escritas para RPC | `src/services/supabaseRepository.js` chama `supabase.rpc(...)` em vez de INSERT/UPDATE/DELETE direto. Deploy do front; banco não muda. Reverter = só o front. | Fluxo completo de partida ao vivo e de admin ponta a ponta pela UI; realtime reflete escrita via RPC. | G | reversível sem tocar no banco |
| **1c** Migration que remove policies antigas | Só após 1a+1b validadas. Remove INSERT/UPDATE/DELETE `authenticated` de `players`/`matches`/`audit_logs`/`pool_tables`/`attendance`; `audit_logs` SELECT → `has_role('admin')`; `match_clips`/`storage.objects` → `has_role('gestor_partida')`. **Fecha o AUD-01.** | INSERT/UPDATE direto nas tabelas falha pra todo mundo, inclusive admin; iOS ainda grava clipe (confirma as duas policies). | M | isolado: só esta migration volta atrás |
| **2** Fecha leitura + cadastro + "Quem é você?" | SELECT `using (true)` → `using (auth.role() = 'authenticated')`. `src/App.jsx`: sem sessão, só Login/Cadastro (só e-mail/senha). Primeiro login com `player_id is null` e `player_choice_skipped = false` mostra o `PlayerPickerModal` reaproveitado, listando jogadores sem `profiles.player_id`, chamando `claim_player`; "ainda não tenho jogador" chama `skip_player_claim`. Atualiza `SPEC.md`. Reabre cadastro público (reverte Fase 0) só depois de homologado. | Dois logins simultâneos escolhendo o mesmo jogador (índice único resolve); sem login nada abre; "ainda não tenho jogador" não volta a perguntar. | M/G | a que a galera sente: anunciar antes |
| **3** Tela "Usuários" no Admin | Lista `profiles` + jogador + papel; `set_user_role` (linha própria desabilitada) + `admin_set_player_link`. | Admin não altera o próprio papel; promove/rebaixa outra conta; corrige vínculo. | M | |
| **4** Esqueci senha / nova senha + SMTP próprio (prod + hml) | Sem mudança de arquitetura. O e-mail padrão do free tier tem rate limit baixo: fazer antes de divulgar o cadastro. | | P/M | |

**Ordem:** Fase 0 (Rodrigo) → 1a → 1b → 1c → 2 → 3 e 4 em paralelo.

### O que a v3 não cobre
- **Backend próprio.** Ficou fora. Se o Rodrigo quiser por outro motivo (regra reutilizável pelo Flutter, cálculo fora do cliente, idempotência em rede ruim), é ciclo de arquitetura à parte.
- **Delegação de gestor por jogatina/mesa.** Não existe no desenho (F1). Seria mudança de escopo.
- **Alternativas descartadas** (API Node própria, Netlify Functions): comparação na v1, resumida na nota do card. Descartadas por custo/operação e por perder o Realtime nativo, não por segurança.

## Revisão do Prumo — Fase 1a: BLOQUEADO → ✅ APROVADO (2026-09-30)

> [!success] APROVADO na reconferência
> Os dois bloqueios abaixo foram corrigidos pelo Tabela e reconferidos pelo Prumo no mesmo dia (ver "Reconferência" no fim desta seção). Liberado para commit (Rack) e QA em hml (Efeito).

### Primeira rodada: 🔴 BLOQUEADO

> [!bug] Dois bugs de concorrência reproduzidos pelo Prumo em PostgreSQL 18
> Nenhum arquivo foi alterado por ele; a correção coube ao Tabela.

**O que foi revisado:** o passo 1a na árvore de trabalho, ainda sem commit: `docs/migrations/20260930_add_user_roles.sql` (1215 linhas) e o bloco correspondente adicionado ao `schema.sql` (+1196 linhas).

**O que passou:**
- Migration e bloco do `schema.sql` são equivalentes.
- Aplicação repetida da migration passou (é idempotente).
- Suíte: 168/168 testes verdes.

**Bloqueio 1 — `set_user_role` deixa o sistema sem admin** (`docs/migrations/20260930_add_user_roles.sql:417`)
Dois admins A e B chamando `set_user_role` um contra o outro em transações simultâneas terminam **ambos `membro`**, e o sistema fica com **0 admins**. A regra "recusa se `p_user_id = auth.uid()`" protege contra rebaixar a si mesmo, mas não contra dois rebaixamentos cruzados: cada transação lê que "ainda existe outro admin" antes de a outra gravar. Sem admin, ninguém consegue mais promover ninguém, e como toda escrita passa por RPC com `require_role`, o app fica administrativamente travado. Precisa de lock (por exemplo, `select ... for update` na linha do alvo mais uma checagem serializada de "sobra pelo menos um admin") ou de uma constraint que garanta o mínimo de um admin.

**Bloqueio 2 — `criar_jogador` cria duplicata por caixa** (`docs/migrations/20260930_add_user_roles.sql:459`)
`criar_jogador('Rafa')` e `criar_jogador('RAFA')` simultâneos criam **duas linhas**, porque a checagem `lower(name)` (`:475`, e a mesma ideia em `editar_jogador`, `:512`) é um `select` antes do `insert`, sem constraint nem lock que a sustente. Precisa de índice único em `lower(name)` em `players` (e tratar o erro de unicidade na RPC), que é o que de fato garante a regra no banco.

### Como o Tabela corrigiu
- **`set_user_role`** (`docs/migrations/20260930_add_user_roles.sql:452-468`): a RPC toma um **advisory lock transacional global** (`pg_advisory_xact_lock`) **antes** do `require_role`. O lock de linha nas contas admin não bastaria: o `require_role` do segundo admin já teria rodado antes de travar, e um admin recém-rebaixado concluiria a chamada. Com o lock primeiro, o segundo espera o primeiro commitar e, em READ COMMITTED, já se enxerga rebaixado e leva `papel_insuficiente`. Custo: trocas de papel não rodam em paralelo, irrelevante para operação rara de admin. Como defesa em profundidade, depois do lock a RPC ainda conta os admins e recusa com `ultimo_admin` se o alvo for o último.
- **`criar_jogador` / `editar_jogador`** (`:492`, `:520-530`, `:557-570`): **índice único em `lower(btrim(name))`** em `players` (produção conferida sem duplicata nessa chave em 2026-09-30, senão a criação do índice falharia). `criar_jogador` tenta o `insert` e, no `unique_violation`, devolve a linha de quem venceu a corrida (comando novo = snapshot novo), sem erro para o chamador. `editar_jogador` trava a linha com `for update` e devolve `jogador_ja_existe` com errcode `23505`, o mesmo do índice, para o client tratar de um jeito só.

### Reconferência: ✅ APROVADO
O Prumo reproduziu as corridas de novo, de forma independente, no Postgres de teste:
- **Troca cruzada de papéis:** terminou com A `admin` e B `membro`; a segunda sessão recebeu `papel_insuficiente`. Nunca zera os admins.
- **`criar_jogador` com variação de caixa:** as duas chamadas devolveram o **mesmo UUID**.
- **Renomeação concorrente:** um nome foi preservado; a segunda sessão recebeu `jogador_ja_existe` / `23505`.
- Migration e corpo do `schema.sql` idênticos; migration aplicada 2x e `schema.sql` aplicado 2x passaram; 168/168 testes.
- Fixtures do Prumo removidos; nenhum arquivo alterado por ele.

**Commits:** [[2026-09-30 9bea6d6 - papeis-e-rpcs-1a]] e [[2026-09-30 fe6d327 - mcp-supabase-hml]] (main, sem push). **Aplicada em HML** em 2026-09-30 pelo Tabela, 116/116 nas RPCs, nenhum bug (ver [[2026-09-30 - Retomada AUTH-01 passo 1a]]). Não aplicada em produção. **Próximo passo:** QA do Efeito em HML. Só depois se abre a Fase 1b.

## QA do Efeito — Fase 1a em HML: ✅ APROVADO (2026-09-30)

> [!success] APROVADO, 1 achado menor (virou card) e 1 observação
> Commit `9bea6d6` aplicado no HML. Regressão completa do app atual, regra nova do índice único e spot check de papéis passaram. Nenhum código alterado, nada commitado, MCP de produção não usado. Relatório completo foi ao Pessoal; aqui fica o que importa para o histórico.

**Ambiente:** `npm run dev:hml`, portais Preview Desktop (1120x929) e Preview Mobile (391x846). Conferido por *performance entries* que **todas** as chamadas foram ao projeto de HML, nenhuma a produção. Suíte 168/168.

**O que foi verificado e passou:**
- **Regressão do app atual** (mobile 390 como referência, desktop deslogado em paralelo): leitura deslogada de ranking geral/duplas, perfil, records e regras; ranking do dia 12h-12h; login do painel com a conta de teste admin; partida 1x1 completa (definir grupos, bolas, desfazer com log renumerado, castigo, falta trunfo, vitória, perdedor de volta à fila); duplo toque em finalizar gera 1 partida e 1 `match_finished`; partida 2x2 com `winner_id` nulo e os dois perdedores de volta à fila; cancelar e apagar partida (1x1 e 2x2) com a outra aba refletindo via realtime sem reload; jogador novo/editar/nome vazio; desativar e reativar mesa refletindo no select do formulário; presença "foi embora" e "chegou" preservando `arrived_at`. Console limpo nos dois portais.
- **Escrita deslogada direto na REST:** delete/update em `matches` e `pool_tables` = 0 linhas; insert em `players`/`attendance`/`audit_logs` = 42501; select em `profiles` = permission denied. Leitura pública segue ok (a Fase 2 ainda não entrou).
- **Índice único `lower(btrim(name))`:** na mesma aba, variações de caixa e espaços não criam duplicata (o `addPlayer` devolve o existente, comportamento atual); editar para nome de outro jogador dá a mensagem de sempre; insert duplicado direto na REST como admin recebe `23505 players_name_lower_idx`.
- **Spot check de papéis** (script próprio do Efeito, sem reusar o harness do Tabela): membro leva `papel_insuficiente` em `iniciar_partida`, `registrar_bola`, `criar_jogador`, `marcar_chegada`; gestor inicia e cancela partida, mas leva `papel_insuficiente` em `apagar_partida`, `criar_jogador` e `ativar_mesa`. `profiles` com 4 contas (2 admin, 1 gestor, 1 membro).
- **Limpeza:** jogadores, partidas, presenças de teste removidos; estado final igual ao inicial (413 partidas, 2 ao vivo pré-existentes de 15/09 preservadas). Ficaram só as linhas de `audit_logs` dos testes. Uma partida iniciada por engano pelo script foi cancelada em menos de 1 minuto.

**Achado A — MENOR, virou card `QA-01` (entra no 1b):** quando a lista local de jogadores está desatualizada (`players` não tem realtime; jogador criado em outra aba), cadastrar ou renomear com variação de caixa passa pela checagem do client e o banco barra com mensagem crua: `Erro: duplicate key value violates unique constraint "players_name_lower_idx"`. Esperado: "Já existe um jogador com esse nome". Onde: `src/App.jsx:236-241` (`addPlayer`) e `src/App.jsx:254-258` (`updatePlayer`) não traduzem `23505` como `src/components/TablesAdmin.jsx:6-11` já faz para mesa. Antes da migration esse cenário criava jogador duplicado, então é **melhoria, não regressão**.

**Observação B (não é da 1a, sem regressão em uso real):** a trava de duplo clique do "Iniciar partida" é por estado React (`src/views/AdminView.jsx:406` e `:591`). Com 3 cliques síncronos no mesmo tick, só via script, foram criadas 3 partidas ao vivo; com duplo toque real (120 ms) criou 1 só. O [[AUD-07 Duplo clique cria partida duplicada|AUD-07]] continua coberto para toque humano. Fica registrado caso queiram reforçar no banco no 1b/1c.

**Não coberto:** virada de madrugada (partida às 02h contando no dia anterior). É lógica 100% do client (`gameDayKey`), não tocada pela migration; o `game_day` do reenfileiramento no servidor só entra em uso no 1b. **Testar no QA do 1b.**

**Fase 1a concluída.** Próximo: Mira/Tabela abrem a Fase 1b (client migra escritas para RPC), com o card `QA-01` dentro.

## Linha do tempo
- **2026-09-30** — card criado pelo Súmula; Mira fecha a v1 e envia ao Pessoal; conflito de leitura pública sinalizado.
- **2026-09-30** — rodadas de revisão geram a v3 (6 furos corrigidos). Rodrigo aprova e fecha as decisões F2, F5, F6, F7, F8 e o SELECT de `profiles`.
- **2026-09-30** — adendo: Tabela encontra 3 lacunas de assinatura (`registrar_bola`, `registrar_falta`, `finalizar_partida`); Mira confere contra o código e aprova. Assinaturas exatas registradas acima. Tabela implementa a **Fase 1a** na árvore (migration + `schema.sql`, sem commit).
- **2026-09-30** — Prumo revisa a 1a: **BLOQUEADO** por dois bugs de concorrência (`set_user_role` pode zerar os admins; `criar_jogador` duplica por caixa).
- **2026-09-30** — Tabela corrige (advisory lock + `ultimo_admin`; índice único em `lower(btrim(name))`). Prumo reconfere: **APROVADO**.
- **2026-09-30** — Rack commita a 1a em `9bea6d6` ([[2026-09-30 9bea6d6 - papeis-e-rpcs-1a]]) e o MCP de hml em `fe6d327`.
- **2026-09-30** — Tabela aplica a migration no HML (2x) e testa contra o banco real: 116/116, 4/4 sem profile, realtime ok, app atual ok. Nenhum bug. Não aplicada em produção.
- **2026-09-30** — QA do Efeito em HML: **APROVADO**. 1 achado menor (`QA-01`, tradução do 23505 em jogador) e 1 observação (trava de duplo clique por estado React). **Fase 1a concluída.**
- **2026-09-30** — Tabela implementa a Fase 1b na árvore, sem commit: ver [[2026-09-30 - Fase 1b client migra para RPC]]. Aguarda Prumo, Efeito e Rack.

Relacionado: [[AUTH-01 Login por usuário e papéis]] · [[AUD-01 Cadastro aberto concede escrita total]] · [[Segurança e RLS]] · [[Modelo de Dados]] · [[Kanban]] · [[Diario de Trabalho]]
