---
tags: [produto, layout]
---
# Layout 2027

Layout aprovado pelo Rodrigo em 01/01/2027. Decisão: [[ADR-002 Arquitetura de Layout e Navegação]]. Continua o `DESIGN-SYSTEM.md` (Mesa de Feltro).

## Navegação
Cinco abas: **Ranking · Partidas · Jogador · Hall · Painel**.
- **Partidas** deixa de ficar oculta.
- **Regras** sai da barra e vira o botão `?` no header.
- Header ganha o seletor global de temporada (atual / encerrada / Geral).

## Estados
- Temporada atual sem partidas: card de boas-vindas com atalho para o Hall da Fama da temporada anterior.
- Temporada encerrada ou Geral: faixa de aviso com volta para a temporada ativa.
- Confronto direto (H2H) permanece no perfil do [[Camada de Views|Jogador]].

## O que o mockup não redesenhou
O mockup é um recorte estático. Ranking continua em lista com bolas (não virou tabela), o Painel continua o fluxo operacional completo (mesas, fila, partida ao vivo) e o perfil do jogador mantém métricas e evolução. Ver perguntas em aberto no registro da sessão.

Relacionado: [[Temporadas]] · [[Visão do Produto]] · [[Camada de Views]]
