import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeEach, expect, it } from "vitest";
import { migrateDatabase } from "../src/adapters/persistence/migrate.js";
import { translatePluggyTransaction } from "../src/adapters/pluggy/translator.js";
import { createApp } from "../src/app.js";
import { Money } from "../src/domain/money.js";
import type {
  OpenFinanceProvider,
  ProviderAccount,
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

it("pulls 90 days, persists exact snapshots and upserts Transactions without duplicates", async () => {
  let balance = -12345;
  let description = "Purchase";
  const windows: Date[] = [];
  const provider: OpenFinanceProvider = {
    providerName: "fixture",
    async fetchAccounts(): Promise<ProviderAccount[]> {
      return [
        {
          provider: "fixture",
          externalId: "checking",
          name: "Inter Checking",
          type: "CHECKING",
          balanceMinorUnits: balance,
          currency: "BRL",
          creditLimit: null,
        },
      ];
    },
    async fetchTransactions({ from }): Promise<ProviderTransaction[]> {
      windows.push(from);
      return [
        {
          provider: "fixture",
          externalId: "purchase",
          accountExternalId: "checking",
          description,
          amount: new Money(101),
          kind: "EXPENSE",
          status: "POSTED",
          occurredAt: new Date("2026-11-01T01:30:00Z"),
          providerCategory: "Food",
          defaultCategorySlug: "food",
          installmentNumber: 2,
          totalInstallments: 3,
          externalBillId: "bill",
        },
      ];
    },
  };
  const app = createApp({ databaseUrl, provider });
  try {
    const first = await app.inject({ method: "POST", url: "/api/sync-runs" });
    expect(first.statusCode, first.body).toBe(201);
    expect(first.json().syncRun).toMatchObject({
      status: "SUCCEEDED",
      fetched: 1,
      inserted: 1,
      updated: 0,
    });
    expect(
      Math.round((Date.now() - (windows[0]?.getTime() ?? 0)) / 86400000),
    ).toBe(90);
    const before = (await app.inject("/api/accounts")).json().accounts;
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({
      balanceMinorUnits: -12345,
      currency: "BRL",
      creditLimit: null,
    });
    balance = 9007199254740991;
    description = "Settled purchase";
    const second = await app.inject({ method: "POST", url: "/api/sync-runs" });
    expect(second.json().syncRun).toMatchObject({
      fetched: 1,
      inserted: 0,
      updated: 1,
    });
    const after = (await app.inject("/api/accounts")).json().accounts;
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({
      id: before[0].id,
      balanceMinorUnits: 9007199254740991,
    });
    const rows = await db.execute(sql`SELECT * FROM transactions`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      amount_minor_units: "101",
      description: "Settled purchase",
      accounting_date: "2026-10-31",
      installment_number: 2,
      total_installments: 3,
      external_bill_id: "bill",
    });
    expect((await app.inject("/api/sync-runs")).json().syncRuns).toHaveLength(
      2,
    );
  } finally {
    await app.close();
  }
});

