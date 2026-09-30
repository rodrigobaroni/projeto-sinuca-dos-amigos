---
tags: [auditoria, achado]
severidade: ALTO
status: resolvido-no-1b-pendente-1c
---
# AUD-06 — Perda de bolas no `ball_log` (last-write-wins)

> [!success] Parcial em 2026-08-20
> `serialize()` em `LiveMatchPanel` (`AdminView.jsx`) impede escritas concorrentes de `ball_log` no **mesmo cliente** — resolve o duplo toque (item 1 da correção abaixo). **Não resolve** duas mesas anotando a mesma partida ao mesmo tempo: continua precisando da escrita atômica no banco (item 2, função SQL `append_ball`). Ficou de fora conscientemente. Ainda não commitado. Ver [[2026-08-20 - Correções da auditoria de 20-08]].

> [!success] Resolvido por construção na Fase 1b do AUTH-01 (2026-09-30, ainda sem commit)
> Com o 1b, a **única** escrita de `ball_log` pelo web client é via RPC (`registrar_bola`, `remover_bola`, `desfazer_jogada`, `finalizar_partida`), e cada uma trava a partida com `for update` em `_partida_ao_vivo` e faz o append/remoção **sobre a linha travada**, no servidor. O client não manda mais o array inteiro. Isso é o item 2 da correção abaixo, na forma de RPC em vez de `append_ball`.
>
> **Só vira fechado de verdade na Fase 1c**, quando a policy antiga de UPDATE direto em `matches` sair: até lá, um client antigo em cache ou qualquer sessão logada gravando direto na tabela ainda pode sobrescrever.
>
> **Prova:** `vault/Registro/anexos/AUTH-01-1a-testes/conc-ball-log.sh <schema.sql>` (Postgres 18 local na porta 54329, com o `stub.sql` da mesma pasta). Duas sessões com JWT de gestores diferentes: T1 chama `registrar_bola(3)` e segura a transação 1,2 s, T2 chama `registrar_bola(5)` no meio, log final `1:3, 2:5` (a segunda esperou o lock e anexou sobre a linha já com a 3). Depois T3 `remover_bola(3)` segurando e T4 `registrar_bola(7)` no meio, resultado `1:5, 2:7` renumerado. 4 linhas de auditoria, uma por ação, cada uma com o ator certo. PASS contra o `schema.sql` da árvore. Não cobre iOS porque o iOS não escreve em `matches`, só clipes. Ver [[2026-09-30 - Fase 1b client migra para RPC]].

**Severidade:** 🟠 ALTO · **Onde:** `src/views/AdminView.jsx:729-732`, `src/services/supabaseRepository.js:64`

## O problema
Cada bola anotada reescreve a coluna inteira, a partir da cópia local:
```js
const entry = { n: log.length + 1, ball: String(ball), by, type, ... };
const nextLog = [...log, entry];
await persistMatch(liveMatch.id, { ball_log: nextLog });
```
`updateMatch` faz `update({ ball_log })` — sem merge, sem checagem de versão, sem `jsonb_set`.

Isso seria seguro se houvesse um único escritor. Mas o produto **explicitamente** suporta o contrário: o `schema.sql:111-114` documenta que o índice de partida única ao vivo foi removido *"porque hoje há mais de uma mesa"*, e a tabela foi publicada no realtime para que *"cada tela reflita o que acontece nas outras"*.

## Cenário concreto de falha
Dois aparelhos anotando a mesma partida (ou o mesmo admin com o app aberto no celular e no notebook):

```
log no banco: [bola 3]
Aparelho A lê log = [3]      Aparelho B lê log = [3]
A anota a 5 → escreve [3,5]
B anota a 7 → escreve [3,7]   ← a bola 5 sumiu
```

Variante no mesmo aparelho: dois toques rápidos antes do React re-renderizar leem o mesmo `log` e a segunda escrita apaga a primeira. Os botões de bola não têm nenhuma trava de "em voo".

O `ball_log` é a base de "mais bolas em sequência", "lavador" e do detalhe da partida — perder entradas corrompe silenciosamente esses números.

## Correção
Em ordem de esforço:

**1. Trava de UI (barata, resolve o duplo toque):** desabilitar os botões enquanto houver escrita em voo, com um `useState` de `saving`.

**2. Escrita atômica no banco (resolve o multi-mesa):** anexar via SQL em vez de sobrescrever, com uma função Postgres:
```sql
create or replace function append_ball(match_id uuid, entry jsonb)
returns void language sql as $$
  update matches set ball_log = ball_log || entry where id = match_id;
$$;
```
Chamada por `sb.rpc("append_ball", { match_id, entry })`. O `n` passa a ser derivado da posição no array em vez de calculado no cliente.

**3. Alternativa:** optimistic locking com `updated_at` — `update ... where id = ? and updated_at = ?` e recarregar se afetar 0 linhas.

O item 1 sozinho já cobre o caso mais frequente.

Relacionado: [[Partida ao Vivo]] · [[Serviços e Supabase]] · [[Tempo Real]] · [[2026-09-30 - Fase 1b client migra para RPC]] · [[AUTH-01 Login por usuário e papéis]]
