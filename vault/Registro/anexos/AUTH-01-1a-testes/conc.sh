#!/bin/zsh
# Uso: conc.sh [migration.sql]  - cenarios concorrentes com duas sessoes reais
S=${0:A:h}; R="/Users/rodrigobaroni/Developer/Projeto Sinuca dos amigos"
MIG=${1:-$R/docs/migrations/20260930_add_user_roles.sql}
A=00000000-0000-0000-0000-00000000000a; B=00000000-0000-0000-0000-00000000000b
P() { psql -h 127.0.0.1 -p 54329 -U postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
Q() { psql -h 127.0.0.1 -p 54329 -U postgres -d conc -qAt "$@" 2>&1 | grep -oE "ERROR:.*|^[^ ].*" ; }
AS() { echo "select set_config('request.jwt.claims', json_build_object('sub','$1','email','$2','role','authenticated')::text, false); set role authenticated;"; }
setup() {
  P -d postgres -c "drop database if exists conc" -c "create database conc"
  P -d conc -f $S/stub.sql >/dev/null 2>&1
  P -d conc -f $S/schema_head.sql >/dev/null 2>&1
  P -d conc -c "insert into auth.users(id,email) values ('$A','a@x'),('$B','b@x')"
  P -d conc -f $MIG >/dev/null 2>&1
}
echo "== 1) dois admins se rebaixando ao mesmo tempo"
setup
( Q -c "$(AS $A a@x)" -c "begin" -c "select 's1: '||role from set_user_role('$B','membro')" -c "select pg_sleep(2)" -c "commit" ) > $S/c1a.txt &
sleep 0.5
Q -c "$(AS $B b@x)" -c "begin" -c "select 's2: '||role from set_user_role('$A','membro')" -c "commit" > $S/c1b.txt
wait
grep -h "s1\|s2\|ERROR" $S/c1a.txt $S/c1b.txt | sed 's/^/   /'
n=$(P -d conc -c "select count(*) from profiles where role='admin'")
[[ $n -ge 1 ]] && echo "PASS admins restantes: $n" || echo "FAIL admins restantes: $n"

echo "== 2) criar_jogador 'Novo' e 'NOVO' ao mesmo tempo"
setup
( Q -c "$(AS $A a@x)" -c "begin" -c "select 's1: '||id from criar_jogador('Novo')" -c "select pg_sleep(2)" -c "commit" ) > $S/c2a.txt &
sleep 0.5
Q -c "$(AS $B b@x)" -c "select 's2: '||id from criar_jogador(' NOVO ')" > $S/c2b.txt
wait
grep -h "s1\|s2\|ERROR" $S/c2a.txt $S/c2b.txt | sed 's/^/   /'
n=$(P -d conc -c "select count(*) from players where lower(btrim(name))='novo'")
ids=$(cat $S/c2a.txt $S/c2b.txt | grep -oE "s[12]: .*" | cut -d' ' -f2 | sort -u | wc -l | tr -d ' ')
[[ $n -eq 1 && $ids -eq 1 ]] && echo "PASS 1 jogador, as duas chamadas devolveram o mesmo id" || echo "FAIL jogadores=$n ids distintos=$ids"

echo "== 3) editar_jogador de dois jogadores pro mesmo nome ao mesmo tempo"
setup
P -d conc -c "insert into players(name) values ('X1'),('Y1')"
( Q -c "$(AS $A a@x)" -c "begin" -c "select 's1: '||name from editar_jogador((select id from players where name='X1'),'Igual')" -c "select pg_sleep(2)" -c "commit" ) > $S/c3a.txt &
sleep 0.5
Q -c "\\set VERBOSITY verbose" -c "$(AS $B b@x)" -c "select 's2: '||name from editar_jogador((select id from players where name='Y1'),'igual')" > $S/c3b.txt
wait
grep -h "s1\|s2\|ERROR" $S/c3a.txt $S/c3b.txt | sed 's/^/   /'
n=$(P -d conc -c "select count(*) from players where lower(btrim(name))='igual'")
[[ $n -eq 1 ]] && grep -q "23505: jogador_ja_existe" $S/c3b.txt && echo "PASS 1 jogador 'igual', perdedor levou 23505 jogador_ja_existe" || echo "FAIL jogadores=$n"
