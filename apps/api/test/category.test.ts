import { expect, it } from "vitest";
import {
  type Category,
  CategoryNotFoundError,
  type CategoryRepository,
  createCategoryService,
  DEFAULT_CATEGORIES,
  DuplicateCategoryNameError,
  InvalidCategoryNameError,
  SystemCategoryProtectedError,
  UNCATEGORIZED_CATEGORY_SLUG,
} from "../src/domain/category.js";

function createInMemoryCategoryRepository(
  initial: Category[] = DEFAULT_CATEGORIES.map((seed, index) => ({
    id: `seed-${index + 1}`,
    slug: seed.slug,
    name: seed.name,
    isSystem: seed.isSystem,
  })),
): CategoryRepository {
  const items = new Map(initial.map((item) => [item.id, { ...item }]));
  let sequence = 1;

  return {
    async listAll() {
      return [...items.values()].sort((left, right) => {
        if (left.isSystem !== right.isSystem) {
          return left.isSystem ? 1 : -1;
        }
        return left.name.toLowerCase().localeCompare(right.name.toLowerCase());
      });
    },
    async findById(id) {
      const found = items.get(id);
      return found ? { ...found } : null;
    },
    async findByNormalizedName(normalizedName) {
      for (const item of items.values()) {
        if (item.name.trim().toLowerCase() === normalizedName) {
          return { ...item };
        }
      }
      return null;
    },
    async create({ name }) {
      const created: Category = {
        id: `custom-${sequence++}`,
        slug: null,
        name,
        isSystem: false,
      };
      items.set(created.id, created);
      return { ...created };
    },
    async rename(id, name) {
      const existing = items.get(id);
      if (!existing || existing.isSystem) {
        return null;
      }
      const updated: Category = { ...existing, name };
      items.set(id, updated);
      return { ...updated };
    },
    async delete(id) {
      const existing = items.get(id);
      if (!existing || existing.isSystem) {
        return false;
      }
      return items.delete(id);
    },
  };
}

it("defines the 10 default English Categories with only Uncategorized marked as system", () => {
  expect(DEFAULT_CATEGORIES).toEqual([
    { slug: "food", name: "Food", isSystem: false },
    { slug: "housing", name: "Housing", isSystem: false },
    { slug: "transport", name: "Transport", isSystem: false },
    { slug: "health", name: "Health", isSystem: false },
    { slug: "leisure", name: "Leisure", isSystem: false },
    { slug: "subscriptions", name: "Subscriptions", isSystem: false },
    { slug: "shopping", name: "Shopping", isSystem: false },
    { slug: "salary", name: "Salary", isSystem: false },
    { slug: "other", name: "Other", isSystem: false },
    {
      slug: UNCATEGORIZED_CATEGORY_SLUG,
      name: "Uncategorized",
      isSystem: true,
    },
  ]);
});

it("creates custom Categories with trimmed names and rejects blank or oversized names", async () => {
  const service = createCategoryService(createInMemoryCategoryRepository());

  const created = await service.createCategory("  Pets  ");
  expect(created).toMatchObject({
    slug: null,
    name: "Pets",
    isSystem: false,
  });

  await expect(service.createCategory("")).rejects.toBeInstanceOf(
    InvalidCategoryNameError,
  );
  await expect(service.createCategory("   ")).rejects.toBeInstanceOf(
    InvalidCategoryNameError,
  );
  await expect(service.createCategory("a".repeat(81))).rejects.toBeInstanceOf(
    InvalidCategoryNameError,
  );
});

it("rejects duplicate Category names case-insensitively on create and rename while allowing case fixes on the same Category", async () => {
  const service = createCategoryService(createInMemoryCategoryRepository());

  await expect(service.createCategory("  fOoD ")).rejects.toBeInstanceOf(
    DuplicateCategoryNameError,
  );

  const pets = await service.createCategory("pets");
  const recased = await service.renameCategory(pets.id, "  Pets ");
  expect(recased.name).toBe("Pets");

  await expect(
    service.renameCategory(pets.id, "  transport "),
  ).rejects.toBeInstanceOf(DuplicateCategoryNameError);
});

it("protects the system Uncategorized Category from rename and delete in domain rules", async () => {
  const service = createCategoryService(createInMemoryCategoryRepository());
  const all = await service.listCategories();
  const uncategorized = all.find((category) => category.isSystem);
  if (!uncategorized) {
    throw new Error("Expected system Uncategorized category");
  }

  await expect(
    service.renameCategory(uncategorized.id, "Miscellaneous"),
  ).rejects.toBeInstanceOf(SystemCategoryProtectedError);
  await expect(service.deleteCategory(uncategorized.id)).rejects.toBeInstanceOf(
    SystemCategoryProtectedError,
  );
});

it("deletes custom Categories and throws CategoryNotFoundError for unknown IDs", async () => {
  const service = createCategoryService(createInMemoryCategoryRepository());
  const created = await service.createCategory("Education");

  await service.deleteCategory(created.id);

  await expect(service.deleteCategory(created.id)).rejects.toBeInstanceOf(
    CategoryNotFoundError,
  );
  await expect(
    service.renameCategory("missing-id", "Books"),
  ).rejects.toBeInstanceOf(CategoryNotFoundError);
});
