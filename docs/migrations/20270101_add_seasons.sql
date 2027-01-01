-- Temporadas por intervalo de datas (Opção C, aprovada em 01/01/2027).
-- Aditiva: NÃO altera public.matches. Idempotente.
-- Virada às 12h00 BRT = 15:00Z, alinhada ao Dia de Jogatina.
-- Rollback: docs/migrations/20270101_drop_seasons_rollback.sql
--
-- Aplicar SOMENTE em homologação até o Rodrigo aprovar produção.
-- Nunca rode este arquivo contra o banco de produção sem o procedimento
-- em docs/migrations/PRODUCAO-20270101-seasons.md.

begin;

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

comment on table public.seasons is
  'Temporadas do ranking. A partida pertence à temporada pelo played_at; matches não tem season_id.';

-- Desde 2026-10-30 tabelas novas em public não são expostas sozinhas na Data API.
grant select on public.seasons to anon;
grant select, insert, update, delete on public.seasons to authenticated;
grant select, insert, update, delete on public.seasons to service_role;

alter table public.seasons enable row level security;

drop policy if exists "leitura publica seasons" on public.seasons;
create policy "leitura publica seasons"
  on public.seasons for select
  using (true);

-- Escrita só para o papel admin (AUTH-01: public.has_role). Leitura continua
-- pública pela policy acima. gestor_partida e membro não escrevem temporadas.
-- Quem já aplicou a versão anterior (using true) rode
-- docs/migrations/20270101_fix_seasons_rls.sql
drop policy if exists "escrita admin seasons" on public.seasons;
create policy "escrita admin seasons"
  on public.seasons for all
  to authenticated
  using ((select public.has_role('admin')))
  with check ((select public.has_role('admin')));

insert into public.seasons (slug, label, starts_at, ends_at, is_current)
values
  ('2026', 'Temporada 2026', '2026-01-01T15:00:00Z', '2027-01-01T15:00:00Z', false),
  ('2027', 'Temporada 2027', '2027-01-01T15:00:00Z', null, true)
on conflict (slug) do nothing;

commit;
