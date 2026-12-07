import {
  apiErrorResponseSchema,
  categoriesListResponseSchema,
  categoryResponseSchema,
} from "@finpulse/contracts";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeEach, expect, it } from "vitest";
import { migrateDatabase } from "../src/adapters/persistence/migrate.js";
import { createApp } from "../src/app.js";

function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      "Set TEST_DATABASE_URL and start PostgreSQL with Docker Compose",
    );
  }
  const parsed = URL.parse(url);
  if (
    !parsed ||
    (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:")
  ) {
    throw new Error("TEST_DATABASE_URL must be a valid PostgreSQL URL");
  }
  const hasDatabaseOverride = [...parsed.searchParams.keys()].some((key) => {
    const normalized = key.toLowerCase();
    return normalized === "database" || normalized === "db";
  });
  if (hasDatabaseOverride || !parsed.pathname.endsWith("_test")) {
    throw new Error(
      "TEST_DATABASE_URL must target a dedicated *_test database without query overrides",
    );
  }
  return parsed.href;
}

const databaseUrl = testDatabaseUrl();
const adminClient = postgres(databaseUrl, { max: 1, onnotice: () => {} });
const adminDb = drizzle(adminClient);

beforeEach(async () => {
  await migrateDatabase(adminDb);
  await adminDb.execute(sql`TRUNCATE TABLE categories CASCADE`);
  await migrateDatabase(adminDb);
});

afterAll(async () => {
  await adminClient.end({ timeout: 5 });
});

it("idempotently seeds the 10 default English Categories and lists them via GET /api/categories", async () => {
  const app = createApp({ databaseUrl });

  try {
    const firstResponse = await app.inject({
      method: "GET",
      url: "/api/categories",
    });

    expect(firstResponse.statusCode).toBe(200);
    const firstBody = categoriesListResponseSchema.parse(firstResponse.json());

    expect(
      firstBody.categories.map(({ slug, name, isSystem }) => ({
        slug,
        name,
        isSystem,
      })),
    ).toEqual([
      { slug: "food", name: "Food", isSystem: false },
      { slug: "health", name: "Health", isSystem: false },
      { slug: "housing", name: "Housing", isSystem: false },
      { slug: "leisure", name: "Leisure", isSystem: false },
      { slug: "other", name: "Other", isSystem: false },
      { slug: "salary", name: "Salary", isSystem: false },
      { slug: "shopping", name: "Shopping", isSystem: false },
      { slug: "subscriptions", name: "Subscriptions", isSystem: false },
      { slug: "transport", name: "Transport", isSystem: false },
      { slug: "uncategorized", name: "Uncategorized", isSystem: true },
    ]);

    await migrateDatabase(adminDb);
    await migrateDatabase(adminDb);

    const secondResponse = await app.inject({
      method: "GET",
      url: "/api/categories",
    });
    expect(secondResponse.statusCode).toBe(200);
    const secondBody = categoriesListResponseSchema.parse(
      secondResponse.json(),
    );
    expect(secondBody.categories).toEqual(firstBody.categories);
  } finally {
    await app.close();
  }
});

it("creates custom Categories via POST /api/categories and rejects invalid or case-insensitive duplicate names", async () => {
  const app = createApp({ databaseUrl });

  try {
    const createResponse = await app.inject({
      method: "POST",
      url: "/api/categories",
      payload: { name: "  Pets  " },
    });

    expect(createResponse.statusCode).toBe(201);
    const { category } = categoryResponseSchema.parse(createResponse.json());
    expect(category).toMatchObject({
      slug: null,
      name: "Pets",
      isSystem: false,
    });

    const listResponse = await app.inject({
      method: "GET",
      url: "/api/categories",
    });
    const { categories } = categoriesListResponseSchema.parse(
      listResponse.json(),
    );
    expect(categories).toContainEqual(category);

    const duplicateSeedResponse = await app.inject({
      method: "POST",
      url: "/api/categories",
      payload: { name: "  fOoD  " },
    });
    expect(duplicateSeedResponse.statusCode).toBe(409);
    expect(
      apiErrorResponseSchema.parse(duplicateSeedResponse.json()),
    ).toMatchObject({
      code: "CATEGORY_NAME_CONFLICT",
    });

    const duplicateCustomResponse = await app.inject({
      method: "POST",
      url: "/api/categories",
      payload: { name: " pEtS " },
    });
    expect(duplicateCustomResponse.statusCode).toBe(409);
    expect(
      apiErrorResponseSchema.parse(duplicateCustomResponse.json()),
    ).toMatchObject({
      code: "CATEGORY_NAME_CONFLICT",
    });

    const blankResponse = await app.inject({
      method: "POST",
      url: "/api/categories",
      payload: { name: "   " },
    });
    expect(blankResponse.statusCode).toBe(400);
    expect(apiErrorResponseSchema.parse(blankResponse.json())).toMatchObject({
      code: "INVALID_CATEGORY_NAME",
    });

    const malformedResponse = await app.inject({
      method: "POST",
      url: "/api/categories",
      payload: {},
    });
    expect(malformedResponse.statusCode).toBe(400);
    expect(
      apiErrorResponseSchema.parse(malformedResponse.json()),
    ).toMatchObject({
      code: "INVALID_CATEGORY_NAME",
    });
  } finally {
    await app.close();
  }
});

