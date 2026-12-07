import {
  type AccountType,
  OpenFinanceInvalidPayloadError,
  type ProviderAccount,
  type ProviderTransaction,
  type ProviderTransactionStatus,
} from "../../domain/open-finance.js";
import { mapPluggyCategory } from "./category-mapper.js";
import { classifyPluggyTransaction } from "./heuristics.js";
import {
  decimalToNonNegativeMoney,
  decimalToSignedMinorUnits,
} from "./money-conversion.js";
import {
  PLUGGY_PROVIDER_NAME,
  type RawPluggyAccount,
  type RawPluggyTransaction,
} from "./raw-types.js";

function mapAccountType(raw: RawPluggyAccount): AccountType | null {
  if (raw.type === "CREDIT" || raw.subtype === "CREDIT_CARD") {
    return "CREDIT_CARD";
  }

  if (raw.type === "BANK") {
    if (raw.subtype === "SAVINGS_ACCOUNT") {
      return null;
    }
    return "CHECKING";
  }

  return null;
}

export function translatePluggyAccount(
  raw: RawPluggyAccount,
): ProviderAccount | null {
  const accountType = mapAccountType(raw);
  if (accountType === null) {
    return null;
  }

  const externalId = raw.id?.trim();
  if (!externalId) {
    throw new OpenFinanceInvalidPayloadError(
      PLUGGY_PROVIDER_NAME,
      "Pluggy account payload is missing an id",
    );
  }

  const currency = (raw.currencyCode ?? "BRL").trim().toUpperCase();
  const name = raw.marketingName?.trim() || raw.name?.trim();
  if (!name) {
    throw new OpenFinanceInvalidPayloadError(
      PLUGGY_PROVIDER_NAME,
      `Pluggy account "${externalId}" is missing a name`,
    );
  }

  const balanceMinorUnits = decimalToSignedMinorUnits(raw.balance, currency);
  const rawCreditLimit = raw.creditData?.creditLimit;
  const creditLimit =
    accountType === "CREDIT_CARD" &&
    typeof rawCreditLimit === "number" &&
    Number.isFinite(rawCreditLimit) &&
    rawCreditLimit >= 0
      ? decimalToNonNegativeMoney(rawCreditLimit, currency)
      : null;

  return {
    provider: PLUGGY_PROVIDER_NAME,
    externalId,
    name,
    type: accountType,
    balanceMinorUnits,
    currency,
    creditLimit,
  };
}

export function translatePluggyAccounts(
  rawAccounts: readonly RawPluggyAccount[],
): ProviderAccount[] {
  const translated: ProviderAccount[] = [];
  for (const raw of rawAccounts) {
    const account = translatePluggyAccount(raw);
    if (account !== null) {
      translated.push(account);
    }
  }
  return translated;
}

function parsePluggyDate(value: Date | string, transactionId: string): Date {
  const parsed =
    value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new OpenFinanceInvalidPayloadError(
      PLUGGY_PROVIDER_NAME,
      `Pluggy transaction "${transactionId}" has an invalid date: ${String(value)}`,
    );
  }
  return parsed;
}

function parsePurchaseDate(value: Date | string | null | undefined) {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value : undefined;
  }
  if (!value) return undefined;

  const date = /^(\d{4}-\d{2}-\d{2})(?:T.*(?:Z|[+-]\d{2}:?\d{2}))?$/.exec(
    value,
  )?.[1];
  if (!date) return undefined;

  // JavaScript rolls impossible days (such as February 30) into the next month.
  const calendarDate = new Date(date);
  if (
    !Number.isFinite(calendarDate.getTime()) ||
    calendarDate.toISOString().slice(0, 10) !== date
  )
    return undefined;

  if (value === date) return date;
  const instant = new Date(value);
  return Number.isFinite(instant.getTime()) ? instant : undefined;
}

function mapTransactionStatus(
  status: string | null | undefined,
): ProviderTransactionStatus {
  return status?.toUpperCase() === "PENDING" ? "PENDING" : "POSTED";
}

