-- AUTH-01 passo 1b: ajustes nas RPCs antes de o client migrar as escritas
-- para elas. Tres mudancas, todas aditivas:
--
-- 1. iniciar_partida devolve public.matches, como toda RPC de escrita (antes
--    devolvia so o uuid). Postgres nao deixa create or replace trocar o tipo
--    de retorno, por isso drop + create; o drop derruba os grants, refeitos no
--    fim do arquivo.
--
-- 2. Indice unico parcial matches_table_live_idx (table_id where status =
--    'live'): uma partida ao vivo por mesa, garantida no banco - tres toques
--    rapidos em "iniciar partida" nao criam mais tres partidas na mesma mesa
--    (achado B do Efeito). iniciar_partida captura a unique_violation e
--    levanta mesa_ocupada. Partida sem mesa fica fora do indice (nao e
--    regressao: hoje tambem nao ha trava nesse caso; o client cobre com a
--    trava sincrona do botao).
--
-- 3. remover_bola passa a receber o VALOR da bola, nao o indice no array. O
--    indice local do client pode estar desatualizado (outro gestor anotou ou
--    desfez algo no meio) e removeria a entrada errada em silencio. Como
--    registrar_bola garante que uma bola numerica (1-15) nunca se repete no
--    ball_log de uma partida ao vivo (bola_ja_anotada), o valor ja e chave
--    estavel. desfazer_jogada continua existindo, sem chamador no client.
--
-- 4. (bloqueio do Prumo na revisao) os triggers touch_*_updated_at passam a
--    usar clock_timestamp() em vez de now(): updated_at virou a versao que o
--    client compara (upsertBy newerBy) e now() nao e causal - e o inicio da
--    transacao, entao quem esperou o lock commitava por ultimo com carimbo
--    menor. Vale para matches (touch_matches_updated_at) e pool_tables /
--    attendance / profiles (touch_updated_at), que ja eram comparados assim.
--
-- Idempotente: o drop derruba so a ASSINATURA ANTIGA (if exists), e o
-- create or replace cobre a segunda rodada, quando a assinatura nova ja
-- existe - um create seco falharia com "already exists" (pego no HML).
begin;

-- ------------------------------------------------------ uma partida ao vivo por mesa
create unique index if not exists matches_table_live_idx
  on public.matches (table_id)
  where status = 'live';

-- ------------------------------------------------------ iniciar_partida -> matches
drop function if exists public.iniciar_partida(text, uuid, uuid, uuid[], uuid[], uuid, uuid, timestamptz);

-- Espelha o insert do StartMatchPanel (AdminView.jsx): no 2x2 as duplas vao
-- em team_a/team_b e player_a/player_b sao os primeiros de cada dupla.
-- p_played_at existe porque o painel permite lancar partida retroativa.
create or replace function public.iniciar_partida(
  p_mode text,
  p_player_a uuid,
  p_player_b uuid,
  p_team_a uuid[] default null,
  p_team_b uuid[] default null,
  p_table_id uuid default null,
  p_breaker_id uuid default null,
  p_played_at timestamptz default now()
)
returns public.matches
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_mode text := coalesce(p_mode, '1x1');
  v_ids uuid[];
  v_breaker uuid := coalesce(p_breaker_id, p_player_a);
  v_match public.matches;
