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
-- O app só lê seasons. Temporada nova entra só por SQL de migração.
-- Sem policy de insert/update/delete para anon ou authenticated.
grant select on public.seasons to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.seasons from anon, authenticated;
grant select, insert, update, delete on public.seasons to service_role;

alter table public.seasons enable row level security;

drop policy if exists "leitura publica seasons" on public.seasons;
create policy "leitura publica seasons"
  on public.seasons for select
  using (true);

-- Remove policies de escrita de versões anteriores, se existirem.
drop policy if exists "escrita admin seasons" on public.seasons;

insert into public.seasons (slug, label, starts_at, ends_at, is_current)
values
  ('2026', 'Temporada 2026', '2026-01-01T15:00:00Z', '2027-01-01T15:00:00Z', false),
  ('2027', 'Temporada 2027', '2027-01-01T15:00:00Z', null, true)
on conflict (slug) do nothing;

commit;
