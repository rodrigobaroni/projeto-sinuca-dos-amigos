\set ON_ERROR_STOP 1
set client_min_messages = notice;
create schema if not exists t;
grant usage on schema t to anon, authenticated;
create table if not exists t.ids (k text primary key, v uuid);
grant all on t.ids to anon, authenticated;
-- executa sql como o papel/sessao corrente e compara com o esperado
-- expect: 'ok' ou trecho da mensagem de erro
create or replace function t.chk(label text, q text, expect text default 'ok') returns void language plpgsql as $$
declare got text := 'ok'; r text;
begin
  begin execute q into r; exception when others then got := sqlstate || ' ' || sqlerrm; end;
  if (expect = 'ok' and got = 'ok') or (expect <> 'ok' and got like '%' || expect || '%') then
    raise notice 'PASS  %', label;
  else
    raise notice 'FAIL  % | esperado: % | obtido: %', label, expect, got;
  end if;
end $$;
grant execute on function t.chk(text,text,text) to anon, authenticated;
create or replace function t.as_user(uid text, email text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'email', email, 'role', 'authenticated')::text, false);
  select set_config('role', 'authenticated', false);
$$;
create or replace function t.fail() returns text language plpgsql volatile as $$ begin raise exception 'assert_falhou'; end $$;
create or replace function t.hoje() returns text language sql security definer set search_path = public as $$ select public._game_day(now()) $$;
create or replace function t.id(k text) returns uuid language sql stable as $$ select v from t.ids where ids.k = $1 $$;
grant execute on all functions in schema t to anon, authenticated;

-- usuarios: A admin (backfill), G gestor, M membro, N sem profile, M2 membro
insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-0000000000a1','gestor@x'),
 ('00000000-0000-0000-0000-0000000000a2','membro@x'),
 ('00000000-0000-0000-0000-0000000000a3','semperfil@x'),
 ('00000000-0000-0000-0000-0000000000a4','membro2@x');
select t.chk('trigger cria profile membro', $q$ select case when (select role from profiles where id='00000000-0000-0000-0000-0000000000a2')='membro' then 'x' else t.fail() end $q$);
delete from profiles where id='00000000-0000-0000-0000-0000000000a3';
reset role; select t.chk('game_day 02h conta como dia anterior', $q$ select case when _game_day('2026-10-01 02:00-03')='2026-09-30' and _game_day('2026-10-01 12:00-03')='2026-10-01' and _game_day('2026-10-01 11:59:59-03')='2026-09-30' then 'x' else t.fail() end $q$);

-- ================= anon
reset role; select set_config('request.jwt.claims','',false); set role anon;
select t.chk('anon: criar_jogador negado', $q$ select criar_jogador('X')::text $q$, 'permission denied');
select t.chk('anon: has_role negado', $q$ select has_role('membro')::text $q$, 'permission denied');
select t.chk('anon: iniciar_partida negado', $q$ select iniciar_partida('1x1', gen_random_uuid(), gen_random_uuid())::text $q$, 'permission denied');
select t.chk('anon: select profiles negado', $q$ select count(*)::text from profiles $q$, 'permission denied');
select t.chk('anon: leitura publica players intacta', $q$ select count(*)::text from players $q$);
select t.chk('anon: escrita direta players continua barrada (policy antiga)', $q$ insert into players(name) values ('anon') returning id::text $q$, 'row-level security');

-- ================= sem profile
reset role; select t.as_user('00000000-0000-0000-0000-0000000000a3','semperfil@x');
select t.chk('sem profile: has_role(membro)=false (nao NULL)', $q$ select case when has_role('membro') is false then 'x' else t.fail() end $q$);
select t.chk('sem profile: claim_player negado', $q$ select claim_player(gen_random_uuid())::text $q$, 'papel_insuficiente');
select t.chk('sem profile: criar_jogador negado', $q$ select criar_jogador('X')::text $q$, 'papel_insuficiente');
select t.chk('papel inexistente no has_role', $q$ select has_role('dono')::text $q$, 'papel_invalido');

