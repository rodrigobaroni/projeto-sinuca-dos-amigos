-- Deixa public.seasons somente leitura para o app.
-- Para quem já aplicou 20270101_add_seasons.sql com policy de escrita.
-- Remove a policy "escrita admin seasons" e revoga insert/update/delete
-- de anon e authenticated. Mantém a leitura pública.
-- Não altera linhas, não mexe em matches e não depende de has_role.
-- NÃO aplicar a partir de agente. O Rodrigo aplica em HML.

begin;

drop policy if exists "escrita admin seasons" on public.seasons;

drop policy if exists "leitura publica seasons" on public.seasons;
create policy "leitura publica seasons"
  on public.seasons for select
  using (true);

grant select on public.seasons to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.seasons from anon, authenticated;

commit;
