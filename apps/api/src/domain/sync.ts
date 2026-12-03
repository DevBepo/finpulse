import { toAccountingDate } from "./accounting-date.js";
import type {
  OpenFinanceProvider,
  ProviderAccount,
  ProviderTransaction,
} from "./open-finance.js";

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
          );
          counts.fetched += result.fetched;
          counts.inserted += result.inserted;
          counts.updated += result.updated;
        }
        return await repository.finish(
          run.id,
          "SUCCEEDED",
          counts,
          new Date(),
          null,
        );
      } catch {
        return repository.finish(
          run.id,
          "FAILED",
          counts,
          new Date(),
          "Sync failed. Verify your Open Finance connection and try again.",
        );
      }
    },
  };
}
