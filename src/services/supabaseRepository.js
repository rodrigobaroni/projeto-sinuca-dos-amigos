import { fetchAllRows } from "./fetchAllRows.js";

// Paginação: matches, players e match_clips crescem sem teto e por isso
// passam por fetchAllRows (ver lá o porquê - o PostgREST trunca em 1000 sem
// avisar). Ficam de fora, de propósito: attendance (filtrado por game_day -
// uma noite tem dezenas de linhas, não milhares), pool_tables (unidades) e
// audit_logs (já tem .limit() explícito, é paginação por decisão de produto).
// Toda query paginada precisa de ordem TOTAL e determinística: sem isso o
// PostgREST pode devolver linhas empatadas em ordem diferente entre duas
// páginas, e a fronteira duplica uma linha e perde outra. E empate em
// played_at é o que não falta (o horário congelado gravou 20 partidas no
// mesmo minuto).
//
// A ordem do desempate importa mais do que parece: id aqui é UUID ALEATÓRIO.
// Como sortByPlayedAt é estável e computeStats calcula curStreak na ordem em
// que as partidas chegam, desempatar por id faria o sorteio do UUID decidir
// sequência de vitória - dentro de um lote de played_at igual, a derrota
// podia aparecer depois da vitória. created_at é not null e registra a ordem
// real de inserção, então ele desempata de verdade; id fica por último, só
// para fechar a ordem total.
export function createRepository(sb) {
  // supabase.rpc devolve { data, error } como o resto do client; aqui vira
  // throw, que é o contrato de todo método de escrita deste repositório.
  const rpc = async (name, args) => {
    const { data, error } = await sb.rpc(name, args);
    if (error) throw error;
    return data;
  };
  return {
    async loadScoreboard() {
      const [{ data: players, error: playersError }, { data: matches, error: matchesError }] = await Promise.all([
        fetchAllRows((from, to) => sb
          .from("players")
          .select("*")
          .order("name")
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to)),
        // played_at crescente continua sendo o contrato com o resto do app
        // (sortByPlayedAt e o cálculo de sequências contam com isso): as
        // páginas vêm ordenadas e são concatenadas na ordem, então a lista
        // final sai ordenada igual à de antes - só completa.
        fetchAllRows((from, to) => sb
          .from("matches")
          .select("*")
          .order("played_at", { ascending: true })
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to)),
      ]);
      if (playersError || matchesError) throw playersError || matchesError;
      // Aqui created_at já é a chave principal, então a ordem cronológica
      // não depende do desempate; id entra só para fechar a ordem total.
      const { data: clips, error: clipsError } = await fetchAllRows((from, to) => sb
        .from("match_clips")
        .select("*")
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to));
      const safeClips = clipsError ? [] : clips || [];
      return {
        players: players || [],
        matches: matches || [],
        clips: safeClips.map((clip) => ({
          ...clip,
          public_url: this.getClipPublicUrl(clip.storage_path),
        })),
      };
    },

    getClipPublicUrl(storagePath) {
      if (!storagePath) return "";
      const { data } = sb.storage.from("match-clips").getPublicUrl(storagePath);
      return data.publicUrl;
    },

    async listAuditLogs(limit = 100) {
      const { data, error } = await sb
        .from("audit_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return data || [];
    },

    // Única escrita direta que sobra no 1b: o log de "configuração alterada"
    // (AdminSettings), que não tem RPC porque as configurações vivem no
    // localStorage (AUD-08). Vale até o passo 1c fechar a policy de insert.
    async createAuditLog(entry) {
      const { data, error } = await sb.from("audit_logs").insert(entry).select().single();
      if (error) throw error;
      return data;
    },

    // ------------------------------------------------------------ escritas
    // Toda escrita de domínio passa por RPC (AUTH-01 passo 1b): a permissão
    // e a auditoria moram no banco (require_role + _registrar_auditoria),
    // então o client não grava mais audit_logs nem toca nas tabelas direto.
    // Cada RPC devolve a linha resultante, que quem chama aplica no estado
    // local do mesmo jeito que aplicava a resposta do insert/update.

    async addPlayer(name) {
      return rpc("criar_jogador", { p_nome: name });
    },

    async updatePlayer(id, name) {
      return rpc("editar_jogador", { p_player_id: id, p_nome: name });
    },

    // Mesmo payload que o StartMatchPanel montava para o insert; a RPC
    // recusa mesa ocupada (mesa_ocupada, índice matches_table_live_idx).
    async startMatch({ mode, player_a, player_b, breaker_id, team_a, team_b, table_id, played_at }) {
      return rpc("iniciar_partida", {
        p_mode: mode,
        p_player_a: player_a,
        p_player_b: player_b,
        p_team_a: team_a ?? null,
        p_team_b: team_b ?? null,
        p_table_id: table_id ?? null,
        p_breaker_id: breaker_id ?? null,
        p_played_at: played_at,
      });
    },

    async logBall({ matchId, ball, playerId, type = "pot", reason = null, brk = false }) {
      return rpc("registrar_bola", {
        p_match_id: matchId,
        p_ball: String(ball),
        p_player_id: playerId,
        p_type: type,
        p_reason: reason || null,
        p_brk: Boolean(brk),
      });
    },

    async logFoul({ matchId, ball, playerId, reason }) {
      return rpc("registrar_falta", { p_match_id: matchId, p_ball: String(ball), p_player_id: playerId, p_reason: reason });
    },

    // Por VALOR da bola, não por índice: o índice local pode estar velho
    // (outro gestor anotou no meio) e removeria a entrada errada. Ver a
    // migration 20260930_rpc_ajustes_1b.
    async removeBall({ matchId, ball }) {
      return rpc("remover_bola", { p_match_id: matchId, p_ball: String(ball) });
    },

    // Com penaltyBall/penaltyBy é o fluxo da bola de castigo; sem, só fecha.
    // O reenfileiramento do perdedor acontece dentro da RPC.
    async finishMatch({ matchId, winnerSide, penaltyBall = null, penaltyBy = null }) {
      return rpc("finalizar_partida", {
        p_match_id: matchId,
        p_winner_side: winnerSide,
        p_penalty_ball: penaltyBall == null ? null : String(penaltyBall),
        p_penalty_by: penaltyBy ?? null,
      });
    },

    // Partida ao vivo se descarta (gestor); histórico se apaga (admin).
    async cancelMatch(id) {
      await rpc("cancelar_partida", { p_match_id: id });
    },

    async deleteMatch(id) {
      await rpc("apagar_partida", { p_match_id: id });
    },

    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },

    async signOut() {
      const { error } = await sb.auth.signOut();
      if (error) throw error;
    },

    async getSession() {
      const { data, error } = await sb.auth.getSession();
      if (error) throw error;
      return data.session;
    },

    onAuthStateChange(callback) {
      const { data } = sb.auth.onAuthStateChange((_event, session) => callback(session));
      return () => data.subscription.unsubscribe();
    },

    onMatchesChange(callback) {
      const channel = sb
        .channel("matches-changes")
        .on("postgres_changes", { event: "*", schema: "public", table: "matches" }, callback)
        .subscribe();
      return () => sb.removeChannel(channel);
    },

    // Separado de loadScoreboard de propósito: loadScoreboard roda para todo
    // visitante e usa throw playersError || matchesError - uma query em
    // pool_tables ali derrubaria o ranking público inteiro num banco sem a
    // migração 20260915. Fila é feature de admin; não pode ser ponto único
    // de falha do app público. Por isso não lança: segue o precedente do
    // match_clips aqui em cima, que também vira lista vazia em erro.
    async loadQueue(gameDay) {
      // O contrato é "não lança em hipótese nenhuma" - checar error nas
      // queries cobre o banco sem a migração, mas não cobre uma promise
      // rejeitada (falha de rede, exceção do cliente). O try/catch cobre as
      // duas.
      try {
        const [{ data: tables, error: tablesError }, { data: attendance, error: attendanceError }] = await Promise.all([
          sb.from("pool_tables").select("*").order("sort_order", { ascending: true }),
          sb.from("attendance").select("*").eq("game_day", gameDay),
        ]);
        if (tablesError || attendanceError) return { tables: [], attendance: [], available: false };
        return { tables: tables || [], attendance: attendance || [], available: true };
      } catch {
        return { tables: [], attendance: [], available: false };
      }
    },

    // Chegou / voltou: a RPC faz o upsert que limpa left_at e recarimba
    // enqueued_at com o relógio do banco (não mais o do aparelho - AUD-06).
    // "Perdeu e volta" não passa mais por aqui: finalizar_partida reenfileira
    // o perdedor na mesma transação.
    async markArrival({ gameDay, playerId }) {
      return rpc("marcar_chegada", { p_player_id: playerId, p_game_day: gameDay });
    },

    async markDeparture({ gameDay, playerId }) {
      return rpc("marcar_saida", { p_player_id: playerId, p_game_day: gameDay });
    },

    async addPoolTable(name) {
      return rpc("criar_mesa", { p_nome: name });
    },

    // O patch do TablesAdmin vem com um campo só por ação (renomear ou
    // ligar/desligar), e cada um tem a sua RPC.
    async updatePoolTable(id, patch) {
      if ("active" in patch) return rpc("ativar_mesa", { p_mesa_id: id, p_active: Boolean(patch.active) });
      if ("name" in patch) return rpc("editar_mesa", { p_mesa_id: id, p_nome: patch.name, p_sort_order: patch.sort_order ?? null });
      throw new Error("updatePoolTable: patch sem name nem active");
    },

    async deletePoolTable(id) {
      await rpc("apagar_mesa", { p_mesa_id: id });
    },

    onPoolTablesChange(callback) {
      const channel = sb
        .channel("pool-tables-changes")
        .on("postgres_changes", { event: "*", schema: "public", table: "pool_tables" }, callback)
        .subscribe();
      return () => sb.removeChannel(channel);
    },

    // Filtro de game_day fica por conta de quem consome (ver useQueue): esse
    // canal só espelha o WAL, igual onMatchesChange - não sabe qual é "a
    // noite de hoje".
    onAttendanceChange(callback) {
      const channel = sb
        .channel("attendance-changes")
        .on("postgres_changes", { event: "*", schema: "public", table: "attendance" }, callback)
        .subscribe();
      return () => sb.removeChannel(channel);
    },
  };
}
