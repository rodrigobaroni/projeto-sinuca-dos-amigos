// Harness AUTH-01 1a em HML: 20 RPCs x {anon, membro, gestor_partida, admin}.
// Modos: setup | test | semperfil | cleanup
// Config em ~/.config/sinuca-hml-test/accounts.json (fora do repo e do vault).
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const mode = process.argv[2] || "test";
const CFG = path.join(os.homedir(), ".config", "sinuca-hml-test", "accounts.json");
const cfg = JSON.parse(fs.readFileSync(CFG, "utf8"));
if (!cfg.url.includes("sqkfyhjealdvjbzkdbrg")) throw new Error("URL nao e o HML");
const mk = () => createClient(cfg.url, cfg.anon, { auth: { persistSession: false, autoRefreshToken: false } });

let pass = 0, fail = 0; const fails = [];
async function chk(label, fn, expectErr) {
  try {
    const out = await fn();
    if (expectErr) { fail++; fails.push(label); console.log(`FAIL ${label}: esperava erro '${expectErr}', passou com`, JSON.stringify(out)?.slice(0, 120)); }
    else { pass++; console.log(`ok   ${label}`); }
    return out;
  } catch (e) {
    const txt = `${e.code || ""} ${e.message || e}`;
    if (expectErr && txt.includes(expectErr)) { pass++; console.log(`ok   ${label} -> ${txt.trim().slice(0, 80)}`); }
    else { fail++; fails.push(label); console.log(`FAIL ${label}: ${txt.slice(0, 200)}`); }
    return null;
  }
}
const rpc = (c, name, args) => c.rpc(name, args).then(({ data, error }) => { if (error) throw error; return data; });
const must = (cond, msg) => { if (!cond) throw new Error("assert: " + msg); };
const gameDayToday = () => {
  const d = new Date(Date.now() - 12 * 3600 * 1000);
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return p; // YYYY-MM-DD
};
const P = (n) => `ZZ Teste 1a P${n}`;

async function login(key) {
  const c = mk();
  const { email, password } = cfg.accounts[key];
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`login ${key}: ${error.message}`);
  return { c, uid: data.user.id, email };
}

