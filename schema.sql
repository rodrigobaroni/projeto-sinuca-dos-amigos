-- ============================================================
--  PLACAR DA SINUCA — schema do banco (Supabase / Postgres)
--  Cole TODO este conteudo no SQL Editor do Supabase e clique RUN.
-- ============================================================

-- Tabela de jogadores -----------------------------------------
create table if not exists players (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  created_at  timestamptz not null default now()
);

-- Tabela de partidas ------------------------------------------
-- Cada linha = um jogo 1v1 com vencedor definido.
-- ball_log guarda a ordem das bolas (opcional): lista de
--   { "n": 1, "ball": "7", "by": "<uuid-do-jogador>" }
create table if not exists matches (
  id          uuid primary key default gen_random_uuid(),
  played_at   timestamptz not null default now(),
  ended_at    timestamptz,
  player_a    uuid not null references players(id) on delete cascade,
  player_b    uuid not null references players(id) on delete cascade,
  winner_id   uuid references players(id) on delete cascade,
  mode        text not null default '1x1' check (mode in ('1x1', '2x2')),
  team_a      jsonb,
  team_b      jsonb,
  winner_side text check (winner_side in ('a', 'b')),
  breaker_id  uuid references players(id) on delete set null,
  status      text not null default 'finished' check (status in ('live', 'finished')),
  ball_log    jsonb not null default '[]'::jsonb,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint matches_distinct_players check (player_a <> player_b),
  constraint matches_winner_participates check (
    winner_id is null or winner_id = player_a or winner_id = player_b
  ),
  constraint matches_finished_has_winner check (
    status <> 'finished' or winner_id is not null or winner_side is not null
  )
);

-- Migração segura para bancos criados com a versão HTML inicial.
alter table matches add column if not exists status text not null default 'finished';
alter table matches add column if not exists updated_at timestamptz not null default now();
alter table matches add column if not exists ended_at timestamptz;
alter table matches add column if not exists mode text not null default '1x1';
alter table matches add column if not exists team_a jsonb;
alter table matches add column if not exists team_b jsonb;
alter table matches add column if not exists winner_side text;
alter table matches add column if not exists breaker_id uuid references players(id) on delete set null;
alter table matches alter column winner_id drop not null;
update matches
set winner_side = case when winner_id = player_a then 'a' when winner_id = player_b then 'b' end
where winner_side is null and winner_id is not null;
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'matches_status_check'
  ) then
    alter table matches add constraint matches_status_check check (status in ('live', 'finished'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'matches_distinct_players'
  ) then
    alter table matches add constraint matches_distinct_players check (player_a <> player_b);
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'matches_winner_participates'
  ) then
    alter table matches add constraint matches_winner_participates check (
      winner_id is null or winner_id = player_a or winner_id = player_b
    );
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'matches_finished_has_winner'
  ) then
    alter table matches add constraint matches_finished_has_winner check (
      status <> 'finished' or winner_id is not null or winner_side is not null
    );
  end if;
end $$;

alter table matches drop constraint if exists matches_finished_has_winner;
alter table matches add constraint matches_finished_has_winner check (
  status <> 'finished' or winner_id is not null or winner_side is not null
);
alter table matches drop constraint if exists matches_mode_check;
alter table matches add constraint matches_mode_check check (mode in ('1x1', '2x2'));
alter table matches drop constraint if exists matches_winner_side_check;
alter table matches add constraint matches_winner_side_check check (winner_side is null or winner_side in ('a', 'b'));
alter table matches drop constraint if exists matches_team_shape_check;
alter table matches add constraint matches_team_shape_check check (
  mode = '1x1'
  or (
    jsonb_typeof(team_a) = 'array' and jsonb_array_length(team_a) = 2
    and jsonb_typeof(team_b) = 'array' and jsonb_array_length(team_b) = 2
    and team_a->>0 <> team_a->>1
    and team_b->>0 <> team_b->>1
    and team_a->>0 <> team_b->>0 and team_a->>0 <> team_b->>1
    and team_a->>1 <> team_b->>0 and team_a->>1 <> team_b->>1
  )
);

create index if not exists matches_played_at_idx on matches (played_at desc);

-- Antes só existia uma mesa de sinuca, então só podia haver 1 partida "live"
-- por vez. Hoje há mais de uma mesa, então essa trava foi removida (o app
-- passou a suportar múltiplas partidas ao vivo simultâneas).
drop index if exists matches_single_live_idx;

-- Realtime na tabela matches: cada tela (por mesa) reflete o que acontece
-- nas outras sem precisar de reload manual.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'matches'
  ) then
    alter publication supabase_realtime add table public.matches;
  end if;
end $$;

-- clock_timestamp(), nao now(): updated_at e a versao que o client compara
-- (upsertBy newerBy, src/domain/match.js). now() e o inicio da transacao e
-- nao e causal - quem esperou o lock da linha commitava por ultimo com
-- carimbo menor (achado do Prumo, AUTH-01 1b). clock_timestamp() roda no
-- trigger, ja com o lock, entao e monotonico por linha.
create or replace function touch_matches_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end;
$$;

drop trigger if exists matches_touch_updated_at on matches;
create trigger matches_touch_updated_at
  before update on matches
  for each row
  execute function touch_matches_updated_at();

