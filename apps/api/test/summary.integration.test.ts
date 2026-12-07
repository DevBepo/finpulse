import { summaryResponseSchema } from "@finpulse/contracts";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeEach, expect, it } from "vitest";
import { migrateDatabase } from "../src/adapters/persistence/migrate.js";
import { createApp } from "../src/app.js";
import { Money } from "../src/domain/money.js";
import type {
  OpenFinanceProvider,
  ProviderTransaction,
} from "../src/domain/open-finance.js";

const databaseUrl = process.env.TEST_DATABASE_URL ?? "";
if (!new URL(databaseUrl).pathname.endsWith("_test"))
  throw new Error("Dedicated test database required");
const client = postgres(databaseUrl, { onnotice: () => {} });
const db = drizzle(client);
beforeEach(async () => {
  await migrateDatabase(db);
  await db.execute(sql`TRUNCATE categories, accounts, sync_runs CASCADE`);
  await migrateDatabase(db);
});
afterAll(async () => {
  await client.end();
});

const fixture = (
  externalId: string,
  changes: Partial<ProviderTransaction> = {},
): ProviderTransaction => ({
  provider: "fixture",
  externalId,
  accountExternalId: "checking",
  description: externalId,
  amount: new Money(1000),
  kind: "EXPENSE",
  status: "POSTED",
  occurredAt: new Date("2026-11-01T01:30:00Z"),
  providerCategory: "Food",
  defaultCategorySlug: "food",
  installmentNumber: null,
  totalInstallments: null,
  externalBillId: null,
  ...changes,
});
const provider: OpenFinanceProvider = {
  providerName: "fixture",
  async fetchAccounts() {
    return [
      {
        provider: "fixture",
        externalId: "checking",
        name: "Checking",
        type: "CHECKING",
        balanceMinorUnits: 0,
        currency: "BRL",
        creditLimit: null,
      },
    ];
  },
  async fetchTransactions() {
    return [
      fixture("purchase"),
      fixture("salary", { kind: "INCOME", amount: new Money(10000) }),
      fixture("refund", { kind: "REFUND", amount: new Money(200) }),
      fixture("transfer", { kind: "INTERNAL_TRANSFER" }),
      fixture("pending", { status: "PENDING" }),
      fixture("november", { occurredAt: new Date("2026-11-01T12:00:00Z") }),
    ];
  },
};

it("summarizes synced posted transactions by local accounting month and returns an honest empty month", async () => {
  const app = createApp({ databaseUrl, provider });
  try {
    expect(
      (await app.inject({ method: "POST", url: "/api/sync-runs" })).statusCode,
    ).toBe(201);
    const response = await app.inject("/api/summary?month=2026-10");
    expect(response.statusCode).toBe(200);
    expect(summaryResponseSchema.parse(response.json())).toMatchObject({
      month: "2026-10",
      currency: "BRL",
      totalIncome: 10000,
      totalExpenses: 800,
      netCashflow: 9200,
      categories: [{ categoryName: "Food", netSpending: 800 }],
    });
    expect(
      (await app.inject("/api/summary?month=2026-11")).json(),
    ).toMatchObject({ totalExpenses: 1000, netCashflow: -1000 });
    expect((await app.inject("/api/summary?month=2025-01")).json()).toEqual({
      month: "2025-01",
      currency: "BRL",
      totalIncome: 0,
      totalExpenses: 0,
      netCashflow: 0,
      categories: [],
    });
  } finally {
    await app.close();
  }
});

it("uses permanent category and kind overrides and excludes cancelled transactions", async () => {
  const app = createApp({ databaseUrl, provider });
  try {
    await app.inject({ method: "POST", url: "/api/sync-runs" });
    // Arrange persisted overrides at the storage boundary; assert only through HTTP.
    await db.execute(
      sql`UPDATE transactions SET category_override_id = (SELECT id FROM categories WHERE slug = 'health'), kind_override = 'REFUND' WHERE external_id = 'purchase'`,
    );
    await db.execute(
      sql`UPDATE transactions SET kind_override = 'INTERNAL_TRANSFER' WHERE external_id = 'salary'`,
    );
    await db.execute(
      sql`UPDATE transactions SET status = 'CANCELLED' WHERE external_id = 'refund'`,
    );
    const response = await app.inject("/api/summary?month=2026-10");
    expect(response.statusCode).toBe(200);
    expect(summaryResponseSchema.parse(response.json())).toMatchObject({
      totalIncome: 0,
      totalExpenses: -1000,
      netCashflow: 1000,
      categories: [{ categoryName: "Health", netSpending: -1000 }],
    });
  } finally {
    await app.close();
  }
});

it.each([
  "",
  "?month=2026-00",
  "?month=2026-13",
  "?month=26-01",
  "?month=0000-01",
  "?month=2026-1",
  "?month=2026-10-01",
  "?month=2026-10&month=2026-11",
])("rejects malformed month query %s", async (query) => {
  const app = createApp({ databaseUrl, provider });
  try {
    const response = await app.inject(`/api/summary${query}`);
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: "INVALID_MONTH" });
  } finally {
    await app.close();
  }
});

it("serializes safe integer boundary totals exactly and returns an explicit error on overflow", async () => {
  const app = createApp({
    databaseUrl,
    provider: {
      ...provider,
      async fetchTransactions() {
        return [
          fixture("maximum", { amount: new Money(Number.MAX_SAFE_INTEGER) }),
        ];
      },
    },
  });
  try {
    await app.inject({ method: "POST", url: "/api/sync-runs" });
    expect(
      (await app.inject("/api/summary?month=2026-10")).json(),
    ).toMatchObject({
      totalExpenses: 9007199254740991,
      netCashflow: -9007199254740991,
    });
    // Add another posted expense through a fresh provider sync, preserving the maximum.
  } finally {
    await app.close();
  }
  const overflowApp = createApp({
    databaseUrl,
    provider: {
      ...provider,
      async fetchTransactions() {
        return [
          fixture("maximum", { amount: new Money(Number.MAX_SAFE_INTEGER) }),
          fixture("extra", { amount: new Money(1) }),
        ];
      },
    },
  });
  try {
    await overflowApp.inject({ method: "POST", url: "/api/sync-runs" });
    const response = await overflowApp.inject("/api/summary?month=2026-10");
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      code: "SUMMARY_AMOUNT_OUT_OF_RANGE",
    });
  } finally {
    await overflowApp.close();
  }
});
