---
tags: [domínio]
---
# Partida ao Vivo

O fluxo mais complexo do app. Vive em `src/views/AdminView.jsx` (988 linhas) e só é acessível ao admin logado.

## Fluxo
```mermaid
stateDiagram-v2
    [*] --> Escolha: StartMatchPanel
    Escolha --> AoVivo: repo.startMatch(status='live')
    AoVivo --> AoVivo: appendBall / removeBall / undoEntry
    AoVivo --> Finalizada: finishMatch(side) ou finishWithPenalty(by)
    AoVivo --> [*]: Cancelar partida (DELETE)
    Finalizada --> [*]: entra em finished, conta no ranking
```

## Quem entra em qual painel
`LiveMatchRouter` (`AdminView.jsx:563`) decide:
- **`SimpleLiveMatchPanel`** — para [[Duplas 2x2]], ou quando "anotar bolas" está desligado, ou nos modos `knockout` / `three-balls`. Só pergunta quem ganhou.
- **`LiveMatchPanel`** — 1x1 com anotação. Tabuleiro completo, grupos, faltas, bola de castigo.

## Múltiplas mesas
O índice `matches_single_live_idx` foi removido de propósito do schema: *"hoje há mais de uma mesa"*. Várias partidas ao vivo simultâneas são um recurso, não um acidente. `StartMatchPanel` esconde da lista quem já está jogando (`busyPlayerIds`, `AdminView.jsx:457`).

## Como uma bola é registrada
`appendBall()` (`AdminView.jsx:729`):
1. Monta `entry = { n: log.length + 1, ball, by, type, reason?, brk? }`
2. Monta `nextLog = [...log, entry]`
3. `persistMatch(id, { ball_log: nextLog })` — **sobrescreve a coluna inteira**
4. Grava um registro em `audit_logs`

`removeBall` e `undoEntry` refazem a numeração `n` do zero depois de remover.

## Problemas conhecidos

> [!bug] Perda de bola por escrita concorrente
> **Estado após a Fase 1b do AUTH-01 (2026-09-30, sem commit):** o passo 3 virou chamada de RPC (`registrar_bola`, `remover_bola`), e o servidor faz o append sobre a linha travada com `for update`. Duas sessões enfileiram; não se atropelam mais. O texto abaixo descreve como era até o 1b. Ver [[AUD-06 Perda de bolas no ball_log]] e [[2026-09-30 - Fase 1b client migra para RPC]].
>
> O passo 2 lê a cópia local e o passo 3 sobrescreve tudo. Duas mesas anotando a mesma partida, ou dois toques rápidos, e uma bola some. Não há travamento nem merge no servidor. Ver [[AUD-06 Perda de bolas no ball_log]].

> [!success] Duplo clique em "Iniciar partida" e "Definir vencedor": corrigido em 2026-08-20
> Trava de submissão (`starting` / `finishing`) nos dois botões em `AdminView.jsx`; QA do Efeito em 2026-09-30 confirmou que duplo toque em finalizar gera 1 partida finalizada e 1 `match_finished`. Na Fase 1b do AUTH-01 (sem commit) a trava de iniciar virou síncrona com `useRef`, e o banco ganhou o índice único `matches_table_live_idx` (uma partida ao vivo por mesa). Ver [[AUD-07 Duplo clique cria partida duplicada]].

> [!warning] A configuração de regras não acompanha a partida
> `LiveMatchRouter` lê `loadGameSettings()` do `localStorage` **a cada render**. A partida não guarda sob qual [[Modos de Jogo|modo]] foi jogada, então a mesma partida pode ser classificada de formas diferentes em aparelhos diferentes. Ver [[AUD-08 Configurações vivem no localStorage]].

> [!question] "Grupo limpo" conta bola derrubada pelo adversário
> `isGroupCleared()` (`rules.js:191`) marca como removida qualquer bola que apareça no log, inclusive as que o adversário encaçapou por engano (falta). Na prática a bola realmente saiu da mesa, então isso pode ser o comportamento correto — mas é uma **decisão de regra que não está documentada**. Vale confirmar com a turma.

Relacionado: [[Modos de Jogo]] · [[Tempo Real]] · [[Modelo de Dados]]
