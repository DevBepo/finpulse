import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const categoriesTable = pgTable(
  "categories",
  {
    id: text("id").primaryKey(),
    slug: text("slug").unique(),
    name: text("name").notNull(),
    isSystem: boolean("is_system").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("categories_name_lower_trim_uidx").on(
      sql`lower(btrim(${table.name}))`,
    ),
  ],
);

export const accountsTable = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    provider: text("provider").notNull(),
    externalId: text("external_id").notNull(),
    name: text("name").notNull(),
    type: text("type", { enum: ["CHECKING", "CREDIT_CARD"] }).notNull(),
    balanceMinorUnits: bigint("balance_minor_units", {
      mode: "number",
    }).notNull(),
    currency: text("currency").notNull(),
    creditLimitMinorUnits: bigint("credit_limit_minor_units", {
      mode: "number",
    }),
    creditLimitCurrency: text("credit_limit_currency"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("accounts_provider_external_id_uidx").on(
      table.provider,
      table.externalId,
    ),
  ],
);

const transactionKinds = [
  "INCOME",
  "EXPENSE",
  "REFUND",
  "INTERNAL_TRANSFER",
] as const;
export const transactionsTable = pgTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    provider: text("provider").notNull(),
    externalId: text("external_id").notNull(),
    accountId: text("account_id")
      .notNull()
      .references(() => accountsTable.id),
    description: text("description").notNull(),
    amountMinorUnits: bigint("amount_minor_units", {
      mode: "number",
    }).notNull(),
    currency: text("currency").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    accountingDate: date("accounting_date").notNull(),
    providerCategory: text("provider_category"),
    defaultCategoryId: text("default_category_id")
      .notNull()
      .references(() => categoriesTable.id),
    categoryOverrideId: text("category_override_id").references(
      () => categoriesTable.id,
    ),
    defaultKind: text("default_kind", { enum: transactionKinds }).notNull(),
    kindOverride: text("kind_override", { enum: transactionKinds }),
    status: text("status", {
      enum: ["PENDING", "POSTED", "CANCELLED"],
    }).notNull(),
    installmentNumber: integer("installment_number"),
    totalInstallments: integer("total_installments"),
    externalBillId: text("external_bill_id"),
  },
  (table) => [
    uniqueIndex("transactions_provider_external_id_uidx").on(
      table.provider,
      table.externalId,
    ),
    index("transactions_accounting_date_idx").on(
      table.accountingDate,
      table.accountId,
    ),
  ],
);

export const syncRunsTable = pgTable("sync_runs", {
  id: text("id").primaryKey(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  status: text("status", {
    enum: ["RUNNING", "SUCCEEDED", "FAILED"],
  }).notNull(),
  fetched: integer("fetched").notNull().default(0),
  inserted: integer("inserted").notNull().default(0),
  updated: integer("updated").notNull().default(0),
  cancelled: integer("cancelled").notNull().default(0),
  error: text("error"),
});