-- Logs de auditoria ------------------------------------------
-- Registra ações administrativas relevantes: jogadores,
-- partidas, configurações e eventos da partida ao vivo.
create table if not exists audit_logs (
  id            uuid primary key default gen_random_uuid(),
  actor_id      uuid,
  actor_email   text not null default 'admin',
  action        text not null,
  entity_type   text not null,
  entity_id     text,
  message       text not null,
  metadata      jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

create index if not exists audit_logs_created_at_idx on audit_logs (created_at desc);
create index if not exists audit_logs_actor_email_idx on audit_logs (actor_email);

-- Clipes de partidas -----------------------------------------
-- Arquivos gravados pelo app iOS e vinculados a uma partida.
create table if not exists match_clips (
  id                uuid primary key default gen_random_uuid(),
  match_id          uuid not null references matches(id) on delete cascade,
  storage_path      text not null,
  duration_seconds  int not null check (duration_seconds > 0),
  label             text,
  file_name         text,
  mime_type         text not null default 'video/mp4',
  created_by        uuid,
  created_at        timestamptz not null default now()
);

create index if not exists match_clips_match_id_idx on match_clips (match_id);
create index if not exists match_clips_created_at_idx on match_clips (created_at desc);

-- Bucket publico para download/visualização dos clipes no web app.
insert into storage.buckets (id, name, public)
values ('match-clips', 'match-clips', true)
on conflict (id) do update set public = true;

-- Mesas de sinuca -----------------------------------------------
-- As mesas moram no banco, nao no localStorage, porque a fila e
-- compartilhada: se o nome fosse local, um segundo aparelho mostraria
-- "mesa 1" enquanto o primeiro mostra "mesa do fundo". O flag active e
-- como se diz "hoje e noite de mesa so" - com uma mesa ativa, a regra
-- de nao voltar pra mesa onde perdeu se desliga sozinha.
create table if not exists pool_tables (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  sort_order integer not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pool_tables_name_not_blank check (btrim(name) <> '')
);

create unique index if not exists pool_tables_name_idx on pool_tables (lower(btrim(name)));

-- Presença da noite ----------------------------------------------
-- Uma linha por pessoa por noite. enqueued_at E a posicao na fila:
-- chegou, carimba; perdeu, recarimba e volta pro fim. Sem coluna de
-- posicao numerica, entao nao ha renumeracao nem duas linhas brigando
-- pelo mesmo lugar.
--
-- left_at preenchido = foi embora, sai da fila. Voltou? Limpa left_at
-- e recarimba enqueued_at.
--
-- game_day e a chave 'YYYY-MM-DD' do dia de jogatina (12h as 12h),
-- calculada no app por gameDayKey() em src/utils/date.js - nao e a
-- data de calendario.
create table if not exists attendance (
  id          uuid primary key default gen_random_uuid(),
  game_day    text not null,
  player_id   uuid not null references players(id) on delete cascade,
  arrived_at  timestamptz not null default now(),
  enqueued_at timestamptz not null default now(),
  left_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint attendance_game_day_format check (game_day ~ '^\d{4}-\d{2}-\d{2}$'),
  constraint attendance_unique_player_per_day unique (game_day, player_id)
);

create index if not exists attendance_queue_idx on attendance (game_day, enqueued_at);

-- Mesa onde a partida foi jogada -----------------------------------
-- Nulo de proposito: as partidas que ja existem foram jogadas antes de
-- haver mesa nomeada, e preencher na marra seria inventar dado.
alter table matches add column if not exists table_id uuid references pool_tables(id) on delete set null;

create index if not exists matches_table_id_idx on matches (table_id);

-- Mesma regra de touch_matches_updated_at: clock_timestamp() para a versao
-- ser monotonica por linha (pool_tables, attendance e profiles).
create or replace function touch_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end;
$$;

drop trigger if exists pool_tables_touch_updated_at on pool_tables;
create trigger pool_tables_touch_updated_at
  before update on pool_tables
  for each row
  execute function touch_updated_at();

drop trigger if exists attendance_touch_updated_at on attendance;
create trigger attendance_touch_updated_at
  before update on attendance
  for each row
  execute function touch_updated_at();

-- Realtime: quem marca presença num aparelho tem que aparecer no outro
-- sem reload.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pool_tables'
  ) then
    alter publication supabase_realtime add table public.pool_tables;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'attendance'
  ) then
    alter publication supabase_realtime add table public.attendance;
  end if;
end $$;

-- Duas mesas pra comecar.
insert into pool_tables (name, sort_order, active)
values ('Mesa 1', 1, true), ('Mesa 2', 2, true)
on conflict do nothing;

-- ============================================================
--  RLS (Row Level Security)
--  Leitura: liberada para todos (qualquer pessoa com o link).
--  Escrita: somente usuario logado (o admin).
-- ============================================================
alter table players enable row level security;
alter table matches enable row level security;
alter table audit_logs enable row level security;
alter table match_clips enable row level security;
alter table pool_tables enable row level security;
alter table attendance enable row level security;

-- Leitura publica
drop policy if exists "leitura publica players" on players;
create policy "leitura publica players"
  on players for select using (true);

drop policy if exists "leitura publica matches" on matches;
create policy "leitura publica matches"
  on matches for select using (true);

drop policy if exists "leitura admin audit_logs" on audit_logs;
create policy "leitura admin audit_logs"
  on audit_logs for select using (auth.role() = 'authenticated');

drop policy if exists "leitura publica match_clips" on match_clips;
create policy "leitura publica match_clips"
  on match_clips for select using (true);

drop policy if exists "leitura publica pool_tables" on pool_tables;
create policy "leitura publica pool_tables"
  on pool_tables for select using (true);

drop policy if exists "leitura publica attendance" on attendance;
create policy "leitura publica attendance"
  on attendance for select using (true);

-- Escrita somente para logado (admin)
drop policy if exists "escrita admin players" on players;
create policy "escrita admin players"
  on players for all
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "escrita admin matches" on matches;
create policy "escrita admin matches"
  on matches for all
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "escrita admin audit_logs" on audit_logs;
create policy "escrita admin audit_logs"
  on audit_logs for insert
  with check (auth.role() = 'authenticated');

drop policy if exists "escrita admin match_clips" on match_clips;
create policy "escrita admin match_clips"
  on match_clips for all
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "escrita admin pool_tables" on pool_tables;
create policy "escrita admin pool_tables"
  on pool_tables for all
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "escrita admin attendance" on attendance;
create policy "escrita admin attendance"
  on attendance for all
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

-- Storage: leitura publica, escrita somente admin autenticado.
drop policy if exists "leitura publica match clip files" on storage.objects;
create policy "leitura publica match clip files"
  on storage.objects for select
  using (bucket_id = 'match-clips');

drop policy if exists "escrita admin match clip files" on storage.objects;
create policy "escrita admin match clip files"
  on storage.objects for all
  using (bucket_id = 'match-clips' and auth.role() = 'authenticated')
  with check (bucket_id = 'match-clips' and auth.role() = 'authenticated');

-- ============================================================
--  Papeis por usuario e RPCs de escrita (AUTH-01 passo 1a)
--  Mesma coisa que docs/migrations/20260930_add_user_roles.sql; o
--  porque de cada parte esta comentado la e aqui.
--  Aditivo: nao altera nenhuma policy acima.
-- ============================================================

