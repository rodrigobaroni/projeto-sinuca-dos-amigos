---
tags: [registro, sessão, retomada, segurança]
data: 2026-09-30
card: AUTH-01
para: Tabela
status: concluida
---
# 2026-09-30 — Retomada do AUTH-01 passo 1a (para o Tabela)

Nota de handoff: a sessão do Tabela reinicia para carregar o MCP `supabase-hml`, e o scratchpad dela some. Tudo o que ele precisa para continuar está aqui e nos anexos.

> [!success] Retomada concluída em 2026-09-30
> Passos 1 a 5 feitos pelo Tabela: migration **aplicada no HML** (2x, idempotente), 116/116 nas RPCs, 4/4 conta sem profile, realtime ok, app atual ok no portal. Nenhum bug. Detalhes na seção "Resultado em HML" abaixo. Passo 6 também feito: **QA do Efeito APROVADO** em 2026-09-30, 1 achado menor (card `QA-01`) e 1 observação, registrados em [[2026-09-30 - Plano AUTH-01 login e papeis]]. **Fase 1a concluída.**

> [!danger] Nunca aplicar em produção nesta fase
> No `.mcp.json` há dois MCPs do Supabase: **`supabase` = PRODUÇÃO** (`jxamljlenizxqijsaale`) e **`supabase-hml` = HML** (`sqkfyhjealdvjbzkdbrg`). Toda ação da Fase 1a é no `supabase-hml`. A migration só entra em produção depois do QA do Efeito e do ok do Rodrigo.

## Estado em 2026-09-30
- Commits em `main`, **sem push**: [[2026-09-30 9bea6d6 - papeis-e-rpcs-1a|9bea6d6]] (migration `docs/migrations/20260930_add_user_roles.sql` + `schema.sql` + notas do vault) e [[2026-09-30 fe6d327 - mcp-supabase-hml|fe6d327]] (`.mcp.json` com `supabase-hml`).
- Prumo **APROVOU** na reconferência (ver [[2026-09-30 - Plano AUTH-01 login e papeis]]).
- Migration **aplicada em HML** em 2026-09-30 (ver abaixo). **Não aplicada em produção.**
- Resultado do harness local: `run.sh` 103/103, `conc.sh` 3/3, `npm run test` 168/168.

## Próximo passo (Tabela, após o restart)
1. **Sanidade no `supabase-hml`**, só SELECT:
   - `pg_policies`: esperado **14** hoje.
   - Duplicatas em `lower(btrim(name))` em `players` e em `pool_tables`: **tem que ser zero**, senão o índice único novo falha.
   - Contas em `auth.users` (quantas, quais e-mails).
2. **Aplicar a migration em HML** via `apply_migration`, **só com ok do Rodrigo/Pessoal**.
3. Conferir: as **14 policies antigas intactas + 1 nova** (leitura autenticada de `profiles`), e **todas as contas existentes como `admin`** em `profiles`.
4. **Testar as 20 RPCs** via `supabase.rpc(...)` com 3 papéis reais. Precisa de **3 contas de teste em HML** (admin, gestor_partida, membro): pedir ao Rodrigo. Cobrir também `anon` negado e conta **sem profile** negada. Matriz de referência na nota do plano.
5. Confirmar que o **app antigo continua funcionando em HML** sem tocar nas RPCs: `npm run dev:hml` + portal em 390x844.
6. Reportar ao Pessoal e passar ao **Efeito** (QA).

## Resultado em HML (2026-09-30)
- Migration do commit `9bea6d6` aplicada no projeto `sqkfyhjealdvjbzkdbrg` **2 vezes** (idempotente), registrada como `20260930_add_user_roles`.
- **116/116** contra o HML real: 20 RPCs × `anon` + `membro` / `gestor_partida` / `admin`.
- **4/4** conta autenticada **sem profile**: negada.
- Realtime ok: eventos de `matches` (INSERT/UPDATE/DELETE via RPC) chegaram ao `anon`.
- Auditoria: linhas das RPCs têm `actor_id` e `actor_email` vindos do JWT; ações de bola assinadas pelo gestor.
- App atual, com escritas diretas, continua funcionando no portal (as policies antigas seguem intactas).
- Nenhum bug.

