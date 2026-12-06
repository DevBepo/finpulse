import { z } from "zod";

export const ledgerMonthSchema = z
  .string()
  .regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/);
export const transactionsQuerySchema = z.object({
  month: ledgerMonthSchema.optional(),
  accountId: z.string().min(1).optional(),
  categoryId: z.string().min(1).optional(),
  search: z.string().optional(),
});
export type TransactionsQuery = z.infer<typeof transactionsQuerySchema>;
export const transactionKindSchema = z.enum([
  "INCOME",
  "EXPENSE",
  "REFUND",
  "INTERNAL_TRANSFER",
]);
export const updateTransactionRequestSchema = z
  .strictObject({
    categoryId: z.string().min(1).optional(),
    kind: transactionKindSchema.optional(),
  })
  .refine(
    ({ categoryId, kind }) => categoryId !== undefined || kind !== undefined,
  );
export type UpdateTransactionRequest = z.infer<
  typeof updateTransactionRequestSchema
>;
export const transactionSchema = z.object({
  id: z.string().min(1),
  provider: z.string().min(1),
  externalId: z.string().min(1),
  accountId: z.string().min(1),
  accountName: z.string().min(1),
  accountType: z.enum(["CHECKING", "CREDIT_CARD"]),
  description: z.string(),
  amountMinorUnits: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  currency: z.string().regex(/^[A-Z]{3}$/),
  occurredAt: z.iso.datetime(),
  accountingDate: z.iso.date(),
  categoryId: z.string().min(1),
  categoryName: z.string().min(1),
  kind: transactionKindSchema,
  defaultCategoryId: z.string().min(1),
  categoryOverrideId: z.string().nullable(),
  defaultKind: transactionKindSchema,
  kindOverride: transactionKindSchema.nullable(),
  providerCategory: z.string().nullable(),
  status: z.enum(["POSTED", "PENDING"]),
  installmentNumber: z.number().int().positive().nullable(),
  totalInstallments: z.number().int().positive().nullable(),
  externalBillId: z.string().nullable(),
});
export type TransactionDto = z.infer<typeof transactionSchema>;
export const transactionsListResponseSchema = z.object({
  transactions: z.array(transactionSchema),
});
