import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONSTRAINT_MESSAGES, GENERIC_UNIQUE_MESSAGE, RPC_ERROR_MESSAGES, friendlyError } from "./rpcErrors.js";

// Teste de completude pedido pelo Rodrigo (AUTH-01 1b): o dicionário da
// camada 1 e os `raise exception '<token>'` do banco têm de ser o MESMO
// conjunto, nos dois sentidos. A fonte é o schema.sql, que é o estado atual
// consolidado do banco (a migration 1a sozinha ainda traz indice_invalido,
// que o 1b substituiu por bola_nao_encontrada).
const schema = readFileSync(new URL("../../schema.sql", import.meta.url), "utf8");
const tokensNoBanco = [...new Set([...schema.matchAll(/raise exception '([a-z_]+)'/g)].map((m) => m[1]))].sort();
const tokensNoDicionario = Object.keys(RPC_ERROR_MESSAGES).sort();

describe("dicionário de erros das RPCs (camada 1)", () => {
  it("o schema.sql tem tokens de verdade (o grep não ficou vazio)", () => {
    expect(tokensNoBanco.length).toBeGreaterThan(20);
  });

  it("todo token levantado no banco tem tradução", () => {
    const semTraducao = tokensNoBanco.filter((token) => !RPC_ERROR_MESSAGES[token]);
    expect(semTraducao).toEqual([]);
  });

  it("toda tradução corresponde a um raise exception real (sem chave morta)", () => {
    const mortas = tokensNoDicionario.filter((token) => !tokensNoBanco.includes(token));
    expect(mortas).toEqual([]);
  });

  it("os dois novos do 1b estão lá e o antigo por índice saiu", () => {
    expect(tokensNoBanco).toContain("mesa_ocupada");
    expect(tokensNoBanco).toContain("bola_nao_encontrada");
    expect(tokensNoBanco).not.toContain("indice_invalido");
  });

  it("traduz o token exato que o PostgREST devolve em message", () => {
    expect(friendlyError({ code: "42501", message: "papel_insuficiente" })).toBe(RPC_ERROR_MESSAGES.papel_insuficiente);
    expect(friendlyError({ code: "23505", message: "mesa_ocupada" })).toBe(RPC_ERROR_MESSAGES.mesa_ocupada);
    expect(friendlyError({ code: "P0001", message: "bola_nao_encontrada" })).toBe(RPC_ERROR_MESSAGES.bola_nao_encontrada);
  });
});

describe("dicionário de erros das RPCs (camada 2: 23505 cru)", () => {
  it("toda constraint mapeada é um índice/constraint que existe no schema", () => {
    for (const name of Object.keys(CONSTRAINT_MESSAGES)) expect(schema).toContain(name);
  });

  it("acha a constraint na message do Postgres", () => {
    expect(friendlyError({ code: "23505", message: 'duplicate key value violates unique constraint "players_name_lower_idx"' }))
      .toBe(CONSTRAINT_MESSAGES.players_name_lower_idx);
    expect(friendlyError({ code: "23505", message: 'duplicate key value violates unique constraint "matches_table_live_idx"' }))
      .toBe(CONSTRAINT_MESSAGES.matches_table_live_idx);
  });

  it("acha a constraint no details quando a message não a traz", () => {
    expect(friendlyError({ code: "23505", message: "duplicate key value", details: 'Key (player_id)=(x) violates constraint "profiles_player_id_idx"' }))
      .toBe(CONSTRAINT_MESSAGES.profiles_player_id_idx);
  });

  it("23505 de constraint desconhecida cai na frase genérica", () => {
    expect(friendlyError({ code: "23505", message: 'duplicate key value violates unique constraint "outra_idx"' })).toBe(GENERIC_UNIQUE_MESSAGE);
    expect(friendlyError({ code: "23505", message: "duplicate key value" })).toBe(GENERIC_UNIQUE_MESSAGE);
  });

  it("token da camada 1 ganha do 23505 cru quando os dois batem", () => {
    expect(friendlyError({ code: "23505", message: "jogador_ja_existe" })).toBe(RPC_ERROR_MESSAGES.jogador_ja_existe);
  });
});

describe("fallback", () => {
  it("qualquer outro erro vira `Erro: ${message}`", () => {
    expect(friendlyError({ code: "42501", message: "permission denied for function criar_jogador" })).toBe("Erro: permission denied for function criar_jogador");
    expect(friendlyError(new Error("caiu a rede"))).toBe("Erro: caiu a rede");
    expect(friendlyError("texto solto")).toBe("Erro: texto solto");
  });
});
