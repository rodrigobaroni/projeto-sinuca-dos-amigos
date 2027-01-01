import { useEffect, useMemo, useRef, useState } from "react";
import { Ball } from "./components/balls.jsx";
import { ConfirmDialog, Sheet, Toast } from "./components/layout.jsx";
import { PlayerPickerModal } from "./components/PlayerPickerModal.jsx";
import { MatchSheet, PlayerSheet } from "./components/sheets.jsx";
import { NAV } from "./constants.js";
import { matchMode, upsertMatch } from "./domain/match.js";
import {
  ALL_SEASONS_SLUG,
  buildSeasons,
  currentSeason,
  currentSeasonYear,
  filterMatchesBySeason,
  seasonBadgeLabel,
  seasonBySlug,
  seasonChampion,
  seasonSelectOptions,
  seasonStatus,
} from "./domain/season.js";
import { computeDoublesStats, computeStats, rankedByWilson, splitRankingByMinimum } from "./domain/stats.js";
import { useQueue } from "./hooks/useQueue.js";
import { createRepository } from "./services/supabaseRepository.js";
import { AdminView } from "./views/AdminView.jsx";
import { MatchesView } from "./views/MatchesView.jsx";
import { PlayerView } from "./views/PlayerView.jsx";
import { RankingView } from "./views/RankingView.jsx";
import { RecordsView } from "./views/RecordsView.jsx";
import { RulesView } from "./views/RulesView.jsx";

const CURRENT_PLAYER_KEY = "sinuca-current-player";
const SELECTED_SEASON_KEY = "sinuca-selected-season";