begin
  perform public.require_role('gestor_partida');

  if v_mode not in ('1x1', '2x2') then
    raise exception 'modo_invalido';
  end if;
  if p_player_a is null or p_player_b is null or p_player_a = p_player_b then
    raise exception 'jogadores_invalidos';
  end if;

  if v_mode = '2x2' then
    if coalesce(cardinality(p_team_a), 0) <> 2 or coalesce(cardinality(p_team_b), 0) <> 2
       or array_position(p_team_a, null) is not null or array_position(p_team_b, null) is not null
       or not (p_player_a = any(p_team_a)) or not (p_player_b = any(p_team_b)) then
      raise exception 'dupla_invalida';
    end if;
    v_ids := p_team_a || p_team_b;
  else
    if p_team_a is not null or p_team_b is not null then
      raise exception 'dupla_invalida';
    end if;
    v_ids := array[p_player_a, p_player_b];
  end if;

  if (select count(distinct id) from unnest(v_ids) as t(id)) <> cardinality(v_ids) then
    raise exception 'jogadores_invalidos';
  end if;
  if (select count(*) from public.players where id = any(v_ids)) <> cardinality(v_ids) then
    raise exception 'jogador_inexistente';
  end if;
  if not (v_breaker = any(v_ids)) then
    raise exception 'quebra_invalida';
  end if;
  if p_table_id is not null and not exists (select 1 from public.pool_tables where id = p_table_id) then
    raise exception 'mesa_inexistente';
  end if;

  -- matches_table_live_idx: duas partidas ao vivo na mesma mesa caem aqui,
  -- inclusive as que chegam na mesma fracao de segundo (a checagem "mesa
  -- livre" do client nao enxerga a outra a tempo).
  begin
    insert into public.matches (
      mode, player_a, player_b, breaker_id, team_a, team_b, table_id, played_at, ball_log, status
    )
    values (
      v_mode, p_player_a, p_player_b, v_breaker,
      case when v_mode = '2x2' then to_jsonb(p_team_a) end,
      case when v_mode = '2x2' then to_jsonb(p_team_b) end,
      p_table_id, coalesce(p_played_at, now()), '[]'::jsonb, 'live'
    )
    returning * into v_match;
  exception when unique_violation then
    raise exception 'mesa_ocupada' using errcode = '23505';
  end;

  perform public._registrar_auditoria(
    'match_started', 'match', v_match.id::text,
    public._ator_email() || ' iniciou a partida ' || public._rotulo_partida(v_match),
    jsonb_build_object('match', to_jsonb(v_match), 'players', public._nomes_partida(v_match))
  );
  return v_match;
end;
$$;

-- ------------------------------------------------------ remover_bola por valor
drop function if exists public.remover_bola(uuid, integer);

-- p_ball e o valor da bola ('1'..'15'), a mesma chave que o client usa para
-- achar a entrada (Number(entry.ball)). Entradas antigas nao numericas
-- ('branca') nao sao alcancaveis por aqui - nunca sao criadas por
-- registrar_bola, so existem em partidas anteriores as RPCs.
create or replace function public.remover_bola(p_match_id uuid, p_ball text)
returns public.matches
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.matches;
  v_log jsonb;
  v_removed jsonb;
  v_index integer;
begin
  perform public.require_role('gestor_partida');

  v_match := public._partida_ao_vivo(p_match_id);

  if p_ball is null or p_ball !~ '^([1-9]|1[0-5])$' then
    raise exception 'bola_invalida';
  end if;

  v_log := coalesce(v_match.ball_log, '[]'::jsonb);
  select entry, (ord - 1)::integer into v_removed, v_index
    from jsonb_array_elements(v_log) with ordinality as t(entry, ord)
   where entry ->> 'ball' ~ '^\d+$' and (entry ->> 'ball')::integer = p_ball::integer
   order by ord
   limit 1;
  if not found then
    raise exception 'bola_nao_encontrada';
  end if;

  update public.matches
     set ball_log = public._renumerar_log(v_log - v_index)
   where id = p_match_id
   returning * into v_match;

  perform public._registrar_auditoria(
    'ball_removed', 'match', p_match_id::text,
    public._ator_email() || ' removeu a bola ' || p_ball
      || ' da partida ' || public._rotulo_partida(v_match),
    jsonb_build_object('matchId', p_match_id, 'ball', p_ball, 'removedEntry', v_removed,
                       'players', public._nomes_partida(v_match))
  );
  return v_match;
end;
$$;

-- ------------------------------------------------------ versao da linha: clock_timestamp()
-- updated_at e o que o client usa para decidir qual copia da mesma linha e
-- a mais nova (upsertBy newerBy, ver src/domain/match.js). Com now() isso
-- nao era uma versao causal: now() e o inicio da TRANSACAO, entao uma
-- transacao que esperou o lock da linha (registrar_bola atras de
-- finalizar_partida, por exemplo) commitava por ULTIMO com updated_at MENOR
-- que a anterior, e o client descartava o estado real final (achado do
-- Prumo, reproduzido em PG18). clock_timestamp() e avaliado quando o trigger
-- roda, ou seja, depois de o UPDATE ter conseguido o lock da linha - e
-- portanto depois do commit de quem escreveu antes. Monotonico por linha
-- sob a serializacao que o proprio Postgres faz nos UPDATEs.
-- search_path fixo aproveita a redefinicao (lint 0011 do Supabase).
create or replace function public.touch_matches_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end;
$$;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end;
$$;

-- ------------------------------------------------------ grants (drop derruba)
revoke execute on function public.iniciar_partida(text, uuid, uuid, uuid[], uuid[], uuid, uuid, timestamptz) from public, anon;
revoke execute on function public.remover_bola(uuid, text) from public, anon;
grant execute on function public.iniciar_partida(text, uuid, uuid, uuid[], uuid[], uuid, uuid, timestamptz) to authenticated;
grant execute on function public.remover_bola(uuid, text) to authenticated;

commit;
