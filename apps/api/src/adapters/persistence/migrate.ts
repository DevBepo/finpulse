import { randomUUID } from "node:crypto";
import { type SQL, sql } from "drizzle-orm";
import { DEFAULT_CATEGORIES } from "../../domain/category.js";
import { migrateSync } from "./sync-migrate.js";

export interface SqlExecutor {
  execute(query: SQL): Promise<unknown>;
}

export async function seedDefaultCategories(db: SqlExecutor): Promise<void> {
  const valueTuples = DEFAULT_CATEGORIES.map(
    (seed) =>
      sql`(${randomUUID()}, ${seed.slug}, ${seed.name}, ${seed.isSystem})`,
  );

  await db.execute(sql`
    INSERT INTO categories (id, slug, name, is_system)
    VALUES ${sql.join(valueTuples, sql`, `)}
    ON CONFLICT DO NOTHING
  `);
}

export async function migrateDatabase(db: SqlExecutor): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS categories (
      id text PRIMARY KEY,
      slug text UNIQUE,
      name text NOT NULL CHECK (btrim(name) <> ''),
      is_system boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS categories_name_lower_trim_uidx
    ON categories (lower(btrim(name)))
  `);

  await seedDefaultCategories(db);
  await migrateSync(db);
}
