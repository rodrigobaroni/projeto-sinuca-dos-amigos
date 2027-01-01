---
tags: [adr, ranking]
status: aprovado
---
# ADR-005 Ranking pelo limite inferior de Wilson

Pedido do Rodrigo em 01/01/2027: o ranking geral deve usar o mesmo cálculo do ranking do dia.

## Fórmula confirmada
O Dia de Jogatina **não** usa curva de Laufer, suavização de Laplace nem Bayes. Usa o **limite inferior do intervalo de Wilson** para a taxa de vitória, em `wilsonLowerBound` e `rankedByWilson` (`src/domain/stats.js`).

Com `p = vitórias / jogos`, `n = jogos` e `z = 1,96` (cerca de 95%):

```
centro = p + z² / (2n)
margem = z * sqrt( (p(1-p) + z²/(4n)) / n )
score  = (centro - margem) / (1 + z²/n)
```

Sem jogos, ou sem vitórias, o score é 0. Não há prior de Laplace.

Em uma frase: o ranking prefere quem ganha com frequência e já jogou o bastante para essa taxa ser confiável.

## Decisão
Temporada, Geral e Dia de Jogatina, em 1x1 e 2x2, ordenam com a mesma `rankedByWilson`. Não há segunda implementação da fórmula.

Desempate, nesta ordem: maior score, mais vitórias, menos derrotas, nome. O score não aparece na tela.

`rankedFrom` continua ordenando por vitórias e serve só ao record **mais vitórias**.

## Mínimo para entrar
Na temporada e no Geral, o jogador precisa ter jogado pelo menos 5% das partidas do recorte, arredondado para cima, com piso de 1. A constante é `RANKING_MIN_MATCH_RATIO` em `src/domain/stats.js`. O mínimo é calculado na hora e acompanha o ano. Em 2026, 1.955 partidas pedem 98 jogos.

Quem não atinge o mínimo aparece abaixo, em **Em classificação**, com quantas partidas faltam. Campeão e Hall só consideram classificados. O Dia de Jogatina não usa esse corte.

## Consequências
- Em 2026, com as 1.955 partidas de HML, o campeão pelo Wilson continua Rodrigo Baroni (561V/288D).
- Só 9 jogadores passam de 98 jogos. Ramon quaresma, com 15 jogos, fica em classificação e faltam 83.

Relacionado: [[Estatísticas e Ranking]] · [[Dia de Jogatina]] · [[Temporadas]]
