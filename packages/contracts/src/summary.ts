import { z } from "zod";

export const summaryQuerySchema = z.object({
  month: z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/),
});
export const summaryResponseSchema = z.object({
  month: summaryQuerySchema.shape.month,
  currency: z.literal("BRL"),
  totalIncome: z.number().int().safe().nonnegative(),
  totalExpenses: z.number().int().safe(),
  netCashflow: z.number().int().safe(),
  categories: z.array(
    z.object({
      categoryId: z.string().min(1),
      categoryName: z.string().min(1),
      netSpending: z.number().int().safe(),
    }),
  ),
});
export type SummaryResponse = z.infer<typeof summaryResponseSchema>;
