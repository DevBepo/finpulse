import { and, eq } from "drizzle-orm";
import {
  type SummaryRepository,
  summarizeMonth,
} from "../../domain/summary.js";
import type { AppDatabase } from "./category-repository.js";
import { categoriesTable, transactionsTable } from "./schema.js";
import { effectiveCategoryId, inAccountingMonth } from "./transaction-query.js";

export function createSummaryRepository(
  getDatabase: () => Promise<AppDatabase>,
): SummaryRepository {
  return {
    async summarize(month) {
      const db = await getDatabase();
      // One statement gives transactions and current category names a consistent snapshot.
      const rows = await db
        .select({ transaction: transactionsTable, category: categoriesTable })
        .from(transactionsTable)
        .innerJoin(categoriesTable, eq(categoriesTable.id, effectiveCategoryId))
        .where(
          and(eq(transactionsTable.status, "POSTED"), inAccountingMonth(month)),
        );
      return summarizeMonth(
        month,
        rows.map((row) => row.transaction),
        rows.map((row) => row.category),
      );
    },
  };
}
