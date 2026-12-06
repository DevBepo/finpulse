import type {
  AccountType,
  TransactionKind,
} from "../../domain/open-finance.js";
import type { RawPluggyTransaction } from "./raw-types.js";

function normalizeText(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeTaxDocument(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  return value.replace(/\D/g, "");
}

const BILL_PAYMENT_CATEGORIES = new Set([
  "credit card payment",
  "bill payment",
  "pagamento de fatura",
  "pagamento fatura",
  "pagamento de cartao",
  "pagamento cartao",
]);

const OWN_ACCOUNT_TRANSFER_CATEGORIES = new Set([
  "same person transfer",
  "transfer - same person",
  "own account transfer",
  "internal transfer",
  "transferencia mesma titularidade",
  "transferencia entre contas proprias",
  "transferencia interna",
]);

const BILL_PAYMENT_DESCRIPTION_PATTERNS: readonly RegExp[] = [
  /\b(?:pagamento|pagto|pgto|pag)\b.*\b(?:fatura|cartao(?:\s+de\s+credito)?)\b/,
  /\bfatura\b.*\b(?:cartao|inter|paga|pagamento|pagto|pgto)\b/,
  /\bcredit\s+card\s+(?:bill\s+)?payment\b/,
  /\bbill\s+payment\b/,
  /\bdebito\s+automatico\s+fatura\b/,
  /\bpagto\s+debito\s+conta\b/,
];

const OWN_ACCOUNT_DESCRIPTION_PATTERNS: readonly RegExp[] = [
  /\bmesma\s+titularidade\b/,
  /\bentre\s+contas\s+proprias\b/,
  /\bconta\s+propria\b/,
  /\btransferencia\s+propria\b/,
  /\btransferencia\s+interna\b/,
  /\bown\s+account\b/,
  /\bsame\s+person\b/,
  /\binternal\s+transfer\b/,
];

function combinedDescriptions(raw: RawPluggyTransaction): string {
  return [normalizeText(raw.description), normalizeText(raw.descriptionRaw)]
    .filter(Boolean)
    .join(" ");
}

function isBillPaymentSignal(
  raw: RawPluggyTransaction,
  isCardCredit = false,
): boolean {
  const category = normalizeText(raw.category);
  if (BILL_PAYMENT_CATEGORIES.has(category)) {
    return true;
  }

  const text = combinedDescriptions(raw);
  return (
    BILL_PAYMENT_DESCRIPTION_PATTERNS.some((pattern) => pattern.test(text)) ||
    (isCardCredit && /\b(?:pagamento recebido|payment received)\b/.test(text))
  );
}

function isOwnAccountTransferSignal(raw: RawPluggyTransaction): boolean {
  const category = normalizeText(raw.category);
  if (OWN_ACCOUNT_TRANSFER_CATEGORIES.has(category)) {
    return true;
  }

  const payerDoc = normalizeTaxDocument(
    raw.paymentData?.payer?.documentNumber?.value,
  );
  const receiverDoc = normalizeTaxDocument(
    raw.paymentData?.receiver?.documentNumber?.value,
  );
  if (payerDoc.length >= 11 && payerDoc === receiverDoc) {
    return true;
  }

  const text = combinedDescriptions(raw);
  return OWN_ACCOUNT_DESCRIPTION_PATTERNS.some((pattern) => pattern.test(text));
}

function isPluggyCredit(
  raw: RawPluggyTransaction,
  accountType: AccountType,
): boolean {
  if (accountType === "CHECKING") {
    if (raw.amount > 0) {
      return true;
    }
    if (raw.amount < 0) {
      return false;
    }
    return raw.type?.toUpperCase() === "CREDIT";
  }

  // Credit Card: Pluggy reports purchases (debits) as positive and payments/refunds (credits) as negative.
  if (raw.amount < 0) {
    return true;
  }
  if (raw.amount > 0) {
    return false;
  }
  return raw.type?.toUpperCase() === "CREDIT";
}

/**
 * Classifies a raw Pluggy transaction into a normalized FinPulse TransactionKind.
 *
 * Checking Account:
 * - Bill-payment or own-account transfer signals -> INTERNAL_TRANSFER
 * - Negative debit -> EXPENSE
 * - Positive credit -> INCOME
 *
 * Credit Card:
 * - Positive debit (purchase) -> EXPENSE
 * - Negative credit matching bill-payment signals -> INTERNAL_TRANSFER
 * - Other negative credit -> REFUND
 */
export function classifyPluggyTransaction(
  raw: RawPluggyTransaction,
  accountType: AccountType,
): TransactionKind {
  const isCredit = isPluggyCredit(raw, accountType);

  if (accountType === "CHECKING") {
    if (isBillPaymentSignal(raw) || isOwnAccountTransferSignal(raw)) {
      return "INTERNAL_TRANSFER";
    }
    return isCredit ? "INCOME" : "EXPENSE";
  }

  if (!isCredit) {
    return "EXPENSE";
  }

  return isBillPaymentSignal(raw, true) ? "INTERNAL_TRANSFER" : "REFUND";
}