-- ================= admin: setup
reset role; select t.as_user('00000000-0000-0000-0000-00000000000a','admin@x');
select t.chk('admin: criar P1..P6', $q$ select string_agg((criar_jogador(n)).id::text, ',') from unnest(array['P1','P2','P3','P4','P5','P6']) n $q$);
reset role;
insert into t.ids select name, id from players where name like 'P_';
select t.as_user('00000000-0000-0000-0000-00000000000a','admin@x');
select t.chk('admin: criar_jogador duplicado devolve existente', $q$ select case when (criar_jogador(' p1 ')).id = t.id('P1') then 'x' else t.fail() end $q$);
select t.chk('admin: criar_jogador vazio', $q$ select criar_jogador('  ')::text $q$, 'nome_vazio');
select t.chk('admin: editar_jogador', $q$ select (editar_jogador(t.id('P6'), 'P6b')).name $q$);
select t.chk('admin: editar_jogador para nome existente', $q$ select editar_jogador(t.id('P6'), 'p1')::text $q$, '23505 jogador_ja_existe');
select t.chk('admin: set_user_role proprio', $q$ select set_user_role('00000000-0000-0000-0000-00000000000a','membro')::text $q$, 'nao_pode_alterar_proprio_papel');
select t.chk('admin: set_user_role invalido', $q$ select set_user_role('00000000-0000-0000-0000-0000000000a1','dono')::text $q$, 'papel_invalido');
select t.chk('admin: set_user_role sem profile', $q$ select set_user_role('00000000-0000-0000-0000-0000000000a3','membro')::text $q$, 'perfil_inexistente');
select t.chk('admin: promove G a gestor', $q$ select (set_user_role('00000000-0000-0000-0000-0000000000a1','gestor_partida')).role $q$);
select t.chk('admin: criar_mesa', $q$ select (criar_mesa('Mesa T', 5)).name $q$);
select t.chk('admin: criar_mesa duplicada (23505)', $q$ select criar_mesa(' mesa t ')::text $q$, '23505 mesa_ja_existe');
reset role; insert into t.ids select 'MT', id from pool_tables where name='Mesa T'; insert into t.ids select 'M1', id from pool_tables where name='Mesa 1';
select t.as_user('00000000-0000-0000-0000-00000000000a','admin@x');
select t.chk('admin: editar_mesa mantem sort_order', $q$ select case when (editar_mesa(t.id('MT'),'Mesa T2')).sort_order = 5 then 'x' else t.fail() end $q$);
select t.chk('admin: ativar_mesa false', $q$ select case when (ativar_mesa(t.id('MT'), false)).active = false then 'x' else t.fail() end $q$);
select t.chk('admin: apagar_mesa', $q$ select apagar_mesa(t.id('MT'))::text $q$);
select t.chk('admin: apagar_mesa inexistente', $q$ select apagar_mesa(t.id('MT'))::text $q$, 'mesa_inexistente');
select t.chk('admin: marcar_chegada P4', $q$ select (marcar_chegada(t.id('P4'), t.hoje())).player_id::text $q$);
select t.chk('admin: marcar_chegada dia invalido', $q$ select marcar_chegada(t.id('P4'), '30/09')::text $q$, 'dia_invalido');
select t.chk('admin: marcar_saida P4', $q$ select case when (marcar_saida(t.id('P4'), t.hoje())).left_at is not null then 'x' else t.fail() end $q$);
select t.chk('admin: marcar_saida sem presenca', $q$ select marcar_saida(t.id('P5'), '2020-01-01')::text $q$, 'presenca_inexistente');
select t.chk('admin: le todos os profiles', $q$ select case when count(*) = 5 then 'x' else t.fail() end from profiles $q$);

