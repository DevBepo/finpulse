import {
  type HealthResponse,
  healthResponseSchema,
  healthStatusCodes,
} from "@finpulse/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AccountsSection } from "./accounts-section.js";
import { CategoriesSection } from "./categories-section.js";
import { LedgerSection } from "./ledger-section.js";
import { SummarySection } from "./summary-section.js";

type HealthState = HealthResponse["status"] | "checking" | "unreachable";

const HEALTH_REQUEST_TIMEOUT_MS = 5_000;

const healthLabels = {
  checking: { api: "Checking…", database: "Checking…" },
  ok: { api: "Online", database: "Connected" },
  unavailable: { api: "Online", database: "Disconnected" },
  unreachable: { api: "Unreachable", database: "Unknown" },
};

export function createAppQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

export function App({ queryClient }: { queryClient?: QueryClient } = {}) {
  const [defaultQueryClient] = useState(createAppQueryClient);
  const activeQueryClient = queryClient ?? defaultQueryClient;
  const [health, setHealth] = useState<HealthState>("checking");

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(),
      HEALTH_REQUEST_TIMEOUT_MS,
    );

    void fetch("/api/health", { signal: controller.signal })
      .then(async (response) => {
        const { status } = healthResponseSchema.parse(await response.json());
        if (response.status !== healthStatusCodes[status]) {
          throw new Error("Unexpected health response");
        }
        if (active) {
          setHealth(status);
        }
      })
      .catch(() => {
        if (active) {
          setHealth("unreachable");
        }
      })
      .finally(() => {
        clearTimeout(timeoutId);
      });

    return () => {
      active = false;
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, []);

  const { api, database } = healthLabels[health];

  return (
    <QueryClientProvider client={activeQueryClient}>
      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-5 py-12">
        <header>
          <h1 className="text-4xl font-bold tracking-tight text-[#182b25]">
            FinPulse
          </h1>
        </header>

        <section
          aria-labelledby="health-heading"
          data-health={health}
          className="rounded-2xl border border-[#d6e1db] bg-white p-6 shadow-sm"
        >
          <h2
            id="health-heading"
            className="mb-3 text-lg font-semibold text-[#182b25]"
          >
            System health
          </h2>
          <dl aria-live="polite" className="divide-y divide-[#e4ebe7]">
            <div className="flex flex-wrap items-center justify-between gap-2 py-3">
              <dt className="font-semibold">API</dt>
              <dd className="api-status rounded-full bg-[#edf0ef] px-2.5 py-1 text-sm text-[#384841]">
                {api}
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-3">
              <dt className="font-semibold">PostgreSQL</dt>
              <dd className="database-status rounded-full bg-[#edf0ef] px-2.5 py-1 text-sm text-[#384841]">
                {database}
              </dd>
            </div>
          </dl>
        </section>

        <AccountsSection />
        <SummarySection />
        <LedgerSection />
        <CategoriesSection />
      </main>
    </QueryClientProvider>
  );
}
