import { summaryQuerySchema, summaryResponseSchema } from "@finpulse/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";

export const SUMMARY_QUERY_KEY = ["summary"] as const;

export function formatSummaryMoney(minorUnits: number): string {
  const amount = BigInt(minorUnits);
  const absolute = amount < 0n ? -amount : amount;
  const whole = new Intl.NumberFormat("pt-BR", {
    maximumFractionDigits: 0,
  }).format(absolute / 100n);
  return `${amount < 0n ? "-" : ""}R$ ${whole},${String(absolute % 100n).padStart(2, "0")}`;
}

function currentMonth() {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  return `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}`;
}

export function SummarySection({
  initialMonth = currentMonth(),
}: {
  initialMonth?: string;
} = {}) {
  const [month, setMonth] = useState(initialMonth);
  const validMonth = summaryQuerySchema.safeParse({ month }).success;
  const query = useQuery({
    queryKey: [...SUMMARY_QUERY_KEY, month],
    enabled: validMonth,
    queryFn: async ({ signal }) => {
      const response = await fetch(
        `/api/summary?month=${encodeURIComponent(month)}`,
        { signal },
      );
      if (!response.ok)
        throw new Error("Unable to load monthly summary. Try again.");
      const parsed = summaryResponseSchema.safeParse(await response.json());
      if (!parsed.success)
        throw new Error("Unable to load monthly summary. Try again.");
      return parsed.data;
    },
  });
  const summary = query.data;
  return (
    <section
      aria-labelledby="summary-heading"
      className="rounded-2xl border border-[#d6e1db] bg-white p-6 shadow-sm"
    >
      <h2 id="summary-heading" className="mb-3 text-lg font-semibold">
        Monthly summary
      </h2>
      <label className="flex items-center gap-3">
        Summary month
        <input
          type="month"
          value={month}
          min="0001-01"
          max="9999-12"
          onChange={(event) => setMonth(event.target.value)}
          className="rounded border p-2"
        />
      </label>
      {!validMonth && <p>Select a valid month.</p>}
      {query.isLoading && <p role="status">Loading monthly summary…</p>}
      {query.isError && (
        <p role="alert">
          {query.error.message}{" "}
          <button type="button" onClick={() => void query.refetch()}>
            Retry summary
          </button>
        </p>
      )}
      {validMonth && summary && (
        <>
          <dl className="my-5 grid gap-4 sm:grid-cols-3">
            {[
              ["Income", summary.totalIncome],
              ["Expenses", summary.totalExpenses],
              ["Net Cashflow", summary.netCashflow],
            ].map(([label, amount]) => (
              <div key={label} className="rounded-xl bg-[#edf0ef] p-3">
                <dt>{label}</dt>
                <dd className="font-semibold">
                  {formatSummaryMoney(Number(amount))}
                </dd>
              </div>
            ))}
          </dl>
          {summary.categories.length === 0 && summary.totalIncome === 0 ? (
            <p>No posted income or spending in this month.</p>
          ) : summary.categories.length === 0 ? (
            <p>No posted spending in this month.</p>
          ) : (
            <>
              <table className="w-full text-left">
                <caption>Net spending by Category</caption>
                <thead>
                  <tr>
                    <th scope="col">Category</th>
                    <th scope="col">Net spending</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.categories.map((category) => (
                    <tr key={category.categoryId}>
                      <th scope="row">{category.categoryName}</th>
                      <td>{formatSummaryMoney(category.netSpending)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="my-3 text-sm">
                Refunds reduce spending. Negative amounts mean refunds exceeded
                expenses.
              </p>
              <div
                aria-label="Category net spending chart; exact amounts appear in the table"
                role="img"
                className="mt-4 h-72 w-full"
              >
                <ResponsiveContainer
                  width="100%"
                  height="100%"
                  initialDimension={{ width: 600, height: 288 }}
                >
                  <BarChart
                    data={summary.categories}
                    margin={{ left: 15, right: 15, top: 15, bottom: 25 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="categoryName" />
                    <YAxis
                      tickFormatter={(value) =>
                        formatSummaryMoney(Math.round(Number(value)))
                      }
                      width={110}
                    />
                    <ReferenceLine y={0} stroke="#384841" />
                    <Bar
                      dataKey="netSpending"
                      fill="#26735a"
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