-- ================= membro
reset role; select t.as_user('00000000-0000-0000-0000-0000000000a2','membro@x');
select t.chk('membro: claim_player P1', $q$ select (claim_player(t.id('P1'))).player_id::text $q$);
select t.chk('membro: claim_player P1 de novo (idempotente)', $q$ select (claim_player(t.id('P1'))).player_id::text $q$);
select t.chk('membro: claim_player P2 ja vinculado', $q$ select claim_player(t.id('P2'))::text $q$, 'ja_vinculado');
select t.chk('membro: skip_player_claim', $q$ select (skip_player_claim()).player_choice_skipped::text $q$);
select t.chk('membro: le todos os profiles', $q$ select case when count(*) = 5 then 'x' else t.fail() end from profiles $q$);
select t.chk('membro: update direto do proprio role negado', $q$ update profiles set role='admin' where id=auth.uid() returning 'x' $q$, 'permission denied');
select t.chk('membro: criar_jogador negado', $q$ select criar_jogador('X')::text $q$, 'papel_insuficiente');
select t.chk('membro: iniciar_partida negado', $q$ select iniciar_partida('1x1', t.id('P2'), t.id('P3'))::text $q$, 'papel_insuficiente');
select t.chk('membro: marcar_chegada negado', $q$ select marcar_chegada(t.id('P2'), '2026-09-30')::text $q$, 'papel_insuficiente');
select t.chk('membro: set_user_role negado', $q$ select set_user_role('00000000-0000-0000-0000-0000000000a4','admin')::text $q$, 'papel_insuficiente');
select t.chk('membro: insert direto em players segue liberado (policy antiga intacta)', $q$ insert into players(name) values ('Direto') returning name $q$);
select t.chk('membro: insert direto duplicado por caixa barrado pelo indice novo', $q$ insert into players(name) values (' p2') returning name $q$, '23505');
select t.chk('membro: update direto em pool_tables segue liberado', $q$ update pool_tables set sort_order = sort_order where name = 'Mesa 1' returning name $q$);
select t.chk('membro: insert direto em audit_logs segue liberado', $q$ insert into audit_logs(action, entity_type, message) values ('x','x','x') returning action $q$);
reset role; select t.as_user('00000000-0000-0000-0000-0000000000a4','membro2@x');
select t.chk('membro2: claim_player de jogador ja vinculado', $q$ select claim_player(t.id('P1'))::text $q$, 'jogador_indisponivel');
select t.chk('membro2: claim_player inexistente', $q$ select claim_player(gen_random_uuid())::text $q$, 'jogador_inexistente');

