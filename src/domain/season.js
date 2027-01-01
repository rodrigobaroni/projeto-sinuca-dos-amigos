import { calendarYear } from "../utils/date.js";
import { computeDoublesStats, computeStats, rankedByWilson, splitRankingByMinimum } from "./stats.js";
import { matchMode } from "./match.js";

export const ALL_SEASONS_SLUG = "all";

// Temporada = ano civil da data da partida em America/Sao_Paulo.
// Virada à meia-noite de 01/01. O Dia de Jogatina continua às 12h00.
export function seasonYear(ts) {
  return calendarYear(ts);
}

export function currentSeasonYear(now = Date.now()) {
  return seasonYear(now);
}

function seasonFromYear(year, currentYear) {
  return {
    slug: String(year),
    label: `Temporada ${year}`,
    year: String(year),
    is_current: String(year) === String(currentYear),
  };
}

// Anos que têm partida, mais o ano atual mesmo vazio. 2028 entra sozinho na virada.
export function buildSeasons(matches = [], now = Date.now()) {
  const currentYear = currentSeasonYear(now);
  const years = new Set();
  if (currentYear) years.add(currentYear);
  for (const match of matches) {
    const year = seasonYear(match?.played_at);
    if (year) years.add(year);
  }
  return [...years]
    .sort((a, b) => b.localeCompare(a))
    .map((year) => seasonFromYear(year, currentYear));
}

export function seasonBySlug(seasons, slug) {
  return (seasons || []).find((season) => season.slug === slug) || null;
}

export function currentSeason(seasons = []) {
  return (seasons || []).find((season) => season.is_current) || seasons[0] || seasonFromYear(currentSeasonYear(), currentSeasonYear());
}

export function isAllSeasons(season) {
  return !season || season.slug === ALL_SEASONS_SLUG;
}

export function matchInSeason(match, season) {
  if (isAllSeasons(season)) return true;
  const year = seasonYear(match?.played_at);
  return Boolean(year) && year === String(season.slug || season.year || "");
}

export function filterMatchesBySeason(matches = [], season) {
  if (isAllSeasons(season)) return matches.slice();
  return matches.filter((match) => matchInSeason(match, season));
}

export function rankingForSeason(players, matches, season) {
  return rankedByWilson(computeStats(players, filterMatchesBySeason(matches, season)));
}

export function doublesRankingForSeason(players, matches, season) {
  return rankedByWilson(computeDoublesStats(players, filterMatchesBySeason(matches, season)));
}

export function seasonChampion(players, matches, season) {
  const scoped = filterMatchesBySeason(matches, season).filter((match) => matchMode(match) === "1x1");
  const ranking = rankingForSeason(players, matches, season);
  return splitRankingByMinimum(ranking, scoped.length).classified[0] || null;
}

export function seasonStatus(season, currentYear = currentSeasonYear()) {
  if (isAllSeasons(season)) return "historico";
  const year = String(season?.year || season?.slug || "");
  if (year && year < String(currentYear)) return "encerrada";
  return "ativa";
}

export function seasonSelectOptions(seasons = []) {
  const ordered = (seasons || []).slice().sort((a, b) => {
    if (a.is_current !== b.is_current) return a.is_current ? -1 : 1;
    return String(b.slug).localeCompare(String(a.slug));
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