**Contas de teste no HML** (senhas em `~/.config/sinuca-hml-test/accounts.json`, fora do repo e do vault):

| Conta | Papel |
| --- | --- |
| `hml-admin@example.com` | `admin` |
| `hml-gestor@example.com` | `gestor_partida` |
| `hml-membro@example.com` | `membro` |

**Anexos novos** em `vault/Registro/anexos/AUTH-01-1a-testes/`:

| Arquivo | O que é |
| --- | --- |
| `hml-rpcs.mjs` | Harness contra o HML real: 20 RPCs × 4 identidades. Modos `setup` / `test` / `semperfil` / `cleanup`. Lê as contas do arquivo de config fora do repo. |
| `rt-probe.mjs` | Sonda de realtime: confirma que escrita via RPC gera evento pro `anon`. |
| `hml-run-2026-09-30.log` | Saída da rodada: 116 PASS, 0 FAIL. |

## Harness local (anexos)
Postgres 18 local com stub do auth do Supabase. Arquivos em `vault/Registro/anexos/AUTH-01-1a-testes/`:

| Arquivo | O que é |
| --- | --- |
| `stub.sql` | Cria roles `anon`/`authenticated`/`service_role`, schema `auth` com `auth.users`, `auth.jwt()`, `auth.uid()`, `auth.role()` lendo `request.jwt.claims`. Imita o que o Supabase dá por padrão. |
| `test.sql` | 103 asserts sequenciais contra a migration aplicada 2x. |
| `run.sh` | Sobe o banco `sinuca`, aplica stub + schema anterior ao 1a + migration 2x, roda `test.sql`. Aceita `MIG=<arquivo>` para testar outra migration. |
| `conc.sh` | 3 corridas com 2 sessões reais (troca cruzada de papel, `criar_jogador` por caixa, renomeação concorrente). `./conc.sh <migration antiga>` reproduz os bugs que o Prumo achou. |

Para rodar (os scripts esperam `schema_head.sql` ao lado deles e o Postgres na porta 54329):
```sh
initdb -D <dir>/pgdata -U postgres --auth=trust
pg_ctl -D <dir>/pgdata -o "-p 54329 -k '' -h 127.0.0.1" start -w
git show 6098bab:schema.sql > <dir>/schema_head.sql   # schema ANTES do 1a: não usar HEAD, que já tem o bloco
./run.sh      # esperado: 103 PASS
./conc.sh     # esperado: 3/3
pg_ctl -D <dir>/pgdata stop
```

> [!tip] Copie os anexos para fora do vault antes de rodar
> `run.sh` e `conc.sh` gravam `schema_head.sql` e usam o diretório onde estão. Rode de uma cópia (o scratchpad da sessão), não de dentro de `vault/`, para não sujar o repositório.

## Pendências conhecidas para o 1b
- **`QA-01`** (achado do Efeito): `addPlayer`/`updatePlayer` em `src/App.jsx` precisam traduzir o `23505` do índice `players_name_lower_idx` como `TablesAdmin.jsx` já faz.
- **Testar a virada de madrugada** no QA do 1b: o `game_day` do reenfileiramento no servidor só passa a valer quando o client chamar as RPCs.
- O client **ainda escreve direto nas tabelas**; migrar `src/services/supabaseRepository.js` para `supabase.rpc(...)` é o 1b inteiro.
- As RPCs de bola exigem `type`/`reason` vindos do client: o modo de jogo vive no `localStorage` ([[AUD-08 Configurações vivem no localStorage|AUD-08]]), então o servidor não reclassifica pot/foul.
- `remover_bola` usa índice **base 0**.
- `criar_mesa` usa `sort_order` default 0, como hoje.

Relacionado: [[2026-09-30 - Plano AUTH-01 login e papeis]] · [[AUTH-01 Login por usuário e papéis]] · [[2026-09-30 9bea6d6 - papeis-e-rpcs-1a]] · [[Banco de Homologação]] · [[Ambientes]] · [[Diario de Trabalho]]
