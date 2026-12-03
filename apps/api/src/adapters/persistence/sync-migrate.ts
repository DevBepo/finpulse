import { sql } from "drizzle-orm";
import type { SqlExecutor } from "./migrate.js";
export async function migrateSync(db: SqlExecutor) {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS accounts (
    id text PRIMARY KEY, provider text NOT NULL, external_id text NOT NULL,
    name text NOT NULL, type text NOT NULL CHECK (type IN ('CHECKING', 'CREDIT_CARD')),
    balance_minor_units bigint NOT NULL CHECK (balance_minor_units BETWEEN -9007199254740991 AND 9007199254740991),
    currency text NOT NULL, credit_limit_minor_units bigint CHECK (credit_limit_minor_units BETWEEN 0 AND 9007199254740991),
    credit_limit_currency text, last_synced_at timestamptz NOT NULL,
    UNIQUE(provider, external_id)
  )`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS transactions (
    id text PRIMARY KEY, provider text NOT NULL, external_id text NOT NULL,
    account_id text NOT NULL REFERENCES accounts(id), description text NOT NULL,
    amount_minor_units bigint NOT NULL CHECK (amount_minor_units BETWEEN 0 AND 9007199254740991), currency text NOT NULL,
    occurred_at timestamptz NOT NULL, accounting_date date NOT NULL,
    provider_category text, default_category_id text NOT NULL REFERENCES categories(id),
    category_override_id text REFERENCES categories(id),
    default_kind text NOT NULL CHECK (default_kind IN ('INCOME', 'EXPENSE', 'REFUND', 'INTERNAL_TRANSFER')),
    kind_override text CHECK (kind_override IN ('INCOME', 'EXPENSE', 'REFUND', 'INTERNAL_TRANSFER')),
    status text NOT NULL CHECK (status IN ('PENDING', 'POSTED', 'CANCELLED')),
    installment_number integer, total_installments integer, external_bill_id text,
    UNIQUE(provider, external_id)
  )`);
  await db.execute(
    sql`CREATE INDEX IF NOT EXISTS transactions_accounting_date_idx ON transactions(accounting_date, account_id)`,
  );
  await db.execute(sql`CREATE TABLE IF NOT EXISTS sync_runs (
    id text PRIMARY KEY, started_at timestamptz NOT NULL, finished_at timestamptz,
    status text NOT NULL CHECK (status IN ('RUNNING', 'SUCCEEDED', 'FAILED')),
    fetched integer NOT NULL DEFAULT 0, inserted integer NOT NULL DEFAULT 0,
    updated integer NOT NULL DEFAULT 0, cancelled integer NOT NULL DEFAULT 0, error text
  )`);
  // Repair historical duplicates before installing the database-enforced mutex.
  await db.execute(
    sql`UPDATE sync_runs SET status = 'FAILED', finished_at = clock_timestamp(), error = 'Sync interrupted during migration. Try syncing again.' WHERE status = 'RUNNING' AND id NOT IN (SELECT id FROM sync_runs WHERE status = 'RUNNING' ORDER BY started_at DESC, id DESC LIMIT 1)`,
  );
  await db.execute(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS sync_runs_single_running_idx ON sync_runs(status) WHERE status = 'RUNNING'`,
  );
}
