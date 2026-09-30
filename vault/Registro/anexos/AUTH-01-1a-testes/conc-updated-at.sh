#!/bin/zsh
# Cenario do Prumo (AUTH-01 1b): updated_at precisa ser monotonico por linha.
# T1 abre a transacao ANTES de T2, mas grava DEPOIS (esperou); com now() no
# trigger T1 commita por ultimo com updated_at menor que o de T2 e o client
# (upsertBy newerBy) joga fora o estado real final. Com clock_timestamp()
# o carimbo de T1 e maior que o de T2.
# Uso: ./conc-updated-at.sh <schema.sql a aplicar>   (banco local na porta 54329)
set -u
SCHEMA=$1; S=${0:A:h}
P() { psql -h 127.0.0.1 -p 54329 -U postgres -v ON_ERROR_STOP=1 -qAtX "$@"; }
P -d postgres -c "drop database if exists conc" -c "create database conc" >/dev/null
P -d conc -f $S/stub.sql >/dev/null 2>&1
P -d conc -f $SCHEMA >/dev/null 2>&1
P -d conc -c "insert into players(id,name) values ('00000000-0000-0000-0000-000000000001','A'),('00000000-0000-0000-0000-000000000002','B');
insert into matches(id,player_a,player_b,status) values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','live');
insert into pool_tables(id,name) values ('00000000-0000-0000-0000-00000000000b','Mesa X');" >/dev/null
fails=0
for T in matches pool_tables; do
  case $T in matches) ID=00000000-0000-0000-0000-00000000000a; COL=notes;; pool_tables) ID=00000000-0000-0000-0000-00000000000b; COL=name;; esac
  # T1: transacao aberta primeiro, escreve depois de 1.2s (simula a espera pelo lock)
  ( P -d conc <<SQL > $S/t1.out 2>&1
begin;
select 'T1 abriu em ' || now();
select pg_sleep(1.2);
update $T set $COL = 't1_final' where id = '$ID';
commit;
select 'T1 final updated_at=' || updated_at from $T where id = '$ID';
SQL
  ) &
  sleep 0.4
  T2=$(P -d conc -c "update $T set $COL = 't2_intermediate' where id = '$ID' returning updated_at")
  wait
  FINAL=$(P -d conc -c "select $COL || '|' || updated_at || '|' || (updated_at > '$T2'::timestamptz) from $T where id = '$ID'")
  echo "[$T] T2 updated_at=$T2"; echo "[$T] final: $FINAL"
  if [[ "${FINAL%%|*}" == "t1_final" && "${FINAL##*|}" == "true" ]]; then echo "[$T] PASS: estado final e T1 e updated_at(T1) > updated_at(T2)"; else echo "[$T] FAIL: updated_at nao e monotonico (client descartaria o estado final)"; fails=$((fails+1)); fi
done
exit $fails
