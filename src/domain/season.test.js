import { describe, expect, it } from "vitest";
import { computeStats, rankedFrom } from "./stats.js";
import {
  ALL_SEASONS_SLUG,
  DEFAULT_SEASONS,
  currentSeason,
  filterMatchesBySeason,
  rankingForSeason,
  resolveSeasons,
  seasonBySlug,
  seasonChampion,
  seasonSelectOptions,
  seasonStatus,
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

describe("temporadas", () => {
  it("define 2026 e 2027 com virada às 12h00 BRT (15:00Z)", () => {
    const s2026 = seasonBySlug(DEFAULT_SEASONS, "2026");
    const s2027 = seasonBySlug(DEFAULT_SEASONS, "2027");

    expect(s2026).toMatchObject({
      slug: "2026",
      starts_at: "2026-01-01T15:00:00.000Z",
      ends_at: "2027-01-01T15:00:00.000Z",
      is_current: false,
    });
    expect(s2027).toMatchObject({
      slug: "2027",
      starts_at: "2027-01-01T15:00:00.000Z",
      ends_at: null,
      is_current: true,
    });
    expect(currentSeason(DEFAULT_SEASONS).slug).toBe("2027");
  });

  it("coloca a madrugada de 01/01/2027 ainda na temporada 2026, pelo Dia de Jogatina", () => {
    const reveillon = match("reveillon", "2027-01-01T04:30:00.000Z", "a"); // 01:30 BRT
    const virada = match("virada", "2027-01-01T15:00:00.000Z", "b"); // 12:00 BRT

    expect(filterMatchesBySeason([reveillon, virada], seasonBySlug(DEFAULT_SEASONS, "2026")).map((item) => item.id))
      .toEqual(["reveillon"]);
    expect(filterMatchesBySeason([reveillon, virada], seasonBySlug(DEFAULT_SEASONS, "2027")).map((item) => item.id))
      .toEqual(["virada"]);
  });

  it("não conta o instante da virada em duas temporadas", () => {
    const noon = match("noon", "2027-01-01T15:00:00.000Z", "a");
    expect(filterMatchesBySeason([noon], seasonBySlug(DEFAULT_SEASONS, "2026"))).toEqual([]);
    expect(filterMatchesBySeason([noon], seasonBySlug(DEFAULT_SEASONS, "2027"))).toHaveLength(1);
  });

  it("Geral devolve todas as partidas, sem recorte de temporada", () => {
    const matches = [
      match("m1", "2026-06-23T20:52:00.000Z", "a"),
      match("m2", "2027-01-02T20:00:00.000Z", "b"),
    ];
    expect(filterMatchesBySeason(matches, { slug: ALL_SEASONS_SLUG })).toHaveLength(2);
  });

  it("ranking de 2026 com só partidas de 2026 bate com o ranking atual (sem temporada)", () => {
    const matches2026 = [
      match("1", "2026-06-23T20:52:00.000Z", "a"),
      match("2", "2026-07-10T22:00:00.000Z", "b"),
      match("3", "2026-09-15T23:10:00.000Z", "a"),
      match("4", "2026-12-02T02:22:28.691Z", "b"), // 01/12/2026 23:22 BRT
      match("5", "2026-08-01T21:00:00.000Z", "a", "a", "c"),
      match("6", "2026-08-01T22:00:00.000Z", "c", "b", "c"),
    ];

    const rankingAtual = rankedFrom(computeStats(players, matches2026));
    const ranking2026 = rankingForSeason(players, matches2026, seasonBySlug(DEFAULT_SEASONS, "2026"));

    expect(ranking2026.map((row) => ({ id: row.id, wins: row.wins, losses: row.losses, total: row.total, pct: row.pct })))
      .toEqual(rankingAtual.map((row) => ({ id: row.id, wins: row.wins, losses: row.losses, total: row.total, pct: row.pct })));
  });

  it("ranking de 2027 começa zerado quando ainda não há partidas na temporada", () => {
    const matches2026 = [
      match("1", "2026-06-23T20:52:00.000Z", "a"),
      match("2", "2026-12-02T02:22:28.691Z", "b"),
    ];
    const ranking2027 = rankingForSeason(players, matches2026, seasonBySlug(DEFAULT_SEASONS, "2027"));
    expect(ranking2027.every((row) => row.total === 0 && row.wins === 0)).toBe(true);
  });

  it("Geral soma 2026 e 2027", () => {
    const matches = [
      match("1", "2026-06-23T20:52:00.000Z", "a"),
      match("2", "2027-01-02T20:00:00.000Z", "a"),
    ];
    const geral = rankingForSeason(players, matches, { slug: ALL_SEASONS_SLUG });
    expect(geral.find((row) => row.id === "a")).toMatchObject({ wins: 2, total: 2 });
  });

  it("campeão da temporada é o primeiro do ranking com jogos", () => {
    const matches = [
      match("1", "2026-06-23T20:52:00.000Z", "a"),
      match("2", "2026-07-10T22:00:00.000Z", "a"),
      match("3", "2026-08-01T21:00:00.000Z", "b"),
    ];
    expect(seasonChampion(players, matches, seasonBySlug(DEFAULT_SEASONS, "2026"))).toMatchObject({
      id: "a",
      wins: 2,
    });
    expect(seasonChampion(players, matches, seasonBySlug(DEFAULT_SEASONS, "2027"))).toBeNull();
  });

  it("status da temporada: ativa, encerrada ou histórico geral", () => {
    expect(seasonStatus(seasonBySlug(DEFAULT_SEASONS, "2027"))).toBe("ativa");
    expect(seasonStatus(seasonBySlug(DEFAULT_SEASONS, "2026"))).toBe("encerrada");
    expect(seasonStatus({ slug: ALL_SEASONS_SLUG })).toBe("historico");
  });

  it("opções do seletor: atual, encerradas e Geral", () => {
    expect(seasonSelectOptions(DEFAULT_SEASONS).map((option) => option.slug)).toEqual(["2027", "2026", ALL_SEASONS_SLUG]);
  });

  it("usa o seed local quando o banco ainda não tem a tabela seasons", () => {
    expect(resolveSeasons(null)).toEqual(DEFAULT_SEASONS);
    expect(resolveSeasons([])).toEqual(DEFAULT_SEASONS);
    const fromDb = [{ slug: "2026", label: "Temporada 2026", starts_at: "2026-01-01T15:00:00Z", ends_at: "2027-01-01T15:00:00Z", is_current: false }];
    expect(resolveSeasons(fromDb)).toEqual(fromDb);
  });
});
