-- Correção de RLS para quem já aplicou 20270101_add_seasons.sql
-- com a policy antiga "escrita admin seasons" (qualquer authenticated).
-- Não cria tabela, não mexe no seed e não altera matches.
-- Pré-requisito: public.has_role (AUTH-01), presente em HML.
-- NÃO aplicar em produção a partir de agente. O Rodrigo aplica em HML.

begin;

drop policy if exists "escrita admin seasons" on public.seasons;
create policy "escrita admin seasons"
  on public.seasons for all
  to authenticated
  using ((select public.has_role('admin')))
  with check ((select public.has_role('admin')));

commit;
