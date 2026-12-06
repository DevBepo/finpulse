import {
  apiErrorResponseSchema,
  transactionsListResponseSchema,
} from "@finpulse/contracts";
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

function transaction(
  externalId: string,
  accountExternalId: string,
  occurredAt: string,
  extra: Partial<ProviderTransaction> = {},
): ProviderTransaction {
  return {
    provider: "fixture",
    externalId,
    accountExternalId,
    occurredAt: new Date(occurredAt),
    description: externalId,
    amount: new Money(12345),
    kind: "EXPENSE",
    status: "POSTED",
    providerCategory: "Food",
    defaultCategorySlug: "food",
    installmentNumber: null,
    totalInstallments: null,
    externalBillId: null,
    ...extra,
  };
}
let vanished = false;
const provider: OpenFinanceProvider = {
  providerName: "fixture",
  async fetchAccounts() {
    return ["checking", "card"].map((id) => ({
      provider: "fixture",
      externalId: id,
      name: `Inter ${id}`,
      type: id === "card" ? ("CREDIT_CARD" as const) : ("CHECKING" as const),
      balanceMinorUnits: 0,
      currency: "BRL",
      creditLimit: null,
    }));
  },
  async fetchTransactions({ accountExternalId }) {
    return [
      transaction("salary", "checking", "2026-11-02T12:00:00Z", {
        kind: "INCOME",
        defaultCategorySlug: "salary",
      }),
      transaction("Coffee 100%_\\", "card", "2026-11-01T01:30:00Z", {
        status: "PENDING",
        installmentNumber: 2,
        totalInstallments: 3,
        externalBillId: "bill",
        amount: new Money(Number.MAX_SAFE_INTEGER),
      }),
      transaction("coffee plain", "checking", "2026-10-31T12:00:00Z"),
      transaction("refund", "card", "2026-10-30T12:00:00Z", { kind: "REFUND" }),
      transaction("transfer", "checking", "2026-10-29T12:00:00Z", {
        kind: "INTERNAL_TRANSFER",
      }),
      ...(!vanished
        ? [
            transaction("vanished", "card", new Date().toISOString(), {
              status: "PENDING",
            }),
          ]
        : []),
    ].filter((row) => row.accountExternalId === accountExternalId);
  },
};

it("lists both Accounts by Accounting Date with deterministic ties, exact amounts and active lifecycle badges", async () => {
  vanished = false;
  const app = createApp({ databaseUrl, provider });
  try {
    await app.inject({ method: "POST", url: "/api/sync-runs" });
    vanished = true;
    await app.inject({ method: "POST", url: "/api/sync-runs" });
    // Lifecycle reconciliation belongs to #6; seed its persisted CANCELLED outcome.
    await db.execute(
      sql`UPDATE transactions SET status = 'CANCELLED' WHERE external_id = 'vanished'`,
    );
    const result = await app.inject("/api/transactions");
    expect(result.statusCode, result.body).toBe(200);
    const rows = result.json().transactions;
    expect(
      rows.map((row: { accountingDate: string }) => row.accountingDate),
    ).toEqual([
      "2026-11-02",
      "2026-10-31",
      "2026-10-31",
      "2026-10-30",
      "2026-10-29",
    ]);
    expect(
      rows
        .slice(1, 3)
        .map((row: { description: string }) => row.description)
        .sort(),
    ).toEqual(["Coffee 100%_\\", "coffee plain"]);
    expect(rows[1].id < rows[2].id).toBe(true);
    expect(rows).toHaveLength(5);
    expect(
      rows.find(
        (row: { externalId: string }) => row.externalId === "Coffee 100%_\\",
      ),
    ).toMatchObject({
      accountingDate: "2026-10-31",
      accountName: "Inter card",
      accountType: "CREDIT_CARD",
      categoryName: "Food",
      kind: "EXPENSE",
      status: "PENDING",
      amountMinorUnits: 9007199254740991,
      installmentNumber: 2,
      totalInstallments: 3,
      externalBillId: "bill",
      categoryOverrideId: null,
      kindOverride: null,
    });
    expect((await app.inject("/api/transactions")).json()).toEqual(
      result.json(),
    );
  } finally {
    await app.close();
  }
});

