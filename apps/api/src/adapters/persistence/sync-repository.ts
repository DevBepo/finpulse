import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Account, SyncRepository, SyncRun } from "../../domain/sync.js";
import type { AppDatabase } from "./category-repository.js";

type RunRow = {
  id: string;
  started_at: Date;
  finished_at: Date | null;
  status: SyncRun["status"];
  fetched: number;
  inserted: number;
  updated: number;
  cancelled: number;
  error: string | null;
};
function run(row: RunRow): SyncRun {
  return {
    id: row.id,
    startedAt: new Date(row.started_at),
    finishedAt: row.finished_at ? new Date(row.finished_at) : null,
    status: row.status,
    fetched: row.fetched,
    inserted: row.inserted,
    updated: row.updated,
    cancelled: row.cancelled,
    error: row.error,
  };
}
export function createSyncRepository(
  getDatabase: () => Promise<AppDatabase>,
): SyncRepository {
  return {
    async start(startedAt) {
      const db = await getDatabase();
      const rows = await db.execute<RunRow>(
        sql`INSERT INTO sync_runs(id, started_at, status) VALUES (${randomUUID()}, ${startedAt.toISOString()}, 'RUNNING') RETURNING *`,
      );
      if (!rows[0]) throw new Error("Sync Run was not persisted");
      return run(rows[0]);
    },
    async lastSucceededAt() {
      const db = await getDatabase();
      const rows = await db.execute<{ finished_at: Date }>(
        sql`SELECT finished_at FROM sync_runs WHERE status = 'SUCCEEDED' ORDER BY finished_at DESC LIMIT 1`,
      );
      return rows[0] ? new Date(rows[0].finished_at) : null;
    },
    async reconcile(account, transactions, syncedAt) {
      const db = await getDatabase();
      return db.transaction(async (tx) => {
        const accounts = await tx.execute<{
          id: string;
        }>(sql`INSERT INTO accounts (id, provider, external_id, name, type, balance_minor_units, currency, credit_limit_minor_units, credit_limit_currency, last_synced_at)
          VALUES (${randomUUID()}, ${account.provider}, ${account.externalId}, ${account.name}, ${account.type}, ${account.balanceMinorUnits}, ${account.currency}, ${account.creditLimit?.minorUnits ?? null}, ${account.creditLimit?.currency ?? null}, ${syncedAt.toISOString()})
          ON CONFLICT(provider, external_id) DO UPDATE SET name = EXCLUDED.name, type = EXCLUDED.type, balance_minor_units = EXCLUDED.balance_minor_units, currency = EXCLUDED.currency, credit_limit_minor_units = EXCLUDED.credit_limit_minor_units, credit_limit_currency = EXCLUDED.credit_limit_currency, last_synced_at = EXCLUDED.last_synced_at RETURNING id`);
        const accountId = accounts[0]?.id;
        if (!accountId) throw new Error("Account was not persisted");
        const counts = {
          fetched: transactions.length,
          inserted: 0,
          updated: 0,
          cancelled: 0,
        };
        for (const transaction of transactions) {
          // Share locks serialize category removal against ingestion, so no dangling references are possible.
          const categories = await tx.execute<{ id: string; slug: string }>(
            sql`SELECT id, slug FROM categories WHERE slug IN (${transaction.defaultCategorySlug}, 'uncategorized') FOR SHARE`,
          );
          const categoryId = (
            categories.find(
              (c) => c.slug === transaction.defaultCategorySlug,
            ) ?? categories.find((c) => c.slug === "uncategorized")
          )?.id;
          if (!categoryId) throw new Error("Uncategorized Category is missing");
          const result = await tx.execute<{
            inserted: boolean;
          }>(sql`INSERT INTO transactions(id, provider, external_id, account_id, description, amount_minor_units, currency, occurred_at, accounting_date, provider_category, default_category_id, default_kind, status, installment_number, total_installments, external_bill_id)
            VALUES (${randomUUID()}, ${transaction.provider}, ${transaction.externalId}, ${accountId}, ${transaction.description}, ${transaction.amount.minorUnits}, ${transaction.amount.currency}, ${transaction.occurredAt.toISOString()}, ${transaction.accountingDate}, ${transaction.providerCategory}, ${categoryId}, ${transaction.kind}, ${transaction.status}, ${transaction.installmentNumber}, ${transaction.totalInstallments}, ${transaction.externalBillId})
            ON CONFLICT(provider, external_id) DO UPDATE SET account_id = EXCLUDED.account_id, description = EXCLUDED.description, amount_minor_units = EXCLUDED.amount_minor_units, currency = EXCLUDED.currency, occurred_at = EXCLUDED.occurred_at, accounting_date = EXCLUDED.accounting_date, provider_category = EXCLUDED.provider_category, default_category_id = EXCLUDED.default_category_id, default_kind = EXCLUDED.default_kind, status = EXCLUDED.status, installment_number = EXCLUDED.installment_number, total_installments = EXCLUDED.total_installments, external_bill_id = EXCLUDED.external_bill_id
            RETURNING (xmax = 0) AS inserted`);
          if (!result[0]) throw new Error("Transaction was not persisted");
          if (result[0].inserted) counts.inserted++;
          else counts.updated++;
        }
        return counts;
      });
    },
    async finish(id, status, counts, finishedAt, error) {
      const db = await getDatabase();
      const rows = await db.execute<RunRow>(
        sql`UPDATE sync_runs SET status = ${status}, finished_at = ${finishedAt.toISOString()}, fetched = ${counts.fetched}, inserted = ${counts.inserted}, updated = ${counts.updated}, cancelled = ${counts.cancelled}, error = ${error} WHERE id = ${id} RETURNING *`,
      );
      if (!rows[0]) throw new Error("Sync Run was not persisted");
      return run(rows[0]);
    },
    async listRuns() {
      const db = await getDatabase();
      return (
        await db.execute<RunRow>(
          sql`SELECT * FROM sync_runs ORDER BY started_at DESC, id DESC LIMIT 20`,
        )
      ).map(run);
    },
    async listAccounts(): Promise<Account[]> {
      const db = await getDatabase();
      const rows = await db.execute<{
        id: string;
        provider: string;
        external_id: string;
        name: string;
        type: Account["type"];
        balance_minor_units: string;
        currency: string;
        credit_limit_minor_units: string | null;
        credit_limit_currency: string | null;
        last_synced_at: Date;
      }>(sql`SELECT * FROM accounts ORDER BY type, name, id`);
      return rows.map((row) => ({
        id: row.id,
        provider: row.provider,
        externalId: row.external_id,
        name: row.name,
        type: row.type,
        balanceMinorUnits: Number(row.balance_minor_units),
        currency: row.currency,
        creditLimit:
          row.credit_limit_minor_units === null
            ? null
            : {
                minorUnits: Number(row.credit_limit_minor_units),
                currency: row.credit_limit_currency ?? row.currency,
              },
        lastSyncedAt: new Date(row.last_synced_at),
      }));
    },
  };
}
