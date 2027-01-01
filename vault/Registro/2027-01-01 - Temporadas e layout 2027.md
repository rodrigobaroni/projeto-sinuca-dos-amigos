---
tags: [registro]
---
# 2027-01-01 - Temporadas e layout 2027

Sessão de implementação das decisões aprovadas pelo Rodrigo em 01/01/2027.

## Entregue
- Temporada derivada do ano civil de `played_at` em BRT, com virada à meia-noite de 01/01. Sem tabela e sem migração em produção.
- Recorte de ranking por temporada no cliente, com TDD em `src/domain/season.test.js`.
- Layout: 5 abas, seletor global, estado vazio de 2027, faixa de temporada encerrada, Regras no `?`.
- Time de 6 agentes documentado só no vault, para rodar no Orca. Specs e docs do Maestri ficaram intactos; o time Maestri continua até o Rodrigo decidir.
- Vault atualizado e `scripts/validar-vault.mjs` executado.

## Não feito nesta sessão
- Produção intocada. Nenhuma migração de temporadas vai para produção.
- A limpeza opcional de `public.seasons` em HML não foi executada.

## Perguntas em aberto
Ver o relatório do PR. Pontos em que o mockup e o app em produção divergem (tabela vs lista de ranking, simplificação do Painel/Jogador, rodapé Encaçapei, URLs reais do Netlify).

Relacionado: [[Temporadas]] · [[Layout 2027]] · [[Diario de Trabalho]]
