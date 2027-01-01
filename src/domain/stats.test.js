import { describe, expect, it } from "vitest";
import { computeDoublesStats, computeStats, doublesPlayerStats, marathonRecord, rankedByWilson, rankedFrom, rankingMinMatches, specialRecordCounts, splitRankingByMinimum, wilsonLowerBound } from "./stats.js";

const players = [
  { id: "a", name: "Ana" },
  { id: "b", name: "Beto" },
  { id: "c", name: "Caio" },
];

describe("stats domain", () => {
  it("computes wins, losses, percentage and streaks chronologically", () => {
    const stats = computeStats(players, [
      { id: "1", player_a: "a", player_b: "b", winner_id: "a" },
      { id: "2", player_a: "a", player_b: "c", winner_id: "a" },
      { id: "3", player_a: "a", player_b: "b", winner_id: "b" },
      { id: "4", player_a: "a", player_b: "c", winner_id: "a" },
    ]);

    expect(stats.a).toMatchObject({ wins: 3, losses: 1, total: 4, pct: 75, curStreak: 1, bestStreak: 2 });
    expect(stats.b).toMatchObject({ wins: 1, losses: 1, total: 2, pct: 50, curStreak: 1, bestStreak: 1 });
  });

  // Por que a query de matches desempata por created_at ANTES de id (ver
  // supabaseRepository.js): curStreak sai da ordem em que as partidas
  // chegam, e id e UUID aleatorio. Nos lotes que o horario congelado criou
  // (varias partidas com o mesmo played_at), desempatar por id deixaria o
  // sorteio do UUID decidir sequencia de vitoria. Este teste trava a
  // premissa: mesma dupla de partidas, so a ordem muda, e o resultado muda
  // junto.
  it("curStreak depende da ordem de chegada - por isso o desempate e cronologico", () => {
    const derrota = { id: "f-uuid-alto", player_a: "a", player_b: "b", winner_id: "b" };
    const vitoria = { id: "0-uuid-baixo", player_a: "a", player_b: "b", winner_id: "a" };

    // Ordem real (derrota as 02:02, vitoria as 02:03): a Ana esta com 1 de sequencia.
    expect(computeStats(players, [derrota, vitoria]).a).toMatchObject({ curStreak: 1, wins: 1, losses: 1 });
    // Ordem que o desempate por id daria (o "0" vem antes do "f"): a mesma
    // noite vira sequencia zerada.
    expect(computeStats(players, [vitoria, derrota]).a).toMatchObject({ curStreak: 0, wins: 1, losses: 1 });
  });

  it("keeps doubles outside the individual ranking and ranks the partnership", () => {
    const allPlayers = [...players, { id: "d", name: "Dani" }];
    const matches = [{
      id: "d1", mode: "2x2", player_a: "a", player_b: "c",
      team_a: ["a", "b"], team_b: ["c", "d"], winner_side: "a",
    }];
    expect(computeStats(allPlayers, matches).a.total).toBe(0);
    expect(computeDoublesStats(allPlayers, matches)["a|b"]).toMatchObject({ wins: 1, losses: 0, total: 1 });
    expect(doublesPlayerStats(allPlayers, matches, "a")[0]).toMatchObject({ id: "b", wins: 1 });
  });

  it("ranks by wins, percentage, fewer losses and name", () => {
    const ranked = rankedFrom({
      c: { id: "c", name: "Caio", wins: 2, losses: 0, pct: 100 },
      a: { id: "a", name: "Ana", wins: 2, losses: 1, pct: 67 },
      b: { id: "b", name: "Beto", wins: 1, losses: 0, pct: 100 },
    });

    expect(ranked.map((item) => item.id)).toEqual(["c", "a", "b"]);
  });

  it("o ranking geral usa o mesmo Wilson do dia, e mais vitórias continua em rankedFrom", () => {
    const stats = {
      a: rec("a", "Ana", 5, 0),
      b: rec("b", "Beto", 6, 4),
    };
    expect(order(rankedByWilson(stats))).toEqual(["a", "b"]);
    expect(order(rankedFrom({ ...stats }))).toEqual(["b", "a"]);
  });

  it("counts washout when the loser pots no group balls", () => {
    const records = specialRecordCounts(players, [
      {
        id: "1",
        player_a: "a",
        player_b: "b",
        winner_id: "a",
        ball_log: [
          { ball: "2", by: "a", type: "pot" },
          { ball: "1", by: "a", type: "pot" },
        ],
      },
    ]);

    expect(records.find((item) => item.id === "a").washouts).toBe(1);
  });

  it("não conta lavada quando a partida não teve a ordem das bolas registrada", () => {
    const records = specialRecordCounts(players, [
      { id: "1", player_a: "a", player_b: "b", winner_id: "a", ball_log: [] },
    ]);

    expect(records.find((item) => item.id === "a").washouts).toBe(0);
  });

  it("agrupa a maratona por dia de jogatina, não por dia de calendário", () => {
    // mesma noite: 23h de 23/06 e 01h de 24/06 no horário de Brasília
    const record = marathonRecord(players, [
      { id: "1", player_a: "a", player_b: "b", winner_id: "a", played_at: "2026-06-24T02:00:00.000Z" },
      { id: "2", player_a: "a", player_b: "b", winner_id: "a", played_at: "2026-06-24T04:00:00.000Z" },
    ]);

    expect(record).toMatchObject({ value: 2, holder: "Ana" });
  });

  it("calcula sequências pela cronologia, não pela ordem do array", () => {
    const cronologico = [
      { id: "1", player_a: "a", player_b: "b", winner_id: "b", played_at: "2026-06-01T20:00:00.000Z" },
      { id: "2", player_a: "a", player_b: "b", winner_id: "a", played_at: "2026-06-02T20:00:00.000Z" },
      { id: "3", player_a: "a", player_b: "b", winner_id: "a", played_at: "2026-06-03T20:00:00.000Z" },
    ];
    const embaralhado = [cronologico[2], cronologico[0], cronologico[1]];

    expect(computeStats(players, embaralhado).a).toMatchObject(
      { curStreak: computeStats(players, cronologico).a.curStreak, bestStreak: 2 },
    );
    expect(computeStats(players, embaralhado).a.curStreak).toBe(2);
  });

  it("não inventa derrota quando o 1x1 foi finalizado só com winner_side", () => {
    const stats = computeStats(players, [
      { id: "1", player_a: "a", player_b: "b", winner_id: null, winner_side: "b" },
    ]);

    expect(stats.b).toMatchObject({ wins: 1, losses: 0 });
    expect(stats.a).toMatchObject({ wins: 0, losses: 1 });
  });

  it("ignora partida sem vencedor definido em vez de dar derrota ao player_a", () => {
    const stats = computeStats(players, [
      { id: "1", player_a: "a", player_b: "b", winner_id: null, winner_side: null },
    ]);

    expect(stats.a).toMatchObject({ wins: 0, losses: 0, total: 0 });
    expect(stats.b).toMatchObject({ wins: 0, losses: 0, total: 0 });
  });
});

