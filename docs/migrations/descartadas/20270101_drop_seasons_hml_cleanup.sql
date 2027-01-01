-- Limpeza opcional de HML.
-- A tabela public.seasons foi criada na tentativa anterior e o app não a lê mais.
-- Remove só essa tabela aditiva. public.matches permanece intacta.
-- NÃO aplicar em produção. Produção nunca recebeu esta tabela.
-- Agentes não executam este SQL.

begin;

drop policy if exists "escrita admin seasons" on public.seasons;
drop policy if exists "leitura publica seasons" on public.seasons;
drop index if exists public.seasons_single_current_idx;
drop table if exists public.seasons;

commit;