-- ------------------------------------------------------------------ profiles
-- Uma linha por conta. player_id e opcional: nem todo jogador do ranking tem
-- conta, e nem toda conta e jogador.
create table if not exists public.profiles (
  id                    uuid primary key references auth.users(id) on delete cascade,
  role                  text not null default 'membro'
                        check (role in ('membro', 'gestor_partida', 'admin')),
  player_id             uuid references public.players(id) on delete set null,
  player_choice_skipped boolean not null default false,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

-- 1 jogador = 1 conta. No banco, e nao so no claim_player: dois cadastros
-- escolhendo o mesmo jogador ao mesmo tempo passariam os dois por um "select
-- antes de gravar". Parcial porque varias contas podem estar sem jogador.
create unique index if not exists profiles_player_id_idx
  on public.profiles (player_id)
  where player_id is not null;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row
  execute function public.touch_updated_at();

-- Sem policy de escrita de proposito: papel e vinculo so mudam pelas RPCs
-- (set_user_role, claim_player...). Com escrita direta liberada, um membro
-- faria update role = 'admin' no proprio profile.
alter table public.profiles enable row level security;

-- O Supabase concede tudo a anon/authenticated em tabela nova de public por
-- default privileges; a RLS sem policy ja barra, mas o grant fica coerente
-- com a intencao.
revoke all on public.profiles from anon;
revoke insert, update, delete, truncate, references, trigger on public.profiles from authenticated;
grant select on public.profiles to authenticated;

-- ------------------------------------------------------ helpers internos
-- Nenhum destes e chamavel pelo client (execute revogado de todo mundo no
-- fim do arquivo); existem so para as RPCs nao repetirem a mesma logica.

create or replace function public._papel_nivel(p_role text)
returns integer
language sql
immutable
set search_path = public, pg_temp
as $$
  select case p_role
    when 'membro' then 1
    when 'gestor_partida' then 2
    when 'admin' then 3
  end;
$$;

-- Espelha gameDayKey (src/utils/date.js): o dia de jogatina vai de 12h a 12h
-- no fuso do produto. Tirar 12h do horario de parede e pegar a data da o
-- mesmo resultado que "antes do meio-dia conta como o dia anterior".
create or replace function public._game_day(p_ts timestamptz)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select to_char((p_ts at time zone 'America/Sao_Paulo') - interval '12 hours', 'YYYY-MM-DD');
$$;

create or replace function public._ator_email()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    nullif(auth.jwt() ->> 'email', ''),
    (select u.email from auth.users u where u.id = auth.uid()),
    'desconhecido'
  );
$$;

create or replace function public._registrar_auditoria(
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_message text,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.audit_logs (actor_id, actor_email, action, entity_type, entity_id, message, metadata)
  values (auth.uid(), public._ator_email(), p_action, p_entity_type, p_entity_id, p_message, coalesce(p_metadata, '{}'::jsonb));
end;
$$;

create or replace function public._nome_jogador(p_player_id uuid)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce((select name from public.players where id = p_player_id), '?');
$$;

-- Mesma regra de matchSides (src/domain/match.js): no 2x2 os lados sao as
-- duplas, no 1x1 sao player_a e player_b.
create or replace function public._lado_ids(p_match public.matches, p_side text)
returns uuid[]
language sql
stable
set search_path = public, pg_temp
as $$
  select case
    when p_match.mode = '2x2' then
      coalesce(
        (select array_agg(value::uuid order by ord)
           from jsonb_array_elements_text(case when p_side = 'a' then p_match.team_a else p_match.team_b end)
                with ordinality as t(value, ord)
          where value <> ''),
        '{}'::uuid[]
      )
    when p_side = 'a' then array[p_match.player_a]
    else array[p_match.player_b]
  end;
$$;

create or replace function public._rotulo_lado(p_match public.matches, p_side text)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(string_agg(public._nome_jogador(id), ' + ' order by ord), '')
    from unnest(public._lado_ids(p_match, p_side)) with ordinality as t(id, ord);
$$;

create or replace function public._rotulo_partida(p_match public.matches)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select public._rotulo_lado(p_match, 'a') || ' x ' || public._rotulo_lado(p_match, 'b');
$$;

create or replace function public._nomes_partida(p_match public.matches)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(public._nome_jogador(id) order by ord), '[]'::jsonb)
    from unnest(public._lado_ids(p_match, 'a') || public._lado_ids(p_match, 'b')) with ordinality as t(id, ord);
$$;

-- Renumera o campo n (1..N) na ordem atual do log, como o client faz com
-- .map((entry, index) => ({ ...entry, n: index + 1 })).
create or replace function public._renumerar_log(p_log jsonb)
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $$
  select coalesce(
    jsonb_agg(entry || jsonb_build_object('n', ord) order by ord),
    '[]'::jsonb
  )
  from jsonb_array_elements(coalesce(p_log, '[]'::jsonb)) with ordinality as t(entry, ord);
$$;

-- Partida travada (for update) para as RPCs que reescrevem ball_log: duas
-- anotacoes simultaneas na mesma partida passam a ser serializadas pelo
-- banco em vez de uma apagar a outra.
create or replace function public._partida_ao_vivo(p_match_id uuid)
returns public.matches
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_match public.matches;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'partida_inexistente';
  end if;
  if v_match.status <> 'live' then
    raise exception 'partida_nao_ao_vivo';
  end if;
  return v_match;
end;
$$;

-- ------------------------------------------------------ has_role / require_role
-- coalesce(..., false) e o que importa aqui: conta sem profile (ou chamada
-- sem sessao) faria o exists/comparacao virar NULL, e "if not NULL" nao
-- dispara o raise - o check passaria direto.
create or replace function public.has_role(min_role text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_min integer := public._papel_nivel(min_role);
begin
  if v_min is null then
    raise exception 'papel_invalido';
  end if;
  return coalesce(
    (select public._papel_nivel(p.role) >= v_min
       from public.profiles p
      where p.id = auth.uid()),
    false
  );
end;
$$;

create or replace function public.require_role(min_role text)
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_role(min_role) then
    -- 42501 = insufficient_privilege: o PostgREST devolve 403, nao 400.
    raise exception 'papel_insuficiente' using errcode = '42501';
  end if;
end;
$$;

-- Leitura do profile: qualquer usuario logado le todos (papel e jogador
-- vinculado dos outros sao visiveis a todo mundo logado, decisao do Rodrigo
-- no AUTH-01), igual as demais tabelas. Anonimo nao le: sem grant de select.
drop policy if exists "leitura propria ou admin profiles" on public.profiles;
drop policy if exists "leitura autenticada profiles" on public.profiles;
create policy "leitura autenticada profiles"
  on public.profiles for select
  using (auth.role() = 'authenticated');

-- ------------------------------------------------------ cadastro -> profile
-- Todo cadastro novo nasce membro, sem jogador. Vinculo com jogador e passo
-- 2 (claim_player / admin_set_player_link), nunca aqui.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, role)
  values (new.id, 'membro')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- ================================================================== RPCs

-- ------------------------------------------------------ vinculo e papel

create or replace function public.claim_player(p_player_id uuid)
returns public.profiles
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile public.profiles;
begin
  perform public.require_role('membro');

  select * into v_profile from public.profiles where id = auth.uid() for update;
  if not found then
    raise exception 'perfil_inexistente';
  end if;
  if not exists (select 1 from public.players where id = p_player_id) then
    raise exception 'jogador_inexistente';
  end if;
  if v_profile.player_id = p_player_id then
    return v_profile;
  end if;
  -- Trocar de jogador depois de vinculado e decisao do admin
  -- (admin_set_player_link), senao qualquer um "vira" outro jogador.
  if v_profile.player_id is not null then
    raise exception 'ja_vinculado';
  end if;

  begin
    update public.profiles
       set player_id = p_player_id, player_choice_skipped = false
     where id = auth.uid()
     returning * into v_profile;
  exception when unique_violation then
    raise exception 'jogador_indisponivel';
  end;

  perform public._registrar_auditoria(
    'player_claimed', 'profile', auth.uid()::text,
    public._ator_email() || ' se vinculou ao jogador ' || public._nome_jogador(p_player_id),
    jsonb_build_object('playerId', p_player_id, 'playerName', public._nome_jogador(p_player_id))
  );
  return v_profile;
