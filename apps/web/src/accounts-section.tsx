import {
  accountsListResponseSchema,
  syncRunResponseSchema,
  syncRunsListResponseSchema,
} from "@finpulse/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { readCategoryApiError } from "./categories-api.js";

function formatMoney(minorUnits: number, currency: string): string {
  const amount = BigInt(minorUnits);
  const magnitude = amount < 0n ? -amount : amount;
  const fraction = String(magnitude % 100n).padStart(2, "0");
  const parts = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).formatToParts(magnitude / 100n);
  return `${amount < 0n ? "-" : ""}${parts.map((part) => (part.type === "fraction" ? fraction : part.value)).join("")}`;
}
async function getJson(url: string) {
  const response = await fetch(url);
  if (!response.ok)
    throw await readCategoryApiError(
      response,
      "Unable to load sync data. Try again.",
    );
  return response.json();
}
export function AccountsSection() {
  const client = useQueryClient();
  const accounts = useQuery({
    queryKey: ["accounts"],
    queryFn: async () =>
      accountsListResponseSchema.parse(await getJson("/api/accounts")).accounts,
  });
  const runs = useQuery({
    queryKey: ["sync-runs"],
    refetchInterval: (query) =>
      query.state.data?.[0]?.status === "RUNNING" ? 1000 : false,
    queryFn: async () =>
      syncRunsListResponseSchema.parse(await getJson("/api/sync-runs"))
        .syncRuns,
  });
  const sync = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/sync-runs", { method: "POST" });
      if (!response.ok)
        throw await readCategoryApiError(
          response,
          "Unable to sync. Try again.",
        );
      return syncRunResponseSchema.parse(await response.json()).syncRun;
    },
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["accounts"] }),
        client.invalidateQueries({ queryKey: ["sync-runs"] }),
        client.invalidateQueries({ queryKey: ["transactions"] }),
        client.invalidateQueries({ queryKey: ["summary"] }),
      ]);
    },
  });
  const latest = runs.data?.[0];
  useEffect(() => {
    if (latest && latest.status !== "RUNNING") {
      void client.invalidateQueries({ queryKey: ["accounts"] });
      void client.invalidateQueries({ queryKey: ["transactions"] });
      void client.invalidateQueries({ queryKey: ["summary"] });
    }
  }, [client, latest]);
  const succeeded = runs.data?.find((run) => run.status === "SUCCEEDED");
  const error = sync.error ?? accounts.error ?? runs.error;
  return (
    <section
      aria-labelledby="accounts-heading"
      className="rounded-2xl border border-[#d6e1db] bg-white p-6 shadow-sm"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2
          id="accounts-heading"
          className="text-lg font-semibold text-[#182b25]"
        >
          Accounts
        </h2>
        <button
          type="button"
          disabled={sync.isPending || latest?.status === "RUNNING"}
          onClick={() => sync.mutate()}
          className="rounded-xl bg-[#182b25] px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
        >
          {sync.isPending ? "Syncing…" : "Sync Now"}
        </button>
      </div>
      <div aria-live="polite" className="mb-4 text-sm text-[#384841]">
        {succeeded?.finishedAt ? (
          <p>
            Last synced at {new Date(succeeded.finishedAt).toLocaleString()}
          </p>
        ) : (
          <p>No successful sync yet.</p>
        )}
        {latest && (
          <p>
            Latest Sync Run: <strong>{latest.status}</strong>
          </p>
        )}
        {latest?.status === "FAILED" && (
          <p role="alert">{latest.error ?? "Sync failed. Please try again."}</p>
        )}
        {error && <p role="alert">{error.message}</p>}
      </div>
      {accounts.isPending ? (
        <p>Loading Accounts…</p>
      ) : accounts.data?.length === 0 ? (
        <p>No Accounts synced yet.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {accounts.data?.map((account) => (
            <li
              key={account.id}
              className="rounded-xl border border-[#d6e1db] p-4"
            >
              <h3 className="font-semibold">{account.name}</h3>
              <p className="text-sm">
                {account.type === "CHECKING"
                  ? "Checking Account"
                  : "Credit Card"}
              </p>
              <p className="mt-2 text-2xl font-semibold">
                {formatMoney(account.balanceMinorUnits, account.currency)}
              </p>
              {account.creditLimit && (
                <p className="text-sm">
                  Credit limit:{" "}
                  {formatMoney(
                    account.creditLimit.minorUnits,
                    account.creditLimit.currency,
                  )}
                </p>
              )}
              <p className="mt-2 text-xs">
                Snapshot at {new Date(account.lastSyncedAt).toLocaleString()}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
