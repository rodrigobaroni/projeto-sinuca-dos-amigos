---
tags: [arquitetura]
---
# Tempo Real

A tabela `matches` está na publicação `supabase_realtime` (`schema.sql:118-126`). O objetivo declarado no próprio schema: *"cada tela (por mesa) reflete o que acontece nas outras sem precisar de reload manual"*.

## Como funciona
`supabaseRepository.onMatchesChange()` abre o canal `matches-changes` e escuta `event: "*"`. O handler vive em `src/App.jsx`:

```js
setMatches((items) => {
  if (eventType === "DELETE") return items.filter((match) => match.id !== oldRow.id);
  const exists = items.some((match) => match.id === newRow.id);
  const next = exists
    ? items.map((match) => (match.id === newRow.id ? newRow : match))
    : [...items, newRow];
  return sortByPlayedAt(next);   // reordena sempre, mesmo com insercao retroativa
});
```

```mermaid
sequenceDiagram
    participant M1 as Mesa 1 (admin)
    participant SB as Supabase
    participant M2 as Mesa 2 / celular da galera
    M1->>SB: UPDATE matches SET ball_log = [...]
    SB-->>M1: ok
    SB-->>M2: realtime: UPDATE
    M2->>M2: setMatches(map → substitui a linha)
    Note over M1,M2: as duas telas ficam iguais
```

## O que foi corrigido

> [!success] 1. Inserção retroativa não quebra mais a ordem cronológica (2026-08-20)
> O handler agora passa o resultado por `sortByPlayedAt()` antes de gravar no estado. O admin pode registrar uma partida com data retroativa (o campo `data e hora` em `AdminView.jsx` é editável) sem que a linha antiga entre no fim do array e bagunce sequências ou o dia exibido. Ver [[AUD-05 Realtime quebra a ordem cronológica]].

## Versão da linha: `updated_at` com `clock_timestamp()` (Fase 1b do AUTH-01, ainda sem commit)
Desde o 1b a mesma partida chega ao client por **dois canais**: a resposta HTTP da RPC e o evento de realtime. Sem comparar versão, uma resposta atrasada de `registrar_bola` (live, t1) ressuscitava uma partida que outro gestor já tinha finalizado (finished, t2, entregue antes pelo realtime). Por isso `upsertMatch` (`src/domain/match.js`) passou a descartar linha com `updated_at` menor que a que já está em memória, nos dois canais.

> [!warning] Lição: `updated_at` como versão exige `clock_timestamp()` no trigger, não `now()`
> `now()` é o **início da transação**. Sob lock de linha, quem abriu a transação antes mas esperou grava **por último** com carimbo **menor**, e o client joga fora o estado real do banco. `clock_timestamp()` é avaliado quando o trigger roda, já com o lock, então é monotônico por linha. Vale para `touch_matches_updated_at` e `touch_updated_at` (`pool_tables`), com `search_path` fixo. Prova concorrente em `vault/Registro/anexos/AUTH-01-1a-testes/conc-updated-at.sh` (PG18 local: schema antigo FAIL, novo PASS). Achado do Prumo, registrado em [[2026-09-30 - Fase 1b client migra para RPC]].

## O que continua em aberto

> [!success] Escrita do `ball_log` deixa de ser last-write-wins na Fase 1b do AUTH-01 (sem commit ainda)
> Até o 1b, `appendBall()` montava `[...log, entry]` a partir da cópia local e sobrescrevia a coluna inteira; a trava `serialize()` de 2026-08-20 só protegia o mesmo aparelho. Com o 1b, o append e a remoção acontecem **no servidor**, dentro das RPCs, sobre a linha travada com `for update`. Duas sessões anotando a mesma partida enfileiram em vez de se atropelar (prova em `conc-ball-log.sh`). O que ainda falta é a Fase 1c tirar a policy de UPDATE direto em `matches`, senão um client antigo pode sobrescrever por fora. Ver [[AUD-06 Perda de bolas no ball_log]].

## O que já é robusto
- `DELETE` e `UPDATE` são tratados corretamente (filtro e substituição por `id`).
- O canal é limpo no unmount (`removeChannel`), sem vazamento de subscription.
- A partida ao vivo nunca entra nas estatísticas (`status !== "live"` em `src/App.jsx`), então uma linha ao vivo chegando via realtime não mexe no ranking.

Relacionado: [[2026-09-30 - Fase 1b client migra para RPC]] · [[Partida ao Vivo]] · [[Visão Geral da Arquitetura]] · [[2026-08-20 - Correções da auditoria de 20-08]]
