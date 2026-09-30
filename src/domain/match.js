import { sortByPlayedAt } from "../utils/date.js";
import { addIfAbsentBy, upsertBy } from "./collection.js";

// upsertBy/addIfAbsentBy fazem o trabalho genérico (dedupe + merge por id);
// aqui só se fixa a ordenação cronológica que é específica de partida.
// Ver collection.js para a política de desempate do dedupe.
//
// newerBy: "updated_at" desde o AUTH-01 1b (achado do Prumo). A mesma
// partida agora chega por DOIS canais - a resposta HTTP da RPC e o evento de
// realtime - e sem comparar versão uma resposta atrasada de registrar_bola
// (live, t1) ressuscitava uma partida que outro gestor já tinha finalizado
// (finished, t2, entregue antes pelo realtime). matches tem updated_at com
// trigger (touch_matches_updated_at), então toda escrita do servidor bumpa a
// versão - com clock_timestamp(), não now(): now() é o início da transação
// e quem esperou o lock da linha commitaria por último com carimbo menor
// (segundo achado do Prumo; migration 20260930_rpc_ajustes_1b e o teste
// concorrente em vault/Registro/anexos/AUTH-01-1a-testes/conc-updated-at.sh).
// Vale para os dois canais de propósito: o handler do realtime fica
// protegido contra evento fora de ordem pelo mesmo critério. O patch
// otimista do client (App.jsx, matchRpc) NÃO mexe em updated_at, então a
// linha do servidor sempre prevalece sobre ele. Linha sem updated_at (dados
// anteriores à coluna) continua sendo substituída, ver isAtLeastAsNew.
export function upsertMatch(matches, row) {
  return upsertBy(matches, row, { sort: sortByPlayedAt, newerBy: "updated_at" });
}

export function addMatchIfAbsent(matches, row) {
  return addIfAbsentBy(matches, row, { sort: sortByPlayedAt });
}

// Reproduz o patch de "Definir vencedor": no 2x2 nao ha um unico id vencedor
// (a dupla toda venceu), entao winner_id fica nulo e quem consome cai no
// fallback de winner_side (ver winnerSide acima).
export function finishMatchPatch(match, side, endedAt = new Date().toISOString()) {
  const doubles = matchMode(match) === "2x2";
  const winnerId = side === "a" ? match.player_a : match.player_b;
  return {
    winner_id: doubles ? null : winnerId,
    winner_side: side,
    status: "finished",
    ended_at: endedAt,
  };
}

export function matchMode(match) {
  return match?.mode === "2x2" ? "2x2" : "1x1";
}

export function matchSides(match) {
  if (matchMode(match) === "2x2") {
    return {
      a: Array.isArray(match.team_a) ? match.team_a.filter(Boolean) : [],
      b: Array.isArray(match.team_b) ? match.team_b.filter(Boolean) : [],
    };
  }
  return { a: [match?.player_a].filter(Boolean), b: [match?.player_b].filter(Boolean) };
}

export function matchPlayerIds(match) {
  const sides = matchSides(match);
  return [...sides.a, ...sides.b];
}

export function winnerSide(match) {
  if (match?.winner_side === "a" || match?.winner_side === "b") return match.winner_side;
  if (match?.winner_id === match?.player_a) return "a";
  if (match?.winner_id === match?.player_b) return "b";
  return null;
}

export function playerSide(match, playerId) {
  const sides = matchSides(match);
  if (sides.a.includes(playerId)) return "a";
  if (sides.b.includes(playerId)) return "b";
  return null;
}

export function playerWon(match, playerId) {
  const side = playerSide(match, playerId);
  return Boolean(side && side === winnerSide(match));
}

export function sideLabel(match, side, playerName) {
  return matchSides(match)[side].map(playerName).join(" + ");
}

export function teamKey(ids) {
  return ids.slice().sort().join("|");
}
