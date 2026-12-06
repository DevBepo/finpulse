import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { LedgerRepository } from "../../domain/ledger.js";
import type { TransactionKind } from "../../domain/open-finance.js";
import type { AppDatabase } from "./category-repository.js";
import {
  accountsTable as a,
  categoriesTable as c,
  transactionsTable as t,
} from "./schema.js";

export function createLedgerRepository(
  getDatabase: () => Promise<AppDatabase>,
): LedgerRepository {
  return {
    async updateOverrides(id, overrides) {
      const db = await getDatabase();
      return db.transaction(async (tx) => {
        if (overrides.categoryId !== undefined) {
          // Match Category deletion's lock order before touching the Transaction.
          const [category] = await tx
            .select({ id: c.id })
            .from(c)
            .where(eq(c.id, overrides.categoryId))
            .for("key share");
          if (!category) return "invalid_category";
        }
        const [updated] = await tx
          .update(t)
          .set({
            categoryOverrideId: overrides.categoryId,
            kindOverride: overrides.kind,
          })
          .where(eq(t.id, id))
          .returning({ id: t.id });
        return updated ? "updated" : "transaction_not_found";
      });
    },
    async list(filters) {
      const db = await getDatabase();
      const categoryId = sql<string>`coalesce(${t.categoryOverrideId}, ${t.defaultCategoryId})`;
      const kind = sql<TransactionKind>`coalesce(${t.kindOverride}, ${t.defaultKind})`;
      const rows = await db
        .select({
          id: t.id,
          provider: t.provider,
          externalId: t.externalId,
          accountId: t.accountId,
          accountName: a.name,
          accountType: a.type,
          description: t.description,
          amountMinorUnits: t.amountMinorUnits,
          currency: t.currency,
          occurredAt: t.occurredAt,
          accountingDate: t.accountingDate,
          categoryId,
          categoryName: c.name,
          kind,
          defaultCategoryId: t.defaultCategoryId,
          categoryOverrideId: t.categoryOverrideId,
          defaultKind: t.defaultKind,
          kindOverride: t.kindOverride,
          providerCategory: t.providerCategory,
          status: t.status,
          installmentNumber: t.installmentNumber,
          totalInstallments: t.totalInstallments,
          externalBillId: t.externalBillId,
        })
        .from(t)
        .innerJoin(a, eq(t.accountId, a.id))
        .innerJoin(c, eq(categoryId, c.id))
        .where(
          and(
            inArray(t.status, ["POSTED", "PENDING"]),
            filters.month
              ? sql`${t.accountingDate} >= ${`${filters.month}-01`}::date AND ${t.accountingDate} < ${`${filters.month}-01`}::date + interval '1 month'`
              : undefined,
            filters.accountId ? eq(t.accountId, filters.accountId) : undefined,
            filters.categoryId ? eq(categoryId, filters.categoryId) : undefined,
            filters.search
              ? sql`strpos(lower(${t.description}), lower(${filters.search})) > 0`
              : undefined,
          ),
        )
        .orderBy(desc(t.accountingDate), asc(t.id));
      return rows.map((row) => ({
        ...row,
        status: row.status as "POSTED" | "PENDING",
      }));
    },
  };
}
