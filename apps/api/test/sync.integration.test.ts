import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeEach, expect, it } from "vitest";
import { migrateDatabase } from "../src/adapters/persistence/migrate.js";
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
