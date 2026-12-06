import type { AccountType, TransactionKind } from "./open-finance.js";

export interface LedgerFilters {
  month?: string;
  accountId?: string;
  categoryId?: string;
  search?: string;
}
export interface LedgerTransaction {
  id: string;
  provider: string;
  externalId: string;
  accountId: string;
  accountName: string;
  accountType: AccountType;
  description: string;
  amountMinorUnits: number;
  currency: string;
  occurredAt: Date;
  accountingDate: string;
  categoryId: string;
  categoryName: string;
  kind: TransactionKind;
  defaultCategoryId: string;
  categoryOverrideId: string | null;
  defaultKind: TransactionKind;
  kindOverride: TransactionKind | null;
  providerCategory: string | null;
  status: "PENDING" | "POSTED";
  installmentNumber: number | null;
  totalInstallments: number | null;
  externalBillId: string | null;
}
export interface ManualOverrides {
  categoryId?: string;
  kind?: TransactionKind;
}

export interface LedgerRepository {
  list(filters: LedgerFilters): Promise<LedgerTransaction[]>;
  updateOverrides(
    id: string,
    overrides: ManualOverrides,
  ): Promise<"updated" | "transaction_not_found" | "invalid_category">;
}
export function createLedgerService(repository: LedgerRepository) {
  return {
    listTransactions: (filters: LedgerFilters) => repository.list(filters),
    updateOverrides: (id: string, overrides: ManualOverrides) =>
      repository.updateOverrides(id, overrides),
  };
}
export type LedgerService = ReturnType<typeof createLedgerService>;
