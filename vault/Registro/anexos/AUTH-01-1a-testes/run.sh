#!/bin/zsh
S=${0:A:h}; R="/Users/rodrigobaroni/Developer/Projeto Sinuca dos amigos"
P() { psql -h 127.0.0.1 -p 54329 -U postgres -v ON_ERROR_STOP=1 -q "$@"; }
P -d postgres -c "drop database if exists sinuca" -c "create database sinuca"
P -d sinuca -f $S/stub.sql 2>/dev/null
P -d sinuca -f $S/schema_head.sql 2>/dev/null
P -d sinuca -c "insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','admin@x'),('00000000-0000-0000-0000-00000000000b','old2@x')"
P -d sinuca -f "${MIG:-$R/docs/migrations/20260930_add_user_roles.sql}" 2>/dev/null
P -d sinuca -f "${MIG:-$R/docs/migrations/20260930_add_user_roles.sql}" 2>/dev/null
P -d sinuca -f $S/test.sql 2>&1 | grep -oE "(PASS|FAIL).*|ERROR.*"