it("combines every filter against effective Category with literal case-insensitive description search", async () => {
  vanished = true;
  const app = createApp({ databaseUrl, provider });
  try {
    await app.inject({ method: "POST", url: "/api/sync-runs" });
    const categories = (await app.inject("/api/categories")).json()
      .categories as { id: string; slug: string }[];
    const food = categories.find((c) => c.slug === "food");
    const shopping = categories.find((c) => c.slug === "shopping");
    if (!food || !shopping) throw new Error("Missing seeded Categories");
    // #9 owns the override API. Seed the existing user-owned state it will write.
    await db.execute(
      sql`UPDATE transactions SET category_override_id = ${shopping.id}, kind_override = 'REFUND' WHERE external_id = 'Coffee 100%_\\'`,
    );
    const all = (await app.inject("/api/transactions")).json().transactions as {
      id: string;
      accountId: string;
      description: string;
    }[];
    const coffee = all.find((row) => row.description === "Coffee 100%_\\");
    if (!coffee) throw new Error("Missing coffee Transaction");
    const filters = {
      month: "2026-10",
      accountId: coffee.accountId,
      categoryId: shopping.id,
      search: "cOfFeE 100%_\\",
    };
    // All 16 combinations must compose without changing the meaning of each filter.
    for (let mask = 0; mask < 16; mask++) {
      const query = new URLSearchParams(
        Object.fromEntries(
          Object.entries(filters).filter(
            (_entry, index) => mask & (1 << index),
          ),
        ),
      );
      const response = await app.inject(`/api/transactions?${query}`);
      expect(response.statusCode, response.body).toBe(200);
      const rows = response.json().transactions as {
        id: string;
        description: string;
        categoryId: string;
        kind: string;
      }[];
      const expected = all.filter(
        (row) =>
          (!(mask & 1) || row.description !== "salary") &&
          (!(mask & 2) || row.accountId === coffee.accountId) &&
          (!(mask & 4) || row.id === coffee.id) &&
          (!(mask & 8) || row.id === coffee.id),
      );
      expect(rows.map((row) => row.id)).toEqual(expected.map((row) => row.id));
      expect(rows.find((row) => row.id === coffee.id)).toMatchObject({
        categoryId: shopping.id,
        categoryName: "Shopping",
        defaultCategoryId: food.id,
        categoryOverrideId: shopping.id,
        defaultKind: "EXPENSE",
        kindOverride: "REFUND",
        kind: "REFUND",
      });
    }
    for (const query of [
      `categoryId=${food.id}&search=100`,
      "search=%25",
      "search=_",
      "search=%5C",
      "search=missing",
      "month=2026-09",
      "accountId=unknown",
      "categoryId=unknown",
    ]) {
      const rows = (await app.inject(`/api/transactions?${query}`)).json()
        .transactions;
      expect(rows).toHaveLength(
        ["search=%25", "search=_", "search=%5C"].includes(query) ? 1 : 0,
      );
    }
  } finally {
    await app.close();
  }
});

it("validates real YYYY-MM filters and rejects arrays or empty identifiers at the HTTP boundary", async () => {
  const app = createApp({ databaseUrl, provider });
  try {
    for (const query of [
      "month=2026-00",
      "month=2026-13",
      "month=0000-01",
      "month=2026-1",
      "month=2026-02-01",
      "month=2026-12&month=2026-11",
      "accountId=",
      "categoryId=",
      "search=a&search=b",
    ]) {
      const response = await app.inject(`/api/transactions?${query}`);
      expect(response.statusCode, query).toBe(400);
      expect(response.json()).toMatchObject({
        code: "INVALID_TRANSACTION_FILTERS",
      });
    }
    for (const month of ["2026-02", "2024-02", "9999-12", "0001-01"]) {
      expect(
        (await app.inject(`/api/transactions?month=${month}`)).statusCode,
      ).toBe(200);
    }
  } finally {
    await app.close();
  }
});

