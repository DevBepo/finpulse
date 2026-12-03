import {
  accountsListResponseSchema,
  categoriesListResponseSchema,
  transactionsListResponseSchema,
} from "@finpulse/contracts";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { App, createAppQueryClient } from "../src/app.js";
import { LedgerSection } from "../src/ledger-section.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows a readable error when the server returns unsafe Money instead of displaying rounded centavos", async () => {
  vi.stubGlobal(
    "fetch",
    async (url: string) =>
      lookup(url) ??
      Response.json({
        transactions: [{ ...transaction, amountMinorUnits: 9007199254740992 }],
      }),
  );
  mount();
  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    "Unable to load Transactions. The server returned invalid data. Try again.",
  );
  expect(screen.queryByRole("row", { name: /Coffee/ })).toBeNull();
});
const category = { id: "food", slug: "food", name: "Food", isSystem: false };
const account = {
  id: "card",
  provider: "fixture",
  externalId: "card",
  name: "Inter Card",
  type: "CREDIT_CARD",
  balanceMinorUnits: 0,
  currency: "BRL",
  creditLimit: null,
  lastSyncedAt: "2026-10-31T12:00:00.000Z",
};
const transaction = {
  id: "coffee",
  provider: "fixture",
  externalId: "coffee",
  accountId: "card",
  accountName: "Inter Card",
  accountType: "CREDIT_CARD",
  description: "Coffee",
  amountMinorUnits: 9007199254740991,
  currency: "BRL",
  occurredAt: "2026-11-01T01:30:00.000Z",
  accountingDate: "2026-10-31",
  categoryId: "food",
  categoryName: "Food",
  kind: "EXPENSE",
  defaultCategoryId: "food",
  categoryOverrideId: null,
  defaultKind: "EXPENSE",
  kindOverride: null,
  providerCategory: "Food",
  status: "PENDING",
  installmentNumber: 2,
  totalInstallments: 3,
  externalBillId: "bill",
};
function mount() {
  const client = createAppQueryClient();
  render(
    <QueryClientProvider client={client}>
      <LedgerSection />
    </QueryClientProvider>,
  );
  return client;
}
function lookup(url: string) {
  if (url === "/api/accounts")
    return Response.json(
      accountsListResponseSchema.parse({ accounts: [account] }),
    );
  if (url === "/api/categories")
    return Response.json(
      categoriesListResponseSchema.parse({ categories: [category] }),
    );
  return null;
}

it("renders Accounting Date, Account type, Category, Pending, installment and kind badges with exact BRL centavos", async () => {
  vi.stubGlobal(
    "fetch",
    async (url: string) =>
      lookup(url) ??
      Response.json(
        transactionsListResponseSchema.parse({
          transactions: [
            transaction,
            ...["INCOME", "REFUND", "INTERNAL_TRANSFER"].map((kind) => ({
              ...transaction,
              id: kind,
              description: kind,
              kind,
              status: "POSTED",
              installmentNumber: null,
              totalInstallments: null,
              amountMinorUnits: 101,
            })),
          ],
        }),
      ),
  );
  mount();
  const row = await screen.findByRole("row", { name: /Coffee/ });
  expect(within(row).getByText("2026-10-31")).toBeDefined();
  expect(within(row).getByText("Inter Card")).toBeDefined();
  expect(within(row).getByText("Credit Card")).toBeDefined();
  expect(within(row).getByText("Food")).toBeDefined();
  expect(within(row).getByText("Pending")).toBeDefined();
  expect(within(row).getByText("2/3")).toBeDefined();
  expect(within(row).getByText("Expense")).toBeDefined();
  expect(
    within(row).getByText(/90\.071\.992\.547\.409,91/).textContent,
  ).toMatch(/R\$\s90\.071\.992\.547\.409,91/);
  expect(screen.getByText("Income")).toBeDefined();
  expect(screen.getByText("Refund")).toBeDefined();
  expect(screen.getByText("Internal Transfer")).toBeDefined();
  expect(screen.getAllByText("Pending")).toHaveLength(1);
});

