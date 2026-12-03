import Fastify from "fastify";
import { registerCategoryRoutes } from "./adapters/http/categories.js";
import { registerHealthRoute } from "./adapters/http/health.js";
import { createDrizzleCategoryRepository } from "./adapters/persistence/category-repository.js";
import { createPostgres } from "./adapters/persistence/postgres.js";
import { createCategoryService } from "./domain/category.js";

export function createApp({
  databaseUrl,
  logger = false,
  healthCheckTimeoutMs,
}: {
  databaseUrl: string;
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

  return app;
}