const rec = (id, name, wins, losses) => ({ id, name, wins, losses, total: wins + losses, pct: wins + losses ? Math.round((wins / (wins + losses)) * 100) : 0 });
const order = (list) => list.map((stat) => stat.id);

describe("ranking do dia por Wilson", () => {
  it("5-0 passa à frente de 6-4 só no Wilson; rankedFrom continua por vitórias", () => {
    const stats = { a: rec("a", "Ana", 5, 0), b: rec("b", "Beto", 6, 4) };
    expect(order(rankedByWilson(stats))).toEqual(["a", "b"]);
    expect(order(rankedFrom({ ...stats }))).toEqual(["b", "a"]);
  });

  it("calcula o limite inferior com z=1,96", () => {
    expect(wilsonLowerBound(5, 5)).toBeCloseTo(0.565508, 5);
    expect(wilsonLowerBound(6, 10)).toBeCloseTo(0.31267, 5);
  });

  it("devolve 0 exato sem partidas ou sem vitórias", () => {
    expect(wilsonLowerBound(0, 0)).toBe(0);
    expect(wilsonLowerBound(0, 11)).toBe(0);
  });

  it("0-1 fica acima de 0-11", () => {
    const stats = { a: rec("a", "Ana", 0, 11), b: rec("b", "Beto", 0, 1) };
    expect(order(rankedByWilson(stats))).toEqual(["b", "a"]);
  });

  it("3-0 fica abaixo de 8-2", () => {
    const stats = { a: rec("a", "Ana", 3, 0), b: rec("b", "Beto", 8, 2) };
    expect(wilsonLowerBound(3, 3)).toBeLessThan(wilsonLowerBound(8, 10));
    expect(order(rankedByWilson(stats))).toEqual(["b", "a"]);
  });

  it("empate de Wilson cai no desempate por vitórias, derrotas e nome", () => {
    const stats = {
      z: rec("z", "Zeca", 2, 1),
      a: rec("a", "Ana", 2, 1),
      c: rec("c", "Caio", 0, 3),
      d: rec("d", "Duda", 0, 0),
      b: rec("b", "Beto", 0, 1),
    };
    expect(order(rankedByWilson(stats))).toEqual(["a", "z", "d", "b", "c"]);
  });

  it("não muta a entrada nem acrescenta wilson/score aos objetos", () => {
    const stats = Object.freeze({
      a: Object.freeze(rec("a", "Ana", 5, 0)),
      b: Object.freeze(rec("b", "Beto", 6, 4)),
    });
    const before = JSON.stringify(stats);
    const ranked = rankedByWilson(stats);
    expect(JSON.stringify(stats)).toBe(before);
    expect(ranked[0]).toBe(stats.a);
    ranked.forEach((stat) => {
      expect(stat).not.toHaveProperty("wilson");
      expect(stat).not.toHaveProperty("score");
    });
  });
});

describe("mínimo proporcional para entrar no ranking", () => {
  it("temporada vazia ou pequena tem piso 1", () => {
    expect(rankingMinMatches(0)).toBe(1);
    expect(rankingMinMatches(1)).toBe(1);
    expect(rankingMinMatches(20)).toBe(1);
  });

  it("arredonda 5% para cima", () => {
    expect(rankingMinMatches(21)).toBe(2);
    expect(rankingMinMatches(40)).toBe(2);
    expect(rankingMinMatches(41)).toBe(3);
  });

  it("2026 com 1.955 partidas exige 98 jogos", () => {
    expect(rankingMinMatches(1955)).toBe(98);
  });

  it("separa classificados de quem ainda está em classificação", () => {
    const ranked = [
      rec("a", "Ana", 60, 40),
      rec("b", "Beto", 10, 5),
      rec("c", "Caio", 0, 0),
    ];
    const split = splitRankingByMinimum(ranked, 1955);
    expect(split.minimum).toBe(98);
    expect(split.classified.map((row) => row.id)).toEqual(["a"]);
    expect(split.pending.map((row) => [row.id, row.missing])).toEqual([["b", 83]]);
  });
});
