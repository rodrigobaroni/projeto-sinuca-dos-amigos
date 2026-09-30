import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createRepository } from "./supabaseRepository.js";

// Cliente falso no formato do supabase-js: builder encadeável e "thenable",
// que registra as cláusulas order e range de cada consulta. É o que permite
// travar a ORDENAÇÃO - os testes de fetchAllRows cobrem só o fatiamento, e
// order é montado aqui, no repositório.
const fakeSupabase = ({ tables = {}, errors = {} } = {}) => {
  const queries = [];
  const sb = {
    from(table) {
      const query = { table, orders: [], range: null };
      queries.push(query);
      const builder = {
        select: () => builder,
        order(column, options = {}) {
          query.orders.push(`${column} ${options.ascending === false ? "desc" : "asc"}`);
          return builder;
        },
        range(from, to) {
          query.range = [from, to];
          return builder;
        },
        // Sem .range() o await devolve o conjunto inteiro, como o PostgREST
        // faria (truncado, mas aqui não interessa) - com .range(), a fatia.
        then(resolve) {
          if (errors[table]) return resolve({ data: null, error: errors[table] });
          const rows = tables[table] || [];
          const [from, to] = query.range || [0, rows.length - 1];
          return resolve({ data: rows.slice(from, to + 1), error: null });
        },
      };
      return builder;
    },
    storage: { from: () => ({ getPublicUrl: (path) => ({ data: { publicUrl: `https://cdn/${path}` } }) }) },
  };
  return { sb, queries };
};

const linhas = (total, prefixo) => Array.from({ length: total }, (_, i) => ({ id: `${prefixo}${i + 1}` }));

describe("loadScoreboard", () => {
  // O achado do Prumo: id é UUID ALEATÓRIO, e como computeStats calcula
  // curStreak na ordem em que as partidas chegam, desempatar por id faria o
  // sorteio do UUID decidir sequência de vitória nos lotes de played_at
  // igual. created_at tem de vir antes do id.
  it("ordena matches por played_at, depois created_at, depois id", async () => {
    const { sb, queries } = fakeSupabase({ tables: { matches: linhas(3, "m"), players: [], match_clips: [] } });
    await createRepository(sb).loadScoreboard();
    const matches = queries.find((query) => query.table === "matches");
    expect(matches.orders).toEqual(["played_at asc", "created_at asc", "id asc"]);
  });

  it("desempata players por created_at antes do id", async () => {
    const { sb, queries } = fakeSupabase({ tables: { matches: [], players: linhas(2, "p"), match_clips: [] } });
    await createRepository(sb).loadScoreboard();
    expect(queries.find((query) => query.table === "players").orders).toEqual(["name asc", "created_at asc", "id asc"]);
  });

  // Aqui created_at já é a chave principal: o id só fecha a ordem total.
  it("ordena clips por created_at desc com id de desempate", async () => {
    const { sb, queries } = fakeSupabase({ tables: { matches: [], players: [], match_clips: [] } });
    await createRepository(sb).loadScoreboard();
    expect(queries.find((query) => query.table === "match_clips").orders).toEqual(["created_at desc", "id asc"]);
  });

  it("pede sempre uma fatia explícita, nunca a consulta sem range", async () => {
    const { sb, queries } = fakeSupabase({ tables: { matches: linhas(5, "m"), players: linhas(2, "p"), match_clips: [] } });
    await createRepository(sb).loadScoreboard();
    expect(queries.every((query) => query.range !== null)).toBe(true);
  });

  // O bug de produção: 1075 partidas, 1000 chegando, as 75 mais recentes
  // sumindo porque a ordem é crescente.
  it("traz as 1075 partidas, não as 1000 da primeira página", async () => {
    const { sb, queries } = fakeSupabase({ tables: { matches: linhas(1075, "m"), players: [], match_clips: [] } });
    const dados = await createRepository(sb).loadScoreboard();
    expect(dados.matches).toHaveLength(1075);
    expect(dados.matches[dados.matches.length - 1]).toEqual({ id: "m1075" });
    expect(queries.filter((query) => query.table === "matches").map((query) => query.range))
      .toEqual([[0, 999], [1000, 1999]]);
  });

  it("mantém a ordem recebida do servidor ao juntar as páginas", async () => {
    const { sb } = fakeSupabase({ tables: { matches: linhas(1500, "m"), players: [], match_clips: [] } });
    const dados = await createRepository(sb).loadScoreboard();
    expect(dados.matches.map((match) => match.id)).toEqual(linhas(1500, "m").map((match) => match.id));
  });

  // Contratos de erro que já existiam antes da paginação.
  it("lança quando matches falha", async () => {
    const { sb } = fakeSupabase({ tables: { players: [], match_clips: [] }, errors: { matches: { message: "caiu" } } });
    await expect(createRepository(sb).loadScoreboard()).rejects.toMatchObject({ message: "caiu" });
  });

  it("lança quando players falha", async () => {
    const { sb } = fakeSupabase({ tables: { matches: [], match_clips: [] }, errors: { players: { message: "caiu" } } });
    await expect(createRepository(sb).loadScoreboard()).rejects.toMatchObject({ message: "caiu" });
  });

  // match_clips é acessório: erro ali vira lista vazia, nunca derruba o
  // placar público (banco sem a tabela, por exemplo).
  it("degrada clips para lista vazia em erro, sem derrubar o resto", async () => {
    const { sb } = fakeSupabase({
      tables: { matches: linhas(2, "m"), players: linhas(1, "p") },
      errors: { match_clips: { message: "sem tabela" } },
    });
    const dados = await createRepository(sb).loadScoreboard();
    expect(dados.clips).toEqual([]);
    expect(dados.matches).toHaveLength(2);
    expect(dados.players).toHaveLength(1);
  });
});