end;
$$;

create or replace function public.skip_player_claim()
returns public.profiles
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile public.profiles;
begin
  perform public.require_role('membro');

  update public.profiles
     set player_choice_skipped = true
   where id = auth.uid()
   returning * into v_profile;
  if not found then
    raise exception 'perfil_inexistente';
  end if;

  perform public._registrar_auditoria(
    'player_claim_skipped', 'profile', auth.uid()::text,
    public._ator_email() || ' pulou a escolha de jogador',
    '{}'::jsonb
  );
  return v_profile;
end;
$$;

-- p_player_id nulo desfaz o vinculo.
create or replace function public.admin_set_player_link(p_user_id uuid, p_player_id uuid)
returns public.profiles
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_previous uuid;
  v_profile public.profiles;
begin
  perform public.require_role('admin');

  select player_id into v_previous from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'perfil_inexistente';
  end if;
  if p_player_id is not null and not exists (select 1 from public.players where id = p_player_id) then
    raise exception 'jogador_inexistente';
  end if;

  begin
    update public.profiles
       set player_id = p_player_id
     where id = p_user_id
     returning * into v_profile;
  exception when unique_violation then
    raise exception 'jogador_indisponivel';
  end;

  perform public._registrar_auditoria(
    'player_link_set', 'profile', p_user_id::text,
    public._ator_email() || case
      when p_player_id is null then ' desfez o vinculo de jogador de uma conta'
      else ' vinculou uma conta ao jogador ' || public._nome_jogador(p_player_id)
    end,
    jsonb_build_object('userId', p_user_id, 'playerId', p_player_id, 'previousPlayerId', v_previous)
  );
  return v_profile;
end;
$$;

-- Recusa trocar o proprio papel, e isso sozinho nao basta: dois admins se
-- rebaixando um ao outro ao mesmo tempo (A rebaixa B enquanto B rebaixa A)
-- passariam os dois pelo require_role, cada um com o outro ainda admin, e o
-- sistema terminaria sem admin nenhum.
--
-- Serializado por advisory lock transacional GLOBAL, tomado ANTES do
-- require_role. Escolhido em vez de "select ... for update nas linhas admin"
-- porque o lock de linha so protege a contagem: o require_role do segundo
-- ja teria rodado antes do lock, entao um admin recem-rebaixado ainda
-- concluiria a chamada dele. Com o advisory lock primeiro, o segundo espera
-- o primeiro commitar e so entao checa o proprio papel - em READ COMMITTED
-- cada comando ve um snapshot novo, entao ele ja se enxerga rebaixado e leva
-- papel_insuficiente. Custo: trocas de papel nao rodam em paralelo, o que e
-- irrelevante para uma operacao rara de admin.
--
-- A contagem de 'ultimo_admin' depois do lock e defesa em profundidade: com
-- a trava acima e o bloqueio de auto-rebaixamento ela nao deveria disparar,
-- mas garante a invariante mesmo se alguma dessas duas regras mudar.
--
-- set_user_role e a unica RPC que muda role. Nenhuma RPC apaga ou desativa
-- conta; apagar usuario pelo dashboard (on delete cascade) fica fora daqui.
create or replace function public.set_user_role(p_user_id uuid, p_role text)
returns public.profiles
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_previous text;
  v_profile public.profiles;
begin
  -- Constante arbitraria, exclusiva desta trava (data do AUTH-01 + 1).
  perform pg_advisory_xact_lock(202609301);
  perform public.require_role('admin');

  if p_user_id = auth.uid() then
    raise exception 'nao_pode_alterar_proprio_papel';
  end if;
  if public._papel_nivel(p_role) is null then
    raise exception 'papel_invalido';
  end if;

  select role into v_previous from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'perfil_inexistente';
  end if;
  if v_previous = 'admin' and p_role <> 'admin'
     and not exists (select 1 from public.profiles where role = 'admin' and id <> p_user_id) then
    raise exception 'ultimo_admin';
  end if;

  update public.profiles
     set role = p_role
   where id = p_user_id
   returning * into v_profile;

  perform public._registrar_auditoria(
    'user_role_set', 'profile', p_user_id::text,
    public._ator_email() || ' alterou o papel de uma conta de ' || v_previous || ' para ' || p_role,
    jsonb_build_object('userId', p_user_id, 'role', p_role, 'previousRole', v_previous)
  );
  return v_profile;
end;
$$;

-- ------------------------------------------------------ jogadores

-- Nome unico sem diferenciar maiuscula nem espaco nas pontas, garantido no
-- banco: a checagem "select antes do insert" das RPCs abaixo sozinha deixa
-- dois cadastros simultaneos de "Joao" e "joao" passarem. Mesma expressao
-- do indice de pool_tables. Producao conferida sem duplicata nessa chave em
-- 2026-09-30 (senao a criacao do indice falharia).
create unique index if not exists players_name_lower_idx on public.players (lower(btrim(name)));

-- Nome repetido (sem diferenciar maiuscula) devolve o jogador existente sem
-- erro, igual addPlayer em src/App.jsx hoje - inclusive quando o repetido
-- chega por corrida (unique_violation do indice acima): o outro cadastro
-- venceu, e devolver o jogador dele e o mesmo resultado do caso sem corrida.
create or replace function public.criar_jogador(p_nome text)
returns public.players
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_nome text := btrim(coalesce(p_nome, ''));
  v_player public.players;
begin
  perform public.require_role('admin');

  if v_nome = '' then
    raise exception 'nome_vazio';
  end if;

  select * into v_player from public.players where lower(btrim(name)) = lower(v_nome) limit 1;
  if found then
    return v_player;
  end if;

  begin
    insert into public.players (name) values (v_nome) returning * into v_player;
  exception when unique_violation then
    -- Comando novo = snapshot novo: a linha de quem venceu a corrida ja e
    -- visivel aqui.
    select * into v_player from public.players where lower(btrim(name)) = lower(v_nome) limit 1;
    if found then
      return v_player;
    end if;
    raise exception 'jogador_ja_existe' using errcode = '23505';
  end;

  perform public._registrar_auditoria(
    'player_created', 'player', v_player.id::text,
    public._ator_email() || ' adicionou o jogador ' || v_player.name,
    jsonb_build_object('player', to_jsonb(v_player))
  );
  return v_player;
end;
$$;

create or replace function public.editar_jogador(p_player_id uuid, p_nome text)
returns public.players
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_nome text := btrim(coalesce(p_nome, ''));
  v_previous text;
  v_player public.players;
