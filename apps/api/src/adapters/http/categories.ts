import {
  apiErrorResponseSchema,
  categoriesListResponseSchema,
  categoryResponseSchema,
  createCategoryRequestSchema,
  updateCategoryRequestSchema,
} from "@finpulse/contracts";
import type { FastifyInstance, FastifyReply } from "fastify";
import {
  CategoryNotFoundError,
  type CategoryService,
  DuplicateCategoryNameError,
  InvalidCategoryNameError,
  SystemCategoryProtectedError,
} from "../../domain/category.js";

function sendCategoryError(reply: FastifyReply, error: unknown) {
  if (error instanceof InvalidCategoryNameError) {
    return reply.code(400).send(
      apiErrorResponseSchema.parse({
        code: error.code,
        message: error.message,
      }),
    );
  }
  if (error instanceof SystemCategoryProtectedError) {
    return reply.code(403).send(
      apiErrorResponseSchema.parse({
        code: error.code,
        message: error.message,
      }),
    );
  }
  if (error instanceof CategoryNotFoundError) {
    return reply.code(404).send(
      apiErrorResponseSchema.parse({
        code: error.code,
        message: error.message,
      }),
    );
  }
  if (error instanceof DuplicateCategoryNameError) {
    return reply.code(409).send(
      apiErrorResponseSchema.parse({
        code: error.code,
        message: error.message,
      }),
    );
  }
  throw error;
}

export function registerCategoryRoutes(
  app: FastifyInstance,
  categoryService: CategoryService,
) {
  app.get("/api/categories", async () => {
    const categories = await categoryService.listCategories();
    return categoriesListResponseSchema.parse({ categories });
  });

  app.post("/api/categories", async (request, reply) => {
    const parsed = createCategoryRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send(
        apiErrorResponseSchema.parse({
          code: "INVALID_CATEGORY_NAME",
          message: "Category name must be a non-empty string.",
        }),
      );
    }

    try {
      const category = await categoryService.createCategory(parsed.data.name);
      return reply.code(201).send(categoryResponseSchema.parse({ category }));
    } catch (error) {
      return sendCategoryError(reply, error);
    }
  });

  app.patch<{ Params: { id: string } }>(
    "/api/categories/:id",
    async (request, reply) => {
      const parsed = updateCategoryRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send(
          apiErrorResponseSchema.parse({
            code: "INVALID_CATEGORY_NAME",
            message: "Category name must be a non-empty string.",
          }),
        );
      }

      try {
        const category = await categoryService.renameCategory(
          request.params.id,
          parsed.data.name,
        );
        return reply.code(200).send(categoryResponseSchema.parse({ category }));
      } catch (error) {
        return sendCategoryError(reply, error);
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/categories/:id",
    async (request, reply) => {
      try {
        await categoryService.deleteCategory(request.params.id);
        return reply.code(204).send();
      } catch (error) {
        return sendCategoryError(reply, error);
      }
    },
  );
}
