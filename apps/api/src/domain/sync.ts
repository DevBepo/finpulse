import { toAccountingDate } from "./accounting-date.js";
import {
  type OpenFinanceProvider,
  OpenFinanceProviderError,
  type ProviderAccount,
  type ProviderTransaction,
} from "./open-finance.js";

export class SyncConflictError extends Error {
  constructor() {
    super(
      "A Sync Run is already running. Wait for it to finish and try again.",
    );
  }
}

export type SyncCounts = {
  fetched: number;
  inserted: number;
  updated: number;
  cancelled: number;
};
export type SyncRun = SyncCounts & {
  id: string;
  startedAt: Date;
  finishedAt: Date | null;
  status: "RUNNING" | "SUCCEEDED" | "FAILED";
  error: string | null;
};
export type Account = ProviderAccount & { id: string; lastSyncedAt: Date };
export type ReconciledTransaction = ProviderTransaction & {
  accountingDate: string;
};
export interface SyncRepository {
  start(startedAt: Date): Promise<SyncRun>;
  lastSucceededAt(): Promise<Date | null>;
  reconcile(
    account: ProviderAccount,
    transactions: ReconciledTransaction[],
    syncedAt: Date,
    window: { from: Date; to: Date },
    runId: string,
  ): Promise<SyncCounts>;
  finish(
    id: string,
    status: "SUCCEEDED" | "FAILED",
    counts: SyncCounts,
    finishedAt: Date,
    error: string | null,
  ): Promise<SyncRun>;
  listRuns(): Promise<SyncRun[]>;
  listAccounts(): Promise<Account[]>;
}
export function syncWindowStart(now: Date, lastSucceededAt: Date | null): Date {
  return new Date(
    (lastSucceededAt ?? now).getTime() -
      (lastSucceededAt ? 15 : 90) * 86_400_000,
  );
}
function syncFailureMessage(error: unknown): string {
  // Select trusted copy by code; provider messages and causes may contain credentials or payloads.
  if (error instanceof OpenFinanceProviderError) {
    switch (error.code) {
      case "CONSENT_EXPIRED":
        return "Open Finance consent needs renewal. Renew your Banco Inter connection in Meu Pluggy and try syncing again.";
      case "AUTHENTICATION_FAILED":
        return "Meu Pluggy authentication failed. Verify PLUGGY_CLIENT_ID and PLUGGY_CLIENT_SECRET in backend configuration.";
      case "ITEM_NOT_FOUND":
        return "Meu Pluggy connection was not found. Verify PLUGGY_ITEM_ID in backend configuration.";
      case "RATE_LIMITED":
        return "Meu Pluggy rate limit reached. Wait a moment and try syncing again.";
      case "PROVIDER_UNAVAILABLE":
        return "Meu Pluggy is temporarily unavailable. Try syncing again shortly.";
    }
  }
  return "Sync failed. Verify your Open Finance connection and try again.";
}
export function createSyncService(
  repository: SyncRepository,
  provider: OpenFinanceProvider,
  timeZone = "America/Sao_Paulo",
) {
  return {
    listAccounts: () => repository.listAccounts(),
    listRuns: () => repository.listRuns(),
    async sync(): Promise<SyncRun> {
      const startedAt = new Date();
      const run = await repository.start(startedAt);
      const counts: SyncCounts = {
        fetched: 0,
        inserted: 0,
        updated: 0,
        cancelled: 0,
      };
      try {
        const from = syncWindowStart(
          startedAt,
          await repository.lastSucceededAt(),
        );
        for (const account of await provider.fetchAccounts()) {
          const transactions = await provider.fetchTransactions({
            accountExternalId: account.externalId,
            accountType: account.type,
            from,
            to: startedAt,
          });
          const reconciled = transactions.map((transaction) => {
            if (
              transaction.provider !== account.provider ||
              transaction.accountExternalId !== account.externalId
            )
              throw new Error(
                "Provider returned a Transaction belonging to a different Account.",
              );
            return {
              ...transaction,
              accountingDate: toAccountingDate(
                transaction.occurredAt,
                timeZone,
              ),
            };
          });
          const result = await repository.reconcile(
            account,
            reconciled,
            new Date(),
            { from, to: startedAt },
            run.id,
          );
          counts.fetched += result.fetched;
          counts.inserted += result.inserted;
          counts.updated += result.updated;
          counts.cancelled += result.cancelled;
        }
        return await repository.finish(
          run.id,
          "SUCCEEDED",
          counts,
          new Date(),
          null,
        );
      } catch (error) {
        return repository.finish(
          run.id,
          "FAILED",
          counts,
          new Date(),
          syncFailureMessage(error),
        );
      }
    },
  };
}