it("renames and deletes custom Categories while rejecting duplicates, blank names, and missing IDs", async () => {
  const app = createApp({ databaseUrl });

  try {
    const created = await app.inject({
      method: "POST",
      url: "/api/categories",
      payload: { name: "pets" },
    });
    const { category: pets } = categoryResponseSchema.parse(created.json());

    const recased = await app.inject({
      method: "PATCH",
      url: `/api/categories/${pets.id}`,
      payload: { name: "  Pets  " },
    });
    expect(recased.statusCode).toBe(200);
    expect(categoryResponseSchema.parse(recased.json()).category).toEqual({
      ...pets,
      name: "Pets",
    });

    const renamed = await app.inject({
      method: "PATCH",
      url: `/api/categories/${pets.id}`,
      payload: { name: "Pet Care" },
    });
    expect(renamed.statusCode).toBe(200);
    expect(categoryResponseSchema.parse(renamed.json()).category.name).toBe(
      "Pet Care",
    );

    const duplicateRename = await app.inject({
      method: "PATCH",
      url: `/api/categories/${pets.id}`,
      payload: { name: "  hOuSiNg " },
    });
    expect(duplicateRename.statusCode).toBe(409);
    expect(apiErrorResponseSchema.parse(duplicateRename.json())).toMatchObject({
      code: "CATEGORY_NAME_CONFLICT",
    });

    const blankRename = await app.inject({
      method: "PATCH",
      url: `/api/categories/${pets.id}`,
      payload: { name: "   " },
    });
    expect(blankRename.statusCode).toBe(400);
    expect(apiErrorResponseSchema.parse(blankRename.json())).toMatchObject({
      code: "INVALID_CATEGORY_NAME",
    });

    const missingRename = await app.inject({
      method: "PATCH",
      url: "/api/categories/missing-category-id",
      payload: { name: "Books" },
    });
    expect(missingRename.statusCode).toBe(404);
    expect(apiErrorResponseSchema.parse(missingRename.json())).toMatchObject({
      code: "CATEGORY_NOT_FOUND",
    });

    const deleted = await app.inject({
      method: "DELETE",
      url: `/api/categories/${pets.id}`,
    });
    expect(deleted.statusCode).toBe(204);
    expect(deleted.body).toBe("");

    const listAfterDelete = categoriesListResponseSchema.parse(
      (await app.inject({ method: "GET", url: "/api/categories" })).json(),
    );
    expect(listAfterDelete.categories.some((item) => item.id === pets.id)).toBe(
      false,
    );

    const deletedAgain = await app.inject({
      method: "DELETE",
      url: `/api/categories/${pets.id}`,
    });
    expect(deletedAgain.statusCode).toBe(404);
    expect(apiErrorResponseSchema.parse(deletedAgain.json())).toMatchObject({
      code: "CATEGORY_NOT_FOUND",
    });
  } finally {
    await app.close();
  }
});

it("protects Uncategorized from rename and delete and preserves renamed seeded Categories across re-seeding", async () => {
  const app = createApp({ databaseUrl });

  try {
    const initialList = categoriesListResponseSchema.parse(
      (await app.inject({ method: "GET", url: "/api/categories" })).json(),
    );
    const uncategorized = initialList.categories.find((item) => item.isSystem);
    const food = initialList.categories.find((item) => item.slug === "food");
    if (!uncategorized || !food) {
      throw new Error("Expected seeded Uncategorized and Food categories");
    }

    const renameSystem = await app.inject({
      method: "PATCH",
      url: `/api/categories/${uncategorized.id}`,
      payload: { name: "Fallback" },
    });
    expect(renameSystem.statusCode).toBe(403);
    expect(apiErrorResponseSchema.parse(renameSystem.json())).toMatchObject({
      code: "SYSTEM_CATEGORY_PROTECTED",
    });

    const deleteSystem = await app.inject({
      method: "DELETE",
      url: `/api/categories/${uncategorized.id}`,
    });
    expect(deleteSystem.statusCode).toBe(403);
    expect(apiErrorResponseSchema.parse(deleteSystem.json())).toMatchObject({
      code: "SYSTEM_CATEGORY_PROTECTED",
    });

    const renameFood = await app.inject({
      method: "PATCH",
      url: `/api/categories/${food.id}`,
      payload: { name: "Groceries" },
    });
    expect(renameFood.statusCode).toBe(200);

    await migrateDatabase(adminDb);

    const afterReseed = categoriesListResponseSchema.parse(
      (await app.inject({ method: "GET", url: "/api/categories" })).json(),
    );
    expect(afterReseed.categories).toHaveLength(10);
    expect(
      afterReseed.categories.find((item) => item.id === uncategorized.id),
    ).toEqual(uncategorized);
    expect(
      afterReseed.categories.find((item) => item.id === food.id)?.name,
    ).toBe("Groceries");
  } finally {
    await app.close();
  }
});

it("enforces case-insensitive trimmed uniqueness under concurrent POST requests", async () => {
  const app = createApp({ databaseUrl });

  try {
    await app.inject({ method: "GET", url: "/api/categories" });

    const [first, second] = await Promise.all([
      app.inject({
        method: "POST",
        url: "/api/categories",
        payload: { name: "  Hobbies " },
      }),
      app.inject({
        method: "POST",
        url: "/api/categories",
        payload: { name: "hobbies" },
      }),
    ]);

    const statuses = [first.statusCode, second.statusCode].sort();
    expect(statuses).toEqual([201, 409]);
  } finally {
    await app.close();
  }
});
