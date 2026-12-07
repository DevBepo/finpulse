import {
  apiErrorResponseSchema,
  type CategoryDto,
  categoriesListResponseSchema,
  categoryResponseSchema,
  createCategoryRequestSchema,
  updateCategoryRequestSchema,
} from "@finpulse/contracts";

export class CategoryApiError extends Error {
  public readonly status: number;
  public readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "CategoryApiError";
    this.status = status;
    this.code = code;
  }
}

export async function readCategoryApiError(
  response: Response,
  fallbackMessage: string,
): Promise<CategoryApiError> {
  try {
    const payload: unknown = await response.json();
    const parsed = apiErrorResponseSchema.safeParse(payload);
    if (parsed.success) {
      return new CategoryApiError(
        parsed.data.message,
        response.status,
        parsed.data.code,
      );
    }
    if (
      typeof payload === "object" &&
      payload !== null &&
      "message" in payload &&
      typeof payload.message === "string" &&
      payload.message.length > 0
    ) {
      return new CategoryApiError(payload.message, response.status);
    }
  } catch {
    // Ignore non-JSON error bodies and fall back to default message.
  }

  return new CategoryApiError(fallbackMessage, response.status);
}

export async function fetchCategories(
  signal?: AbortSignal,
): Promise<CategoryDto[]> {
  const response = await fetch("/api/categories", { signal });
  if (!response.ok) {
    throw await readCategoryApiError(
      response,
      "Unable to load categories right now.",
    );
  }
  const parsed = categoriesListResponseSchema.parse(await response.json());
  return parsed.categories;
}

export async function createCategory(name: string): Promise<CategoryDto> {
  const body = createCategoryRequestSchema.parse({ name });
  const response = await fetch("/api/categories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw await readCategoryApiError(response, "Unable to create category.");
  }
  const parsed = categoryResponseSchema.parse(await response.json());
  return parsed.category;
}

export async function renameCategory(
  id: string,
  name: string,
): Promise<CategoryDto> {
  const body = updateCategoryRequestSchema.parse({ name });
  const response = await fetch(`/api/categories/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw await readCategoryApiError(response, "Unable to rename category.");
  }
  const parsed = categoryResponseSchema.parse(await response.json());
  return parsed.category;
}

export async function deleteCategory(id: string): Promise<void> {
  const response = await fetch(`/api/categories/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (!response.ok) {
    throw await readCategoryApiError(response, "Unable to delete category.");
  }
}