export function App({ supabaseClient }) {
  const query = useMemo(() => new URLSearchParams(window.location.search), []);
  const queryPlayerId = query.get("player") || "";
  const repo = useMemo(() => (supabaseClient ? createRepository(supabaseClient) : null), [supabaseClient]);

  const [players, setPlayers] = useState([]);
  const [matches, setMatches] = useState([]);
  const [clips, setClips] = useState([]);
  const [selectedSeasonSlug, setSelectedSeasonSlug] = useState(() => window.localStorage.getItem(SELECTED_SEASON_KEY) || "");
  const [rulesOpen, setRulesOpen] = useState(false);
  const [currentPlayerId, setCurrentPlayerId] = useState(() => queryPlayerId || window.localStorage.getItem(CURRENT_PLAYER_KEY) || "");
  const [current, setCurrent] = useState(() => (queryPlayerId || window.localStorage.getItem(CURRENT_PLAYER_KEY)) ? "jogador" : "ranking");
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminUser, setAdminUser] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [sheet, setSheet] = useState(null);
  const [confirmRequest, setConfirmRequest] = useState(null);
  const toastTimer = useRef(null);
  const confirmResolver = useRef(null);

  const finished = useMemo(() => matches.filter((match) => match.status !== "live" && (match.winner_id || match.winner_side)), [matches]);
  const liveMatches = useMemo(() => matches.filter((match) => match.status === "live"), [matches]);
  const seasons = useMemo(() => buildSeasons(matches), [matches]);
  const activeSeason = currentSeason(seasons);
  const selectedSeason = selectedSeasonSlug === ALL_SEASONS_SLUG
    ? { slug: ALL_SEASONS_SLUG, label: "Geral" }
    : (seasonBySlug(seasons, selectedSeasonSlug) || activeSeason);
  const selectedStatus = seasonStatus(selectedSeason, currentSeasonYear());
  const seasonFinished = useMemo(() => filterMatchesBySeason(finished, selectedSeason), [finished, selectedSeason]);
  const seasonLiveMatches = useMemo(() => filterMatchesBySeason(liveMatches, selectedSeason), [liveMatches, selectedSeason]);
  const stats = useMemo(() => computeStats(players, seasonFinished), [players, seasonFinished]);
  const ranked = useMemo(() => rankedByWilson(stats), [stats]);
  const doublesRanked = useMemo(() => rankedByWilson(computeDoublesStats(players, seasonFinished)), [players, seasonFinished]);
  const closedSeasonChampions = useMemo(() => seasons
    .filter((season) => !season.is_current)
    .map((season) => {
      const seasonMatches = filterMatchesBySeason(finished, season);
      const ranking = rankedByWilson(computeStats(players, seasonMatches));
      const singles = seasonMatches.filter((match) => matchMode(match) === "1x1");
      return { season, champion: seasonChampion(players, finished, season), ranked: splitRankingByMinimum(ranking, singles.length).classified };
    }), [seasons, players, finished]);
  const queue = useQueue({ repo, matches, enabled: isAdmin });

  const playerById = (id) => players.find((player) => player.id === id);
  const playerName = (id) => playerById(id)?.name || "?";
  const currentPlayer = playerById(currentPlayerId);
  const showToast = (message) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2200);
  };
  const requestConfirm = (request) => new Promise((resolve) => {
    confirmResolver.current?.(false);
    confirmResolver.current = resolve;
    setConfirmRequest(request);
  });
  const closeConfirm = (confirmed) => {
    confirmResolver.current?.(confirmed);
    confirmResolver.current = null;
    setConfirmRequest(null);
  };

  // silent: recarrega sem passar pela tela de loading. Necessario porque
  // setLoading(true) troca o "content" inteiro por <div className="loading">
  // (ver abaixo), o que desmonta o AdminView e derruba estado local como o
  // overlay de "Definir vencedor" aberto - o admin perderia a chance de tentar
  // de novo justo quando a escrita falhou. O tratamento de erro (setError)
  // continua igual nos dois modos.
  const load = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError("");
    if (!repo) {
      setError("Configure o Supabase nas variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON.");
      if (!silent) setLoading(false);
      return;
    }
    try {
      const data = await repo.loadScoreboard();
      setPlayers(data.players);
      setMatches(data.matches);
      setClips(data.clips || []);
      try {
        setAuditLogs(await repo.listAuditLogs());
      } catch {
        setAuditLogs([]);
      }
    } catch (loadError) {
      setError(loadError.message);
      if (!silent) setLoading(false);
      return;
    }
    if (!silent) setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!players.length || !currentPlayerId) return;
    if (players.some((player) => player.id === currentPlayerId)) {
      window.localStorage.setItem(CURRENT_PLAYER_KEY, currentPlayerId);
      return;
    }
    setCurrentPlayerId("");
    window.localStorage.removeItem(CURRENT_PLAYER_KEY);
  }, [currentPlayerId, players]);

  useEffect(() => {
    if (!repo) return;
    repo.getSession().then((session) => {
      setIsAdmin(Boolean(session));
      setAdminUser(session?.user ? { id: session.user.id, email: session.user.email } : null);
    }).catch(() => {
      setIsAdmin(false);
      setAdminUser(null);
    });
    return repo.onAuthStateChange((session) => {
      setIsAdmin(Boolean(session));
      setAdminUser(session?.user ? { id: session.user.id, email: session.user.email } : null);
    });
  }, [repo]);

  useEffect(() => {
    if (!repo) return;
    return repo.onMatchesChange(({ eventType, new: newRow, old: oldRow }) => {
      setMatches((items) => {
        if (eventType === "DELETE") return items.filter((match) => match.id !== oldRow.id);
        // A linha que chega do realtime e sempre a verdade mais recente (o
        // admin pode lancar uma partida retroativa; upsertMatch reordena).
        return upsertMatch(items, newRow);
      });
    });
  }, [repo]);

  const refreshAuditLogs = async () => {
    if (!repo) return;
    try {
      setAuditLogs(await repo.listAuditLogs());
    } catch (error) {
      showToast(`Erro ao carregar logs: ${error.message}`);
    }
  };

  const auditLog = async ({ action, entityType, entityId, message, metadata = {} }) => {
    const actor = adminUser || { id: null, email: "admin" };
    const localEntry = {
      id: `local-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      actor_id: actor.id,
      actor_email: actor.email || "admin",
      action,
      entity_type: entityType,
      entity_id: entityId ? String(entityId) : null,
      message,
      metadata,
      created_at: new Date().toISOString(),
    };
    setAuditLogs((items) => [localEntry, ...items].slice(0, 100));
    try {
      const saved = await repo.createAuditLog({
        actor_id: actor.id,
        actor_email: actor.email || "admin",
        action,
        entity_type: entityType,
        entity_id: entityId ? String(entityId) : null,
        message,
        metadata,
      });
      setAuditLogs((items) => [saved, ...items.filter((item) => item.id !== localEntry.id)].slice(0, 100));
      return saved;
    } catch (error) {
      showToast(`Erro ao gravar log: ${error.message}`);
      return localEntry;
    }
  };

  const persistMatch = async (id, patch) => {
    // Capturado ANTES do patch otimista, a partir do matches que ja esta no
    // closure - nao de dentro do updater funcional, pra nao colocar efeito
    // colateral numa funcao que o StrictMode invoca duas vezes.
    const previous = matches.find((match) => match.id === id);
    setMatches((items) => items.map((match) => (match.id === id ? { ...match, ...patch } : match)));
    try {
      await repo.updateMatch(id, patch);
      return true;
    } catch (updateError) {
      showToast(`Erro: ${updateError.message}`);
      // Reverte o patch otimista antes do reload. O patch otimista e aplicado
      // no mesmo render do clique, entao um patch como o de finishMatchPatch
      // (status: "finished") tira a partida de liveMatches na hora - o card do
      // painel desmonta, e com ele o overlay de "Definir vencedor". Isso e
      // inerente a UI otimista e acontece tambem no caminho de sucesso. O que
      // a reversao faz e, na falha, devolver a partida pra liveMatches ja no
      // commit do catch, em vez de so quando o load chegar do servidor: o
      // card reaparece rapido e pronto pra nova tentativa. Isso vale pro
      // fluxo de um admin so - dois admins gravando a mesma partida ao mesmo
      // tempo continua sendo o AUD-06, fora do alcance daqui. O
      // load({ silent: true }) que vem depois so cobre divergencia do estado
      // local com o banco por outro motivo.
      if (previous) setMatches((items) => items.map((match) => (match.id === id ? previous : match)));
      await load({ silent: true });
      return false;
    }
  };

  const deleteMatch = async (matchId) => {
    const confirmed = await requestConfirm({
      title: "Apagar partida?",
      message: "Essa ação não dá pra desfazer.",
      confirmLabel: "Apagar",
    });
    if (!confirmed) return;
    const deleted = matches.find((item) => item.id === matchId);
    setMatches((items) => items.filter((match) => match.id !== matchId));
    try {
      await repo.deleteMatch(matchId);
    } catch (deleteError) {
      showToast(`Erro: ${deleteError.message}`);
      await load();
      return;
    }
    setSheet(null);
    await auditLog({
      action: "match_deleted",
      entityType: "match",
      entityId: matchId,
      message: `${adminUser?.email || "admin"} apagou a partida ${playerName(deleted?.player_a)} x ${playerName(deleted?.player_b)}`,
      metadata: { match: deleted, players: [playerName(deleted?.player_a), playerName(deleted?.player_b)] },
    });
    showToast("Partida apagada");
  };

  const addPlayer = async (name) => {
    const cleanName = name.trim();
    if (!cleanName) throw new Error("Digite um nome");
    const existing = players.find((player) => player.name.toLowerCase() === cleanName.toLowerCase());
    if (existing) return existing;
    const player = await repo.addPlayer(cleanName);
    setPlayers((items) => [...items, player].sort((a, b) => a.name.localeCompare(b.name)));
    await auditLog({
      action: "player_created",
      entityType: "player",
      entityId: player.id,
      message: `${adminUser?.email || "admin"} adicionou o jogador ${player.name}`,
      metadata: { player },
    });
    return player;
  };

  const updatePlayer = async (id, name) => {
    const cleanName = name.trim();
    if (!cleanName) throw new Error("Digite um nome");
    const existing = players.find((player) => player.id !== id && player.name.toLowerCase() === cleanName.toLowerCase());
    if (existing) throw new Error("Já existe um jogador com esse nome");
    const player = await repo.updatePlayer(id, { name: cleanName });
    setPlayers((items) => items.map((item) => (item.id === id ? player : item)).sort((a, b) => a.name.localeCompare(b.name)));
    await auditLog({
      action: "player_updated",
      entityType: "player",
      entityId: player.id,
      message: `${adminUser?.email || "admin"} alterou o jogador para ${player.name}`,
      metadata: { player, previousName: players.find((item) => item.id === id)?.name },
    });
    return player;
  };

  const go = (key) => {
    setCurrent(key);
    window.scrollTo({ top: 0 });
  };
  const chooseSeason = (slug) => {
    setSelectedSeasonSlug(slug);
    window.localStorage.setItem(SELECTED_SEASON_KEY, slug);
  };
  useEffect(() => {
    if (!seasons.length) return;
    const valid = selectedSeasonSlug === ALL_SEASONS_SLUG || seasons.some((season) => season.slug === selectedSeasonSlug);
    if (!valid) chooseSeason(currentSeason(seasons).slug);
  }, [seasons, selectedSeasonSlug]);
  const chooseCurrentPlayer = (id, options = {}) => {
    const { navigate = true } = options;
    setCurrentPlayerId(id);
    if (id) window.localStorage.setItem(CURRENT_PLAYER_KEY, id);
    else window.localStorage.removeItem(CURRENT_PLAYER_KEY);
    if (id && navigate) setCurrent("jogador");
  };
  const showIdentityPicker = !loading && !error && !currentPlayer && players.length > 0;

  useEffect(() => {
    if (!showIdentityPicker) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [showIdentityPicker]);

  let content;
  if (loading) content = <div className="loading">engizAndo o taco...</div>;
  else if (error) content = <div className="empty">Nao consegui conectar no banco.<br /><small style={{ color: "var(--clay)" }}>{error}</small></div>;
  else if (current === "ranking") content = <RankingView players={players} finished={seasonFinished} stats={stats} ranked={ranked} doublesRanked={doublesRanked} isAdmin={isAdmin} showToast={showToast} playerById={playerById} season={selectedSeason} seasonStatus={selectedStatus} previousSeason={seasons.find((season) => !season.is_current) || null} previousMatchCount={filterMatchesBySeason(finished, seasons.find((season) => !season.is_current)).length} onOpenSeason={chooseSeason} onGoAdmin={() => go("admin")} openPlayer={(id) => {
      const singles = seasonFinished.filter((match) => matchMode(match) === "1x1");
      const classified = splitRankingByMinimum(ranked, singles.length).classified;
      const index = classified.findIndex((item) => item.id === id);
      setSheet(<PlayerSheet stat={stats[id]} rank={index >= 0 ? index + 1 : null} playerById={playerById} />);
    }} />;
  else if (current === "jogador") content = <PlayerView players={players} finished={seasonFinished} stats={stats} clips={clips} selectedPlayerId={currentPlayerId} onCurrentPlayerChange={(id) => chooseCurrentPlayer(id, { navigate: false })} playerById={playerById} season={selectedSeason} compareStats={computeStats(players, finished)} rankedAll={splitRankingByMinimum(rankedByWilson(computeStats(players, finished)), finished.filter((match) => matchMode(match) === "1x1").length).classified} openMatch={(id) => setSheet(<MatchSheet match={matches.find((item) => item.id === id)} clips={clips.filter((clip) => clip.match_id === id)} playerById={playerById} playerName={playerName} isAdmin={isAdmin} onDelete={deleteMatch} />)} />;
  else if (current === "partidas") content = <MatchesView finished={seasonFinished} liveMatches={seasonLiveMatches} clips={clips} isAdmin={isAdmin} playerById={playerById} season={selectedSeason} openMatch={(id) => setSheet(<MatchSheet match={matches.find((item) => item.id === id)} clips={clips.filter((clip) => clip.match_id === id)} playerById={playerById} playerName={playerName} isAdmin={isAdmin} onDelete={deleteMatch} />)} go={go} />;
  else if (current === "records") content = <RecordsView players={players} finished={seasonFinished} stats={stats} champions={closedSeasonChampions} onOpenSeason={(slug) => { chooseSeason(slug); go("ranking"); }} />;
  else content = <AdminView repo={repo} isAdmin={isAdmin} setIsAdmin={setIsAdmin} adminUser={adminUser} auditLogs={auditLogs} auditLog={auditLog} refreshAuditLogs={refreshAuditLogs} players={players} addPlayer={addPlayer} updatePlayer={updatePlayer} liveMatches={liveMatches} finished={finished} currentPlayerId={currentPlayerId} onCurrentPlayerChange={(id) => chooseCurrentPlayer(id, { navigate: false })} playerById={playerById} playerName={playerName} persistMatch={persistMatch} setMatches={setMatches} load={load} showToast={showToast} requestConfirm={requestConfirm} queue={queue} recordingSeason={activeSeason} />;

  return (
    <>
      <div className="app">
        <header>
          <div className="brand">
            <span className="ball8"><Ball size={30} color="#1c1c1c" num={8} /></span>
            <h1>Sinuca dos Amigos<small>Placar, ranking & temporadas</small></h1>
          </div>
          <div className="header-controls">
            <label className="season-select">
              <span>Temporada:</span>
              <select value={selectedSeason.slug} onChange={(event) => chooseSeason(event.target.value)} aria-label="Temporada">
                {seasonSelectOptions(seasons).map((option) => (
                  <option key={option.slug} value={option.slug}>{option.label}</option>
                ))}
              </select>
              <span className={`season-badge season-badge-${selectedStatus}`}>{seasonBadgeLabel(selectedStatus)}</span>
            </label>
            <button className="help-btn" type="button" title="Regras & Como funciona" onClick={() => setRulesOpen(true)}>?</button>
          </div>
          <div className="who">{isAdmin ? <><b>admin</b><br />painel</> : currentPlayer ? <><b>{currentPlayer.name}</b><br />meu perfil</> : "modo leitura"}</div>
        </header>
        {selectedStatus !== "ativa" && (
          <div className="season-ribbon">
            <div className="ribbon-box">
              <span>
                {selectedStatus === "encerrada"
                  ? <>Você está consultando a <strong>{selectedSeason.label} (Encerrada)</strong>{closedSeasonChampions.find((item) => item.season.slug === selectedSeason.slug)?.champion ? <> · Campeão: <strong>{closedSeasonChampions.find((item) => item.season.slug === selectedSeason.slug).champion.name}</strong> ({closedSeasonChampions.find((item) => item.season.slug === selectedSeason.slug).champion.wins}V).</> : "."}</>
                  : <>Visualizando <strong>Histórico Geral (Todas as temporadas)</strong> · {finished.length} partida{finished.length !== 1 ? "s" : ""} acumulada{finished.length !== 1 ? "s" : ""}.</>}
              </span>
              <button type="button" onClick={() => chooseSeason(activeSeason.slug)}>Voltar para Temporada {activeSeason.slug}</button>
            </div>
          </div>
        )}
        <main id="view">
          {content}
        </main>
        <footer className="app-footer">
          <a className="encacapei-link" href="/encacapei-mockup.html">
            Acessar Encaçapei
          </a>
          <a className="encacapei-link" href="/encacapei-briefing.html">
            Briefing do backend
          </a>
          <a className="encacapei-link" href="/encacapei-api.html">
            API (Swagger)
          </a>
        </footer>
      </div>
      <nav>
        <div className="nav-in">
          {NAV.filter((item) => !item.hidden).map((item) => (
            <button key={item.key} className={`nav-btn ${item.key === "admin" ? "admin" : ""} ${current === item.key ? "active" : ""}`} onClick={() => go(item.key)}>
              <svg viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: item.icon }} />
              {item.key === "admin" && isAdmin ? item.adminLabel : item.key === "jogador" && currentPlayer ? "Meu perfil" : item.label}
            </button>
          ))}
        </div>
      </nav>
      <Sheet onClose={() => setSheet(null)}>{sheet}</Sheet>
      <ConfirmDialog request={confirmRequest} onCancel={() => closeConfirm(false)} onConfirm={() => closeConfirm(true)} />
      {showIdentityPicker && <PlayerIdentityPicker players={players} stats={computeStats(players, finished)} onChoose={chooseCurrentPlayer} />}
      {rulesOpen && (
        <div className="rules-modal-bg" onClick={(event) => event.target.classList.contains("rules-modal-bg") && setRulesOpen(false)}>
          <div className="rules-modal" role="dialog" aria-modal="true" aria-labelledby="rules-modal-title">
            <div className="eyebrow">como funciona</div>
            <h3 id="rules-modal-title" className="display-title">Regras & Critérios</h3>
            <p className="rules-lead">
              <strong>Temporadas:</strong> cada ano civil começa zerado à meia-noite de 01/01 no horário de Brasília. O histórico de anos anteriores fica sempre acessível no seletor do topo.<br /><br />
              <strong>Dia de Jogatina:</strong> conta das 12h00 do dia escolhido até 12h00 do dia seguinte. O ranking do dia ordena pelo limite inferior de Wilson para ser justo mesmo com poucos jogos.<br /><br />
              <strong>Ranking da Temporada e Geral:</strong> usam o mesmo limite inferior de Wilson do Dia de Jogatina, em partidas 1x1. Entra no ranking quem jogou pelo menos 5% das partidas do recorte, arredondado para cima, com piso de 1. Quem ainda não chegou lá aparece em Em classificação, com quantas partidas faltam. Campeão e Hall só consideram classificados. O Dia de Jogatina não usa esse mínimo. Empate no score desempata por mais vitórias, menos derrotas e nome.
            </p>
            <RulesView embedded />
            <button className="btn" type="button" onClick={() => setRulesOpen(false)}>Entendi</button>
          </div>
        </div>
      )}
      <Toast message={toast} />
    </>
  );
}

function PlayerIdentityPicker({ players, stats, onChoose }) {
  const orderedPlayers = players
    .slice()
    .sort((a, b) => (stats[b.id]?.total || 0) - (stats[a.id]?.total || 0) || a.name.localeCompare(b.name))
    .map((player) => {
      const total = stats[player.id]?.total || 0;
      return { ...player, meta: `${total} partida${total === 1 ? "" : "s"}` };
    });
  return (
    <PlayerPickerModal
      eyebrow="usuário padrão"
      title="Quem é você?"
      subtitle="Selecione seu nome. Este jogador ficará salvo como o usuário padrão neste navegador."
      note="Você poderá alterar essa escolha depois no seu perfil."
      players={orderedPlayers}
      onChoose={onChoose}
    />
  );
}
