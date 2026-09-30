import { createClient } from "@supabase/supabase-js";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const cfg = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".config/sinuca-hml-test/accounts.json"), "utf8"));
const mk = () => createClient(cfg.url, cfg.anon, { auth: { persistSession: false, autoRefreshToken: false } });
const g = mk(); const { error: le } = await g.auth.signInWithPassword(cfg.accounts.gestor); if (le) throw le;
const { data: ps } = await g.from("players").select("id,name").ilike("name", "ZZ 1b%").order("name");
const { data: mesa } = await g.from("pool_tables").select("id").eq("name", "Mesa 2").single();
const call = (a, b) => g.rpc("iniciar_partida", { p_mode: "1x1", p_player_a: a, p_player_b: b, p_table_id: mesa.id });
const [r1, r2] = await Promise.all([call(ps[0].id, ps[1].id), call(ps[2].id, ps[3].id)]);
const show = (r) => r.error ? `ERRO ${r.error.code} ${r.error.message}` : `OK ${r.data.id} status=${r.data.status}`;
console.log("chamada 1:", show(r1)); console.log("chamada 2:", show(r2));
const ok = [r1, r2].filter((r) => !r.error);
console.log("partidas criadas:", ok.length, "| erro mesa_ocupada:", [r1, r2].some((r) => r.error?.message === "mesa_ocupada"));
// terceira: mesa ocupada de novo (sequencial)
const r3 = await call(ps[2].id, ps[3].id); console.log("chamada 3 (sequencial):", show(r3));
// limpa: cancela a que passou
for (const r of ok) { const { error } = await g.rpc("cancelar_partida", { p_match_id: r.data.id }); console.log("cancelar", r.data.id, error ? error.message : "ok"); }
process.exit(0);
