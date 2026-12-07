# FinPulse

Personal finance manager powered by Open Finance (Banco Inter personal accounts via Meu Pluggy).

## Local setup

Use Node.js 22.13 or later in the 22.x line, 24.x, or 26+, the pnpm version pinned in `package.json`, and Docker Compose v2.
Copy `.env.example` to `.env` before running these commands.

```sh
pnpm install
docker compose up -d --wait
pnpm dev
```

Open the URL printed by Vite. The web app proxies `/api` requests to Fastify. The health endpoint returns HTTP 200 when it can query PostgreSQL and HTTP 503 when the database is unavailable.

Compose initializes `finpulse_dev` and `finpulse_test` in its PostgreSQL volume on first startup. Keep the connection URLs in `.env` in sync with the local PostgreSQL credentials and port. The API uses `DATABASE_URL` and defaults to port 3000 and the `America/Sao_Paulo` timezone.

## Workspace checks

```sh
pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
```

Run `pnpm format` to apply formatting. `pnpm test` runs every Vitest project and requires the Compose database at `TEST_DATABASE_URL`. Run `pnpm test:unit` for domain, configuration, and web tests without PostgreSQL, or `pnpm test:integration` for the API and PostgreSQL suite.

## Development Workflow

This repository follows **Spec-Driven Development** using [mattpocock/skills](https://github.com/mattpocock/skills):

`grill-with-docs` → `to-spec` → `to-tickets` → `implement-spec` (TDD + subagents) → `code-review` → `pr` → `retro`

## Sync and Account snapshots

In mock mode, choose **Sync Now** to import the example Checking Account and Credit Card, then see their latest provider balances and credit limit. In live mode, the API uses the Pluggy credentials configured in backend environment variables. Snapshot balances come directly from the provider; they are not calculated from imported transaction history.

- `POST /api/sync-runs` completes a Sync Run and returns HTTP 201 with `{ syncRun }`, including `SUCCEEDED` or `FAILED` status, timestamps, and transaction counts (`fetched`, `inserted`, `updated`, `cancelled`).
- `GET /api/sync-runs` returns `{ syncRuns }`, newest first, limited to 20 runs.
- `GET /api/accounts` returns `{ accounts }` with exact integer `balanceMinorUnits`, `currency`, optional `creditLimit` (`{ minorUnits, currency }` or `null`), and `lastSyncedAt`.

The first successful import requests 90 days of history. Later imports request a 15-day overlap before the last successful completion. Database upserts refresh provider fields while preserving Manual Overrides. Each Account and its fetched Transactions commit together. Category deletion atomically reassigns both default and override references to Uncategorized.

Integration tests share one dedicated `*_test` PostgreSQL database and run files serially. Never point `TEST_DATABASE_URL` at a development database.

A database-enforced mutex allows only one `RUNNING` Sync Run. Concurrent triggers return HTTP 409 (`SYNC_RUNNING`) before contacting the provider. `SYNC_STALE_LOCK_TIMEOUT_MS` configures expiration (default `600000`, ten minutes). Triggering a sync or reading recent runs expires stale workers to `FAILED`; the UI polls while a run is active so it can recover after a crash. Expired workers cannot commit another Account or change their terminal status. An Account already committed before a later failure remains synced, with its counts retained.

Missing Pending Transactions are cancelled only when their original UTC timestamp falls in the precise fetched `from`/`to` window. Posted Transactions and Pending Transactions outside that window are preserved. Settlement updates retain internal IDs and Manual Overrides. Failure messages use sanitized guidance; renew an expired Banco Inter consent in Meu Pluggy, verify backend credentials for authentication failures, or retry later for transient errors. Provider payloads and secrets are never included in Sync Run errors.

## Unified Ledger

The dashboard combines Checking Account and Credit Card Transactions with month, Account, Category, and description filters. Rows show the Accounting Date, effective Category and kind, exact BRL amounts, Pending badges, and installment progress when available. Syncing or changing Categories refreshes the ledger automatically.

`GET /api/transactions` returns `{ transactions }`. Combine optional `month=YYYY-MM`, `accountId`, `categoryId`, and `search` query parameters. Month uses the stored Accounting Date; Category and kind resolve Manual Overrides before provider defaults. Description search is a case-insensitive literal substring, including characters such as `%`, `_`, and `\`. Results exclude Cancelled Transactions, sort by Accounting Date descending, and break same-date ties by ID ascending.

Transaction DTOs include Account name/type, effective `categoryId`, `categoryName`, and `kind`, plus separate default/override fields, provider metadata, and installment metadata. Monetary amounts use non-negative safe integer `amountMinorUnits` and a currency code. Invalid filters return HTTP 400 with `INVALID_TRANSACTION_FILTERS`.

## Monthly Summary

Choose a month in the summary to see Income, net Expenses, Net Cashflow, and a Category spending table and chart. The mock provider includes activity in the previous month and a Pending purchase in the current month; select the previous month after the first sync to explore its settled spending.

`GET /api/summary?month=YYYY-MM` groups Transactions by their stored Accounting Date and effective Category and kind. Only Posted Transactions count. Internal Transfers are excluded; Refunds reduce their Category's spending and total Expenses. Net Cashflow equals Income minus net Expenses. A Category can have negative net spending when its Refunds exceed its Expenses. Empty months return zero totals and an empty breakdown.

Amounts are exact integer minor units with a currency code. Aggregation uses BigInt internally and rejects totals outside the safe integer response range with HTTP 422 (`SUMMARY_AMOUNT_OUT_OF_RANGE`). Invalid months return HTTP 400 (`INVALID_MONTH`).
