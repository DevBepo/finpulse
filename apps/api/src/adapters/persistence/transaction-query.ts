import { and, gte, lt, sql } from "drizzle-orm";
import { transactionsTable } from "./schema.js";

export const effectiveCategoryId = sql<string>`coalesce(${transactionsTable.categoryOverrideId}, ${transactionsTable.defaultCategoryId})`;

export function inAccountingMonth(month: string) {
  const start = `${month}-01`;
  return and(
    gte(transactionsTable.accountingDate, start),
    lt(
      transactionsTable.accountingDate,
      sql`${start}::date + interval '1 month'`,
    ),
  );
}
