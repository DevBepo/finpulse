import {
  accountsListResponseSchema,
  syncRunResponseSchema,
  syncRunsListResponseSchema,
} from "@finpulse/contracts";
import type { FastifyInstance } from "fastify";
import {
  type createSyncService,
  SyncConflictError,
  type SyncRun,
} from "../../domain/sync.js";

function serializeRun(run: SyncRun) {
  return {
    ...run,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
  };
}
export function registerSyncRoutes(
  app: FastifyInstance,
  service: ReturnType<typeof createSyncService>,
) {
  app.get("/api/accounts", async () =>
    accountsListResponseSchema.parse({
      accounts: (await service.listAccounts()).map((account) => ({
        ...account,
        lastSyncedAt: account.lastSyncedAt.toISOString(),
      })),
    }),
  );
  app.get("/api/sync-runs", async () =>
    syncRunsListResponseSchema.parse({
      syncRuns: (await service.listRuns()).map(serializeRun),
    }),
  );
  app.post("/api/sync-runs", async (_request, reply) => {
    try {
      const run = await service.sync();
      return reply
        .code(201)
        .send(syncRunResponseSchema.parse({ syncRun: serializeRun(run) }));
    } catch (error) {
      if (error instanceof SyncConflictError)
        return reply
          .code(409)
          .send({ code: "SYNC_RUNNING", message: error.message });
      throw error;
    }
  });
}
