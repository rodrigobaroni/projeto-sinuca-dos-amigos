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

create or replace function touch_matches_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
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

create or replace function touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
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

-- Temporadas -------------------------------------------------------
-- Recorte por intervalo de played_at. Nao ha season_id em matches:
-- rollback = DROP TABLE seasons + revert do front.
-- Virada as 12h00 BRT (15:00Z), alinhada ao Dia de Jogatina.
create table if not exists public.seasons (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique,
  label      text not null,
  starts_at  timestamptz not null,
  ends_at    timestamptz,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  constraint seasons_valid_range check (ends_at is null or ends_at > starts_at),
  constraint seasons_slug_not_blank check (btrim(slug) <> ''),
  constraint seasons_label_not_blank check (btrim(label) <> '')
);

create unique index if not exists seasons_single_current_idx
  on public.seasons (is_current) where (is_current = true);

insert into public.seasons (slug, label, starts_at, ends_at, is_current)
values
  ('2026', 'Temporada 2026', '2026-01-01T15:00:00Z', '2027-01-01T15:00:00Z', false),
  ('2027', 'Temporada 2027', '2027-01-01T15:00:00Z', null, true)
on conflict (slug) do nothing;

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
alter table public.seasons enable row level security;

grant select on public.seasons to anon;
grant select, insert, update, delete on public.seasons to authenticated;
grant select, insert, update, delete on public.seasons to service_role;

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

drop policy if exists "leitura publica seasons" on public.seasons;
create policy "leitura publica seasons"
  on public.seasons for select using (true);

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

-- Depende de public.has_role (AUTH-01). Sem essa funcao a policy nao deve ser criada.
drop policy if exists "escrita admin seasons" on public.seasons;
create policy "escrita admin seasons"
  on public.seasons for all
  to authenticated
  using ((select public.has_role('admin')))
  with check ((select public.has_role('admin')));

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