function extractInstallmentMetadata(
  raw: RawPluggyTransaction,
  accountType: AccountType,
): {
  installmentNumber: number | null;
  totalInstallments: number | null;
  externalBillId: string | null;
} {
  if (accountType !== "CREDIT_CARD" || !raw.creditCardMetadata) {
    return {
      installmentNumber: null,
      totalInstallments: null,
      externalBillId: null,
    };
  }

  const { installmentNumber, totalInstallments, billId } =
    raw.creditCardMetadata;
  const hasValidInstallmentPair =
    typeof installmentNumber === "number" &&
    typeof totalInstallments === "number" &&
    Number.isInteger(installmentNumber) &&
    Number.isInteger(totalInstallments) &&
    installmentNumber >= 1 &&
    totalInstallments >= installmentNumber;

  const trimmedBillId = billId?.trim();

  return {
    installmentNumber: hasValidInstallmentPair ? installmentNumber : null,
    totalInstallments: hasValidInstallmentPair ? totalInstallments : null,
    externalBillId:
      trimmedBillId && trimmedBillId.length > 0 ? trimmedBillId : null,
  };
}

export type TranslateTransactionContext = {
  readonly accountExternalId: string;
  readonly accountType: AccountType;
  readonly accountCurrency?: string;
};

export function translatePluggyTransaction(
  raw: RawPluggyTransaction,
  context: TranslateTransactionContext,
): ProviderTransaction {
  const externalId = raw.id?.trim();
  if (!externalId) {
    throw new OpenFinanceInvalidPayloadError(
      PLUGGY_PROVIDER_NAME,
      "Pluggy transaction payload is missing an id",
    );
  }

  const accountCurrency = (context.accountCurrency ?? "BRL")
    .trim()
    .toUpperCase();
  const rawCurrency = (raw.currencyCode ?? accountCurrency)
    .trim()
    .toUpperCase();
  const useAccountCurrency =
    rawCurrency !== accountCurrency &&
    typeof raw.amountInAccountCurrency === "number" &&
    Number.isFinite(raw.amountInAccountCurrency);

  const effectiveAmount = useAccountCurrency
    ? (raw.amountInAccountCurrency as number)
    : raw.amount;
  const effectiveCurrency = useAccountCurrency ? accountCurrency : rawCurrency;

  const amount = decimalToNonNegativeMoney(effectiveAmount, effectiveCurrency);
  const kind = classifyPluggyTransaction(raw, context.accountType);
  const status = mapTransactionStatus(raw.status);
  const occurredAt = parsePluggyDate(raw.date, externalId);
  const purchaseDate =
    context.accountType === "CREDIT_CARD" && kind === "EXPENSE"
      ? parsePurchaseDate(raw.creditCardMetadata?.purchaseDate)
      : undefined;

  const rawCategoryTrimmed = raw.category?.trim() ?? "";
  const providerCategory =
    rawCategoryTrimmed.length > 0 ? rawCategoryTrimmed : null;
  const defaultCategorySlug = mapPluggyCategory(providerCategory);

  const description =
    raw.description?.trim() ||
    raw.descriptionRaw?.trim() ||
    "Unknown transaction";

  const { installmentNumber, totalInstallments, externalBillId } =
    extractInstallmentMetadata(raw, context.accountType);

  return {
    provider: PLUGGY_PROVIDER_NAME,
    externalId,
    accountExternalId: context.accountExternalId,
    description,
    amount,
    kind,
    status,
    occurredAt,
    ...(purchaseDate === undefined ? {} : { purchaseDate }),
    providerCategory,
    defaultCategorySlug,
    installmentNumber,
    totalInstallments,
    externalBillId,
  };
}

export function translatePluggyTransactions(
  rawTransactions: readonly RawPluggyTransaction[],
  context: TranslateTransactionContext,
): ProviderTransaction[] {
  return rawTransactions.map((raw) => translatePluggyTransaction(raw, context));
}