-- ================= gestor
reset role; select t.as_user('00000000-0000-0000-0000-0000000000a1','gestor@x');
select t.chk('gestor: criar_jogador negado', $q$ select criar_jogador('X')::text $q$, 'papel_insuficiente');
select t.chk('gestor: criar_mesa negado', $q$ select criar_mesa('X')::text $q$, 'papel_insuficiente');
select t.chk('gestor: ativar_mesa negado', $q$ select ativar_mesa(t.id('M1'), false)::text $q$, 'papel_insuficiente');
select t.chk('gestor: marcar_chegada negado', $q$ select marcar_chegada(t.id('P2'), '2026-09-30')::text $q$, 'papel_insuficiente');
select t.chk('gestor: set_user_role negado', $q$ select set_user_role('00000000-0000-0000-0000-0000000000a2','admin')::text $q$, 'papel_insuficiente');
select t.chk('gestor: iniciar 1x1 mesmo jogador', $q$ select iniciar_partida('1x1', t.id('P2'), t.id('P2'))::text $q$, 'jogadores_invalidos');
select t.chk('gestor: iniciar 1x1 com dupla', $q$ select iniciar_partida('1x1', t.id('P2'), t.id('P3'), array[t.id('P2'),t.id('P4')])::text $q$, 'dupla_invalida');
select t.chk('gestor: iniciar modo invalido', $q$ select iniciar_partida('3x3', t.id('P2'), t.id('P3'))::text $q$, 'modo_invalido');
select t.chk('gestor: iniciar quebra fora', $q$ select iniciar_partida('1x1', t.id('P2'), t.id('P3'), null, null, null, t.id('P4'))::text $q$, 'quebra_invalida');
select t.chk('gestor: iniciar mesa inexistente', $q$ select iniciar_partida('1x1', t.id('P2'), t.id('P3'), null, null, gen_random_uuid())::text $q$, 'mesa_inexistente');
reset role; select t.as_user('00000000-0000-0000-0000-0000000000a1','gestor@x');
do $$ begin insert into t.ids values ('L1', iniciar_partida('1x1', t.id('P2'), t.id('P3'), null, null, t.id('M1'), null, '2026-09-30 21:00-03')); end $$;
select t.chk('gestor: partida L1 criada live com quebra=A e played_at retroativo', $q$ select case when status='live' and breaker_id=player_a and played_at='2026-09-30 21:00-03' and ball_log='[]' then 'x' else t.fail() end from matches where id=t.id('L1') $q$);
select t.chk('gestor: registrar_bola 3 por P2', $q$ select jsonb_array_length((registrar_bola(t.id('L1'),'3',t.id('P2'))).ball_log)::text $q$);
select t.chk('gestor: registrar_bola 5 brk', $q$ select ((registrar_bola(t.id('L1'),'5',t.id('P3'),'pot',null,true)).ball_log->1->>'brk') $q$);
select t.chk('gestor: bola repetida', $q$ select registrar_bola(t.id('L1'),'3',t.id('P3'))::text $q$, 'bola_ja_anotada');
select t.chk('gestor: bola 16', $q$ select registrar_bola(t.id('L1'),'16',t.id('P3'))::text $q$, 'bola_invalida');
select t.chk('gestor: bola 07', $q$ select registrar_bola(t.id('L1'),'07',t.id('P3'))::text $q$, 'bola_invalida');
select t.chk('gestor: tipo invalido', $q$ select registrar_bola(t.id('L1'),'9',t.id('P3'),'x')::text $q$, 'tipo_invalido');
select t.chk('gestor: motivo invalido', $q$ select registrar_bola(t.id('L1'),'9',t.id('P3'),'foul','scratch')::text $q$, 'motivo_invalido');
select t.chk('gestor: jogador fora da partida', $q$ select registrar_bola(t.id('L1'),'9',t.id('P4'))::text $q$, 'jogador_fora_da_partida');
select t.chk('gestor: registrar_falta sem motivo', $q$ select registrar_falta(t.id('L1'),'9',t.id('P3'),null)::text $q$, 'motivo_invalido');
select t.chk('gestor: registrar_falta 9 oponente', $q$ select (registrar_falta(t.id('L1'),'9',t.id('P3'),'oponente')).ball_log->2->>'reason' $q$);
select t.chk('gestor: entrada falta tem type foul', $q$ select case when ball_log->2 = ('{"n":3,"ball":"9","by":"'||t.id('P3')||'","type":"foul","reason":"oponente"}')::jsonb then 'x' else t.fail() end from matches where id=t.id('L1') $q$);
select t.chk('gestor: registrar 11', $q$ select registrar_bola(t.id('L1'),'11',t.id('P2'))::text $q$);
select t.chk('gestor: remover_bola indice 0 renumera', $q$ select case when (select string_agg((e->>'n')||':'||(e->>'ball'), ',') from jsonb_array_elements((remover_bola(t.id('L1'),0)).ball_log) e) = '1:5,2:9,3:11' then 'x' else t.fail() end $q$);
select t.chk('gestor: remover_bola indice fora', $q$ select remover_bola(t.id('L1'),3)::text $q$, 'indice_invalido');
select t.chk('gestor: remover_bola indice negativo', $q$ select remover_bola(t.id('L1'),-1)::text $q$, 'indice_invalido');
select t.chk('gestor: desfazer_jogada remove a ultima', $q$ select case when (select string_agg((e->>'n')||':'||(e->>'ball'), ',') from jsonb_array_elements((desfazer_jogada(t.id('L1'))).ball_log) e) = '1:5,2:9' then 'x' else t.fail() end $q$);
select t.chk('gestor: castigo incompleto', $q$ select finalizar_partida(t.id('L1'),'a','1',null)::text $q$, 'castigo_incompleto');
select t.chk('gestor: lado invalido', $q$ select finalizar_partida(t.id('L1'),'c')::text $q$, 'lado_invalido');
-- castigo: P2 (lado a) derruba a 9 ja anotada, vence -> remove a 9 antiga e anexa pot trunfo
select t.chk('gestor: finalizar com castigo', $q$ select (finalizar_partida(t.id('L1'),'a','9',t.id('P2'))).status $q$);
select t.chk('gestor: resultado castigo', $q$ select case when winner_id=t.id('P2') and winner_side='a' and ended_at is not null and ball_log = ('[{"n":1,"ball":"5","by":"'||t.id('P3')||'","type":"pot","brk":true},{"n":2,"ball":"9","by":"'||t.id('P2')||'","type":"pot","reason":"trunfo"}]')::jsonb then 'x' else t.fail() end from matches where id=t.id('L1') $q$);
select t.chk('gestor: perdedor P3 voltou pra fila', $q$ select case when left_at is null then 'x' else t.fail() end from attendance where player_id=t.id('P3') and game_day=t.hoje() $q$);
select t.chk('gestor: finalizar de novo', $q$ select finalizar_partida(t.id('L1'),'a')::text $q$, 'partida_nao_ao_vivo');
select t.chk('gestor: registrar em partida finalizada', $q$ select registrar_bola(t.id('L1'),'1',t.id('P2'))::text $q$, 'partida_nao_ao_vivo');
select t.chk('gestor: apagar_partida negado', $q$ select apagar_partida(t.id('L1'))::text $q$, 'papel_insuficiente');
-- castigo derrubado por quem perde -> foul trunfo
do $$ begin insert into t.ids values ('L2', iniciar_partida('1x1', t.id('P2'), t.id('P5'))); end $$;
select t.chk('gestor: castigo por perdedor vira foul', $q$ select (finalizar_partida(t.id('L2'),'a','8',t.id('P5'))).ball_log->0->>'type' $q$);
select t.chk('gestor: foul confirmado', $q$ select case when ball_log->0->>'type'='foul' and ball_log->0->>'reason'='trunfo' then 'x' else t.fail() end from matches where id=t.id('L2') $q$);
-- 2x2: P2+P3 x P4+P5 ; P4 tinha ido embora -> nao volta; P5 volta
do $$ begin insert into t.ids values ('D1', iniciar_partida('2x2', t.id('P2'), t.id('P4'), array[t.id('P2'),t.id('P3')], array[t.id('P4'),t.id('P5')])); end $$;
select t.chk('gestor: 2x2 dupla com repetido', $q$ select iniciar_partida('2x2', t.id('P2'), t.id('P4'), array[t.id('P2'),t.id('P3')], array[t.id('P4'),t.id('P3')])::text $q$, 'jogadores_invalidos');
select t.chk('gestor: 2x2 player_a fora da dupla', $q$ select iniciar_partida('2x2', t.id('P1'), t.id('P4'), array[t.id('P2'),t.id('P3')], array[t.id('P4'),t.id('P5')])::text $q$, 'dupla_invalida');
select t.chk('gestor: finalizar 2x2 lado a', $q$ select (finalizar_partida(t.id('D1'),'a')).winner_side $q$);
select t.chk('gestor: 2x2 winner_id nulo', $q$ select case when winner_id is null and winner_side='a' and status='finished' then 'x' else t.fail() end from matches where id=t.id('D1') $q$);
select t.chk('gestor: 2x2 P4 (foi embora) nao voltou; P5 voltou', $q$ select case when (select left_at is not null from attendance where player_id=t.id('P4') and game_day=t.hoje()) and (select left_at is null from attendance where player_id=t.id('P5') and game_day=t.hoje()) then 'x' else t.fail() end $q$);
select t.chk('gestor: audit requeued so P5', $q$ select case when metadata->'requeued' = to_jsonb(array[t.id('P5')]) then 'x' else t.fail() end from audit_logs where entity_id=t.id('D1')::text and action='match_finished' $q$);
do $$ begin insert into t.ids values ('L3', iniciar_partida('1x1', t.id('P3'), t.id('P5'))); end $$;
select t.chk('gestor: cancelar_partida', $q$ select cancelar_partida(t.id('L3'))::text $q$);
select t.chk('gestor: cancelar de novo', $q$ select cancelar_partida(t.id('L3'))::text $q$, 'partida_inexistente');

