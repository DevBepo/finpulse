import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
  type Category,
  type CategoryRepository,
  DuplicateCategoryNameError,
} from "../../domain/category.js";
import type * as schema from "./schema.js";
import { categoriesTable } from "./schema.js";

export type AppDatabase = PostgresJsDatabase<typeof schema>;

function toDomainCategory(row: typeof categoriesTable.$inferSelect): Category {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    isSystem: row.isSystem,
  };
}

function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  if ("code" in error && error.code === "23505") {
    return true;
  }
  const cause = error.cause;
  return cause instanceof Error && "code" in cause && cause.code === "23505";
}

export function createDrizzleCategoryRepository(
  getDatabase: () => Promise<AppDatabase>,
): CategoryRepository {
  return {
    async listAll() {
      const db = await getDatabase();
      const rows = await db
        .select()
        .from(categoriesTable)
        .orderBy(
          asc(categoriesTable.isSystem),
          asc(sql`lower(${categoriesTable.name})`),
          asc(categoriesTable.id),
        );
      return rows.map(toDomainCategory);
    },

    async findById(id) {
      const db = await getDatabase();
      const [row] = await db
        .select()
        .from(categoriesTable)
        .where(eq(categoriesTable.id, id))
        .limit(1);
      return row ? toDomainCategory(row) : null;
    },

    async findByNormalizedName(normalizedName) {
      const db = await getDatabase();
      const [row] = await db
        .select()
        .from(categoriesTable)
        .where(sql`lower(btrim(${categoriesTable.name})) = ${normalizedName}`)
        .limit(1);
      return row ? toDomainCategory(row) : null;
    },

    async create({ name }) {
      const db = await getDatabase();
      try {
        const [inserted] = await db
          .insert(categoriesTable)
          .values({
            id: randomUUID(),
            slug: null,
            name,
            isSystem: false,
          })
          .returning();
        if (!inserted) {
          throw new Error("Failed to insert category");
        }
        return toDomainCategory(inserted);
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new DuplicateCategoryNameError(name);
        }
        throw error;
      }
    },

    async rename(id, name) {
      const db = await getDatabase();
      try {
        const [updated] = await db
          .update(categoriesTable)
          .set({
            name,
            updatedAt: sql`now()`,
          })
          .where(
            and(
              eq(categoriesTable.id, id),
              eq(categoriesTable.isSystem, false),
            ),
          )
          .returning();
        return updated ? toDomainCategory(updated) : null;
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new DuplicateCategoryNameError(name);
        }
        throw error;
      }
    },

    async delete(id) {
      const db = await getDatabase();
      const deleted = await db
        .delete(categoriesTable)
        .where(
          and(eq(categoriesTable.id, id), eq(categoriesTable.isSystem, false)),
        )
        .returning({ id: categoriesTable.id });
      return deleted.length > 0;
    },
  };
}
