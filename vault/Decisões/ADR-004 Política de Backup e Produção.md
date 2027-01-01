---
tags: [adr, operação]
status: aprovado
---
# ADR-004 Política de Backup e Produção

Aprovado pelo Rodrigo em 01/01/2027.

## Decisão
1. Antes de SQL em produção: `pg_dump` completo.
2. Fluxo: branch de feature → vitest → HML → aprovação visual do Rodrigo → produção.
3. Nenhum agente altera produção, apaga dados ou publica deploy sem OK explícito.

Temporadas 2027 não pedem SQL em produção. O procedimento descartado está em `docs/migrations/PRODUCAO-20270101-seasons.md`.

Relacionado: [[Temporadas]] · [[Ambientes]] · [[Banco de Homologação]]
