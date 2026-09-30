import { useEffect, useMemo, useRef, useState } from "react";
import { Ball } from "./components/balls.jsx";
import { ConfirmDialog, Sheet, Toast } from "./components/layout.jsx";
import { PlayerPickerModal } from "./components/PlayerPickerModal.jsx";
import { MatchSheet, PlayerSheet } from "./components/sheets.jsx";
import { NAV } from "./constants.js";
import { finishMatchPatch, upsertMatch } from "./domain/match.js";
import { computeDoublesStats, computeStats, rankedFrom } from "./domain/stats.js";
import { useQueue } from "./hooks/useQueue.js";
import { friendlyError } from "./services/rpcErrors.js";
import { createRepository } from "./services/supabaseRepository.js";
import { AdminView } from "./views/AdminView.jsx";
import { MatchesView } from "./views/MatchesView.jsx";
import { PlayerView } from "./views/PlayerView.jsx";
import { RankingView } from "./views/RankingView.jsx";
import { RecordsView } from "./views/RecordsView.jsx";
import { RulesView } from "./views/RulesView.jsx";

const CURRENT_PLAYER_KEY = "sinuca-current-player";

export function App({ supabaseClient }) {
  const query = useMemo(() => new URLSearchParams(window.location.search), []);
  const queryPlayerId = query.get("player") || "";
  const repo = useMemo(() => (supabaseClient ? createRepository(supabaseClient) : null), [supabaseClient]);

  const [players, setPlayers] = useState([]);
  const [matches, setMatches] = useState([]);
  const [clips, setClips] = useState([]);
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
  const stats = useMemo(() => computeStats(players, finished), [players, finished]);
  const ranked = useMemo(() => rankedFrom(stats), [stats]);
  const doublesRanked = useMemo(() => rankedFrom(computeDoublesStats(players, finished)), [players, finished]);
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
        // upsertMatch compara updated_at: um evento fora de ordem (ou uma
        // resposta de RPC atrasada, ver matchRpc) nao regride a partida. O
        // admin pode lancar uma partida retroativa; upsertMatch reordena.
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

  // Só resta um chamador: settings_updated (AdminSettings). Todas as outras
  // ações gravam o log dentro da própria RPC, com actor do JWT - o client não
  // assina mais log em nome de ninguém (AUTH-01 passo 1b).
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

  // Escrita de partida via RPC com UI otimista: aplica o patch local no
  // render do clique, chama a RPC e troca pela linha que o servidor devolveu
  // (a verdade: n renumerado, ended_at do banco, etc). Devolve a linha ou
  // false - quem chama só segue (fila, toast) com o sinal de sucesso.
  // A troca passa por upsertMatch, que compara updated_at: se o realtime já
  // entregou uma versão mais nova (outro gestor finalizou enquanto esta
  // resposta atrasava), a resposta atrasada é descartada em vez de reviver a
  // partida. O patch otimista não muda updated_at, então nunca ganha da
  // linha do servidor.
  const matchRpc = async (id, optimisticPatch, call) => {
    // Capturado ANTES do patch otimista, a partir do matches que ja esta no
    // closure - nao de dentro do updater funcional, pra nao colocar efeito
    // colateral numa funcao que o StrictMode invoca duas vezes.
    const previous = matches.find((match) => match.id === id);
    if (optimisticPatch) setMatches((items) => items.map((match) => (match.id === id ? { ...match, ...optimisticPatch } : match)));
    try {
      const row = await call();
      if (row) setMatches((items) => upsertMatch(items, row));
      return row || true;
    } catch (rpcError) {
      showToast(friendlyError(rpcError));
      // Reverte o patch otimista antes do reload. O patch otimista e aplicado
      // no mesmo render do clique, entao um patch como o de finishMatchPatch
      // (status: "finished") tira a partida de liveMatches na hora - o card do
      // painel desmonta, e com ele o overlay de "Definir vencedor". Isso e
      // inerente a UI otimista e acontece tambem no caminho de sucesso. O que
      // a reversao faz e, na falha, devolver a partida pra liveMatches ja no
      // commit do catch, em vez de so quando o load chegar do servidor: o
      // card reaparece rapido e pronto pra nova tentativa. O
      // load({ silent: true }) que vem depois so cobre divergencia do estado
      // local com o banco por outro motivo (outro gestor mexeu na partida).
      if (previous) setMatches((items) => items.map((match) => (match.id === id ? previous : match)));
      await load({ silent: true });
      return false;
    }
  };

  // Um caminho só para os três pontos que finalizam partida (card do painel,
  // partida simples e bola de castigo). O perdedor volta pra fila dentro da
  // própria RPC, na mesma transação - o client não enfileira mais ninguém.
  const finishMatch = (match, side, penalty = null) => matchRpc(
    match.id,
    finishMatchPatch(match, side),
    () => repo.finishMatch({ matchId: match.id, winnerSide: side, penaltyBall: penalty?.ball ?? null, penaltyBy: penalty?.by ?? null }),
  );

  const deleteMatch = async (matchId) => {
    const confirmed = await requestConfirm({
      title: "Apagar partida?",
      message: "Essa ação não dá pra desfazer.",
      confirmLabel: "Apagar",
    });
    if (!confirmed) return;
    setMatches((items) => items.filter((match) => match.id !== matchId));
    try {
      await repo.deleteMatch(matchId);
    } catch (deleteError) {
      showToast(friendlyError(deleteError));
      await load();
      return;
    }
    setSheet(null);
    showToast("Partida apagada");
  };

  // A RPC devolve o jogador existente quando o nome (sem caixa) já está
  // cadastrado, igual a checagem local abaixo - comportamento aceito como já
  // era antes da RPC (fora de escopo do 1b avisar "já existia").
  const addPlayer = async (name) => {
    const cleanName = name.trim();
    if (!cleanName) throw new Error("Digite um nome");
    const existing = players.find((player) => player.name.toLowerCase() === cleanName.toLowerCase());
    if (existing) return existing;
    const player = await repo.addPlayer(cleanName);
    setPlayers((items) => [...items.filter((item) => item.id !== player.id), player].sort((a, b) => a.name.localeCompare(b.name)));
    return player;
  };

  const updatePlayer = async (id, name) => {
    const cleanName = name.trim();
    if (!cleanName) throw new Error("Digite um nome");
    const existing = players.find((player) => player.id !== id && player.name.toLowerCase() === cleanName.toLowerCase());
    if (existing) throw new Error("Já existe um jogador com esse nome");
    const player = await repo.updatePlayer(id, cleanName);
    setPlayers((items) => items.map((item) => (item.id === id ? player : item)).sort((a, b) => a.name.localeCompare(b.name)));
    return player;
  };

  const go = (key) => {
    setCurrent(key);
    window.scrollTo({ top: 0 });
  };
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
  else if (current === "ranking") content = <RankingView players={players} finished={finished} stats={stats} ranked={ranked} doublesRanked={doublesRanked} isAdmin={isAdmin} showToast={showToast} playerById={playerById} openPlayer={(id) => setSheet(<PlayerSheet stat={stats[id]} rank={ranked.findIndex((item) => item.id === id) + 1} playerById={playerById} />)} />;
  else if (current === "jogador") content = <PlayerView players={players} finished={finished} stats={stats} clips={clips} selectedPlayerId={currentPlayerId} onCurrentPlayerChange={(id) => chooseCurrentPlayer(id, { navigate: false })} playerById={playerById} openMatch={(id) => setSheet(<MatchSheet match={matches.find((item) => item.id === id)} clips={clips.filter((clip) => clip.match_id === id)} playerById={playerById} playerName={playerName} isAdmin={isAdmin} onDelete={deleteMatch} />)} />;
  else if (current === "partidas") content = <MatchesView finished={finished} liveMatches={liveMatches} clips={clips} isAdmin={isAdmin} playerById={playerById} openMatch={(id) => setSheet(<MatchSheet match={matches.find((item) => item.id === id)} clips={clips.filter((clip) => clip.match_id === id)} playerById={playerById} playerName={playerName} isAdmin={isAdmin} onDelete={deleteMatch} />)} go={go} />;
  else if (current === "records") content = <RecordsView players={players} finished={finished} stats={stats} />;
  else if (current === "regras") content = <RulesView />;
  else content = <AdminView repo={repo} isAdmin={isAdmin} setIsAdmin={setIsAdmin} adminUser={adminUser} auditLogs={auditLogs} auditLog={auditLog} refreshAuditLogs={refreshAuditLogs} players={players} addPlayer={addPlayer} updatePlayer={updatePlayer} liveMatches={liveMatches} finished={finished} currentPlayerId={currentPlayerId} onCurrentPlayerChange={(id) => chooseCurrentPlayer(id, { navigate: false })} playerById={playerById} playerName={playerName} matchRpc={matchRpc} finishMatch={finishMatch} setMatches={setMatches} load={load} showToast={showToast} requestConfirm={requestConfirm} queue={queue} />;

  return (
    <>
      <div className="app">
        <header>
          <div className="brand">
            <span className="ball8"><Ball size={30} color="#1c1c1c" num={8} /></span>
            <h1>Placar da Sinuca<small>RESENHA OFICIAL</small></h1>
          </div>
          <div className="who">{isAdmin ? <><b>admin</b><br />painel</> : currentPlayer ? <><b>{currentPlayer.name}</b><br />meu perfil</> : "modo leitura"}</div>
        </header>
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
      {showIdentityPicker && <PlayerIdentityPicker players={players} stats={stats} onChoose={chooseCurrentPlayer} />}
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
