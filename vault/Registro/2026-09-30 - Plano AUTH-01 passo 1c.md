---
tags: [registro, sessão, plano, segurança]
data: 2026-09-30
card: AUTH-01
fase: 1c
versão-do-plano: v2
status: aprovado-aguardando-despacho
---
# 2026-09-30 — Plano do passo 1c do AUTH-01 (v2): 1c-a aditiva / 1c-b restritiva

Terceira fase do [[AUTH-01 Login por usuário e papéis]], conforme o contrato em [[2026-09-30 - Plano AUTH-01 login e papeis]]. É a fase que **remove as policies antigas** e, com isso, fecha de vez o [[AUD-01 Cadastro aberto concede escrita total|AUD-01]] e o [[AUD-06 Perda de bolas no ball_log|AUD-06]].

> [!success] v2 aprovada pelo Rodrigo em 2026-09-30
> Esta é a versão válida. A v1 foi corrigida pelo próprio Rodrigo num ponto de sequência (abaixo) e não chegou a ser registrada no vault. **Sem despacho ainda:** o Tabela só recebe o 1c depois que o commit do 1b sair e o Rodrigo avisar. Não é plano especulativo; é plano aprovado esperando o passo anterior.

## O ajuste do Rodrigo sobre a v1
A RPC `registrar_configuracao` **não pode nascer na mesma migration que remove as policies antigas**. O front que a chama precisa ir ao ar **antes** da parte restritiva; senão, na janela entre o deploy do front e a migration restritiva, salvar configuração quebra. Correção: **duas migrations**, 1c-a (aditiva) e 1c-b (restritiva).

## 1c-a — aditiva (roda junto ou antes do front, não remove nada)
Só a RPC nova:

```sql
create or replace function public.registrar_configuracao(p_key text, p_value jsonb, p_settings jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.require_role('admin');
  perform public._registrar_auditoria(
    'settings_updated', 'settings', p_key,
    public._ator_email() || ' alterou ' || coalesce(p_key, 'configuração'),
    jsonb_build_object('key', p_key, 'value', p_value, 'settings', p_settings)
  );
end;
$$;

revoke execute on function public.registrar_configuracao(text, jsonb, jsonb) from public, anon;
grant  execute on function public.registrar_configuracao(text, jsonb, jsonb) to authenticated;
```

Nada é removido aqui. A policy antiga de `audit_logs` (INSERT `authenticated`) continua de pé, então mesmo que algo ainda use o caminho antigo nessa janela, não quebra.

**Escopo mínimo:** a RPC só grava o log. As configurações continuam no `localStorage` ([[AUD-08 Configurações vivem no localStorage|AUD-08]], fora deste card): isso não vira sincronização entre aparelhos, só resolve o log.

**Client** (`src/views/AdminSettings.jsx:11-23`, `saveSettings`): troca `auditLog?.({action: 'settings_updated', ...})` por `repo.registrarConfiguracao({key, value, settings})`, que chama `rpc('registrar_configuracao', {p_key, p_value, p_settings})`. Depois disso resta **zero** escrita direta no client, nem a exceção que o 1b deixou (ver [[2026-09-30 - Fase 1b client migra para RPC]]).

**Cliente:** a troca em `src/views/AdminSettings.jsx` (chamar `registrar_configuracao` em vez do `auditLog` direto) **não entra no diff do 1b** que está em QA, porque reabriria a revisão. Vira **commit próprio**, logo depois do 1b, mas precisa sair no **mesmo deploy de front em produção** que o 1b. Se ficasse para trás não quebraria nada (a policy antiga ainda cobre), mas juntar num deploy só é mais simples de rastrear, e foi o que o Rodrigo pediu.

## 1c-b — restritiva (só depois do front confirmado no ar)
Texto exato da v1 (seções 1-3), sem mudança na v2: só o momento de aplicação mudou.

### 1) Migration: remove policies antigas, aperta leitura de `audit_logs`, troca clipes
Nomes exatos do `schema.sql` (o Tabela confere contra o HML antes, ver abaixo):