if (mode === "setup") {
  for (const key of ["admin", "gestor", "membro"]) {
    const acc = cfg.accounts[key];
    if (!acc.password) acc.password = crypto.randomBytes(18).toString("base64url");
    const c = mk();
    const { data, error } = await c.auth.signUp({ email: acc.email, password: acc.password });
    console.log(key, acc.email, error ? `ERRO: ${error.message}` : `user=${data.user?.id} session=${!!data.session} identities=${data.user?.identities?.length}`);
    if (data?.user?.id) acc.id = data.user.id;
  }
  fs.writeFileSync(CFG, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  console.log("config gravada em", CFG);
  process.exit(0);
}

const anon = mk();
const A = await login("admin");
const G = await login("gestor");
const M = await login("membro");
console.log(`logins ok: admin=${A.uid} gestor=${G.uid} membro=${M.uid}`);

if (mode === "semperfil") {
  // Pre-condicao: o profile do membro foi apagado via SQL (MCP) antes de rodar.
  await chk("sem profile: has_role(membro) = false (nao NULL)", async () => { const r = await rpc(M.c, "has_role", { min_role: "membro" }); must(r === false, "has_role devia ser false, veio " + r); return r; });
  await chk("sem profile: claim_player negado", () => rpc(M.c, "claim_player", { p_player_id: crypto.randomUUID() }), "papel_insuficiente");
  await chk("sem profile: skip_player_claim negado", () => rpc(M.c, "skip_player_claim", {}), "papel_insuficiente");
  await chk("sem profile: criar_jogador negado", () => rpc(M.c, "criar_jogador", { p_nome: "X" }), "papel_insuficiente");
  console.log(`\n${pass} PASS, ${fail} FAIL`); process.exit(fail ? 1 : 0);
}

if (mode === "cleanup") {
  const { data: ps } = await A.c.from("players").select("id,name").ilike("name", "ZZ Teste 1a%");
  for (const p of ps || []) {
    const { data: ms } = await A.c.from("matches").select("id,status").or(`player_a.eq.${p.id},player_b.eq.${p.id}`);
    for (const m of ms || []) {
      if (m.status === "live") await rpc(A.c, "cancelar_partida", { p_match_id: m.id }).catch(() => {});
      else await rpc(A.c, "apagar_partida", { p_match_id: m.id }).catch(() => {});
    }
  }
  const { error: e1 } = await A.c.from("players").delete().ilike("name", "ZZ Teste 1a%");
  const { error: e2 } = await A.c.from("players").delete().eq("name", "ZZ Direto 1a");
  const { data: ts } = await A.c.from("pool_tables").select("id,name").ilike("name", "ZZ Mesa%");
  for (const t of ts || []) await rpc(A.c, "apagar_mesa", { p_mesa_id: t.id }).catch(() => {});
  console.log("cleanup:", e1?.message || "players ok", e2?.message || "direto ok", (ts || []).length, "mesas");
  process.exit(0);
}

// ================= test
const today = gameDayToday();
// Janela desta execucao: os checks de auditoria olham so o que este run gravou
// (a mesma conta pode ter agido pela UI antes).
const runStart = new Date(Date.now() - 5000).toISOString();
console.log("game_day hoje =", today);

// ---- anon
await chk("anon: leitura publica players intacta", async () => { const { data, error } = await anon.from("players").select("id").limit(1); if (error) throw error; must(data.length === 1, "sem linhas"); });
await chk("anon: select profiles negado", async () => { const { data, error } = await anon.from("profiles").select("id"); if (error) throw error; return data; }, "permission denied");
await chk("anon: has_role negado", () => rpc(anon, "has_role", { min_role: "membro" }), "permission denied");
await chk("anon: criar_jogador negado", () => rpc(anon, "criar_jogador", { p_nome: "X" }), "permission denied");
await chk("anon: iniciar_partida negado", () => rpc(anon, "iniciar_partida", { p_mode: "1x1", p_player_a: crypto.randomUUID(), p_player_b: crypto.randomUUID() }), "permission denied");
await chk("anon: registrar_bola negado", () => rpc(anon, "registrar_bola", { p_match_id: crypto.randomUUID(), p_ball: "1", p_player_id: crypto.randomUUID() }), "permission denied");
await chk("anon: set_user_role negado", () => rpc(anon, "set_user_role", { p_user_id: M.uid, p_role: "admin" }), "permission denied");
await chk("anon: escrita direta players barrada (policy antiga)", async () => { const { data, error } = await anon.from("players").insert({ name: "anon" }).select(); if (error) throw error; return data; }, "row-level security");
await chk("anon: helper interno _registrar_auditoria inacessivel", () => rpc(anon, "_registrar_auditoria", { p_action: "x", p_entity_type: "x", p_entity_id: "x", p_message: "x" }), "permission denied");

// ---- papeis iniciais (trigger)
await chk("trigger: contas novas nasceram membro", async () => {
  const { data, error } = await A.c.from("profiles").select("id,role").in("id", [A.uid, G.uid, M.uid]); if (error) throw error;
  must(data.length === 3, "faltou profile"); const roles = Object.fromEntries(data.map((r) => [r.id, r.role]));
  must(roles[A.uid] === "admin", "admin de teste devia estar admin (ajustado via SQL)"); must(roles[G.uid] === "membro" || roles[G.uid] === "gestor_partida", "gestor"); must(roles[M.uid] === "membro", "membro"); return roles;
});
await chk("papel inexistente no has_role", () => rpc(A.c, "has_role", { min_role: "dono" }), "papel_invalido");
await chk("authenticated: helper interno _registrar_auditoria inacessivel", () => rpc(M.c, "_registrar_auditoria", { p_action: "x", p_entity_type: "x", p_entity_id: "x", p_message: "x" }), "permission denied");

// ---- admin: setup
const ids = {};
for (const n of [1, 2, 3, 4, 5, 6]) {
  const r = await chk(`admin: criar_jogador P${n}`, () => rpc(A.c, "criar_jogador", { p_nome: P(n) }));
  ids[n] = r?.id;
}
await chk("admin: criar_jogador duplicado por caixa devolve existente", async () => { const r = await rpc(A.c, "criar_jogador", { p_nome: " " + P(1).toLowerCase() + " " }); must(r.id === ids[1], "id diferente"); return r.id; });
await chk("admin: criar_jogador vazio", () => rpc(A.c, "criar_jogador", { p_nome: "  " }), "nome_vazio");
await chk("admin: editar_jogador", async () => { const r = await rpc(A.c, "editar_jogador", { p_player_id: ids[6], p_nome: P(6) + "b" }); must(r.name === P(6) + "b", "nome"); });
await chk("admin: editar_jogador para nome existente (23505)", () => rpc(A.c, "editar_jogador", { p_player_id: ids[6], p_nome: P(1).toUpperCase() }), "23505");
await chk("admin: set_user_role proprio", () => rpc(A.c, "set_user_role", { p_user_id: A.uid, p_role: "membro" }), "nao_pode_alterar_proprio_papel");
await chk("admin: set_user_role invalido", () => rpc(A.c, "set_user_role", { p_user_id: G.uid, p_role: "dono" }), "papel_invalido");
await chk("admin: set_user_role sem profile", () => rpc(A.c, "set_user_role", { p_user_id: crypto.randomUUID(), p_role: "membro" }), "perfil_inexistente");
await chk("admin: promove gestor a gestor_partida", async () => { const r = await rpc(A.c, "set_user_role", { p_user_id: G.uid, p_role: "gestor_partida" }); must(r.role === "gestor_partida", "role"); });
await chk("admin: rebaixar o unico outro admin? (ultimo_admin so se fosse o ultimo)", async () => { const r = await rpc(A.c, "set_user_role", { p_user_id: M.uid, p_role: "membro" }); must(r.role === "membro", "role"); });
const mesa = await chk("admin: criar_mesa", () => rpc(A.c, "criar_mesa", { p_nome: "ZZ Mesa T", p_sort_order: 5 }));
await chk("admin: criar_mesa duplicada (23505)", () => rpc(A.c, "criar_mesa", { p_nome: " zz mesa t " }), "23505");
await chk("admin: editar_mesa mantem sort_order", async () => { const r = await rpc(A.c, "editar_mesa", { p_mesa_id: mesa.id, p_nome: "ZZ Mesa T2" }); must(r.sort_order === 5 && r.name === "ZZ Mesa T2", "sort/nome"); });
await chk("admin: ativar_mesa false", async () => { const r = await rpc(A.c, "ativar_mesa", { p_mesa_id: mesa.id, p_active: false }); must(r.active === false, "active"); });
await chk("admin: apagar_mesa", () => rpc(A.c, "apagar_mesa", { p_mesa_id: mesa.id }));
await chk("admin: apagar_mesa inexistente", () => rpc(A.c, "apagar_mesa", { p_mesa_id: mesa.id }), "mesa_inexistente");
await chk("admin: marcar_chegada P4", async () => { const r = await rpc(A.c, "marcar_chegada", { p_player_id: ids[4], p_game_day: today }); must(r.player_id === ids[4] && r.left_at === null, "row"); });
await chk("admin: marcar_chegada dia invalido", () => rpc(A.c, "marcar_chegada", { p_player_id: ids[4], p_game_day: "30/09" }), "dia_invalido");
await chk("admin: marcar_saida P4", async () => { const r = await rpc(A.c, "marcar_saida", { p_player_id: ids[4], p_game_day: today }); must(r.left_at, "left_at"); });
await chk("admin: marcar_saida sem presenca", () => rpc(A.c, "marcar_saida", { p_player_id: ids[5], p_game_day: "2020-01-01" }), "presenca_inexistente");
await chk("admin: le todos os profiles", async () => { const { data, error } = await A.c.from("profiles").select("id"); if (error) throw error; must(data.length >= 4, "count " + data.length); return data.length; });

// ---- membro
await chk("membro: claim_player P1", async () => { const r = await rpc(M.c, "claim_player", { p_player_id: ids[1] }); must(r.player_id === ids[1], "player_id"); });
await chk("membro: claim_player P1 de novo (idempotente)", async () => { const r = await rpc(M.c, "claim_player", { p_player_id: ids[1] }); must(r.player_id === ids[1], "player_id"); });
await chk("membro: claim_player P2 ja vinculado", () => rpc(M.c, "claim_player", { p_player_id: ids[2] }), "ja_vinculado");
await chk("membro: skip_player_claim", async () => { const r = await rpc(M.c, "skip_player_claim", {}); must(r.player_choice_skipped === true, "skipped"); });
await chk("membro: le todos os profiles", async () => { const { data, error } = await M.c.from("profiles").select("id,role"); if (error) throw error; must(data.length >= 4, "count"); });
await chk("membro: update direto do proprio role negado (grant revogado)", async () => { const { data, error } = await M.c.from("profiles").update({ role: "admin" }).eq("id", M.uid).select(); if (error) throw error; must(data.length === 0, "update passou!"); return data; }, "permission denied for table profiles");
await chk("membro: continua membro apos tentativa", async () => { const { data } = await M.c.from("profiles").select("role").eq("id", M.uid).single(); must(data.role === "membro", "role " + data.role); });
await chk("membro: criar_jogador negado", () => rpc(M.c, "criar_jogador", { p_nome: "X" }), "papel_insuficiente");
await chk("membro: editar_jogador negado", () => rpc(M.c, "editar_jogador", { p_player_id: ids[1], p_nome: "X" }), "papel_insuficiente");
await chk("membro: criar_mesa negado", () => rpc(M.c, "criar_mesa", { p_nome: "X" }), "papel_insuficiente");
await chk("membro: iniciar_partida negado", () => rpc(M.c, "iniciar_partida", { p_mode: "1x1", p_player_a: ids[2], p_player_b: ids[3] }), "papel_insuficiente");
await chk("membro: marcar_chegada negado", () => rpc(M.c, "marcar_chegada", { p_player_id: ids[2], p_game_day: today }), "papel_insuficiente");
await chk("membro: set_user_role negado", () => rpc(M.c, "set_user_role", { p_user_id: G.uid, p_role: "admin" }), "papel_insuficiente");
await chk("membro: admin_set_player_link negado", () => rpc(M.c, "admin_set_player_link", { p_user_id: M.uid, p_player_id: ids[2] }), "papel_insuficiente");
await chk("membro: apagar_partida negado", () => rpc(M.c, "apagar_partida", { p_match_id: crypto.randomUUID() }), "papel_insuficiente");
await chk("membro: cancelar_partida negado", () => rpc(M.c, "cancelar_partida", { p_match_id: crypto.randomUUID() }), "papel_insuficiente");
await chk("membro: insert direto em players segue liberado (1a aditiva)", async () => { const { data, error } = await M.c.from("players").insert({ name: "ZZ Direto 1a" }).select().single(); if (error) throw error; return data.name; });
await chk("membro: insert direto duplicado por caixa barrado pelo indice novo", async () => { const { data, error } = await M.c.from("players").insert({ name: " " + P(2).toLowerCase() }).select(); if (error) throw error; return data; }, "23505");
await chk("membro: update direto em pool_tables segue liberado", async () => { const { data, error } = await M.c.from("pool_tables").update({ sort_order: 1 }).eq("name", "Mesa 1").select(); if (error) throw error; must(data.length === 1, "linhas " + data.length); });
await chk("membro: insert direto em audit_logs segue liberado", async () => { const { data, error } = await M.c.from("audit_logs").insert({ action: "zz_teste_1a", entity_type: "x", message: "teste direto 1a", actor_email: M.email }).select().single(); if (error) throw error; return data.id; });

// ---- gestor
await chk("gestor: criar_jogador negado", () => rpc(G.c, "criar_jogador", { p_nome: "X" }), "papel_insuficiente");
await chk("gestor: criar_mesa negado", () => rpc(G.c, "criar_mesa", { p_nome: "X" }), "papel_insuficiente");
const { data: m1 } = await A.c.from("pool_tables").select("id").eq("name", "Mesa 1").single();
await chk("gestor: ativar_mesa negado", () => rpc(G.c, "ativar_mesa", { p_mesa_id: m1.id, p_active: false }), "papel_insuficiente");
await chk("gestor: marcar_chegada negado", () => rpc(G.c, "marcar_chegada", { p_player_id: ids[2], p_game_day: today }), "papel_insuficiente");
await chk("gestor: set_user_role negado", () => rpc(G.c, "set_user_role", { p_user_id: M.uid, p_role: "admin" }), "papel_insuficiente");
await chk("gestor: iniciar 1x1 mesmo jogador", () => rpc(G.c, "iniciar_partida", { p_mode: "1x1", p_player_a: ids[2], p_player_b: ids[2] }), "jogadores_invalidos");
await chk("gestor: iniciar 1x1 com dupla", () => rpc(G.c, "iniciar_partida", { p_mode: "1x1", p_player_a: ids[2], p_player_b: ids[3], p_team_a: [ids[2], ids[4]] }), "dupla_invalida");
await chk("gestor: iniciar modo invalido", () => rpc(G.c, "iniciar_partida", { p_mode: "3x3", p_player_a: ids[2], p_player_b: ids[3] }), "modo_invalido");
await chk("gestor: iniciar quebra fora", () => rpc(G.c, "iniciar_partida", { p_mode: "1x1", p_player_a: ids[2], p_player_b: ids[3], p_breaker_id: ids[4] }), "quebra_invalida");
await chk("gestor: iniciar mesa inexistente", () => rpc(G.c, "iniciar_partida", { p_mode: "1x1", p_player_a: ids[2], p_player_b: ids[3], p_table_id: crypto.randomUUID() }), "mesa_inexistente");

// realtime: assina matches como anon antes de iniciar
const events = [];
const ch = anon.channel("hml-1a-test").on("postgres_changes", { event: "*", schema: "public", table: "matches" }, (p) => events.push(p));
const subscribed = await new Promise((res) => { const t = setTimeout(() => res(false), 10000); ch.subscribe((s) => { if (s === "SUBSCRIBED") { clearTimeout(t); res(true); } }); });
console.log("realtime subscribed:", subscribed);

const L1row = await chk("gestor: iniciar_partida L1 (played_at retroativo, mesa 1) devolve a linha", async () => { const r = await rpc(G.c, "iniciar_partida", { p_mode: "1x1", p_player_a: ids[2], p_player_b: ids[3], p_table_id: m1.id, p_played_at: "2026-09-30T21:00:00-03:00" }); must(r && r.id && r.status === "live" && Array.isArray(r.ball_log), "retorno nao e a linha da partida"); return r; });
const L1 = L1row?.id;
await chk("gestor: mesma mesa ocupada -> mesa_ocupada (1b)", () => rpc(G.c, "iniciar_partida", { p_mode: "1x1", p_player_a: ids[4], p_player_b: ids[5], p_table_id: m1.id }), "mesa_ocupada");
await chk("gestor: L1 live, quebra=A, played_at, ball_log vazio", async () => { const { data } = await A.c.from("matches").select("*").eq("id", L1).single(); must(data.status === "live" && data.breaker_id === ids[2] && data.ball_log.length === 0 && new Date(data.played_at).getTime() === new Date("2026-09-30T21:00:00-03:00").getTime(), JSON.stringify(data)); });
await chk("gestor: registrar_bola 3 por P2", async () => { const r = await rpc(G.c, "registrar_bola", { p_match_id: L1, p_ball: "3", p_player_id: ids[2] }); must(r.ball_log.length === 1 && r.ball_log[0].n === 1, "log"); });
await chk("gestor: registrar_bola 5 brk por P3", async () => { const r = await rpc(G.c, "registrar_bola", { p_match_id: L1, p_ball: "5", p_player_id: ids[3], p_type: "pot", p_reason: null, p_brk: true }); must(r.ball_log[1].brk === true, "brk"); });
await chk("gestor: bola repetida", () => rpc(G.c, "registrar_bola", { p_match_id: L1, p_ball: "3", p_player_id: ids[3] }), "bola_ja_anotada");
await chk("gestor: bola 16", () => rpc(G.c, "registrar_bola", { p_match_id: L1, p_ball: "16", p_player_id: ids[3] }), "bola_invalida");
await chk("gestor: bola 07", () => rpc(G.c, "registrar_bola", { p_match_id: L1, p_ball: "07", p_player_id: ids[3] }), "bola_invalida");
await chk("gestor: tipo invalido", () => rpc(G.c, "registrar_bola", { p_match_id: L1, p_ball: "9", p_player_id: ids[3], p_type: "x" }), "tipo_invalido");
await chk("gestor: motivo invalido", () => rpc(G.c, "registrar_bola", { p_match_id: L1, p_ball: "9", p_player_id: ids[3], p_type: "foul", p_reason: "scratch" }), "motivo_invalido");
await chk("gestor: jogador fora da partida", () => rpc(G.c, "registrar_bola", { p_match_id: L1, p_ball: "9", p_player_id: ids[4] }), "jogador_fora_da_partida");
await chk("gestor: registrar_falta sem motivo", () => rpc(G.c, "registrar_falta", { p_match_id: L1, p_ball: "9", p_player_id: ids[3], p_reason: null }), "motivo_invalido");
await chk("gestor: registrar_falta 9 oponente -> type foul", async () => { const r = await rpc(G.c, "registrar_falta", { p_match_id: L1, p_ball: "9", p_player_id: ids[3], p_reason: "oponente" }); const e = r.ball_log[2]; must(e.n === 3 && e.ball === "9" && e.by === ids[3] && e.type === "foul" && e.reason === "oponente", JSON.stringify(e)); });
await chk("gestor: registrar 11", () => rpc(G.c, "registrar_bola", { p_match_id: L1, p_ball: "11", p_player_id: ids[2] }));
await chk("gestor: remover_bola por valor (bola 3, primeira do log) renumera", async () => { const r = await rpc(G.c, "remover_bola", { p_match_id: L1, p_ball: "3" }); const s = r.ball_log.map((e) => `${e.n}:${e.ball}`).join(","); must(s === "1:5,2:9,3:11", s); });
await chk("gestor: remover_bola bola nao anotada", () => rpc(G.c, "remover_bola", { p_match_id: L1, p_ball: "14" }), "bola_nao_encontrada");
await chk("gestor: remover_bola bola invalida", () => rpc(G.c, "remover_bola", { p_match_id: L1, p_ball: "0" }), "bola_invalida");
await chk("gestor: remover_bola do meio (9) mantem as outras", async () => { const r = await rpc(G.c, "remover_bola", { p_match_id: L1, p_ball: "9" }); const s = r.ball_log.map((e) => `${e.n}:${e.ball}`).join(","); must(s === "1:5,2:11", s); });
await chk("gestor: reanota a 9 (oponente) para seguir o roteiro", () => rpc(G.c, "registrar_falta", { p_match_id: L1, p_ball: "9", p_player_id: ids[3], p_reason: "oponente" }));
await chk("gestor: remover_bola 11 e reanotar para a ordem 5,9,11", async () => { await rpc(G.c, "remover_bola", { p_match_id: L1, p_ball: "11" }); const r = await rpc(G.c, "registrar_bola", { p_match_id: L1, p_ball: "11", p_player_id: ids[2] }); const s = r.ball_log.map((e) => `${e.n}:${e.ball}`).join(","); must(s === "1:5,2:9,3:11", s); });
await chk("gestor: desfazer_jogada remove a ultima", async () => { const r = await rpc(G.c, "desfazer_jogada", { p_match_id: L1 }); const s = r.ball_log.map((e) => `${e.n}:${e.ball}`).join(","); must(s === "1:5,2:9", s); });
await chk("gestor: castigo incompleto", () => rpc(G.c, "finalizar_partida", { p_match_id: L1, p_winner_side: "a", p_penalty_ball: "1", p_penalty_by: null }), "castigo_incompleto");
await chk("gestor: lado invalido", () => rpc(G.c, "finalizar_partida", { p_match_id: L1, p_winner_side: "c" }), "lado_invalido");
await chk("gestor: finalizar com castigo (bola 9 por P2 vencedor -> pot trunfo)", async () => {
  const r = await rpc(G.c, "finalizar_partida", { p_match_id: L1, p_winner_side: "a", p_penalty_ball: "9", p_penalty_by: ids[2] });
  must(r.status === "finished" && r.winner_id === ids[2] && r.winner_side === "a" && r.ended_at, "status");
  const norm = (a) => JSON.stringify(a.map((e) => Object.fromEntries(Object.entries(e).sort())));
  const s = norm(r.ball_log); const exp = norm([{ n: 1, ball: "5", by: ids[3], type: "pot", brk: true }, { n: 2, ball: "9", by: ids[2], type: "pot", reason: "trunfo" }]);
  must(s === exp, s);
});
await chk("gestor: perdedor P3 voltou pra fila (attendance hoje, left_at null)", async () => { const { data } = await A.c.from("attendance").select("*").eq("player_id", ids[3]).eq("game_day", today).single(); must(data && data.left_at === null, JSON.stringify(data)); });
await chk("gestor: finalizar de novo", () => rpc(G.c, "finalizar_partida", { p_match_id: L1, p_winner_side: "a" }), "partida_nao_ao_vivo");
await chk("gestor: registrar em partida finalizada", () => rpc(G.c, "registrar_bola", { p_match_id: L1, p_ball: "1", p_player_id: ids[2] }), "partida_nao_ao_vivo");
await chk("gestor: apagar_partida negado", () => rpc(G.c, "apagar_partida", { p_match_id: L1 }), "papel_insuficiente");

const L2 = (await chk("gestor: iniciar L2 (P4 x P5)", () => rpc(G.c, "iniciar_partida", { p_mode: "1x1", p_player_a: ids[4], p_player_b: ids[5] })))?.id;
await chk("gestor: castigo por perdedor vira foul trunfo", async () => { const r = await rpc(G.c, "finalizar_partida", { p_match_id: L2, p_winner_side: "a", p_penalty_ball: "8", p_penalty_by: ids[5] }); must(r.ball_log[0].type === "foul" && r.ball_log[0].reason === "trunfo", JSON.stringify(r.ball_log)); });

// 2x2: P2+P3 x P4+P5; P4 foi embora hoje -> nao volta; P5 volta
await chk("gestor: 2x2 dupla com repetido", () => rpc(G.c, "iniciar_partida", { p_mode: "2x2", p_player_a: ids[2], p_player_b: ids[4], p_team_a: [ids[2], ids[3]], p_team_b: [ids[4], ids[3]] }), "jogadores_invalidos");
await chk("gestor: 2x2 player_a fora da dupla", () => rpc(G.c, "iniciar_partida", { p_mode: "2x2", p_player_a: ids[1], p_player_b: ids[4], p_team_a: [ids[2], ids[3]], p_team_b: [ids[4], ids[5]] }), "dupla_invalida");
const D1 = (await chk("gestor: iniciar 2x2 D1", () => rpc(G.c, "iniciar_partida", { p_mode: "2x2", p_player_a: ids[2], p_player_b: ids[4], p_team_a: [ids[2], ids[3]], p_team_b: [ids[4], ids[5]] })))?.id;
await chk("gestor: finalizar 2x2 lado a, winner_id nulo", async () => { const r = await rpc(G.c, "finalizar_partida", { p_match_id: D1, p_winner_side: "a" }); must(r.winner_id === null && r.winner_side === "a" && r.status === "finished", JSON.stringify(r)); });
await chk("gestor: 2x2 P4 (foi embora) nao voltou; P5 voltou", async () => {
  const { data } = await A.c.from("attendance").select("player_id,left_at").eq("game_day", today).in("player_id", [ids[4], ids[5]]);
  const by = Object.fromEntries(data.map((r) => [r.player_id, r.left_at])); must(by[ids[4]] !== null && by[ids[5]] === null, JSON.stringify(data));
});
await chk("audit: requeued so P5 no match_finished de D1", async () => { const { data, error } = await A.c.from("audit_logs").select("metadata,actor_id,actor_email").eq("entity_id", D1).eq("action", "match_finished").single(); if (error) throw error; must(JSON.stringify(data.metadata.requeued) === JSON.stringify([ids[5]]), JSON.stringify(data.metadata.requeued)); must(data.actor_id === G.uid && data.actor_email === G.email, "actor"); });

const L3 = (await chk("gestor: iniciar L3", () => rpc(G.c, "iniciar_partida", { p_mode: "1x1", p_player_a: ids[2], p_player_b: ids[3] })))?.id;
await chk("gestor: cancelar_partida L3", () => rpc(G.c, "cancelar_partida", { p_match_id: L3 }));
await chk("gestor: cancelar de novo", () => rpc(G.c, "cancelar_partida", { p_match_id: L3 }), "partida_inexistente");

// ---- admin: apagar e vinculo
const L4 = (await chk("admin: iniciar L4 (admin herda gestor)", () => rpc(A.c, "iniciar_partida", { p_mode: "1x1", p_player_a: ids[2], p_player_b: ids[3] })))?.id;
await chk("admin: apagar partida ao vivo", () => rpc(A.c, "apagar_partida", { p_match_id: L4 }), "partida_nao_finalizada");
await chk("admin: cancelar_partida L4", () => rpc(A.c, "cancelar_partida", { p_match_id: L4 }));
await chk("admin: apagar_partida L1 finalizada", () => rpc(A.c, "apagar_partida", { p_match_id: L1 }));
await chk("admin: admin_set_player_link P1 para gestor (ocupado pelo membro)", () => rpc(A.c, "admin_set_player_link", { p_user_id: G.uid, p_player_id: ids[1] }), "jogador_indisponivel");
await chk("admin: desvincula membro", async () => { const r = await rpc(A.c, "admin_set_player_link", { p_user_id: M.uid, p_player_id: null }); must(r.player_id === null, "player_id"); });
await chk("admin: vincula gestor a P1", async () => { const r = await rpc(A.c, "admin_set_player_link", { p_user_id: G.uid, p_player_id: ids[1] }); must(r.player_id === ids[1], "player_id"); });
await chk("gestor: claim_player de jogador ja vinculado a outro", () => rpc(M.c, "claim_player", { p_player_id: ids[1] }), "jogador_indisponivel");
await chk("membro: claim_player inexistente", () => rpc(M.c, "claim_player", { p_player_id: crypto.randomUUID() }), "jogador_inexistente");
await chk("admin: desvincula gestor (limpeza)", () => rpc(A.c, "admin_set_player_link", { p_user_id: G.uid, p_player_id: null }));

// ---- auditoria
await chk("audit: linhas das RPCs tem actor_id e actor_email do JWT", async () => {
  const { data, error } = await A.c.from("audit_logs").select("actor_id,actor_email,action").in("actor_id", [A.uid, G.uid, M.uid]).neq("action", "zz_teste_1a").gte("created_at", runStart); if (error) throw error;
  must(data.length > 30, "poucas linhas " + data.length);
  const emails = { [A.uid]: A.email, [G.uid]: G.email, [M.uid]: M.email };
  const bad = data.filter((r) => r.actor_email !== emails[r.actor_id]); must(bad.length === 0, JSON.stringify(bad.slice(0, 3))); return data.length;
});
await chk("audit: acoes de bola assinadas pelo gestor", async () => { const { data } = await A.c.from("audit_logs").select("actor_email").in("action", ["ball_logged", "foul_logged", "ball_removed", "ball_undone"]).in("actor_id", [A.uid, G.uid, M.uid]).gte("created_at", runStart); must(data.length >= 6 && data.every((r) => r.actor_email === G.email), JSON.stringify(data)); });

// ---- realtime
await new Promise((r) => setTimeout(r, 2000));
await chk("realtime: eventos de matches chegaram ao anon (INSERT/UPDATE/DELETE via RPC)", async () => {
  const types = new Set(events.map((e) => e.eventType)); const ids2 = new Set(events.map((e) => e.new?.id || e.old?.id));
  must(subscribed, "nao assinou"); must(types.has("INSERT") && types.has("UPDATE") && types.has("DELETE"), [...types].join(","));
  must(ids2.has(L1) && ids2.has(D1), "faltou L1/D1"); return `${events.length} eventos: ${[...types].join(",")}`;
});
await ch.unsubscribe();

console.log(`\n${pass} PASS, ${fail} FAIL`); if (fail) console.log("FALHAS:", fails);
process.exit(fail ? 1 : 0);
