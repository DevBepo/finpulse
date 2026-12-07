import { z } from "zod";

const integerMinorUnits = z
  .number()
  .int()
  .min(Number.MIN_SAFE_INTEGER)
  .max(Number.MAX_SAFE_INTEGER);
export const moneySchema = z.object({
  minorUnits: integerMinorUnits.nonnegative(),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
export const accountSchema = z.object({
  id: z.string().min(1),
  provider: z.string().min(1),
  externalId: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(["CHECKING", "CREDIT_CARD"]),
  balanceMinorUnits: integerMinorUnits,
  currency: z.string().regex(/^[A-Z]{3}$/),
  creditLimit: moneySchema.nullable(),
  lastSyncedAt: z.iso.datetime(),
});
export type AccountDto = z.infer<typeof accountSchema>;
export const accountsListResponseSchema = z.object({
  accounts: z.array(accountSchema),
});
export const syncRunSchema = z.object({
  id: z.string().min(1),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  status: z.enum(["RUNNING", "SUCCEEDED", "FAILED"]),
  fetched: z.number().int().nonnegative(),
  inserted: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  cancelled: z.number().int().nonnegative(),
  error: z.string().nullable(),
});
export type SyncRunDto = z.infer<typeof syncRunSchema>;
export const syncRunResponseSchema = z.object({ syncRun: syncRunSchema });
export const syncRunsListResponseSchema = z.object({
  syncRuns: z.array(syncRunSchema),
});
