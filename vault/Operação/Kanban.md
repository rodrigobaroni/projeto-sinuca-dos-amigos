---
kanban-plugin: board
---

## Backlog

- [ ] QA-02 — Tela do mobile ficou defasada (só o patch otimista) por >1 min após remover_bola concorrente em 2 abas; banco certo; intermitente (1 em 6). Tabela investiga: logar descarte por updated_at no matchRpc e checar perda de evento de realtime — [[2026-09-30 - Fase 1b client migra para RPC]]
- [ ] AUD-06 — Escrita atômica do `ball_log` resolvida por construção na Fase 1b do AUTH-01 (RPC com for update, prova conc-ball-log.sh); fecha de vez quando a 1c remover o UPDATE direto em matches — [[AUD-06 Perda de bolas no ball_log]]
- [ ] AUD-08 — Tirar configurações de jogo do localStorage por aparelho — [[AUD-08 Configurações vivem no localStorage]]
- [ ] AUD-09 — Decidir destino do app fantasma (Figma) e remover os dois vite.config — [[AUD-09 Dois apps e dois vite.config no mesmo repo]]
- [ ] AUD-10 — Achados latentes e menores restantes (M2-M4, M6-M11; L4 corrigido em f18aab2) — [[AUD-10 Achados latentes e menores]]
- [ ] AUD-01 ⚠️ — NÃO corrigir agora: risco aceito conscientemente. Reabrir antes de qualquer usuário fora da turma de amigos — [[AUD-01 Cadastro aberto concede escrita total]]
- [ ] MESA-01 ⚠️ — Sugerir a dupla inteira no 2x2, não só o jogador 1 (aguarda decisão de UX do Rodrigo) — [[2026-09-15 - Cards MESA-01 MESA-02 MESA-03]]
- [ ] MESA-02 — Fechar a lacuna de teste da derivação por modo (ressalva do Prumo em 790f1ce) — [[2026-09-15 - Cards MESA-01 MESA-02 MESA-03]]

## A Fazer

- [ ] AUTH-01 — Fase 1b CONCLUÍDA (Prumo + QA do Efeito aprovados em 2026-09-30, em HML). Falta: Rack commitar o 1b; Tabela trocar o AdminSettings em commit próprio; Pessoal despachar o 1c (plano v2 aprovado). Nada em produção — [[AUTH-01 Login por usuário e papéis]]

## Em Andamento

## Em Revisão

## QA

- [ ] MESA-03 — QA do grid e do seletor de mesa no painel logado, contra hml, antes do push de 6fc6ad8/790f1ce — [[2026-09-15 - Cards MESA-01 MESA-02 MESA-03]]

## Concluído

- [x] QA-01 — Traduzir o 23505 de `players_name_lower_idx` em jogador: coberto pelo `rpcErrors.js` do 1b e confirmado no QA do Efeito em 2026-09-30 ("Já existe um jogador com esse nome.", sem erro cru) — [[2026-09-30 - Fase 1b client migra para RPC]]
- [x] Setup do time Maestri (2026-08-26)