```sql
begin;

-- ---------------------------------------------------- remove escrita antiga (authenticated)
drop policy if exists "escrita admin players" on public.players;
drop policy if exists "escrita admin matches" on public.matches;
drop policy if exists "escrita admin audit_logs" on public.audit_logs;
drop policy if exists "escrita admin pool_tables" on public.pool_tables;
drop policy if exists "escrita admin attendance" on public.attendance;

-- ---------------------------------------------------- audit_logs: leitura só admin
drop policy if exists "leitura admin audit_logs" on public.audit_logs;
create policy "leitura admin audit_logs"
  on public.audit_logs for select
  using (public.has_role('admin'));

-- ---------------------------------------------------- match_clips: escrita só gestor_partida+
drop policy if exists "escrita admin match_clips" on public.match_clips;
create policy "escrita gestor match_clips"
  on public.match_clips for all
  using (public.has_role('gestor_partida'))
  with check (public.has_role('gestor_partida'));

-- ---------------------------------------------------- storage.objects (bucket match-clips): idem
drop policy if exists "escrita admin match clip files" on storage.objects;
create policy "escrita gestor match clip files"
  on storage.objects for all
  using (bucket_id = 'match-clips' and public.has_role('gestor_partida'))
  with check (bucket_id = 'match-clips' and public.has_role('gestor_partida'));

commit;
```

A leitura pública (`leitura publica players/matches/match_clips/pool_tables/attendance`, todas `using (true)`) **não muda aqui**: fecha só na Fase 2, como combinado.

### 2) Grants: `revoke` além das policies (defesa em profundidade)
Revogar INSERT/UPDATE/DELETE de `anon`/`authenticated` nas **5 tabelas que ficam sem policy de escrita nenhuma**. Não em `profiles` (já feito no 1a), não em `match_clips`/`storage.objects` (essas mantêm uma policy de escrita real, que depende do grant continuar existindo).

```sql
revoke insert, update, delete, truncate, references, trigger
  on public.players, public.matches, public.audit_logs, public.pool_tables, public.attendance
  from anon, authenticated;
```

**Por que não quebra nada** (confirmado contra o achado do Tabela no 1a: todas as tabelas são donas de `postgres`, nenhuma força RLS, `postgres` tem BYPASSRLS):
- **RPCs** rodam `security definer` como `postgres`, que ignora RLS e grants de outras roles por ser dono/bypass. Revogar grant de `authenticated` não toca nisso.
- **Realtime** (`postgres_changes`) autoriza pela policy de SELECT, não pelos grants de escrita.
- **Storage** não é tocado pelo revoke.
- **Ganho real:** hoje, sem policy mas com grant, uma RLS desabilitada por engano (`alter table matches disable row level security`) devolveria escrita total a qualquer autenticado. Sem o grant, essa falha não reabre nada: o Postgres nega no nível de privilégio antes de chegar na RLS.

### 3) Rollback (comentado na própria migration)
```sql
-- ROLLBACK — descomentar e rodar se o 1c precisar voltar atrás.
-- begin;
-- grant insert, update, delete on public.players, public.matches, public.audit_logs, public.pool_tables, public.attendance to authenticated;
--
-- create policy "escrita admin players" on public.players for all
--   using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
-- create policy "escrita admin matches" on public.matches for all
--   using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
-- create policy "escrita admin audit_logs" on public.audit_logs for insert
--   with check (auth.role() = 'authenticated');
-- create policy "escrita admin pool_tables" on public.pool_tables for all
--   using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
-- create policy "escrita admin attendance" on public.attendance for all
--   using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
--
-- drop policy if exists "leitura admin audit_logs" on public.audit_logs;
-- create policy "leitura admin audit_logs" on public.audit_logs for select
--   using (auth.role() = 'authenticated');
--
-- drop policy if exists "escrita gestor match_clips" on public.match_clips;
-- create policy "escrita admin match_clips" on public.match_clips for all
--   using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
--
-- drop policy if exists "escrita gestor match clip files" on storage.objects;
-- create policy "escrita admin match clip files" on storage.objects for all
--   using (bucket_id = 'match-clips' and auth.role() = 'authenticated')
--   with check (bucket_id = 'match-clips' and auth.role() = 'authenticated');
-- commit;
```