begin
  perform public.require_role('admin');

  if v_nome = '' then
    raise exception 'nome_vazio';
  end if;

  select name into v_previous from public.players where id = p_player_id for update;
  if not found then
    raise exception 'jogador_inexistente';
  end if;
  if exists (select 1 from public.players where id <> p_player_id and lower(btrim(name)) = lower(v_nome)) then
    raise exception 'jogador_ja_existe' using errcode = '23505';
  end if;

  -- O exists acima da a mensagem no caso comum; a corrida (dois jogadores
  -- renomeados pro mesmo nome ao mesmo tempo) cai no indice unico.
  begin
    update public.players set name = v_nome where id = p_player_id returning * into v_player;
  exception when unique_violation then
    raise exception 'jogador_ja_existe' using errcode = '23505';
  end;

  perform public._registrar_auditoria(
    'player_updated', 'player', v_player.id::text,
    public._ator_email() || ' alterou o jogador para ' || v_player.name,
    jsonb_build_object('player', to_jsonb(v_player), 'previousName', v_previous)
  );
  return v_player;
end;
$$;

-- ------------------------------------------------------ mesas
-- Nome duplicado sai com errcode 23505, o mesmo do indice unico: o
-- isDuplicateTableNameError de TablesAdmin.jsx continua reconhecendo.

create or replace function public.criar_mesa(p_nome text, p_sort_order integer default 0)
returns public.pool_tables
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_nome text := btrim(coalesce(p_nome, ''));
  v_table public.pool_tables;
begin
  perform public.require_role('admin');

  if v_nome = '' then
    raise exception 'nome_vazio';
  end if;

  begin
    insert into public.pool_tables (name, sort_order)
    values (v_nome, coalesce(p_sort_order, 0))
    returning * into v_table;
  exception when unique_violation then
    raise exception 'mesa_ja_existe' using errcode = '23505';
  end;

  perform public._registrar_auditoria(
    'table_created', 'table', v_table.id::text,
    public._ator_email() || ' criou a mesa ' || v_table.name,
    jsonb_build_object('table', to_jsonb(v_table))
  );
  return v_table;
end;
$$;

-- p_sort_order nulo mantem a ordem atual (renomear nao mexe na posicao).
create or replace function public.editar_mesa(p_mesa_id uuid, p_nome text, p_sort_order integer default null)
returns public.pool_tables
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_nome text := btrim(coalesce(p_nome, ''));
  v_previous public.pool_tables;
  v_table public.pool_tables;
begin
  perform public.require_role('admin');

  if v_nome = '' then
    raise exception 'nome_vazio';
  end if;

  select * into v_previous from public.pool_tables where id = p_mesa_id for update;
  if not found then
    raise exception 'mesa_inexistente';
  end if;

  begin
    update public.pool_tables
       set name = v_nome, sort_order = coalesce(p_sort_order, sort_order)
     where id = p_mesa_id
     returning * into v_table;
  exception when unique_violation then
    raise exception 'mesa_ja_existe' using errcode = '23505';
  end;

  perform public._registrar_auditoria(
    'table_updated', 'table', v_table.id::text,
    public._ator_email() || ' renomeou a mesa ' || v_previous.name || ' para ' || v_table.name,
    jsonb_build_object('table', to_jsonb(v_table), 'previousName', v_previous.name, 'previousSortOrder', v_previous.sort_order)
  );
  return v_table;
end;
$$;

