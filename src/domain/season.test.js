import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { computeStats, rankedByWilson, rankedFrom, splitRankingByMinimum } from "./stats.js";
import {
  ALL_SEASONS_SLUG,
  buildSeasons,
  currentSeasonYear,
  filterMatchesBySeason,
  rankingForSeason,
  seasonBySlug,
  seasonChampion,
  seasonSelectOptions,
  seasonStatus,
  seasonYear,
} from "./season.js";

const players = [
  { id: "a", name: "Felipe Kchevi" },
  { id: "b", name: "Rodrigo Baroni" },
  { id: "c", name: "Anderson Kchevi" },
];

const match = (id, played_at, winner_id, player_a = "a", player_b = "b") => ({
  id,
  played_at,
  player_a,
  player_b,
  winner_id,
  status: "finished",
  mode: "1x1",
});

describe("temporadas derivadas do ano", () => {
  it("31/12 23:59 BRT ainda é o ano anterior; 01/01 00:00 BRT abre o ano novo", () => {
    expect(seasonYear("2027-01-01T02:59:00.000Z")).toBe("2026"); // 31/12 23:59 BRT
    expect(seasonYear("2027-01-01T02:59:59.000Z")).toBe("2026");
    expect(seasonYear("2027-01-01T03:00:00.000Z")).toBe("2027"); // 01/01 00:00 BRT
    expect(seasonYear("2028-01-01T02:59:59.000Z")).toBe("2027");
    expect(seasonYear("2028-01-01T03:00:00.000Z")).toBe("2028");
    expect(seasonYear("2026-12-31T23:59:00")).toBe("2026");
    expect(seasonYear("2027-01-01T00:00:00")).toBe("2027");
  });

  it("2028 aparece sozinho quando o relógio passa da meia-noite, mesmo sem partidas", () => {
    const matches = [match("1", "2026-06-23T20:52:00.000Z", "a")];
    const antes = buildSeasons(matches, "2028-01-01T02:59:00.000Z");
    const depois = buildSeasons(matches, "2028-01-01T03:00:00.000Z");

    expect(antes.map((season) => season.slug)).toEqual(["2027", "2026"]);
    expect(currentSeasonYear("2028-01-01T02:59:00.000Z")).toBe("2027");
    expect(depois.map((season) => season.slug)).toEqual(["2028", "2026"]);
    expect(depois.find((season) => season.slug === "2028")).toMatchObject({ is_current: true });
    expect(seasonSelectOptions(depois).map((option) => option.slug)).toEqual(["2028", "2026", ALL_SEASONS_SLUG]);
  });

  it("a madrugada de 01/01 já pertence ao ano novo", () => {
    const vespera = match("vespera", "2027-01-01T02:59:00.000Z", "a");
    const meiaNoite = match("meia-noite", "2027-01-01T03:00:00.000Z", "b");
    const madrugada = match("madrugada", "2027-01-01T04:30:00.000Z", "a");
    const seasons = buildSeasons([vespera, meiaNoite, madrugada], "2027-01-02T03:00:00.000Z");

    expect(filterMatchesBySeason([vespera, meiaNoite, madrugada], seasonBySlug(seasons, "2026")).map((item) => item.id)).toEqual(["vespera"]);
    expect(filterMatchesBySeason([vespera, meiaNoite, madrugada], seasonBySlug(seasons, "2027")).map((item) => item.id)).toEqual(["meia-noite", "madrugada"]);
  });

  it("ano anterior ao atual fica encerrado e o campeão é calculado", () => {
    const matches = [
      match("1", "2026-06-23T20:52:00.000Z", "a"),
      match("2", "2026-07-10T22:00:00.000Z", "a"),
      match("3", "2026-08-01T21:00:00.000Z", "b"),
    ];
    const seasons = buildSeasons(matches, "2027-06-01T15:00:00.000Z");
    const s2026 = seasonBySlug(seasons, "2026");
    const s2027 = seasonBySlug(seasons, "2027");

    expect(seasonStatus(s2026, "2027")).toBe("encerrada");
    expect(seasonStatus(s2027, "2027")).toBe("ativa");
    expect(seasonStatus({ slug: ALL_SEASONS_SLUG }, "2027")).toBe("historico");
    expect(seasonChampion(players, matches, s2026)).toMatchObject({ id: "a", wins: 2 });
    expect(seasonChampion(players, matches, s2027)).toBeNull();
  });

  it("ranking de 2027 começa zerado quando ainda não há partidas na temporada", () => {
    const matches2026 = [
      match("1", "2026-06-23T20:52:00.000Z", "a"),
      match("2", "2026-12-02T02:22:28.691Z", "b"),
    ];
    const seasons = buildSeasons(matches2026, "2027-01-01T16:00:00.000Z");
    const ranking2027 = rankingForSeason(players, matches2026, seasonBySlug(seasons, "2027"));
    expect(ranking2027.every((row) => row.total === 0 && row.wins === 0)).toBe(true);
  });

  it("ranking de 2026 com só partidas de 2026 bate com o ranking sem recorte", () => {
    const matches2026 = [
      match("1", "2026-06-23T20:52:00.000Z", "a"),
      match("2", "2026-07-10T22:00:00.000Z", "b"),
      match("3", "2026-09-15T23:10:00.000Z", "a"),
      match("4", "2026-12-02T02:22:28.691Z", "b"),
      match("5", "2026-08-01T21:00:00.000Z", "a", "a", "c"),
      match("6", "2026-08-01T22:00:00.000Z", "c", "b", "c"),
    ];
    const seasons = buildSeasons(matches2026, "2027-01-02T15:00:00.000Z");
    const rankingAtual = rankedByWilson(computeStats(players, matches2026));
    const ranking2026 = rankingForSeason(players, matches2026, seasonBySlug(seasons, "2026"));
    expect(ranking2026.map((row) => ({ id: row.id, wins: row.wins, losses: row.losses, total: row.total })))
      .toEqual(rankingAtual.map((row) => ({ id: row.id, wins: row.wins, losses: row.losses, total: row.total })));
  });

  it("ranking da temporada ordena pelo mesmo Wilson do dia, não pelo total de vitórias", () => {
    const matches = [
      ...Array.from({ length: 5 }, (_, i) => match(`a${i}`, "2026-06-23T20:52:00.000Z", "a", "a", "c")),
      ...Array.from({ length: 6 }, (_, i) => match(`b${i}`, "2026-06-24T20:52:00.000Z", "b", "b", "c")),
      ...Array.from({ length: 4 }, (_, i) => match(`c${i}`, "2026-06-25T20:52:00.000Z", "c", "b", "c")),
    ];
    const seasons = buildSeasons(matches, "2027-01-02T15:00:00.000Z");
    const ranking = rankingForSeason(players, matches, seasonBySlug(seasons, "2026"));
    expect(ranking.filter((row) => row.total > 0).map((row) => row.id)).toEqual(["a", "b", "c"]);
    expect(rankedFrom(computeStats(players, matches)).filter((row) => row.total > 0).map((row) => row.id)).toEqual(["b", "a", "c"]);
  });

  it("ranking de 2026 dos dados de HML segue o Wilson e o campeão passa a ser Rodrigo", () => {
    const fixture = JSON.parse(readFileSync(new URL("./fixtures/hml-2026-ranking.json", import.meta.url), "utf8"));
    const finished = fixture.matches.filter((item) => item.status !== "live" && (item.winner_id || item.winner_side));
    const seasons = buildSeasons(finished, "2027-01-01T16:00:00.000Z");
    const ranking2026 = rankingForSeason(fixture.players, finished, seasonBySlug(seasons, "2026")).filter((row) => row.total > 0);
    const rankingWilson = rankedByWilson(computeStats(fixture.players, finished)).filter((row) => row.total > 0);
    const rankingVitorias = rankedFrom(computeStats(fixture.players, finished)).filter((row) => row.total > 0);
    const ranking2027 = rankingForSeason(fixture.players, finished, seasonBySlug(seasons, "2027"));
    const geral = rankingForSeason(fixture.players, finished, { slug: ALL_SEASONS_SLUG }).filter((row) => row.total > 0);

    expect(rankingVitorias.slice(0, 3).map((row) => [row.name, row.wins, row.losses])).toEqual([
      ["Felipe Kchevi", 564, 378],
      ["Rodrigo Baroni", 561, 288],
      ["Anderson Kchevi", 189, 238],
    ]);
    const classified2026 = splitRankingByMinimum(ranking2026, finished.length);
    expect(classified2026.minimum).toBe(98);
    expect(classified2026.classified).toHaveLength(9);
    expect(classified2026.classified.slice(0, 3).map((row) => [row.name, row.wins, row.losses])).toEqual([
      ["Rodrigo Baroni", 561, 288],
      ["Felipe Kchevi", 564, 378],
      ["Rodrigo Costa", 159, 125],
    ]);
    expect(classified2026.pending.find((row) => row.name === "Ramon quaresma")).toMatchObject({ total: 15, missing: 83 });
    expect(seasonChampion(fixture.players, finished, seasonBySlug(seasons, "2026"))).toMatchObject({ name: "Rodrigo Baroni", wins: 561 });
    expect(ranking2026.map((row) => [row.id, row.wins, row.losses, row.total]))
      .toEqual(rankingWilson.map((row) => [row.id, row.wins, row.losses, row.total]));
    expect(geral.map((row) => row.id)).toEqual(ranking2026.map((row) => row.id));
    expect(ranking2027.every((row) => row.total === 0)).toBe(true);
    expect(filterMatchesBySeason(finished, seasonBySlug(seasons, "2026"))).toHaveLength(finished.length);
    expect(filterMatchesBySeason(finished, seasonBySlug(seasons, "2027"))).toHaveLength(0);
    expect(finished).toHaveLength(1955);
  });

  it("Geral soma todas as temporadas", () => {
    const matches = [
      match("1", "2026-06-23T20:52:00.000Z", "a"),
      match("2", "2027-01-02T20:00:00.000Z", "a"),
    ];
    const geral = rankingForSeason(players, matches, { slug: ALL_SEASONS_SLUG });
    expect(geral.find((row) => row.id === "a")).toMatchObject({ wins: 2, total: 2 });
  });
});
