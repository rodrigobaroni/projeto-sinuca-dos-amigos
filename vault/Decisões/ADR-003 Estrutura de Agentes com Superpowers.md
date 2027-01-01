---
tags: [adr, agentes]
status: aprovado
---
# ADR-003 Estrutura de Agentes com Superpowers

Aprovado pelo Rodrigo em 01/01/2027. Ajuste de escopo às 18h10: o time novo monta no **Orca**, não no Maestri. Detalhe em [[Time de Agentes]].

## Decisão
Documentar 6 papéis para o Orca: Orquestrador, Produto & UX, Arquiteto & Dados, Engenharia, Revisor & QA e Documentador.

Os agentes do Maestri continuam existindo até o Rodrigo decidir. Specs, prompts e setup do Maestri não são alterados por esta decisão.

Trava comum: sem push na `main`, sem SQL em produção e sem deploy de produção sem OK explícito do Rodrigo.

Relacionado: [[ADR-004 Política de Backup e Produção]]
