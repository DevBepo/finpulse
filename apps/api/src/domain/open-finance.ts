import type { Money } from "./money.js";

export const ACCOUNT_TYPES = ["CHECKING", "CREDIT_CARD"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const TRANSACTION_KINDS = [
  "INCOME",
  "EXPENSE",
  "REFUND",
  "INTERNAL_TRANSFER",
] as const;
export type TransactionKind = (typeof TRANSACTION_KINDS)[number];

export const TRANSACTION_STATUSES = ["PENDING", "POSTED", "CANCELLED"] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

export const PROVIDER_TRANSACTION_STATUSES = ["PENDING", "POSTED"] as const;
export type ProviderTransactionStatus =
  (typeof PROVIDER_TRANSACTION_STATUSES)[number];

export const DEFAULT_CATEGORY_SLUGS = [
  "food",
  "housing",
  "transport",
  "health",
  "leisure",
  "subscriptions",
  "shopping",
  "salary",
  "other",
  "uncategorized",
] as const;
export type DefaultCategorySlug = (typeof DEFAULT_CATEGORY_SLUGS)[number];

export type ProviderAccount = {
  readonly provider: string;
  readonly externalId: string;
  readonly name: string;
  readonly type: AccountType;
  readonly balanceMinorUnits: number;
  readonly currency: string;
  readonly creditLimit: Money | null;
};

export type ProviderTransaction = {
  readonly provider: string;
  readonly externalId: string;
  readonly accountExternalId: string;
  readonly description: string;
  readonly amount: Money;
  readonly kind: TransactionKind;
  readonly status: ProviderTransactionStatus;
  readonly occurredAt: Date;
  /** A purchase instant or a provider-supplied calendar date (YYYY-MM-DD). */
  readonly purchaseDate?: Date | string;
  readonly providerCategory: string | null;
  readonly defaultCategorySlug: DefaultCategorySlug;
  readonly installmentNumber: number | null;
  readonly totalInstallments: number | null;
  readonly externalBillId: string | null;
};

export type FetchTransactionsParams = {
  readonly accountExternalId: string;
  readonly accountType: AccountType;
  readonly from: Date;
  readonly to?: Date;
};

export interface OpenFinanceProvider {
  readonly providerName: string;
  fetchAccounts(): Promise<ProviderAccount[]>;
  fetchTransactions(
    params: FetchTransactionsParams,
  ): Promise<ProviderTransaction[]>;
}

export type OpenFinanceErrorCode =
  | "CONSENT_EXPIRED"
  | "AUTHENTICATION_FAILED"
  | "ITEM_NOT_FOUND"
  | "RATE_LIMITED"
  | "PROVIDER_UNAVAILABLE"
  | "INVALID_PAYLOAD"
  | "UNKNOWN";

export type OpenFinanceErrorOptions = {
  readonly provider: string;
  readonly code: OpenFinanceErrorCode;
  readonly retryable: boolean;
  readonly statusCode?: number;
  readonly cause?: unknown;
};

export class OpenFinanceProviderError extends Error {
  public readonly provider: string;
  public readonly code: OpenFinanceErrorCode;
  public readonly retryable: boolean;
  public readonly statusCode?: number;

  constructor(message: string, options: OpenFinanceErrorOptions) {
    super(message, options.cause !== undefined ? { cause: options.cause } : {});
    this.name = new.target.name;
    this.provider = options.provider;
    this.code = options.code;
    this.retryable = options.retryable;
    if (options.statusCode !== undefined) {
      this.statusCode = options.statusCode;
    }
  }
}

export class OpenFinanceConsentExpiredError extends OpenFinanceProviderError {
  constructor(
    provider: string,
    message = "Open Finance consent has expired or requires re-authorization. Renew your bank connection in Meu Pluggy and try syncing again.",
    options?: { statusCode?: number; cause?: unknown },
  ) {
    super(message, {
      provider,
      code: "CONSENT_EXPIRED",
      retryable: false,
      ...(options?.statusCode !== undefined
        ? { statusCode: options.statusCode }
        : {}),
      ...(options?.cause !== undefined ? { cause: options.cause } : {}),
    });
  }
}

export class OpenFinanceAuthenticationError extends OpenFinanceProviderError {
  constructor(
    provider: string,
    message = "Open Finance provider authentication failed. Verify your backend credentials.",
    options?: { statusCode?: number; cause?: unknown },
  ) {
    super(message, {
      provider,
      code: "AUTHENTICATION_FAILED",
      retryable: false,
      ...(options?.statusCode !== undefined
        ? { statusCode: options.statusCode }
        : {}),
      ...(options?.cause !== undefined ? { cause: options.cause } : {}),
    });
  }
}

export class OpenFinanceRateLimitError extends OpenFinanceProviderError {
  constructor(
    provider: string,
    message = "Open Finance provider rate limit reached. Wait a moment and try syncing again.",
    options?: { statusCode?: number; cause?: unknown },
  ) {
    super(message, {
      provider,
      code: "RATE_LIMITED",
      retryable: true,
      ...(options?.statusCode !== undefined
        ? { statusCode: options.statusCode }
        : {}),
      ...(options?.cause !== undefined ? { cause: options.cause } : {}),
    });
  }
}

export class OpenFinanceUnavailableError extends OpenFinanceProviderError {
  constructor(
    provider: string,
    message = "Open Finance provider is temporarily unavailable. Try syncing again shortly.",
    options?: { statusCode?: number; cause?: unknown },
  ) {
    super(message, {
      provider,
      code: "PROVIDER_UNAVAILABLE",
      retryable: true,
      ...(options?.statusCode !== undefined
        ? { statusCode: options.statusCode }
        : {}),
      ...(options?.cause !== undefined ? { cause: options.cause } : {}),
    });
  }
}

export class OpenFinanceInvalidPayloadError extends OpenFinanceProviderError {
  constructor(
    provider: string,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, {
      provider,
      code: "INVALID_PAYLOAD",
      retryable: false,
      ...(options?.cause !== undefined ? { cause: options.cause } : {}),
    });
  }
}