it("preserves Manual Overrides on re-sync and reassigns both category references on deletion", async () => {
  const app = createApp({ databaseUrl });
  try {
    const first = await app.inject({ method: "POST", url: "/api/sync-runs" });
    expect(first.json().syncRun.status).toBe("SUCCEEDED");
    const snapshots = (await app.inject("/api/accounts")).json().accounts;
    expect(snapshots).toHaveLength(2);
    expect(snapshots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "CHECKING",
          balanceMinorUnits: 842050,
          currency: "BRL",
          creditLimit: null,
        }),
        expect.objectContaining({
          type: "CREDIT_CARD",
          balanceMinorUnits: 184940,
          creditLimit: { minorUnits: 1500000, currency: "BRL" },
        }),
      ]),
    );
    const custom = (
      await app.inject({
        method: "POST",
        url: "/api/categories",
        payload: { name: "Travel" },
      })
    ).json().category;
    const categories = (await app.inject("/api/categories")).json()
      .categories as { id: string; slug: string }[];
    const fallback = categories.find((c) => c.slug === "uncategorized");
    if (!fallback) throw new Error("Missing fallback Category");
    // #9 owns the PATCH endpoint. Seed existing user-owned state at the authorized database boundary.
    await db.execute(
      sql`UPDATE transactions SET category_override_id = ${custom.id}, kind_override = 'REFUND'`,
    );
    const original = await db.execute(
      sql`SELECT id FROM transactions ORDER BY id`,
    );
    const second = await app.inject({ method: "POST", url: "/api/sync-runs" });
    expect(second.json().syncRun).toMatchObject({
      status: "SUCCEEDED",
      inserted: 0,
    });
    const preserved = await db.execute(
      sql`SELECT id, category_override_id, kind_override FROM transactions ORDER BY id`,
    );
    expect(preserved).toEqual(
      original.map((row) => ({
        ...row,
        category_override_id: custom.id,
        kind_override: "REFUND",
      })),
    );
    await db.execute(
      sql`UPDATE transactions SET default_category_id = ${custom.id}`,
    );
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/api/categories/${custom.id}`,
        })
      ).statusCode,
    ).toBe(204);
    const reassigned = await db.execute(
      sql`SELECT id, default_category_id, category_override_id, kind_override FROM transactions ORDER BY id`,
    );
    expect(reassigned).toEqual(
      original.map((row) => ({
        ...row,
        default_category_id: fallback.id,
        category_override_id: fallback.id,
        kind_override: "REFUND",
      })),
    );
  } finally {
    await app.close();
  }
});

it("rolls category reassignment back if deletion fails", async () => {
  const app = createApp({ databaseUrl });
  try {
    await app.inject({ method: "POST", url: "/api/sync-runs" });
    const custom = (
      await app.inject({
        method: "POST",
        url: "/api/categories",
        payload: { name: "Travel" },
      })
    ).json().category;
    await db.execute(
      sql`UPDATE transactions SET default_category_id = ${custom.id}, category_override_id = ${custom.id}`,
    );
    await db.execute(
      sql`CREATE OR REPLACE FUNCTION reject_category_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'simulated delete failure'; END; $$`,
    );
    await db.execute(
      sql`CREATE TRIGGER reject_category_delete BEFORE DELETE ON categories FOR EACH ROW EXECUTE FUNCTION reject_category_delete()`,
    );
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/api/categories/${custom.id}`,
        })
      ).statusCode,
    ).toBe(500);
    const rows = await db.execute(
      sql`SELECT default_category_id, category_override_id FROM transactions`,
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows)
      expect(row).toEqual({
        default_category_id: custom.id,
        category_override_id: custom.id,
      });
    expect(
      (await app.inject("/api/categories")).json().categories,
    ).toContainEqual(custom);
  } finally {
    await db.execute(
      sql`DROP TRIGGER IF EXISTS reject_category_delete ON categories`,
    );
    await db.execute(sql`DROP FUNCTION IF EXISTS reject_category_delete()`);
    await app.close();
  }
});

it("records failed Sync Runs and rolls back an Account snapshot when its transaction batch is invalid", async () => {
  const provider: OpenFinanceProvider = {
    providerName: "fixture",
    async fetchAccounts() {
      return [
        {
          provider: "fixture",
          externalId: "card",
          name: "Inter Card",
          type: "CREDIT_CARD",
          balanceMinorUnits: 12345,
          currency: "BRL",
          creditLimit: new Money(1000000),
        },
      ];
    },
    async fetchTransactions() {
      return [
        {
          provider: "fixture",
          externalId: "valid",
          accountExternalId: "card",
          description: "valid",
          amount: new Money(100),
          kind: "EXPENSE",
          status: "POSTED",
          occurredAt: new Date(),
          providerCategory: null,
          defaultCategorySlug: "uncategorized",
          installmentNumber: null,
          totalInstallments: null,
          externalBillId: null,
        },
        {
          provider: "fixture",
          externalId: "invalid",
          accountExternalId: "card",
          description: "invalid",
          amount: { minorUnits: -1, currency: "BRL" },
          kind: "EXPENSE",
          status: "POSTED",
          occurredAt: new Date(),
          providerCategory: null,
          defaultCategorySlug: "uncategorized",
          installmentNumber: null,
          totalInstallments: null,
          externalBillId: null,
        },
      ];
    },
  };
  const app = createApp({ databaseUrl, provider });
  try {
    const result = await app.inject({ method: "POST", url: "/api/sync-runs" });
    expect(result.json().syncRun).toMatchObject({
      status: "FAILED",
      inserted: 0,
      updated: 0,
    });
    expect(result.json().syncRun.finishedAt).toBeTypeOf("string");
    expect((await app.inject("/api/accounts")).json().accounts).toEqual([]);
    expect(await db.execute(sql`SELECT id FROM transactions`)).toHaveLength(0);
    expect((await app.inject("/api/sync-runs")).json().syncRuns[0].status).toBe(
      "FAILED",
    );
  } finally {
    await app.close();
  }
});

