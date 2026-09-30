---
tags: [arquitetura, banco]
---
# Modelo de Dados

> [!note] Tabela nova a caminho: `profiles` (AUTH-01)
> O commit [[2026-09-30 9bea6d6 - papeis-e-rpcs-1a]] adiciona `profiles` (papel por usuário: `membro` / `gestor_partida` / `admin`, vínculo opcional com `players`) e 20 RPCs de escrita. A migration **ainda não foi aplicada em nenhum banco**, então esta nota continua descrevendo o que existe. DDL completa em [[2026-09-30 - Plano AUTH-01 login e papeis]].

Fonte da verdade: `schema.sql` na raiz. Migrations incrementais em `docs/migrations/`.

```mermaid
erDiagram
    players ||--o{ matches : "player_a / player_b / winner_id / breaker_id"
    matches ||--o{ match_clips : "match_id"
    players {
      uuid id PK
      text name UK
      timestamptz created_at
    }
    matches {
      uuid id PK
      timestamptz played_at
      timestamptz ended_at
      uuid player_a FK "NOT NULL"
      uuid player_b FK "NOT NULL"
      uuid winner_id FK "nulo em 2x2"
      text mode "1x1 | 2x2"
      jsonb team_a
      jsonb team_b
      text winner_side "a | b"
      uuid breaker_id FK
      text status "live | finished"
      jsonb ball_log
      text notes
    }
    match_clips {
      uuid id PK
      uuid match_id FK
      text storage_path
      int duration_seconds
    }
    audit_logs {
      uuid id PK
      text actor_email
      text action
      text entity_type
      jsonb metadata
    }
```

## `matches` — o coração

Duas gerações de schema convivem na mesma tabela: o modelo 1x1 original (`player_a`, `player_b`, `winner_id`) e o modelo de [[Duplas 2x2]] (`team_a`, `team_b`, `winner_side`). A migration `docs/migrations/20260728_add_doubles.sql` fez a ponte.

**Regra importante:** `player_a` e `player_b` continuam `NOT NULL` mesmo em partidas 2x2. Numa dupla, eles guardam o primeiro jogador de cada lado; a dupla completa vive em `team_a`/`team_b`.

### Constraints que o app pode confiar
| Constraint | Garante |
| --- | --- |
| `matches_distinct_players` | `player_a <> player_b` |
| `matches_winner_participates` | `winner_id` é nulo, ou é `player_a`, ou é `player_b` |
| `matches_finished_has_winner` | Partida `finished` tem `winner_id` **ou** `winner_side` |
| `matches_mode_check` | `mode ∈ ('1x1','2x2')` |
| `matches_winner_side_check` | `winner_side ∈ ('a','b')` ou nulo |
| `matches_team_shape_check` | Em 2x2: os dois times são arrays de 2, sem jogador repetido nem cruzado |

> [!note] A constraint que permite um estado que o código não trata
> `matches_finished_has_winner` aceita uma partida **1x1** finalizada só com `winner_side`, sem `winner_id`. `computeStats()` lê `winner_id` cru e nesse caso não credita a vitória a ninguém e ainda dá uma derrota fantasma ao `player_a`. Nos dados de homologação isso **não ocorre** (0 casos) — é um risco latente, não um bug ativo. Ver [[AUD-10 Achados latentes e menores]].

### `ball_log`
Array JSON ordenado. Cada entrada:
```json
{ "n": 1, "ball": "7", "by": "<uuid>", "type": "pot", "reason": "oponente", "brk": true }
```
- `type`: `"pot"` (encaçapou) ou `"foul"` (falta).
- `reason`: `"oponente"`, `"trunfo"`, `"scratch"`, `"branca"`, `"juiz"`.
- `brk`: veio da quebra.
- **É opcional.** Em homologação, 83% das partidas têm `ball_log` vazio.

## Trigger e índices
- `matches_touch_updated_at` — atualiza `updated_at` em todo UPDATE. Na Fase 1b do AUTH-01 (sem commit ainda) passa a usar `clock_timestamp()` em vez de `now()`, porque o client usa `updated_at` como versão da linha; ver [[Tempo Real]].
- `matches_table_live_idx` (Fase 1b, sem commit) — único parcial em `table_id where status = 'live'`: uma partida ao vivo **por mesa**. Não conflita com a remoção do `matches_single_live_idx` abaixo: várias mesas continuam podendo ter partida ao vivo ao mesmo tempo.
- `matches_played_at_idx` — `played_at desc`.
- `audit_logs_created_at_idx`, `match_clips_match_id_idx`.
- `matches_single_live_idx` foi **removido** de propósito: hoje há mais de uma mesa e várias partidas ao vivo simultâneas são esperadas. Ver [[Partida ao Vivo]].

Relacionado: [[Segurança e RLS]] · [[Estatísticas e Ranking]] · [[Banco de Homologação]]
