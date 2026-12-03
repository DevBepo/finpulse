import {
  accountsListResponseSchema,
  syncRunResponseSchema,
  syncRunsListResponseSchema,
} from "@finpulse/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "../src/app.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it("triggers a Sync Run and refreshes exact BRL Account cards and latest status", async () => {
  let synced = false;
  const run = {
    id: "run-1",
    status: "SUCCEEDED",
    startedAt: "2026-12-01T12:00:00.000Z",
    finishedAt: "2026-12-01T12:01:00.000Z",
    fetched: 2,
    inserted: 2,
    updated: 0,
    cancelled: 0,
    error: null,
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "/api/health")
      return Response.json({ status: "ok", database: "up" });
    if (url === "/api/categories") return Response.json({ categories: [] });
    if (url.startsWith("/api/transactions"))
      return Response.json({ transactions: [] });
    if (url === "/api/sync-runs" && init?.method === "POST") {
      synced = true;
      return Response.json(syncRunResponseSchema.parse({ syncRun: run }), {
        status: 201,
      });
    }
    if (url === "/api/sync-runs")
      return Response.json(
        syncRunsListResponseSchema.parse({ syncRuns: synced ? [run] : [] }),
      );
    if (url === "/api/accounts")
      return Response.json(
        accountsListResponseSchema.parse({
          accounts: synced
            ? [
                {
                  id: "a",
                  provider: "fixture",
                  externalId: "a",
                  name: "Inter Checking",
                  type: "CHECKING",
                  balanceMinorUnits: -12345,
                  currency: "BRL",
                  creditLimit: null,
                  lastSyncedAt: run.finishedAt,
                },
                {
                  id: "b",
                  provider: "fixture",
                  externalId: "b",
                  name: "Inter Card",
                  type: "CREDIT_CARD",
                  balanceMinorUnits: 9007199254740991,
                  currency: "BRL",
                  creditLimit: { minorUnits: 1000000, currency: "BRL" },
                  lastSyncedAt: run.finishedAt,
                },
              ]
            : [],
        }),
      );
    return new Response(null, { status: 404 });
  });
  render(<App />);
  expect(await screen.findByText("No Accounts synced yet.")).toBeDefined();
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "Sync Now" }));
  const section = await screen.findByRole("region", { name: "Accounts" });
  expect(await within(section).findByText("Inter Checking")).toBeDefined();
  expect(within(section).getByText(/123,45/).textContent).toMatch(
    /-R\$\s*123,45/,
  );
  expect(within(section).getByText(/90\.071\.992\.547\.409,91/)).toBeDefined();
  expect(within(section).getByText(/Credit limit:/)).toBeDefined();
  expect(await screen.findByText(/Last synced at/)).toBeDefined();
  expect(screen.getByText("SUCCEEDED")).toBeDefined();
});

it("disables Sync Now while syncing and displays a failed Sync Run", async () => {
  let release: ((response: Response) => void) | undefined;
  let failed = false;
  const run = {
    id: "failed-run",
    status: "FAILED",
    startedAt: "2026-12-01T12:00:00.000Z",
    finishedAt: "2026-12-01T12:01:00.000Z",
    fetched: 0,
    inserted: 0,
    updated: 0,
    cancelled: 0,
    error: "Sync failed. Verify your Open Finance connection and try again.",
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "/api/health")
      return Response.json({ status: "ok", database: "up" });
    if (url === "/api/categories") return Response.json({ categories: [] });
    if (url.startsWith("/api/transactions"))
      return Response.json({ transactions: [] });
    if (url === "/api/accounts")
      return Response.json(accountsListResponseSchema.parse({ accounts: [] }));
    if (url === "/api/sync-runs" && init?.method === "POST")
      return new Promise<Response>((resolve) => {
        release = resolve;
      });
    return Response.json(
      syncRunsListResponseSchema.parse({ syncRuns: failed ? [run] : [] }),
    );
  });
  render(<App />);
  await screen.findByText("No Accounts synced yet.");
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "Sync Now" }));
  expect(screen.getByRole("button", { name: "Syncing…" })).toHaveProperty(
    "disabled",
    true,
  );
  if (!release) throw new Error("Sync request was not started");
  failed = true;
  release(
    Response.json(syncRunResponseSchema.parse({ syncRun: run }), {
      status: 201,
    }),
  );
  expect(
    await within(screen.getByRole("region", { name: "Accounts" })).findByRole(
      "alert",
    ),
  ).toHaveProperty("textContent", run.error);
  expect(screen.getByRole("button", { name: "Sync Now" })).toHaveProperty(
    "disabled",
    false,
  );
});
