import { z } from "zod";

export const categorySchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1).nullable(),
  name: z.string().min(1),
  isSystem: z.boolean(),
});

export type CategoryDto = z.infer<typeof categorySchema>;

export const categoriesListResponseSchema = z.object({
  categories: z.array(categorySchema),
});

export type CategoriesListResponse = z.infer<
  typeof categoriesListResponseSchema
>;

export const categoryResponseSchema = z.object({
  category: categorySchema,
});

export type CategoryResponse = z.infer<typeof categoryResponseSchema>;

export const createCategoryRequestSchema = z.object({
  name: z.string(),
});

export type CreateCategoryRequest = z.infer<typeof createCategoryRequestSchema>;

export const updateCategoryRequestSchema = z.object({
  name: z.string(),
});

export type UpdateCategoryRequest = z.infer<typeof updateCategoryRequestSchema>;

export const apiErrorResponseSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
});

export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;