create or replace function public.apagar_mesa(p_mesa_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_table public.pool_tables;
begin
  perform public.require_role('admin');

  delete from public.pool_tables where id = p_mesa_id returning * into v_table;
  if not found then
    raise exception 'mesa_inexistente';
  end if;

  perform public._registrar_auditoria(
    'table_deleted', 'table', v_table.id::text,
    public._ator_email() || ' removeu a mesa ' || v_table.name,
    jsonb_build_object('table', to_jsonb(v_table))
  );
end;
$$;

create or replace function public.ativar_mesa(p_mesa_id uuid, p_active boolean)
returns public.pool_tables
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_table public.pool_tables;
begin
  perform public.require_role('admin');

  if p_active is null then
    raise exception 'valor_invalido';
  end if;

  update public.pool_tables set active = p_active where id = p_mesa_id returning * into v_table;
  if not found then
    raise exception 'mesa_inexistente';
  end if;

  perform public._registrar_auditoria(
    'table_updated', 'table', v_table.id::text,
    public._ator_email() || case when v_table.active then ' ativou' else ' desativou' end || ' a mesa ' || v_table.name,
    jsonb_build_object('table', to_jsonb(v_table))
  );
  return v_table;
end;
$$;

-- ------------------------------------------------------ presenca
-- Mesmo primitivo de enqueuePlayer (supabaseRepository.js): upsert que
-- limpa left_at e recarimba enqueued_at (vai pro fim da fila), preservando
-- arrived_at no conflito. A diferenca e que o carimbo agora e do relogio do
-- banco, nao do aparelho - some a inversao de posicao por relogio
-- dessincronizado registrada no AUD-06.

create or replace function public.marcar_chegada(p_player_id uuid, p_game_day text)
returns public.attendance
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.attendance;
begin
  perform public.require_role('admin');

  if p_game_day is null or p_game_day !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'dia_invalido';
  end if;
  if not exists (select 1 from public.players where id = p_player_id) then
    raise exception 'jogador_inexistente';
  end if;

  insert into public.attendance (game_day, player_id, enqueued_at, left_at)
  values (p_game_day, p_player_id, clock_timestamp(), null)
  on conflict (game_day, player_id)
  do update set enqueued_at = excluded.enqueued_at, left_at = null
  returning * into v_row;

  perform public._registrar_auditoria(
    'player_arrived', 'attendance', v_row.id::text,
    public._ator_email() || ' colocou ' || public._nome_jogador(p_player_id) || ' na fila',
    jsonb_build_object('attendance', to_jsonb(v_row), 'playerName', public._nome_jogador(p_player_id))
  );
  return v_row;
end;
$$;

create or replace function public.marcar_saida(p_player_id uuid, p_game_day text)
returns public.attendance
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.attendance;
begin
  perform public.require_role('admin');

  update public.attendance
     set left_at = clock_timestamp()
   where game_day = p_game_day and player_id = p_player_id
   returning * into v_row;
  if not found then
    raise exception 'presenca_inexistente';
  end if;

  perform public._registrar_auditoria(
    'player_departed', 'attendance', v_row.id::text,
    public._ator_email() || ' marcou a saida de ' || public._nome_jogador(p_player_id),
    jsonb_build_object('attendance', to_jsonb(v_row), 'playerName', public._nome_jogador(p_player_id))
  );
  return v_row;
end;
$$;

-- ------------------------------------------------------ partida ao vivo

-- ------------------------------------------------------ uma partida ao vivo por mesa
create unique index if not exists matches_table_live_idx
  on public.matches (table_id)
  where status = 'live';

-- ------------------------------------------------------ iniciar_partida -> matches
drop function if exists public.iniciar_partida(text, uuid, uuid, uuid[], uuid[], uuid, uuid, timestamptz);

-- Espelha o insert do StartMatchPanel (AdminView.jsx): no 2x2 as duplas vao
-- em team_a/team_b e player_a/player_b sao os primeiros de cada dupla.
-- p_played_at existe porque o painel permite lancar partida retroativa.
create or replace function public.iniciar_partida(
  p_mode text,
  p_player_a uuid,
  p_player_b uuid,
  p_team_a uuid[] default null,
  p_team_b uuid[] default null,
  p_table_id uuid default null,
  p_breaker_id uuid default null,
  p_played_at timestamptz default now()
)
returns public.matches
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_mode text := coalesce(p_mode, '1x1');
  v_ids uuid[];
  v_breaker uuid := coalesce(p_breaker_id, p_player_a);
  v_match public.matches;
begin
  perform public.require_role('gestor_partida');

  if v_mode not in ('1x1', '2x2') then
    raise exception 'modo_invalido';
  end if;
  if p_player_a is null or p_player_b is null or p_player_a = p_player_b then
    raise exception 'jogadores_invalidos';
  end if;

  if v_mode = '2x2' then
    if coalesce(cardinality(p_team_a), 0) <> 2 or coalesce(cardinality(p_team_b), 0) <> 2
       or array_position(p_team_a, null) is not null or array_position(p_team_b, null) is not null
       or not (p_player_a = any(p_team_a)) or not (p_player_b = any(p_team_b)) then
      raise exception 'dupla_invalida';
    end if;
    v_ids := p_team_a || p_team_b;
  else
    if p_team_a is not null or p_team_b is not null then
      raise exception 'dupla_invalida';
    end if;
    v_ids := array[p_player_a, p_player_b];
  end if;

  if (select count(distinct id) from unnest(v_ids) as t(id)) <> cardinality(v_ids) then
    raise exception 'jogadores_invalidos';
  end if;
  if (select count(*) from public.players where id = any(v_ids)) <> cardinality(v_ids) then
    raise exception 'jogador_inexistente';
  end if;
  if not (v_breaker = any(v_ids)) then
    raise exception 'quebra_invalida';
  end if;
  if p_table_id is not null and not exists (select 1 from public.pool_tables where id = p_table_id) then
    raise exception 'mesa_inexistente';
  end if;

  -- matches_table_live_idx: duas partidas ao vivo na mesma mesa caem aqui,
  -- inclusive as que chegam na mesma fracao de segundo (a checagem "mesa
  -- livre" do client nao enxerga a outra a tempo).
  begin
    insert into public.matches (
      mode, player_a, player_b, breaker_id, team_a, team_b, table_id, played_at, ball_log, status
    )
    values (
      v_mode, p_player_a, p_player_b, v_breaker,
      case when v_mode = '2x2' then to_jsonb(p_team_a) end,
      case when v_mode = '2x2' then to_jsonb(p_team_b) end,
      p_table_id, coalesce(p_played_at, now()), '[]'::jsonb, 'live'
    )
    returning * into v_match;
  exception when unique_violation then
    raise exception 'mesa_ocupada' using errcode = '23505';
  end;

  perform public._registrar_auditoria(
    'match_started', 'match', v_match.id::text,
    public._ator_email() || ' iniciou a partida ' || public._rotulo_partida(v_match),
    jsonb_build_object('match', to_jsonb(v_match), 'players', public._nomes_partida(v_match))
  );
  return v_match;
end;
$$;

-- Validar sim, reclassificar nao: se a bola e queda ou falta (e por qual
-- motivo) depende do modo de jogo, que hoje so o client conhece (settings no
-- localStorage, AUD-08). O banco garante a forma da anotacao, nao a regra.
create or replace function public.registrar_bola(
  p_match_id uuid,
  p_ball text,
  p_player_id uuid,
  p_type text default 'pot',
  p_reason text default null,
  p_brk boolean default false
)
returns public.matches
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.matches;
  v_log jsonb;
  v_entry jsonb;
begin
  perform public.require_role('gestor_partida');

  v_match := public._partida_ao_vivo(p_match_id);

  if p_ball is null or p_ball !~ '^([1-9]|1[0-5])$' then
    raise exception 'bola_invalida';
  end if;
  if p_type is null or p_type not in ('pot', 'foul') then
    raise exception 'tipo_invalido';
  end if;
  if p_reason is not null and p_reason not in ('oponente', 'trunfo') then
    raise exception 'motivo_invalido';
  end if;
  if p_player_id is null
     or not (p_player_id = any(public._lado_ids(v_match, 'a') || public._lado_ids(v_match, 'b'))) then
    raise exception 'jogador_fora_da_partida';
  end if;

  v_log := coalesce(v_match.ball_log, '[]'::jsonb);
  -- Compara numericamente como o client (Number(entry.ball)); entradas
  -- antigas nao numericas ("branca") nunca colidem.
  if exists (
    select 1 from jsonb_array_elements(v_log) as e(entry)
     where entry ->> 'ball' ~ '^\d+$' and (entry ->> 'ball')::integer = p_ball::integer
  ) then
    raise exception 'bola_ja_anotada';
  end if;

  v_entry := jsonb_build_object('n', jsonb_array_length(v_log) + 1, 'ball', p_ball, 'by', p_player_id, 'type', p_type)
    || case when p_reason is not null then jsonb_build_object('reason', p_reason) else '{}'::jsonb end
    || case when coalesce(p_brk, false) then jsonb_build_object('brk', true) else '{}'::jsonb end;

  update public.matches
     set ball_log = v_log || jsonb_build_array(v_entry)
   where id = p_match_id
   returning * into v_match;

  perform public._registrar_auditoria(
    case when p_type = 'foul' then 'foul_logged' else 'ball_logged' end,
    'match', p_match_id::text,
    public._ator_email() || ' anotou bola ' || p_ball || ' para ' || public._nome_jogador(p_player_id)
      || ' na partida ' || public._rotulo_partida(v_match),
    jsonb_build_object('matchId', p_match_id, 'entry', v_entry, 'players', public._nomes_partida(v_match))
  );
  return v_match;
end;
$$;

-- Atalho: falta e uma anotacao de bola com type = 'foul' e motivo
-- obrigatorio. Passa pelo mesmo caminho (e pela mesma checagem de papel).
create or replace function public.registrar_falta(
  p_match_id uuid,
  p_ball text,
  p_player_id uuid,
  p_reason text
)
returns public.matches
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.require_role('gestor_partida');

  if p_reason is null then
    raise exception 'motivo_invalido';
  end if;
  return public.registrar_bola(p_match_id, p_ball, p_player_id, 'foul', p_reason, false);
end;
$$;

-- ------------------------------------------------------ remover_bola por valor
drop function if exists public.remover_bola(uuid, integer);

-- p_ball e o valor da bola ('1'..'15'), a mesma chave que o client usa para
-- achar a entrada (Number(entry.ball)). Entradas antigas nao numericas
-- ('branca') nao sao alcancaveis por aqui - nunca sao criadas por
-- registrar_bola, so existem em partidas anteriores as RPCs.
create or replace function public.remover_bola(p_match_id uuid, p_ball text)
returns public.matches
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.matches;
  v_log jsonb;
  v_removed jsonb;
  v_index integer;
begin
  perform public.require_role('gestor_partida');

  v_match := public._partida_ao_vivo(p_match_id);

  if p_ball is null or p_ball !~ '^([1-9]|1[0-5])$' then
    raise exception 'bola_invalida';
  end if;

  v_log := coalesce(v_match.ball_log, '[]'::jsonb);
  select entry, (ord - 1)::integer into v_removed, v_index
    from jsonb_array_elements(v_log) with ordinality as t(entry, ord)
   where entry ->> 'ball' ~ '^\d+$' and (entry ->> 'ball')::integer = p_ball::integer
   order by ord
   limit 1;
  if not found then
    raise exception 'bola_nao_encontrada';
  end if;

  update public.matches
     set ball_log = public._renumerar_log(v_log - v_index)
   where id = p_match_id
   returning * into v_match;

  perform public._registrar_auditoria(
    'ball_removed', 'match', p_match_id::text,
    public._ator_email() || ' removeu a bola ' || p_ball
      || ' da partida ' || public._rotulo_partida(v_match),
    jsonb_build_object('matchId', p_match_id, 'ball', p_ball, 'removedEntry', v_removed,
                       'players', public._nomes_partida(v_match))
  );
  return v_match;
end;
$$;

-- Desfaz a ultima anotacao.
create or replace function public.desfazer_jogada(p_match_id uuid)
returns public.matches
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.matches;
  v_log jsonb;
  v_removed jsonb;
begin
  perform public.require_role('gestor_partida');

  v_match := public._partida_ao_vivo(p_match_id);
  v_log := coalesce(v_match.ball_log, '[]'::jsonb);

  if jsonb_array_length(v_log) = 0 then
    raise exception 'nada_para_desfazer';
  end if;
  v_removed := v_log -> -1;

  update public.matches
     set ball_log = public._renumerar_log(v_log - (-1))
   where id = p_match_id
   returning * into v_match;

  perform public._registrar_auditoria(
    'ball_undone', 'match', p_match_id::text,
    public._ator_email() || ' desfez uma anotação de bola na partida ' || public._rotulo_partida(v_match),
    jsonb_build_object('matchId', p_match_id, 'removedEntry', v_removed, 'players', public._nomes_partida(v_match))
  );
  return v_match;
end;
$$;

-- Fecha a partida e, na mesma transacao, devolve o(s) perdedor(es) pro fim
-- da fila - porta handleMatchFinished/enqueuePlayers (AdminView.jsx +
-- useQueue.js). Atomico de proposito: hoje, se o enfileirar falha, a partida
-- fica finalizada e o perdedor fica fora da fila.
--
-- Com p_penalty_ball: fluxo da bola de castigo (finishWithPenalty) - remove
-- qualquer anotacao anterior daquela bola, anexa a de quem derrubou (queda se
-- ele e do lado vencedor, falta 'trunfo' se nao) e renumera o log.
create or replace function public.finalizar_partida(
  p_match_id uuid,
  p_winner_side text,
  p_penalty_ball text default null,
  p_penalty_by uuid default null
)
returns public.matches
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_before public.matches;
  v_match public.matches;
  v_log jsonb;
  v_loser_side text;
  v_winner_ids uuid[];
  v_loser_ids uuid[];
  v_game_day text := public._game_day(now());
  v_base timestamptz := clock_timestamp();
  v_player uuid;
  v_ord bigint;
  v_requeued uuid[] := '{}';
begin
  perform public.require_role('gestor_partida');

  v_before := public._partida_ao_vivo(p_match_id);

  if p_winner_side is null or p_winner_side not in ('a', 'b') then
    raise exception 'lado_invalido';
  end if;
  if (p_penalty_ball is null) <> (p_penalty_by is null) then
    raise exception 'castigo_incompleto';
  end if;

  v_loser_side := case when p_winner_side = 'a' then 'b' else 'a' end;
  v_winner_ids := public._lado_ids(v_before, p_winner_side);
  v_loser_ids := public._lado_ids(v_before, v_loser_side);
  v_log := coalesce(v_before.ball_log, '[]'::jsonb);

  if p_penalty_ball is not null then
    if p_penalty_ball !~ '^([1-9]|1[0-5])$' then
      raise exception 'bola_invalida';
    end if;
    if not (p_penalty_by = any(v_winner_ids || v_loser_ids)) then
      raise exception 'jogador_fora_da_partida';
    end if;
    select coalesce(jsonb_agg(entry order by ord), '[]'::jsonb) into v_log
      from jsonb_array_elements(v_log) with ordinality as t(entry, ord)
     where not (entry ->> 'ball' ~ '^\d+$' and (entry ->> 'ball')::integer = p_penalty_ball::integer);
    v_log := public._renumerar_log(v_log || jsonb_build_array(jsonb_build_object(
      'ball', p_penalty_ball,
      'by', p_penalty_by,
      'type', case when p_penalty_by = any(v_winner_ids) then 'pot' else 'foul' end,
      'reason', 'trunfo'
    )));
  end if;

  -- Mesmo patch de finishMatchPatch: no 2x2 nao ha um vencedor unico.
  update public.matches
     set winner_id = case when v_before.mode = '2x2' then null
                          when p_winner_side = 'a' then v_before.player_a
                          else v_before.player_b end,
         winner_side = p_winner_side,
         status = 'finished',
         ended_at = now(),
         ball_log = v_log
   where id = p_match_id
   returning * into v_match;

  -- Quem foi marcado como "foi embora" nesta noite nao volta ao perder
  -- (playersToReenqueue em src/domain/queue.js). Carimbos base + 1ms por
  -- posicao dao ordem deterministica entre os dois perdedores de um 2x2.
  for v_player, v_ord in
    select id, ord from unnest(v_loser_ids) with ordinality as t(id, ord)
  loop
    if exists (
      select 1 from public.attendance
       where game_day = v_game_day and player_id = v_player and left_at is not null
    ) then
      continue;
    end if;
    insert into public.attendance (game_day, player_id, enqueued_at, left_at)
    values (v_game_day, v_player, v_base + (v_ord - 1) * interval '1 millisecond', null)
    on conflict (game_day, player_id)
    do update set enqueued_at = excluded.enqueued_at, left_at = null;
    v_requeued := v_requeued || v_player;
  end loop;

  perform public._registrar_auditoria(
    'match_finished', 'match', p_match_id::text,
    public._ator_email() || ' definiu ' || public._rotulo_lado(v_match, p_winner_side)
      || ' como vencedor da partida ' || public._rotulo_partida(v_match),
    jsonb_build_object(
      'match', to_jsonb(v_before),
      'winnerSide', p_winner_side,
      'winnerName', public._rotulo_lado(v_match, p_winner_side),
      'penaltyBall', p_penalty_ball,
      'penaltyBallBy', p_penalty_by,
      'requeued', to_jsonb(v_requeued),
      'gameDay', v_game_day,
      'players', public._nomes_partida(v_match)
    )
  );
  return v_match;
end;
$$;

create or replace function public.cancelar_partida(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.matches;
begin
  perform public.require_role('gestor_partida');

  v_match := public._partida_ao_vivo(p_match_id);
  delete from public.matches where id = p_match_id;

  perform public._registrar_auditoria(
    'match_cancelled', 'match', p_match_id::text,
    public._ator_email() || ' cancelou a partida ' || public._rotulo_partida(v_match),
    jsonb_build_object('match', to_jsonb(v_match), 'players', public._nomes_partida(v_match))
  );
end;
$$;

-- So partida finalizada: ao vivo se descarta com cancelar_partida, que e
-- permissao de gestor. Apagar historico e so admin.
create or replace function public.apagar_partida(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.matches;
begin
  perform public.require_role('admin');

  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'partida_inexistente';
  end if;
  if v_match.status <> 'finished' then
    raise exception 'partida_nao_finalizada';
  end if;

  delete from public.matches where id = p_match_id;

  perform public._registrar_auditoria(
    'match_deleted', 'match', p_match_id::text,
    public._ator_email() || ' apagou a partida ' || public._rotulo_partida(v_match),
    jsonb_build_object('match', to_jsonb(v_match), 'players', public._nomes_partida(v_match))
  );
end;
$$;

-- ------------------------------------------------------ configuracoes (1c-a)
-- So o LOG de "configuracao alterada" passa pelo servidor; as configuracoes
-- em si continuam no localStorage (AUD-08). Ultima escrita direta do client
-- que sobrava depois do 1b. Ver docs/migrations/20260930_add_registrar_configuracao.sql.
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

-- ================================================================== grants

-- Helpers internos e trigger: ninguem de fora chama.
revoke execute on function public._papel_nivel(text) from public, anon, authenticated;
revoke execute on function public._game_day(timestamptz) from public, anon, authenticated;
revoke execute on function public._ator_email() from public, anon, authenticated;
revoke execute on function public._registrar_auditoria(text, text, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public._nome_jogador(uuid) from public, anon, authenticated;
revoke execute on function public._lado_ids(public.matches, text) from public, anon, authenticated;
revoke execute on function public._rotulo_lado(public.matches, text) from public, anon, authenticated;
revoke execute on function public._rotulo_partida(public.matches) from public, anon, authenticated;
revoke execute on function public._nomes_partida(public.matches) from public, anon, authenticated;
revoke execute on function public._renumerar_log(jsonb) from public, anon, authenticated;
revoke execute on function public._partida_ao_vivo(uuid) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Checagem de papel e RPCs: so usuario logado.
revoke execute on function public.has_role(text) from public, anon;
revoke execute on function public.require_role(text) from public, anon;
revoke execute on function public.claim_player(uuid) from public, anon;
revoke execute on function public.skip_player_claim() from public, anon;
revoke execute on function public.admin_set_player_link(uuid, uuid) from public, anon;
revoke execute on function public.set_user_role(uuid, text) from public, anon;
revoke execute on function public.criar_jogador(text) from public, anon;
revoke execute on function public.editar_jogador(uuid, text) from public, anon;
revoke execute on function public.criar_mesa(text, integer) from public, anon;
revoke execute on function public.editar_mesa(uuid, text, integer) from public, anon;
revoke execute on function public.apagar_mesa(uuid) from public, anon;
revoke execute on function public.ativar_mesa(uuid, boolean) from public, anon;
revoke execute on function public.marcar_chegada(uuid, text) from public, anon;
revoke execute on function public.marcar_saida(uuid, text) from public, anon;
revoke execute on function public.iniciar_partida(text, uuid, uuid, uuid[], uuid[], uuid, uuid, timestamptz) from public, anon;
revoke execute on function public.registrar_bola(uuid, text, uuid, text, text, boolean) from public, anon;
revoke execute on function public.registrar_falta(uuid, text, uuid, text) from public, anon;
revoke execute on function public.remover_bola(uuid, text) from public, anon;
revoke execute on function public.desfazer_jogada(uuid) from public, anon;
revoke execute on function public.finalizar_partida(uuid, text, text, uuid) from public, anon;
revoke execute on function public.cancelar_partida(uuid) from public, anon;
revoke execute on function public.apagar_partida(uuid) from public, anon;
revoke execute on function public.registrar_configuracao(text, jsonb, jsonb) from public, anon;

grant execute on function public.has_role(text) to authenticated;
grant execute on function public.require_role(text) to authenticated;
grant execute on function public.claim_player(uuid) to authenticated;
grant execute on function public.skip_player_claim() to authenticated;
grant execute on function public.admin_set_player_link(uuid, uuid) to authenticated;
grant execute on function public.set_user_role(uuid, text) to authenticated;
grant execute on function public.criar_jogador(text) to authenticated;
grant execute on function public.editar_jogador(uuid, text) to authenticated;
grant execute on function public.criar_mesa(text, integer) to authenticated;
grant execute on function public.editar_mesa(uuid, text, integer) to authenticated;
grant execute on function public.apagar_mesa(uuid) to authenticated;
grant execute on function public.ativar_mesa(uuid, boolean) to authenticated;
grant execute on function public.marcar_chegada(uuid, text) to authenticated;
grant execute on function public.marcar_saida(uuid, text) to authenticated;
grant execute on function public.iniciar_partida(text, uuid, uuid, uuid[], uuid[], uuid, uuid, timestamptz) to authenticated;
grant execute on function public.registrar_bola(uuid, text, uuid, text, text, boolean) to authenticated;
grant execute on function public.registrar_falta(uuid, text, uuid, text) to authenticated;
grant execute on function public.remover_bola(uuid, text) to authenticated;
grant execute on function public.desfazer_jogada(uuid) to authenticated;
grant execute on function public.finalizar_partida(uuid, text, text, uuid) to authenticated;
grant execute on function public.cancelar_partida(uuid) to authenticated;
grant execute on function public.apagar_partida(uuid) to authenticated;
grant execute on function public.registrar_configuracao(text, jsonb, jsonb) to authenticated;

-- ================================================================== backfill
-- Contas que ja existem viram admin: hoje toda conta autenticada ja tem
-- escrita total, entao isso so registra o que ja e verdade (decisao do
-- Rodrigo, 2026-09-30). on conflict do nothing: rodar de novo nao desfaz um
-- rebaixamento feito depois pelo set_user_role.
insert into public.profiles (id, role)
select id, 'admin' from auth.users
on conflict (id) do nothing;
