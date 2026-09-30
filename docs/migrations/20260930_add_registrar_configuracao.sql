-- AUTH-01 passo 1c-a: RPC registrar_configuracao. ADITIVA: nao remove nada.
--
-- Fecha a ultima escrita direta que o 1b deixou no client: o log de
-- "configuracao alterada" (AdminSettings) era um insert direto em audit_logs
-- porque nao tinha RPC. As configuracoes continuam no localStorage (AUD-08,
-- fora deste card); aqui so o LOG passa a ser gravado pelo servidor, com
-- actor do JWT, como toda outra acao.
--
-- Separada de proposito da 1c-b (que remove as policies antigas): o front que
-- chama esta RPC precisa estar no ar ANTES da parte restritiva, senao na
-- janela entre o deploy do front e a migration restritiva salvar
-- configuracao quebraria. Ordem: 1c-a -> deploy do front -> 1c-b.
--
-- Idempotente (create or replace + grants repetiveis).
begin;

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

commit;