it("rejects concurrent Sync Runs across app instances before fetching the provider", async () => {
  let release!: () => void;
  let entered!: () => void;
  const waiting = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let calls = 0;
  const provider: OpenFinanceProvider = {
    providerName: "fixture",
    async fetchAccounts() {
      calls++;
      entered();
      if (calls === 1)
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      return [];
    },
    async fetchTransactions() {
      return [];
    },
  };
  const first = createApp({ databaseUrl, provider });
  const second = createApp({ databaseUrl, provider });
  await second.inject("/api/sync-runs");
  const pending = first.inject({ method: "POST", url: "/api/sync-runs" });
  try {
    await waiting;
    const conflict = await second.inject({
      method: "POST",
      url: "/api/sync-runs",
    });
    expect(conflict.statusCode).toBe(409);
    expect(calls).toBe(1);
  } finally {
    release();
    await pending;
    await first.close();
    await second.close();
  }
});

it("settles in place and cancels only vanished Pending Transactions inside the exact overlap window", async () => {
  const account: ProviderAccount = {
    provider: "pluggy",
    externalId: "card",
    name: "Card",
    type: "CREDIT_CARD",
    balanceMinorUnits: 100,
    currency: "BRL",
    creditLimit: null,
  };
  const transaction = (
    id: string,
    occurredAt: Date,
    status: "PENDING" | "POSTED" = "PENDING",
    purchaseDate?: Date | string,
  ): ProviderTransaction =>
    translatePluggyTransaction(
      {
        id,
        date: occurredAt,
        description: id,
        amount: 1,
        status,
        creditCardMetadata: { purchaseDate },
      },
      { accountExternalId: account.externalId, accountType: account.type },
    );
  const providerDate = new Date();
  let records = [
    transaction("settle", new Date()),
    transaction("vanish", providerDate, "PENDING", "2026-01-01"),
    transaction(
      "old",
      providerDate,
      "PENDING",
      new Date("2026-03-01T01:30:00Z"),
    ),
    transaction("future", new Date()),
    transaction(
      "posted",
      new Date("2026-03-04T15:00:00Z"),
      "POSTED",
      "2026-02-30",
    ),
  ];
  const windows: { from: Date; to?: Date }[] = [];
  const provider: OpenFinanceProvider = {
    providerName: "pluggy",
    async fetchAccounts() {
      return [account];
    },
    async fetchTransactions(window) {
      windows.push(window);
      return records;
    },
  };
  const app = createApp({ databaseUrl, provider });
  try {
    const first = (
      await app.inject({ method: "POST", url: "/api/sync-runs" })
    ).json().syncRun;
    const ledger = (await app.inject("/api/transactions")).json().transactions;
    expect(ledger).toContainEqual(
      expect.objectContaining({
        externalId: "vanish",
        accountingDate: "2026-01-01",
        occurredAt: providerDate.toISOString(),
      }),
    );
    expect(ledger).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          externalId: "old",
          accountingDate: "2026-02-28",
        }),
        expect.objectContaining({
          externalId: "posted",
          accountingDate: "2026-03-04",
        }),
      ]),
    );
    const original = await db.execute(
      sql`SELECT id FROM transactions WHERE external_id = 'settle'`,
    );
    await db.execute(
      sql`UPDATE transactions SET kind_override = 'REFUND' WHERE external_id = 'settle'`,
    );
    await db.execute(
      sql`UPDATE transactions SET occurred_at = ${new Date(new Date(first.finishedAt).getTime() - 15 * 86400000 - 1).toISOString()} WHERE external_id = 'old'`,
    );
    await db.execute(
      sql`UPDATE transactions SET occurred_at = '2099-01-01T00:00:00Z' WHERE external_id = 'future'`,
    );
    records = [transaction("settle", new Date(), "POSTED")];
    const second = (
      await app.inject({ method: "POST", url: "/api/sync-runs" })
    ).json().syncRun;
    expect(second).toMatchObject({
      status: "SUCCEEDED",
      fetched: 1,
      inserted: 0,
      updated: 1,
      cancelled: 1,
    });
    expect(windows[1]?.from.toISOString()).toBe(
      new Date(
        new Date(first.finishedAt).getTime() - 15 * 86400000,
      ).toISOString(),
    );
    expect(windows[1]?.to?.toISOString()).toBe(second.startedAt);
    const rows = await db.execute(
      sql`SELECT id, external_id, status, kind_override FROM transactions ORDER BY external_id`,
    );
    expect(rows).toEqual([
      expect.objectContaining({ external_id: "future", status: "PENDING" }),
      expect.objectContaining({ external_id: "old", status: "PENDING" }),
      expect.objectContaining({ external_id: "posted", status: "POSTED" }),
      expect.objectContaining({
        id: original[0]?.id,
        external_id: "settle",
        status: "POSTED",
        kind_override: "REFUND",
      }),
      expect.objectContaining({ external_id: "vanish", status: "CANCELLED" }),
    ]);
  } finally {
    await app.close();
  }
});

