import { expect, it } from "vitest";
import {
  type SummaryTransaction,
  summarizeMonth,
} from "../src/domain/summary.js";

const transaction = (
  changes: Partial<SummaryTransaction> = {},
): SummaryTransaction => ({
  amountMinorUnits: 1000,
  currency: "BRL",
  accountingDate: "2026-10-31",
  status: "POSTED",
  defaultKind: "EXPENSE",
  kindOverride: null,
  defaultCategoryId: "food",
  categoryOverrideId: null,
  ...changes,
});

it("keeps exact intermediate sums even beyond the serialization limit and rejects unsafe final totals", () => {
  const maximum = Number.MAX_SAFE_INTEGER;
  expect(
    summarizeMonth(
      "2026-10",
      [
        transaction({ amountMinorUnits: maximum }),
        transaction({ amountMinorUnits: 2 }),
        transaction({ amountMinorUnits: 2, defaultKind: "REFUND" }),
      ],
      categories,
    ).totalExpenses,
  ).toBe(maximum);
  expect(() =>
    summarizeMonth(
      "2026-10",
      [transaction({ amountMinorUnits: maximum }), transaction()],
      categories,
    ),
  ).toThrow("safe integer range");
  expect(summarizeMonth("2026-09", [transaction()], categories)).toEqual({
    month: "2026-09",
    currency: "BRL",
    totalIncome: 0,
    totalExpenses: 0,
    netCashflow: 0,
    categories: [],
  });
});
const categories = [
  { id: "food", name: "Food" },
  { id: "health", name: "Health" },
];

it("nets posted expenses and refunds by effective category and kind in the accounting month", () => {
  expect(
    summarizeMonth(
      "2026-10",
      [
        transaction({ defaultKind: "INCOME", amountMinorUnits: 10000 }),
        transaction(),
        transaction({ defaultKind: "REFUND", amountMinorUnits: 200 }),
        transaction({ defaultKind: "INTERNAL_TRANSFER" }),
        transaction({ status: "PENDING" }),
        transaction({ status: "CANCELLED" }),
        transaction({ accountingDate: "2026-11-01" }),
        transaction({
          categoryOverrideId: "health",
          kindOverride: "REFUND",
          amountMinorUnits: 300,
        }),
        transaction({
          defaultKind: "INCOME",
          kindOverride: "INTERNAL_TRANSFER",
        }),
      ],
      categories,
    ),
  ).toEqual({
    month: "2026-10",
    currency: "BRL",
    totalIncome: 10000,
    totalExpenses: 500,
    netCashflow: 9500,
    categories: [
      { categoryId: "food", categoryName: "Food", netSpending: 800 },
      { categoryId: "health", categoryName: "Health", netSpending: -300 },
    ],
  });
});
