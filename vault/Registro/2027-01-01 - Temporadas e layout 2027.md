---
tags: [registro]
---
# 2027-01-01 - Temporadas e layout 2027

Sessão de implementação das decisões aprovadas pelo Rodrigo em 01/01/2027.

## Entregue
- Tabela aditiva `public.seasons` (migration HML + arquivo de produção **não aplicado**).
- Recorte de ranking por temporada no cliente, com TDD em `src/domain/season.test.js`.
- Layout: 5 abas, seletor global, estado vazio de 2027, faixa de temporada encerrada, Regras no `?`.
- Time de 6 agentes documentado só no vault, para rodar no Orca. Specs e docs do Maestri ficaram intactos; o time Maestri continua até o Rodrigo decidir.
- Vault atualizado e `scripts/validar-vault.mjs` executado.

## Não feito nesta sessão
- Sem credenciais de HML (`.env.hml.local` ausente): migration **não aplicada** em homologação.
- Sem deploy Netlify.
- Produção intocada.

## Perguntas em aberto
Ver o relatório do PR. Pontos em que o mockup e o app em produção divergem (tabela vs lista de ranking, simplificação do Painel/Jogador, rodapé Encaçapei, URLs reais do Netlify).

Relacionado: [[Temporadas]] · [[Layout 2027]] · [[Diario de Trabalho]]
