import type { TransactionKind, TransactionStatus } from "./open-finance.js";

export type SummaryTransaction = {
  amountMinorUnits: number;
  currency: string;
  accountingDate: string;
  status: TransactionStatus;
  defaultKind: TransactionKind;
  kindOverride: TransactionKind | null;
  defaultCategoryId: string;
  categoryOverrideId: string | null;
};

export class SummaryAmountOutOfRangeError extends RangeError {
  constructor() {
    super("Monthly summary exceeds the safe integer range.");
  }
}

function serializeAmount(amount: bigint): number {
  if (
    amount > BigInt(Number.MAX_SAFE_INTEGER) ||
    amount < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new SummaryAmountOutOfRangeError();
  }
  return Number(amount);
}

export function summarizeMonth(
  month: string,
  transactions: readonly SummaryTransaction[],
  categories: readonly { id: string; name: string }[],
) {
  let income = 0n;
  let expenses = 0n;
  const spending = new Map<string, bigint>();
  for (const transaction of transactions) {
    const kind = transaction.kindOverride ?? transaction.defaultKind;
    if (
      transaction.status !== "POSTED" ||
      !transaction.accountingDate.startsWith(`${month}-`) ||
      kind === "INTERNAL_TRANSFER"
    )
      continue;
    if (
      !Number.isSafeInteger(transaction.amountMinorUnits) ||
      transaction.amountMinorUnits < 0
    )
      throw new SummaryAmountOutOfRangeError();
    if (transaction.currency !== "BRL")
      throw new RangeError("Monthly summary requires BRL transactions.");
    const amount = BigInt(transaction.amountMinorUnits);
    if (kind === "INCOME") {
      income += amount;
      continue;
    }
    const categoryId =
      transaction.categoryOverrideId ?? transaction.defaultCategoryId;
    const net = kind === "REFUND" ? -amount : amount;
    spending.set(categoryId, (spending.get(categoryId) ?? 0n) + net);
    expenses += net;
  }
  return {
    month,
    currency: "BRL" as const,
    totalIncome: serializeAmount(income),
    totalExpenses: serializeAmount(expenses),
    netCashflow: serializeAmount(income - expenses),
    categories: [...spending]
      .map(([categoryId, amount]) => {
        const category = categories.find(({ id }) => id === categoryId);
        if (!category) throw new Error("Summary category does not exist.");
        return {
          categoryId,
          categoryName: category.name,
          netSpending: serializeAmount(amount),
        };
      })
      .sort(
        (a, b) =>
          a.categoryName.localeCompare(b.categoryName) ||
          a.categoryId.localeCompare(b.categoryId),
      ),
  };
}

export interface SummaryRepository {
  summarize(month: string): Promise<ReturnType<typeof summarizeMonth>>;
}