it("combines filters, keeps them in the query cache and shows empty results", async () => {
  const requested: URL[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    const options = lookup(url);
    if (options) return options;
    const parsed = new URL(url, "http://localhost");
    requested.push(parsed);
    return Response.json(
      transactionsListResponseSchema.parse({
        transactions: parsed.searchParams.has("search") ? [] : [transaction],
      }),
    );
  });
  const client = mount();
  await screen.findByRole("row", { name: /Coffee/ });
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Month"), "2026-10");
  await user.selectOptions(screen.getByLabelText("Account"), "card");
  await user.selectOptions(screen.getByLabelText("Category"), "food");
  await user.type(screen.getByLabelText("Description search"), "100%_");
  await screen.findByText("No Transactions match your filters.");
  await waitFor(() =>
    expect(requested.at(-1)?.searchParams.toString()).toBe(
      "month=2026-10&accountId=card&categoryId=food&search=100%25_",
    ),
  );
  expect(
    client.getQueryData([
      "transactions",
      {
        month: "2026-10",
        accountId: "card",
        categoryId: "food",
        search: "100%_",
      },
    ]),
  ).toEqual([]);
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(await screen.findByRole("row", { name: /Coffee/ })).toBeDefined();
});

it("shows loading and actionable errors, and lets the user retry", async () => {
  let release: ((response: Response) => void) | undefined;
  let retry = false;
  vi.stubGlobal("fetch", async (url: string) => {
    const options = lookup(url);
    if (options) return options;
    if (retry) return Response.json({ transactions: [] });
    return new Promise<Response>((resolve) => {
      release = resolve;
    });
  });
  mount();
  expect(screen.getByRole("status").textContent).toBe("Loading Transactions…");
  await waitFor(() => expect(release).toBeDefined());
  release?.(
    Response.json(
      { code: "UNAVAILABLE", message: "Ledger unavailable. Try again." },
      { status: 503 },
    ),
  );
  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    "Ledger unavailable. Try again.",
  );
  retry = true;
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "Retry ledger" }));
  expect(
    await screen.findByText("No Transactions match your filters."),
  ).toBeDefined();
});

it("refreshes the active ledger after sync and each Category mutation", async () => {
  let version = 0;
  let name = "Food";
  let deleted = false;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (url === "/api/health")
      return Response.json({ status: "ok", database: "up" });
    if (url === "/api/sync-runs") {
      if (method === "POST") {
        version++;
        return Response.json({
          syncRun: {
            id: "run",
            status: "SUCCEEDED",
            startedAt: account.lastSyncedAt,
            finishedAt: account.lastSyncedAt,
            fetched: 1,
            inserted: 1,
            updated: 0,
            cancelled: 0,
            error: null,
          },
        });
      }
      return Response.json({ syncRuns: [] });
    }
    if (url === "/api/categories" || url === "/api/categories/food") {
      if (method === "POST" || method === "PATCH") {
        name = JSON.parse(String(init?.body)).name;
        version++;
        return Response.json({ category: { ...category, name } });
      }
      if (method === "DELETE") {
        deleted = true;
        version++;
        return new Response(null, { status: 204 });
      }
      return Response.json({
        categories: deleted ? [] : [{ ...category, name }],
      });
    }
    if (url === "/api/accounts") return lookup(url);
    return Response.json(
      transactionsListResponseSchema.parse({
        transactions: [
          { ...transaction, description: `Ledger version ${version}` },
        ],
      }),
    );
  });
  render(<App />);
  await screen.findByText("Ledger version 0");
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Sync Now" }));
  await screen.findByText("Ledger version 1");
  await user.type(screen.getByLabelText("New category name"), "Travel");
  await user.click(screen.getByRole("button", { name: "Add category" }));
  await screen.findByText("Ledger version 2");
  await user.click(screen.getByRole("button", { name: "Rename Travel" }));
  await user.clear(screen.getByLabelText("Category name for Travel"));
  await user.type(screen.getByLabelText("Category name for Travel"), "Trips");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByText("Ledger version 3");
  await user.click(screen.getByRole("button", { name: "Delete Trips" }));
  expect(await screen.findByText("Ledger version 4")).toBeDefined();
});
