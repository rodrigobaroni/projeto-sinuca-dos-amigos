#!/bin/zsh
# AUD-06: duas sessoes anotando bolas na MESMA partida ao mesmo tempo nao podem
# se sobrescrever. Antes do 1b o client reescrevia o ball_log inteiro (last
# write wins). Com registrar_bola (for update em _partida_ao_vivo) a segunda
# sessao espera a primeira commitar e le o log ja com a bola dela.
# T1: chama registrar_bola(3) numa transacao e segura 1.2s antes do commit.
# T2: chama registrar_bola(5) no meio; T3 (depois): remover_bola(3) enquanto
# T4 anota a 7. Esperado no fim: log = [5, 7] com n renumerado 1,2? Nao:
# esperado [3,5] apos T1/T2 e, apos T3/T4, [5,7] com n = 1,2.
# Uso: ./conc-ball-log.sh <schema.sql>
set -u
SCHEMA=$1; S=${0:A:h}
P() { psql -h 127.0.0.1 -p 54329 -U postgres -v ON_ERROR_STOP=1 -qAtX "$@"; }
P -d postgres -c "drop database if exists aud06" -c "create database aud06" >/dev/null
P -d aud06 -f $S/stub.sql >/dev/null 2>&1
P -d aud06 -f $SCHEMA >/dev/null 2>&1
G1=00000000-0000-0000-0000-0000000000a1; G2=00000000-0000-0000-0000-0000000000a2
PA=00000000-0000-0000-0000-000000000001; PB=00000000-0000-0000-0000-000000000002; M=00000000-0000-0000-0000-00000000000a
P -d aud06 -c "insert into auth.users(id,email) values ('$G1','g1@x'),('$G2','g2@x');
update profiles set role='gestor_partida' where id in ('$G1','$G2');
insert into players(id,name) values ('$PA','A'),('$PB','B');
insert into matches(id,player_a,player_b,status) values ('$M','$PA','$PB','live');" >/dev/null
JWT() { echo "set local request.jwt.claims = '{\"sub\":\"$1\",\"email\":\"$1@x\",\"role\":\"authenticated\"}'; set local role authenticated;"; }
run_pair() { # $1 sql T1 (segura), $2 sql T2 (concorrente)
  ( P -d aud06 <<SQL >/dev/null 2>&1
begin; $(JWT $G1)
select $1;
select pg_sleep(1.2);
commit;
SQL
  ) &
  sleep 0.4
  P -d aud06 <<SQL >/dev/null 2>&1
begin; $(JWT $G2)
select $2;
commit;
SQL
  wait
}
run_pair "registrar_bola('$M','3','$PA')" "registrar_bola('$M','5','$PB')"
L1=$(P -d aud06 -c "select string_agg((e->>'n')||':'||(e->>'ball'), ',' order by (e->>'n')::int) from matches, jsonb_array_elements(ball_log) e where id='$M'")
echo "apos T1(bola 3, segurou) + T2(bola 5, no meio): $L1"
run_pair "remover_bola('$M','3')" "registrar_bola('$M','7','$PA')"
L2=$(P -d aud06 -c "select string_agg((e->>'n')||':'||(e->>'ball'), ',' order by (e->>'n')::int) from matches, jsonb_array_elements(ball_log) e where id='$M'")
echo "apos T3(remover 3, segurou) + T4(bola 7, no meio): $L2"
AUD=$(P -d aud06 -c "select string_agg(action||'@'||actor_email, ',' order by created_at) from audit_logs where entity_id='$M'")
echo "auditoria: $AUD"
if [[ "$L1" == "1:3,2:5" && "$L2" == "1:5,2:7" ]]; then echo "PASS: nenhuma anotacao perdida, log serializado e renumerado"; exit 0; else echo "FAIL"; exit 1; fi
