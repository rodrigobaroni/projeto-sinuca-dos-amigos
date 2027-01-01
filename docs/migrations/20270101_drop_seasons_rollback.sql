-- Rollback da migration 20270101_add_seasons.sql
-- Remove só a tabela aditiva. public.matches permanece intacta.
-- Depois do DROP, reverta também o front (deploy anterior no Netlify ou git revert).

begin;

-- Vale para a policy antiga (qualquer authenticated) e para a nova (has_role admin).
drop policy if exists "escrita admin seasons" on public.seasons;
drop policy if exists "leitura publica seasons" on public.seasons;
drop index if exists public.seasons_single_current_idx;
drop table if exists public.seasons;

commit;