it("keeps both Manual Overrides when a subsequent Sync Run posts and refreshes a Transaction", async () => {
  let posted = false;
  const occurredAt = new Date().toISOString();
  const app = createApp({
    databaseUrl,
    provider: {
      ...provider,
      async fetchTransactions({ accountExternalId }) {
        if (accountExternalId !== "card") return [];
        return [
          transaction(
            "purchase",
            "card",
            occurredAt,
            posted
              ? {
                  status: "POSTED",
                  description: "Settled purchase",
                  providerCategory: "Transport",
                  defaultCategorySlug: "transport",
                  kind: "INCOME",
                }
              : { status: "PENDING", description: "Pending purchase" },
          ),
        ];
      },
    },
  });
  try {
    const sync = () => app.inject({ method: "POST", url: "/api/sync-runs" });
    const read = async () => {
      const response = await app.inject("/api/transactions");
      expect(response.statusCode, response.body).toBe(200);
      const { transactions } = transactionsListResponseSchema.parse(
        response.json(),
      );
      expect(transactions).toHaveLength(1);
      const [row] = transactions;
      if (!row) throw new Error("Missing purchase Transaction");
      return row;
    };
    expect((await sync()).json().syncRun.status).toBe("SUCCEEDED");
    const pending = await read();
    expect(pending).toMatchObject({ status: "PENDING", kind: "EXPENSE" });
    const { category } = (
      await app.inject({
        method: "POST",
        url: "/api/categories",
        payload: { name: "Travel adjustment" },
      })
    ).json();
    const patch = (id: string, payload: object) =>
      app.inject({ method: "PATCH", url: `/api/transactions/${id}`, payload });

    for (const [id, payload, status, code] of [
      ["missing", { kind: "REFUND" }, 404, "TRANSACTION_NOT_FOUND"],
      [
        pending.id,
        { categoryId: "missing", kind: "REFUND" },
        400,
        "INVALID_TRANSACTION_CATEGORY",
      ],
      [pending.id, { kind: "TRANSFER" }, 400, "INVALID_TRANSACTION_UPDATE"],
      [pending.id, {}, 400, "INVALID_TRANSACTION_UPDATE"],
      [
        pending.id,
        { kind: "REFUND", description: "tampered" },
        400,
        "INVALID_TRANSACTION_UPDATE",
      ],
    ] as const) {
      const response = await patch(id, payload);
      expect(response.statusCode, response.body).toBe(status);
      expect(apiErrorResponseSchema.parse(response.json()).code).toBe(code);
    }
    expect(await read()).toEqual(pending);

    const response = await patch(pending.id, {
      categoryId: category.id,
      kind: "REFUND",
    });
    expect(response.statusCode, response.body).toBe(204);
    const overrides = {
      categoryId: category.id,
      categoryOverrideId: category.id,
      categoryName: "Travel adjustment",
      kind: "REFUND",
      kindOverride: "REFUND",
    };
    expect(await read()).toEqual({ ...pending, ...overrides });

    posted = true;
    expect((await sync()).json().syncRun.status).toBe("SUCCEEDED");
    const settled = await read();
    expect(settled).toMatchObject({
      ...overrides,
      id: pending.id,
      status: "POSTED",
      description: "Settled purchase",
      providerCategory: "Transport",
      defaultKind: "INCOME",
    });
    expect(settled.defaultCategoryId).not.toBe(pending.defaultCategoryId);

    expect(
      (await patch(pending.id, { kind: "INTERNAL_TRANSFER" })).statusCode,
    ).toBe(204);
    expect(await read()).toEqual({
      ...settled,
      kind: "INTERNAL_TRANSFER",
      kindOverride: "INTERNAL_TRANSFER",
    });
    expect(
      (await patch(pending.id, { categoryId: pending.defaultCategoryId }))
        .statusCode,
    ).toBe(204);
    expect(await read()).toMatchObject({
      categoryOverrideId: pending.defaultCategoryId,
      kindOverride: "INTERNAL_TRANSFER",
    });
  } finally {
    await app.close();
  }
});
