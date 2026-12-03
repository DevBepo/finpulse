import { summaryResponseSchema } from "@finpulse/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CategoriesSection } from "../src/categories-section.js";
import { SummarySection } from "../src/summary-section.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("refreshes summary category names after a category rename", async () => {
  let name = "Food";
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const category = () => ({
      id: "food",
      name,
      slug: "food",
      isSystem: false,
    });
    if (input === "/api/categories/food" && init?.method === "PATCH") {
      name = JSON.parse(String(init.body)).name;
      return Response.json({ category: category() });
    }
    if (input === "/api/categories")
      return Response.json({ categories: [category()] });
    return Response.json(
      summaryResponseSchema.parse({
        month: "2026-10",
        currency: "BRL",
        totalIncome: 0,
        totalExpenses: 101,
        netCashflow: -101,
        categories: [
          { categoryId: "food", categoryName: name, netSpending: 101 },
        ],
      }),
    );
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <SummarySection initialMonth="2026-10" />
      <CategoriesSection />
    </QueryClientProvider>,
  );
  await screen.findByRole("rowheader", { name: "Food" });
  fireEvent.click(await screen.findByRole("button", { name: "Rename Food" }));
  fireEvent.change(screen.getByLabelText("Category name for Food"), {
    target: { value: "Groceries" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(
    await screen.findByRole("rowheader", { name: "Groceries" }),
  ).toBeDefined();
});

it("shows an actionable error and recovers when the user retries", async () => {
  let failed = true;
  vi.stubGlobal("fetch", async () =>
    failed
      ? new Response(null, { status: 503 })
      : Response.json(
          summaryResponseSchema.parse({
            month: "2026-10",
            currency: "BRL",
            totalIncome: 0,
            totalExpenses: 0,
            netCashflow: 0,
            categories: [],
          }),
        ),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <SummarySection initialMonth="2026-10" />
    </QueryClientProvider>,
  );
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Unable to load monthly summary",
  );
  failed = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry summary" }));
  expect(
    await screen.findByText("No posted income or spending in this month."),
  ).toBeDefined();
});

it("shows exact BRL KPIs and negative refund categories, switches months and shows empty totals", async () => {
  vi.stubGlobal("fetch", async (input: string) => {
    const month = new URL(input, "http://localhost").searchParams.get("month");
    return Response.json(
      summaryResponseSchema.parse(
        month === "2026-10"
          ? {
              month,
              currency: "BRL",
              totalIncome: 9007199254740991,
              totalExpenses: 0,
              netCashflow: 9007199254740991,
              categories: [
                { categoryId: "food", categoryName: "Food", netSpending: -101 },
                {
                  categoryId: "health",
                  categoryName: "Health",
                  netSpending: 101,
                },
              ],
            }
          : {
              month,
              currency: "BRL",
              totalIncome: 0,
              totalExpenses: 0,
              netCashflow: 0,
              categories: [],
            },
      ),
    );
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <SummarySection initialMonth="2026-10" />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("rowheader", { name: "Food" })).toBeDefined();
  expect(screen.getAllByText(/90\.071\.992\.547\.409,91/).length).toBe(2);
  expect(
    within(screen.getByRole("table")).getByText(/-R\$\s1,01/),
  ).toBeDefined();
  fireEvent.change(screen.getByLabelText("Summary month"), {
    target: { value: "2026-09" },
  });
  expect(
    await screen.findByText("No posted income or spending in this month."),
  ).toBeDefined();
  expect(screen.queryByText("Food")).toBeNull();
  expect(screen.getAllByText(/R\$\s0,00/)).toHaveLength(3);
});
