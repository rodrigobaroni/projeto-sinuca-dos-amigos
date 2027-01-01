import { playedAtMs } from "../utils/date.js";
import { computeDoublesStats, computeStats, rankedFrom } from "./stats.js";

export const ALL_SEASONS_SLUG = "all";

// Seed local: o front continua filtrando mesmo antes da tabela `seasons`
// existir no banco. 15:00Z = 12:00 BRT, alinhado ao Dia de Jogatina.
export const DEFAULT_SEASONS = [
  {
    slug: "2026",
    label: "Temporada 2026",
    starts_at: "2026-01-01T15:00:00.000Z",
    ends_at: "2027-01-01T15:00:00.000Z",
    is_current: false,
  },
  {
    slug: "2027",
    label: "Temporada 2027",
    starts_at: "2027-01-01T15:00:00.000Z",
    ends_at: null,
    is_current: true,
  },
];

export function resolveSeasons(rows) {
  return Array.isArray(rows) && rows.length ? rows : DEFAULT_SEASONS;
}

export function seasonBySlug(seasons, slug) {
  return (seasons || []).find((season) => season.slug === slug) || null;
}

export function currentSeason(seasons = DEFAULT_SEASONS) {
  return (seasons || []).find((season) => season.is_current) || seasons[seasons.length - 1] || DEFAULT_SEASONS[1];
}

export function isAllSeasons(season) {
  return !season || season.slug === ALL_SEASONS_SLUG;
}

// Início inclusivo, fim exclusivo: 12:00 da virada pertence só à temporada
// que começa, igual a matchesInRange no Dia de Jogatina.
export function matchInSeason(match, season) {
  if (isAllSeasons(season)) return true;
  const playedAt = playedAtMs(match);
  if (playedAt === null) return false;
  const start = new Date(season.starts_at).getTime();
  if (!Number.isFinite(start) || playedAt < start) return false;
  if (!season.ends_at) return true;
  const end = new Date(season.ends_at).getTime();
  return Number.isFinite(end) ? playedAt < end : true;
}

export function filterMatchesBySeason(matches = [], season) {
  if (isAllSeasons(season)) return matches.slice();
  return matches.filter((match) => matchInSeason(match, season));
}

export function rankingForSeason(players, matches, season) {
  return rankedFrom(computeStats(players, filterMatchesBySeason(matches, season)));
}

export function doublesRankingForSeason(players, matches, season) {
  return rankedFrom(computeDoublesStats(players, filterMatchesBySeason(matches, season)));
}

export function seasonChampion(players, matches, season) {
  return rankingForSeason(players, matches, season).find((row) => row.total > 0) || null;
}

export function seasonStatus(season) {
  if (isAllSeasons(season)) return "historico";
  if (season.is_current) return "ativa";
  return "encerrada";
}

export function seasonSelectOptions(seasons = DEFAULT_SEASONS) {
  const ordered = (seasons || []).slice().sort((a, b) => {
    if (a.is_current !== b.is_current) return a.is_current ? -1 : 1;
    return String(b.starts_at).localeCompare(String(a.starts_at));
  });
  return [
    ...ordered.map((season) => ({
      slug: season.slug,
      label: season.is_current ? `${season.slug} (Atual)` : `${season.slug} (Encerrada)`,
      season,
    })),
    { slug: ALL_SEASONS_SLUG, label: "Geral (2026+)", season: { slug: ALL_SEASONS_SLUG, label: "Geral" } },
  ];
}

export function seasonBadgeLabel(status) {
  if (status === "ativa") return "ATIVA";
  if (status === "encerrada") return "ENCERRADA";
  return "HISTÓRICO";
}
