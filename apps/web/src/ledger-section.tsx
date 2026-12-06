import {
  accountsListResponseSchema,
  type CategoryDto,
  type TransactionDto,
  type TransactionsQuery,
  transactionKindSchema,
  transactionsListResponseSchema,
  transactionsQuerySchema,
  type UpdateTransactionRequest,
} from "@finpulse/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { fetchCategories, readCategoryApiError } from "./categories-api.js";
import { CATEGORIES_QUERY_KEY } from "./categories-section.js";
import { formatMoney } from "./format-money.js";
import { SUMMARY_QUERY_KEY } from "./summary-section.js";

const kindLabels = {
  INCOME: "Income",
  EXPENSE: "Expense",
  REFUND: "Refund",
  INTERNAL_TRANSFER: "Internal Transfer",
};
const kindStyles = {
  INCOME: "bg-emerald-100 text-emerald-900",
  EXPENSE: "bg-rose-100 text-rose-900",
  REFUND: "bg-sky-100 text-sky-900",
  INTERNAL_TRANSFER: "bg-slate-100 text-slate-800",
};
async function getJson(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok)
    throw await readCategoryApiError(
      response,
      "Unable to load Transactions. Try again.",
    );
  return response.json();
}

function LedgerRow({
  transaction: t,
  categories,
}: {
  transaction: TransactionDto;
  categories: CategoryDto[];
}) {
  const queryClient = useQueryClient();
  const update = useMutation({
    mutationFn: async (patch: UpdateTransactionRequest) => {
      const response = await fetch(
        `/api/transactions/${encodeURIComponent(t.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        },
      );
      if (!response.ok)
        throw await readCategoryApiError(
          response,
          "Unable to update Transaction. Try again.",
        );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["transactions"] }),
        queryClient.invalidateQueries({ queryKey: SUMMARY_QUERY_KEY }),
      ]);
    },
  });
  const pending = update.isPending ? update.variables : undefined;
  return (
    <tr className="border-t border-[#e4ebe7]">
      <td className="whitespace-nowrap px-3 py-4">
        <time dateTime={t.accountingDate}>{t.accountingDate}</time>
      </td>
      <td className="px-3 py-4">
        <p className="font-medium">{t.description}</p>
        <div className="mt-1 flex gap-2">
          {t.status === "PENDING" && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">
              Pending
            </span>
          )}
          {t.installmentNumber !== null && t.totalInstallments !== null && (
            <span
              className="rounded-full bg-violet-100 px-2 py-0.5 text-xs text-violet-900"
              title="Installment progress"
            >
              {t.installmentNumber}/{t.totalInstallments}
            </span>
          )}
        </div>
        {update.error && (
          <p className="mt-1 text-xs text-rose-900" role="alert">
            {update.error.message}
          </p>
        )}
      </td>
      <td className="px-3 py-4">
        <p>{t.accountName}</p>
        <p className="text-xs text-[#52655e]">
          {t.accountType === "CHECKING" ? "Checking Account" : "Credit Card"}
        </p>
      </td>
      <td className="px-3 py-4">
        <select
          aria-label="Change Category"
          className="max-w-44 rounded-md border border-[#d6e1db] bg-white px-2 py-1"
          disabled={update.isPending || categories.length === 0}
          value={pending?.categoryId ?? t.categoryId}
          onChange={(event) =>
            update.mutate({ categoryId: event.currentTarget.value })
          }
        >
          {!categories.some(({ id }) => id === t.categoryId) && (
            <option value={t.categoryId}>{t.categoryName}</option>
          )}
          {categories.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </td>
      <td className="px-3 py-4">
        <select
          aria-label="Change kind"
          className={`whitespace-nowrap rounded-full px-2 py-1 text-xs font-medium ${kindStyles[t.kind]}`}
          disabled={update.isPending}
          value={pending?.kind ?? t.kind}
          onChange={(event) =>
            update.mutate({
              kind: transactionKindSchema.parse(event.currentTarget.value),
            })
          }
        >
          {transactionKindSchema.options.map((kind) => (
            <option key={kind} value={kind}>
              {kindLabels[kind]}
            </option>
          ))}
        </select>
      </td>
      <td className="whitespace-nowrap px-3 py-4 text-right font-medium tabular-nums">
        {formatMoney(t.amountMinorUnits, t.currency)}
      </td>
    </tr>
  );
}

export function LedgerSection() {
  const [filters, setFilters] = useState<TransactionsQuery>({});
  function updateFilter(key: keyof TransactionsQuery, value: string) {
    setFilters((previous) => {
      const next = { ...previous };
      if (value) next[key] = value;
      else delete next[key];
      return next;
    });
  }
  const categories = useQuery({
    queryKey: CATEGORIES_QUERY_KEY,
    queryFn: ({ signal }) => fetchCategories(signal),
  });
  const accounts = useQuery({
    queryKey: ["accounts"],
    queryFn: async ({ signal }) =>
      accountsListResponseSchema.parse(await getJson("/api/accounts", signal))
        .accounts,
  });
  const transactions = useQuery({
    queryKey: ["transactions", filters],
    queryFn: async ({ signal }) => {
      const parsed = transactionsQuerySchema.parse(filters);
      const query = new URLSearchParams(parsed).toString();
      const result = transactionsListResponseSchema.safeParse(
        await getJson(`/api/transactions${query ? `?${query}` : ""}`, signal),
      );
      if (!result.success)
        throw new Error(
          "Unable to load Transactions. The server returned invalid data. Try again.",
        );
      return result.data.transactions;
    },
  });
  const error = transactions.error ?? accounts.error ?? categories.error;
  return (
    <section
      aria-labelledby="ledger-heading"
      className="rounded-2xl border border-[#d6e1db] bg-white p-6 shadow-sm"
    >
      <h2
        id="ledger-heading"
        className="mb-4 text-lg font-semibold text-[#182b25]"
      >
        Unified Ledger
      </h2>
      <div className="mb-5 grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">
          Month
          <input
            type="month"
            min="0001-01"
            max="9999-12"
            value={filters.month ?? ""}
            onChange={(event) => updateFilter("month", event.target.value)}
            className="rounded-lg border border-[#d6e1db] px-3 py-2"
          />
        </label>
        <label className="grid gap-1 text-sm">
          Account
          <select
            value={filters.accountId ?? ""}
            onChange={(event) => updateFilter("accountId", event.target.value)}
            className="rounded-lg border border-[#d6e1db] px-3 py-2"
          >
            <option value="">All Accounts</option>
            {accounts.data?.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Category
          <select
            value={filters.categoryId ?? ""}
            onChange={(event) => updateFilter("categoryId", event.target.value)}
            className="rounded-lg border border-[#d6e1db] px-3 py-2"
          >
            <option value="">All Categories</option>
            {categories.data?.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Description search
          <input
            type="search"
            value={filters.search ?? ""}
            onChange={(event) => updateFilter("search", event.target.value)}
            placeholder="Search descriptions"
            className="rounded-lg border border-[#d6e1db] px-3 py-2"
          />
        </label>
      </div>
      <button
        type="button"
        onClick={() => setFilters({})}
        className="mb-4 rounded-lg border border-[#d6e1db] px-3 py-2 text-sm"
      >
        Clear filters
      </button>
      {error && (
        <div className="mb-4 rounded-lg bg-amber-50 p-3 text-sm">
          <p role="alert">{error.message}</p>
          <button
            type="button"
            onClick={() => {
              void transactions.refetch();
              void accounts.refetch();
              void categories.refetch();
            }}
            className="mt-2 underline"
          >
            Retry ledger
          </button>
        </div>
      )}
      {transactions.isPending ? (
        <p role="status">Loading Transactions…</p>
      ) : transactions.data?.length === 0 ? (
        <p role="status">No Transactions match your filters.</p>
      ) : (
        transactions.data && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">
                Transactions ordered by Accounting Date, newest first
              </caption>
              <thead>
                <tr>
                  {[
                    "Accounting Date",
                    "Description",
                    "Account",
                    "Category",
                    "Kind",
                    "Amount",
                  ].map((label) => (
                    <th key={label} scope="col" className="px-3 py-2">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {transactions.data.map((transaction) => (
                  <LedgerRow
                    key={transaction.id}
                    transaction={transaction}
                    categories={categories.data ?? []}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </section>
  );
}
