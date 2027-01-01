# Migração de produção — temporadas 2027 (PENDENTE)

**Status: NÃO APLICADA.** Aguarda aprovação explícita do Rodrigo.

Esta mudança é aditiva: cria `public.seasons` e **não altera** `public.matches`.
O ranking de 2027 zera pelo recorte de `played_at`; o histórico de 2026 continua nas mesmas linhas.

Arquivos:

| Arquivo | Uso |
| --- | --- |
| [`20270101_add_seasons.sql`](20270101_add_seasons.sql) | SQL a aplicar (HML primeiro; produção só depois do OK) |
| [`20270101_add_seasons.PRODUCAO.sql`](20270101_add_seasons.PRODUCAO.sql) | Mesmo SQL, marcado como produção, **não aplicado** |
| [`20270101_seasons_readonly.sql`](20270101_seasons_readonly.sql) | Para quem já aplicou a versão com policy de escrita |
| [`20270101_drop_seasons_rollback.sql`](20270101_drop_seasons_rollback.sql) | Rollback do banco (`DROP TABLE`) |

Leitura de `seasons` é pública. Não há policy de escrita para anon nem
authenticated. O revoke tira também TRUNCATE, REFERENCES e TRIGGER: o
Supabase concede isso por padrão em tabela nova, e TRUNCATE não passa por RLS.
O app só lê a tabela. Temporada nova entra só por migração SQL.
Não depende de `public.has_role` nem de `profiles`: AUTH-01 não vai para
produção agora.

## 1. Backup completo (`pg_dump`) — obrigatório antes de qualquer SQL em produção

Use a connection string **direta** (porta 5432), nunca a de pooling. Não cole a senha em chat.

```bash
export PROD_DB="postgresql://postgres:SENHA_PROD@HOST_PROD.supabase.co:5432/postgres"
mkdir -p "$HOME/backups/sinuca-prod-$(date +%Y%m%d-%H%M)"
pg_dump "$PROD_DB" \
  --format=custom \
  --no-owner \
  -f "$HOME/backups/sinuca-prod-$(date +%Y%m%d-%H%M)/sinuca_prod_completo.dump"
```

Confira o arquivo:

```bash
ls -lh "$HOME/backups/sinuca-prod-"*/sinuca_prod_completo.dump
pg_restore --list "$HOME/backups/sinuca-prod-"*/sinuca_prod_completo.dump | head
```

Opcional, dump lógico só das tabelas da aplicação (além do dump completo):

```bash
pg_dump "$PROD_DB" \
  --data-only \
  --table=public.players \
  --table=public.matches \
  --table=public.audit_logs \
  --table=public.match_clips \
  --table=public.pool_tables \
  --table=public.attendance \
  --column-inserts \
  --no-owner \
  -f "$HOME/backups/sinuca-prod-$(date +%Y%m%d-%H%M)/sinuca_prod_dados.sql"
```

Guarde o dump fora do repositório. Não apague dados.

## 2. Aplicar (somente após o OK do Rodrigo)

No projeto **Supabase de produção** → SQL Editor → New query:

1. Cole **todo** o conteúdo de `docs/migrations/20270101_add_seasons.sql`.
2. Run.
3. Não rode contra produção a partir desta sessão de agente.

Alternativa no terminal (URI direta de produção):

```bash
psql "$PROD_DB" -v ON_ERROR_STOP=1 -f docs/migrations/20270101_add_seasons.sql
```

## 3. Verificação

```sql
select slug, label, starts_at, ends_at, is_current
from public.seasons
order by starts_at;

-- Esperado:
-- 2026 | Temporada 2026 | 2026-01-01 15:00:00+00 | 2027-01-01 15:00:00+00 | false
-- 2027 | Temporada 2027 | 2027-01-01 15:00:00+00 | null                    | true

select count(*) as partidas from public.matches;
-- Deve permanecer o mesmo número de antes da migration (matches intacta).

select count(*) as partidas_2026
from public.matches
where played_at >= '2026-01-01T15:00:00Z'
  and played_at <  '2027-01-01T15:00:00Z';

select count(*) as partidas_2027
from public.matches
where played_at >= '2027-01-01T15:00:00Z';
```

No app (depois do deploy do front, também só com OK):

- Seletor abre em **2027 (Atual)** com ranking zerado se ainda não houver partida após 01/01/2027 12:00 BRT.
- Trocar para **2026** mostra o mesmo ranking de antes da virada.
- **Geral** soma as temporadas.
- Partida às 01h30 BRT de 01/01/2027 ainda conta em 2026.

Leitura pública da tabela:

```bash
curl -s "$VITE_SUPABASE_URL/rest/v1/seasons?select=slug,label,is_current" \
  -H "apikey: $VITE_SUPABASE_ANON" \
  -H "Authorization: Bearer $VITE_SUPABASE_ANON"
```

## 4. Rollback

1. Reverter o front: deploy anterior no Netlify **ou** `git revert` do PR (o app antigo ignora `seasons` e soma todas as partidas).
2. No banco:

```bash
psql "$PROD_DB" -v ON_ERROR_STOP=1 -f docs/migrations/20270101_drop_seasons_rollback.sql
```

`matches` não é tocada. Não é necessário restaurar o dump para desfazer esta migration.
O dump existe para o caso extremo de outro incidente no mesmo dia.

## 5. Homologação (único ambiente em que agentes podem aplicar)

Ver [`docs/HOMOLOGACAO.md`](../HOMOLOGACAO.md). Com `.env.hml.local` e a URI direta de **HML**:

```bash
export HML_DB="postgresql://postgres:SENHA_HML@HOST_HML.supabase.co:5432/postgres"
psql "$HML_DB" -v ON_ERROR_STOP=1 -f docs/migrations/20270101_add_seasons.sql
```

A migration inicial de `seasons` já foi aplicada em HML. Para deixar a tabela somente leitura, o Rodrigo aplica [`20270101_seasons_readonly.sql`](20270101_seasons_readonly.sql). Agentes não aplicam SQL.
