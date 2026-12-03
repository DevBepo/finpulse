import type { DefaultCategorySlug } from "./open-finance.js";

export const UNCATEGORIZED_CATEGORY_SLUG: DefaultCategorySlug = "uncategorized";
export const MAX_CATEGORY_NAME_LENGTH = 80;

const CONTROL_CHAR_PATTERN = /\p{Cc}/u;

export interface DefaultCategorySeed {
  readonly slug: DefaultCategorySlug;
  readonly name: string;
  readonly isSystem: boolean;
}

export const DEFAULT_CATEGORIES: readonly DefaultCategorySeed[] = Object.freeze(
  [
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
  ],
);

export interface Category {
  readonly id: string;
  readonly slug: string | null;
  readonly name: string;
  readonly isSystem: boolean;
}

export class InvalidCategoryNameError extends Error {
  public readonly code = "INVALID_CATEGORY_NAME" as const;

  constructor(message: string) {
    super(message);
    this.name = "InvalidCategoryNameError";
  }
}

export class DuplicateCategoryNameError extends Error {
  public readonly code = "CATEGORY_NAME_CONFLICT" as const;

  constructor(categoryName: string) {
    super(`A category named "${categoryName}" already exists.`);
    this.name = "DuplicateCategoryNameError";
  }
}

export class SystemCategoryProtectedError extends Error {
  public readonly code = "SYSTEM_CATEGORY_PROTECTED" as const;

  constructor() {
    super("The system Uncategorized category cannot be modified or deleted.");
    this.name = "SystemCategoryProtectedError";
  }
}

export class CategoryNotFoundError extends Error {
  public readonly code = "CATEGORY_NOT_FOUND" as const;

  constructor() {
    super("Category not found.");
    this.name = "CategoryNotFoundError";
  }
}

export function normalizeCategoryNameKey(name: string): string {
  return name.trim().toLowerCase();
}

export function parseCategoryName(rawName: string): string {
  const trimmed = rawName.trim();
  if (trimmed.length === 0) {
    throw new InvalidCategoryNameError("Category name cannot be empty.");
  }
  if (trimmed.length > MAX_CATEGORY_NAME_LENGTH) {
    throw new InvalidCategoryNameError(
      `Category name must be at most ${MAX_CATEGORY_NAME_LENGTH} characters.`,
    );
  }
  if (CONTROL_CHAR_PATTERN.test(trimmed)) {
    throw new InvalidCategoryNameError(
      "Category name cannot contain control characters.",
    );
  }
  return trimmed;
}

export function assertMutableCategory(category: Category): void {
  if (category.isSystem || category.slug === UNCATEGORIZED_CATEGORY_SLUG) {
    throw new SystemCategoryProtectedError();
  }
}

export interface CategoryRepository {
  listAll(): Promise<Category[]>;
  findById(id: string): Promise<Category | null>;
  findByNormalizedName(normalizedName: string): Promise<Category | null>;
  create(input: { name: string }): Promise<Category>;
  rename(id: string, name: string): Promise<Category | null>;
  delete(id: string): Promise<boolean>;
}

export interface CategoryService {
  listCategories(): Promise<Category[]>;
  createCategory(rawName: string): Promise<Category>;
  renameCategory(id: string, rawName: string): Promise<Category>;
  deleteCategory(id: string): Promise<void>;
}

export function createCategoryService(
  repository: CategoryRepository,
): CategoryService {
  return {
    async listCategories() {
      return repository.listAll();
    },

    async createCategory(rawName) {
      const name = parseCategoryName(rawName);
      const existing = await repository.findByNormalizedName(
        normalizeCategoryNameKey(name),
      );
      if (existing) {
        throw new DuplicateCategoryNameError(name);
      }
      return repository.create({ name });
    },

    async renameCategory(id, rawName) {
      const category = await repository.findById(id);
      if (!category) {
        throw new CategoryNotFoundError();
      }
      assertMutableCategory(category);

      const name = parseCategoryName(rawName);
      const existing = await repository.findByNormalizedName(
        normalizeCategoryNameKey(name),
      );
      if (existing && existing.id !== category.id) {
        throw new DuplicateCategoryNameError(name);
      }

      const updated = await repository.rename(category.id, name);
      if (!updated) {
        throw new CategoryNotFoundError();
      }
      return updated;
    },

    async deleteCategory(id) {
      const category = await repository.findById(id);
      if (!category) {
        throw new CategoryNotFoundError();
      }
      assertMutableCategory(category);

      const deleted = await repository.delete(category.id);
      if (!deleted) {
        throw new CategoryNotFoundError();
      }
    },
  };
}