it("expires stale locks and fences a resumed worker from writes or changing its terminal FAILED state", async () => {
  let release!: () => void;
  let entered!: () => void;
  const waiting = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let calls = 0;
  const committed: ProviderAccount = {
    provider: "pluggy",
    externalId: "committed",
    name: "Committed",
    type: "CHECKING",
    balanceMinorUnits: 100,
    currency: "BRL",
    creditLimit: null,
  };
  const provider: OpenFinanceProvider = {
    providerName: "pluggy",
    async fetchAccounts() {
      calls++;
      return calls === 1
        ? [committed, { ...committed, externalId: "stale" }]
        : [];
    },
    async fetchTransactions({ accountExternalId }) {
      if (accountExternalId === committed.externalId) {
        return [
          translatePluggyTransaction(
            {
              id: "first",
              date: new Date(),
              description: "Purchase",
              amount: -1,
            },
            { accountExternalId, accountType: committed.type },
          ),
        ];
      }
      await new Promise<void>((resolve) => {
        release = resolve;
        entered();
      });
      return [];
    },
  };
  const app = createApp({ databaseUrl, provider });
  const pending = app.inject({ method: "POST", url: "/api/sync-runs" });
  try {
    await waiting;
    await db.execute(
      sql`UPDATE sync_runs SET started_at = clock_timestamp() - interval '1 hour' WHERE status = 'RUNNING'`,
    );
    const replacement = await app.inject({
      method: "POST",
      url: "/api/sync-runs",
    });
    expect(replacement.json().syncRun.status).toBe("SUCCEEDED");
    release();
    const expired = (await pending).json().syncRun;
    expect(expired).toMatchObject({
      status: "FAILED",
      fetched: 1,
      inserted: 1,
      updated: 0,
      cancelled: 0,
    });
    expect(expired.error).toMatch(/timed out.*try syncing again/i);
    expect((await app.inject("/api/accounts")).json().accounts).toEqual([
      expect.objectContaining({ externalId: "committed" }),
    ]);
    expect((await app.inject("/api/sync-runs")).json().syncRuns).toContainEqual(
      expired,
    );
  } finally {
    release();
    await pending;
    await app.close();
  }
});

it.each([
  ["CONSENT_EXPIRED", /renew.*Meu Pluggy/i],
  ["AUTHENTICATION_FAILED", /PLUGGY_CLIENT_ID.*PLUGGY_CLIENT_SECRET/i],
  ["RATE_LIMITED", /wait.*try/i],
  ["PROVIDER_UNAVAILABLE", /unavailable.*try/i],
  ["ITEM_NOT_FOUND", /PLUGGY_ITEM_ID/i],
  ["UNKNOWN", /verify.*connection.*try/i],
] as const)(
  "records sanitized actionable %s provider failures without half-writing an Account",
  async (code, message) => {
    const { OpenFinanceProviderError } = await import(
      "../src/domain/open-finance.js"
    );
    const provider: OpenFinanceProvider = {
      providerName: "fixture",
      async fetchAccounts() {
        return [
          {
            provider: "fixture",
            externalId: "broken",
            name: "Broken",
            type: "CHECKING",
            balanceMinorUnits: 100,
            currency: "BRL",
            creditLimit: null,
          },
        ];
      },
      async fetchTransactions() {
        throw new OpenFinanceProviderError("secret-client-token raw payload", {
          provider: "fixture",
          code,
          retryable: false,
        });
      },
    };
    const app = createApp({ databaseUrl, provider });
    try {
      const response = await app.inject({
        method: "POST",
        url: "/api/sync-runs",
      });
      expect(response.json().syncRun).toMatchObject({
        status: "FAILED",
        fetched: 0,
        inserted: 0,
      });
      expect(response.json().syncRun.error).toMatch(message);
      expect(response.body).not.toContain("secret-client-token");
      expect((await app.inject("/api/accounts")).json().accounts).toEqual([]);
    } finally {
      await app.close();
    }
  },
);

