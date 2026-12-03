import Fastify from "fastify";
import { registerCategoryRoutes } from "./adapters/http/categories.js";
import { registerHealthRoute } from "./adapters/http/health.js";
import { registerSummaryRoutes } from "./adapters/http/summary.js";
import { registerSyncRoutes } from "./adapters/http/sync.js";
import { registerTransactionRoutes } from "./adapters/http/transactions.js";
import { createDrizzleCategoryRepository } from "./adapters/persistence/category-repository.js";
import { createLedgerRepository } from "./adapters/persistence/ledger-repository.js";
import { createPostgres } from "./adapters/persistence/postgres.js";
import { createSummaryRepository } from "./adapters/persistence/summary-repository.js";
import { createSyncRepository } from "./adapters/persistence/sync-repository.js";
import { createMockPluggyProvider } from "./adapters/pluggy/mock-provider.js";
import { createCategoryService } from "./domain/category.js";
import { createLedgerService } from "./domain/ledger.js";
import type { OpenFinanceProvider } from "./domain/open-finance.js";
import { createSyncService } from "./domain/sync.js";

export function createApp({
  databaseUrl,
  logger = false,
  healthCheckTimeoutMs,
  provider = createMockPluggyProvider(),
  timeZone = "America/Sao_Paulo",
  syncStaleLockTimeoutMs = 600_000,
}: {
  databaseUrl: string;
  provider?: OpenFinanceProvider;
  timeZone?: string;
  syncStaleLockTimeoutMs?: number;
  logger?: boolean;
  healthCheckTimeoutMs?: number;
}) {
  const app = Fastify({ logger });
  const database = createPostgres(databaseUrl, { healthCheckTimeoutMs });
  const categoryRepository = createDrizzleCategoryRepository(
    database.getDatabase,
  );
  const categoryService = createCategoryService(categoryRepository);

  app.addHook("onClose", database.close);
  registerHealthRoute(app, database.checkConnection);
  registerCategoryRoutes(app, categoryService);
  registerTransactionRoutes(
    app,
    createLedgerService(createLedgerRepository(database.getDatabase)),
  );
  registerSummaryRoutes(app, createSummaryRepository(database.getDatabase));
  registerSyncRoutes(
    app,
    createSyncService(
      createSyncRepository(database.getDatabase, syncStaleLockTimeoutMs),
      provider,
      timeZone,
    ),
  );

  return app;
}