// ---------------------------------------------------------------- escritas
// AUTH-01 passo 1b: toda escrita de domínio vira supabase.rpc(...). O cliente
// falso registra o nome e os argumentos da RPC - o que se trava aqui é o
// MAPA escrita -> RPC e o formato dos parâmetros (p_*), que é o contrato com
// docs/migrations/20260930_add_user_roles.sql e 20260930_rpc_ajustes_1b.sql.
const fakeRpc = ({ result = { id: "r1" }, error = null } = {}) => {
  const calls = [];
  const sb = {
    rpc(name, args) {
      calls.push({ name, args });
      return Promise.resolve({ data: error ? null : result, error });
    },
    from() {
      throw new Error("escrita direta em tabela: não pode mais (1b)");
    },
  };
  return { sb, calls, repo: createRepository(sb) };
};

describe("escritas via RPC", () => {
  it("criar_jogador / editar_jogador", async () => {
    const { repo, calls } = fakeRpc();
    await repo.addPlayer("Rafa");
    await repo.updatePlayer("p1", "Rafael");
    expect(calls).toEqual([
      { name: "criar_jogador", args: { p_nome: "Rafa" } },
      { name: "editar_jogador", args: { p_player_id: "p1", p_nome: "Rafael" } },
    ]);
  });

  it("iniciar_partida com o payload do StartMatchPanel (1x1 sem dupla, nulos explícitos)", async () => {
    const { repo, calls } = fakeRpc();
    await repo.startMatch({ mode: "1x1", player_a: "a", player_b: "b", breaker_id: "a", team_a: null, team_b: null, table_id: "m1", played_at: "2026-09-30T21:00:00.000Z" });
    expect(calls[0]).toEqual({ name: "iniciar_partida", args: {
      p_mode: "1x1", p_player_a: "a", p_player_b: "b", p_team_a: null, p_team_b: null, p_table_id: "m1", p_breaker_id: "a", p_played_at: "2026-09-30T21:00:00.000Z",
    } });
  });

  it("iniciar_partida 2x2 leva as duplas e devolve a linha da partida", async () => {
    const { repo, calls } = fakeRpc({ result: { id: "m9", status: "live" } });
    const row = await repo.startMatch({ mode: "2x2", player_a: "a", player_b: "c", breaker_id: "a", team_a: ["a", "b"], team_b: ["c", "d"], played_at: "x" });
    expect(calls[0].args.p_team_a).toEqual(["a", "b"]);
    expect(calls[0].args.p_team_b).toEqual(["c", "d"]);
    expect(calls[0].args.p_table_id).toBeNull();
    expect(row).toEqual({ id: "m9", status: "live" });
  });

  it("registrar_bola / registrar_falta com a bola como texto", async () => {
    const { repo, calls } = fakeRpc();
    await repo.logBall({ matchId: "m", ball: 7, playerId: "p", brk: true });
    await repo.logFoul({ matchId: "m", ball: 9, playerId: "p", reason: "oponente" });
    expect(calls).toEqual([
      { name: "registrar_bola", args: { p_match_id: "m", p_ball: "7", p_player_id: "p", p_type: "pot", p_reason: null, p_brk: true } },
      { name: "registrar_falta", args: { p_match_id: "m", p_ball: "9", p_player_id: "p", p_reason: "oponente" } },
    ]);
  });

  // O ponto do 1b: remover por VALOR, não por índice.
  it("remover_bola manda o valor da bola, nunca um índice", async () => {
    const { repo, calls } = fakeRpc();
    await repo.removeBall({ matchId: "m", ball: 3 });
    expect(calls[0]).toEqual({ name: "remover_bola", args: { p_match_id: "m", p_ball: "3" } });
    expect(Object.keys(calls[0].args)).not.toContain("p_entry_index");
  });

  it("finalizar_partida sem e com castigo", async () => {
    const { repo, calls } = fakeRpc();
    await repo.finishMatch({ matchId: "m", winnerSide: "a" });
    await repo.finishMatch({ matchId: "m", winnerSide: "b", penaltyBall: 8, penaltyBy: "p" });
    expect(calls).toEqual([
      { name: "finalizar_partida", args: { p_match_id: "m", p_winner_side: "a", p_penalty_ball: null, p_penalty_by: null } },
      { name: "finalizar_partida", args: { p_match_id: "m", p_winner_side: "b", p_penalty_ball: "8", p_penalty_by: "p" } },
    ]);
  });

  it("cancelar_partida (ao vivo) e apagar_partida (histórico) são RPCs distintas", async () => {
    const { repo, calls } = fakeRpc({ result: null });
    await repo.cancelMatch("m1");
    await repo.deleteMatch("m2");
    expect(calls.map((call) => call.name)).toEqual(["cancelar_partida", "apagar_partida"]);
  });

  it("marcar_chegada / marcar_saida", async () => {
    const { repo, calls } = fakeRpc();
    await repo.markArrival({ gameDay: "2026-09-30", playerId: "p" });
    await repo.markDeparture({ gameDay: "2026-09-30", playerId: "p" });
    expect(calls).toEqual([
      { name: "marcar_chegada", args: { p_player_id: "p", p_game_day: "2026-09-30" } },
      { name: "marcar_saida", args: { p_player_id: "p", p_game_day: "2026-09-30" } },
    ]);
  });

  it("mesas: criar, e o patch roteia entre ativar_mesa e editar_mesa", async () => {
    const { repo, calls } = fakeRpc();
    await repo.addPoolTable("Mesa 3");
    await repo.updatePoolTable("t1", { active: false });
    await repo.updatePoolTable("t1", { name: "Mesa do fundo" });
    await repo.deletePoolTable("t1");
    expect(calls).toEqual([
      { name: "criar_mesa", args: { p_nome: "Mesa 3" } },
      { name: "ativar_mesa", args: { p_mesa_id: "t1", p_active: false } },
      { name: "editar_mesa", args: { p_mesa_id: "t1", p_nome: "Mesa do fundo", p_sort_order: null } },
      { name: "apagar_mesa", args: { p_mesa_id: "t1" } },
    ]);
    await expect(repo.updatePoolTable("t1", { sort_order: 2 })).rejects.toThrow(/patch sem name nem active/);
  });

  it("erro da RPC vira throw com o objeto do PostgREST intacto", async () => {
    const { repo } = fakeRpc({ error: { code: "42501", message: "papel_insuficiente" } });
    await expect(repo.addPlayer("X")).rejects.toMatchObject({ code: "42501", message: "papel_insuficiente" });
  });

  // A "prova por grep" pedida no plano, reprodutível: no fonte do repositório
  // não sobra insert/update/delete/upsert direto - exceto o insert em
  // audit_logs do settings_updated (AdminSettings), que não tem RPC porque
  // as configurações vivem no localStorage (AUD-08) e fica até o 1c.
  it("não sobra escrita direta em tabela no repositório (fora do log de configurações)", () => {
    const fonte = readFileSync(new URL("./supabaseRepository.js", import.meta.url), "utf8");
    const escritas = fonte.split("\n").filter((linha) => /\.(insert|update|delete|upsert)\(/.test(linha));
    expect(escritas).toHaveLength(1);
    expect(escritas[0]).toContain('from("audit_logs").insert(');
  });
});