it("expires stale locks on status reads using the configured timeout", async () => {
  const app = createApp({ databaseUrl, syncStaleLockTimeoutMs: 120_000 });
  try {
    await db.execute(
      sql`INSERT INTO sync_runs(id, started_at, status) VALUES ('stale-read', clock_timestamp() - interval '3 minutes', 'RUNNING')`,
    );
    const runs = (await app.inject("/api/sync-runs")).json().syncRuns;
    expect(runs[0]).toMatchObject({ id: "stale-read", status: "FAILED" });
    expect(runs[0].error).toMatch(/timed out/);
    expect(runs[0].finishedAt).toBeTypeOf("string");
    expect(
      (await app.inject({ method: "POST", url: "/api/sync-runs" })).json()
        .syncRun.status,
    ).toBe("SUCCEEDED");
  } finally {
    await app.close();
  }
});

it("keeps a recent RUNNING lock alive until the configured timeout", async () => {
  const app = createApp({ databaseUrl, syncStaleLockTimeoutMs: 3_600_000 });
  try {
    await db.execute(
      sql`INSERT INTO sync_runs(id, started_at, status) VALUES ('recent-read', clock_timestamp() - interval '20 minutes', 'RUNNING')`,
    );
    expect(
      (await app.inject("/api/sync-runs")).json().syncRuns[0],
    ).toMatchObject({ id: "recent-read", status: "RUNNING" });
    expect(
      (await app.inject({ method: "POST", url: "/api/sync-runs" })).statusCode,
    ).toBe(409);
  } finally {
    await app.close();
  }
});

it("retains committed Accounts and their counts when a later Account fails, then retries from the last success", async () => {
  const account = (id: string): ProviderAccount => ({
    provider: "fixture",
    externalId: id,
    name: id,
    type: "CHECKING",
    balanceMinorUnits: 100,
    currency: "BRL",
    creditLimit: null,
  });
  let fail = true;
  const windows: Date[] = [];
  const provider: OpenFinanceProvider = {
    providerName: "fixture",
    async fetchAccounts() {
      return [account("complete"), account("incomplete")];
    },
    async fetchTransactions({ accountExternalId, from }) {
      windows.push(from);
      if (accountExternalId === "incomplete" && fail)
        throw new Error("private token and network failure");
      return [
        {
          provider: "fixture",
          externalId: accountExternalId,
          accountExternalId,
          description: "Purchase",
          amount: new Money(101),
          kind: "EXPENSE",
          status: "POSTED",
          occurredAt: new Date(),
          providerCategory: null,
          defaultCategorySlug: "uncategorized",
          installmentNumber: null,
          totalInstallments: null,
          externalBillId: null,
        },
      ];
    },
  };
  const app = createApp({ databaseUrl, provider });
  try {
    const failed = (
      await app.inject({ method: "POST", url: "/api/sync-runs" })
    ).json().syncRun;
    expect(failed).toMatchObject({ status: "FAILED", fetched: 1, inserted: 1 });
    expect((await app.inject("/api/accounts")).json().accounts).toEqual([
      expect.objectContaining({ externalId: "complete" }),
    ]);
    expect(await db.execute(sql`SELECT external_id FROM transactions`)).toEqual(
      [{ external_id: "complete" }],
    );
    fail = false;
    const recovered = (
      await app.inject({ method: "POST", url: "/api/sync-runs" })
    ).json().syncRun;
    expect(recovered).toMatchObject({
      status: "SUCCEEDED",
      fetched: 2,
      inserted: 1,
      updated: 1,
    });
    expect(windows[2]?.toISOString()).toBe(
      new Date(
        new Date(recovered.startedAt).getTime() - 90 * 86400000,
      ).toISOString(),
    );
  } finally {
    await app.close();
  }
});