O rollback **não** desfaz a `registrar_configuracao` (RPC aditiva, não precisa reverter) nem o client (esse é `git revert` do front, não SQL).

### Antes de escrever os `drop policy`: conferir os nomes contra o HML
Pedido do Rodrigo na v2. Os nomes acima vêm do `schema.sql`, que pode ter divergido do que está de fato aplicado:

```sql
select schemaname, tablename, policyname
from pg_policies
where tablename in ('players','matches','audit_logs','pool_tables','attendance','match_clips','objects');
```

## Verificações
**Tabela, antes de abrir para o Efeito:**
- **1c-a:** alternar um toggle em `AdminSettings` como admin grava `settings_updated` via `registrar_configuracao`, não mais por insert direto; `actor_id`/`actor_email` batem com o JWT de quem clicou. Escrita direta nas 5 tabelas **ainda funciona** nessa janela (esperado, é aditiva).
- **1c-b:** grep com **zero** `.insert(`/`.update(`/`.delete(`/`.upsert(` em `supabaseRepository.js` para as 5 tabelas e `audit_logs`, sem exceção (o 1b ainda deixava `AdminSettings.jsx:15`; o 1c fecha isso).
- Escrita direta falha para **todo mundo, inclusive admin**: `sb.from('matches').update(...)` e nas outras 4 tabelas, fora de RPC, nos 3 papéis, com 403 ou permission denied nos 3. Não só nos não-admin: agora não existe policy nenhuma de escrita, nem para admin.
- RPCs seguem funcionando nos 3 papéis (rodam como `postgres`, a remoção de policy não pode afetá-las).
- Clipes: conta `gestor_partida` consegue INSERT em `match_clips` **e** upload no bucket `match-clips`; conta `membro` falha nos dois.
- `audit_logs`: `membro`/`gestor_partida` não conseguem `select` (antes conseguiam); `admin` consegue.

**Efeito, roteiro:**
- App inteiro, 3 papéis, sem regressão visual (como no 1b: só a mensagem de erro muda, e só nos casos de escrita negada que já existiam).
- Aba de logs (admin) continua mostrando tudo.
- Toggle de configuração ainda mostra "Configuração salva" e loga certo.
- Qualquer escrita direta pelo console do navegador nos 3 papéis dá 403 em todos.

## Risco aceito pelo Rodrigo (registrar, não bloqueia)
Aba antiga aberta (celular esquecido no bar, tablet que não recarrega) continua rodando o front anterior até alguém dar refresh. Depois do 1c-b em produção, qualquer escrita dessa aba leva **403**, mesmo sendo admin: a policy não existe mais e esse front não sabe chamar RPC. Como o front novo (1b + troca do AdminSettings) sobe **antes** do 1c-b, o cenário só atinge quem ficou com aba aberta desde **antes do deploy do 1b**. Mesmo assim: **avisar a galera para recarregar o app no dia do deploy de produção.**

## Ordem de deploy final em produção
```
1a (20260930_add_user_roles)
→ 20260930_rpc_ajustes_1b
→ 1c-a (RPC registrar_configuracao)
→ deploy do front (1b + troca do AdminSettings, commits separados, mesmo deploy)
→ confirmar no ar
→ 1c-b (policies e grants)
```

## O que o 1c fecha
- [[AUD-01 Cadastro aberto concede escrita total|AUD-01]]: com a 1c-b, cadastro não dá mais escrita; status muda para `corrigido` no commit que aplicar.
- [[AUD-06 Perda de bolas no ball_log|AUD-06]]: a porta de UPDATE direto em `matches` fecha; status muda para `corrigido`.

## Linha do tempo
- **2026-09-30** — Mira envia a v1 ao Pessoal. Rodrigo aprova com o ajuste de sequência; Mira fecha a v2. Sem despacho: aguarda commit do 1b.
- **2026-09-30** — Mira repassa o SQL exato da v1 (seções 1-3); registrado nesta nota. Contrato completo.

Relacionado: [[2026-09-30 - Plano AUTH-01 login e papeis]] · [[2026-09-30 - Fase 1b client migra para RPC]] · [[AUTH-01 Login por usuário e papéis]] · [[Segurança e RLS]] · [[Diario de Trabalho]]