-- ================= admin: apagar e vinculo
reset role; select t.as_user('00000000-0000-0000-0000-00000000000a','admin@x');
do $$ begin insert into t.ids values ('L4', iniciar_partida('1x1', t.id('P3'), t.id('P5'))); end $$;
select t.chk('admin: apagar partida ao vivo', $q$ select apagar_partida(t.id('L4'))::text $q$, 'partida_nao_finalizada');
select t.chk('admin: admin herda gestor (cancelar)', $q$ select cancelar_partida(t.id('L4'))::text $q$);
select t.chk('admin: apagar_partida finalizada', $q$ select apagar_partida(t.id('L1'))::text $q$);
select t.chk('admin: admin_set_player_link P1 para membro2 (ocupado)', $q$ select admin_set_player_link('00000000-0000-0000-0000-0000000000a4', t.id('P1'))::text $q$, 'jogador_indisponivel');
select t.chk('admin: desvincula membro', $q$ select coalesce((admin_set_player_link('00000000-0000-0000-0000-0000000000a2', null)).player_id::text, 'nulo') $q$);
select t.chk('admin: vincula membro2 a P1', $q$ select (admin_set_player_link('00000000-0000-0000-0000-0000000000a4', t.id('P1'))).player_id::text $q$);

-- ================= auditoria
reset role;
select t.chk('audit: toda linha tem actor_id e email do JWT', $q$ select case when count(*) > 30 and count(*) filter (where actor_id is null or actor_email not like '%@x') = 0 then 'x' else t.fail() end from audit_logs where action <> 'x' $q$);
select t.chk('audit: actor_id do gestor nas acoes dele', $q$ select case when bool_and(actor_email='gestor@x') then 'x' else t.fail() end from audit_logs where action in ('ball_logged','foul_logged','ball_removed','ball_undone') $q$);
select t.chk('helpers internos sem execute p/ authenticated', $q$ select case when not has_function_privilege('authenticated','public._registrar_auditoria(text,text,text,text,jsonb)','execute') and not has_function_privilege('authenticated','public.handle_new_user()','execute') and not has_function_privilege('anon','public.registrar_bola(uuid,text,uuid,text,text,boolean)','execute') then 'x' else t.fail() end $q$);
select t.chk('todas as 20 RPCs security definer com search_path', $q$ select case when count(*) = 22 then 'x' else t.fail() end from pg_proc where pronamespace='public'::regnamespace and prosecdef and proconfig::text like '%search_path=public, pg_temp%' and proname in ('has_role','require_role','claim_player','skip_player_claim','admin_set_player_link','set_user_role','criar_jogador','editar_jogador','criar_mesa','editar_mesa','apagar_mesa','ativar_mesa','marcar_chegada','marcar_saida','iniciar_partida','registrar_bola','registrar_falta','remover_bola','desfazer_jogada','finalizar_partida','cancelar_partida','apagar_partida') $q$);
