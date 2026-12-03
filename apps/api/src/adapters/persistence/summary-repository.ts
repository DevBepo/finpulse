import { and, eq, gte, lt, sql } from "drizzle-orm";
import {
  type SummaryRepository,
  summarizeMonth,
} from "../../domain/summary.js";
import type { AppDatabase } from "./category-repository.js";
import { categoriesTable, transactionsTable } from "./schema.js";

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
        .innerJoin(
          categoriesTable,
          eq(
            categoriesTable.id,
            sql`coalesce(${transactionsTable.categoryOverrideId}, ${transactionsTable.defaultCategoryId})`,
          ),
        )
        .where(
          and(
            eq(transactionsTable.status, "POSTED"),
            gte(transactionsTable.accountingDate, `${month}-01`),
            lt(
              transactionsTable.accountingDate,
              sql`${`${month}-01`}::date + interval '1 month'`,
            ),
          ),
        );
      return summarizeMonth(
        month,
        rows.map((row) => row.transaction),
        rows.map((row) => row.category),
      );
    },
  };
}
