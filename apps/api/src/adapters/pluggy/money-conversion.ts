import { Money } from "../../domain/money.js";
import { OpenFinanceInvalidPayloadError } from "../../domain/open-finance.js";

const PLUGGY_PROVIDER = "pluggy";
const currencyFractionDigitsCache = new Map<string, number>();

function getCurrencyFractionDigits(currency: string): number {
  const cached = currencyFractionDigitsCache.get(currency);
  if (cached !== undefined) {
    return cached;
  }

  let fractionDigits = 2;
  try {
    fractionDigits =
      new Intl.NumberFormat("en", {
        style: "currency",
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    throw new OpenFinanceInvalidPayloadError(
      PLUGGY_PROVIDER,
      `Unsupported currency code in Pluggy payload: "${currency}"`,
    );
  }

  currencyFractionDigitsCache.set(currency, fractionDigits);
  return fractionDigits;
}

/**
 * Expands a finite JS number (including scientific notation like "1e-2" or "1.5e+5")
 * into an exact signed decimal string without floating-point multiplication.
 */
function numberToDecimalString(amount: number): string {
  const raw = String(amount);
  const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!match) {
    throw new OpenFinanceInvalidPayloadError(
      PLUGGY_PROVIDER,
      `Invalid numeric amount in Pluggy payload: ${raw}`,
    );
  }

  const sign = match[1] === "-" ? "-" : "";
  const intPart = match[2] ?? "0";
  const fracPart = match[3] ?? "";
  const exponent = match[4] ? Number.parseInt(match[4], 10) : 0;

  if (exponent === 0) {
    return fracPart.length > 0
      ? `${sign}${intPart}.${fracPart}`
      : `${sign}${intPart}`;
  }

  const digits = `${intPart}${fracPart}`;
  const decimalPosition = intPart.length + exponent;

  if (decimalPosition <= 0) {
    return `${sign}0.${"0".repeat(-decimalPosition)}${digits}`;
  }
  if (decimalPosition >= digits.length) {
    return `${sign}${digits}${"0".repeat(decimalPosition - digits.length)}`;
  }
  return `${sign}${digits.slice(0, decimalPosition)}.${digits.slice(decimalPosition)}`;
}

/**
 * Converts a Pluggy decimal amount to exact signed integer minor units without
 * IEEE-754 multiplication drift (e.g. 19.99 -> 1999, never 1998).
 */
export function decimalToSignedMinorUnits(
  amount: number,
  currency = "BRL",
): number {
  if (typeof amount !== "number" || !Number.isFinite(amount)) {
    throw new OpenFinanceInvalidPayloadError(
      PLUGGY_PROVIDER,
      `Expected a finite numeric amount in Pluggy payload, received ${String(amount)}`,
    );
  }

  const fractionDigits = getCurrencyFractionDigits(currency);
  const decimal = numberToDecimalString(amount);
  const isNegative = decimal.startsWith("-");
  const unsigned = isNegative ? decimal.slice(1) : decimal;
  const [rawInt = "0", rawFrac = ""] = unsigned.split(".");

  const paddedFrac = rawFrac.padEnd(fractionDigits + 1, "0");
  const keptFrac = paddedFrac.slice(0, fractionDigits);
  const roundingDigit = Number.parseInt(paddedFrac[fractionDigits] ?? "0", 10);

  const scaledBigInt =
    BigInt(`${rawInt}${keptFrac}`) + (roundingDigit >= 5 ? 1n : 0n);
  const signedBigInt = isNegative ? -scaledBigInt : scaledBigInt;

  if (
    signedBigInt > BigInt(Number.MAX_SAFE_INTEGER) ||
    signedBigInt < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new OpenFinanceInvalidPayloadError(
      PLUGGY_PROVIDER,
      `Amount exceeds safe integer minor units range: ${String(amount)}`,
    );
  }

  const result = Number(signedBigInt);
  return result === 0 ? 0 : result;
}

export function decimalToNonNegativeMoney(
  amount: number,
  currency = "BRL",
): Money {
  const signed = decimalToSignedMinorUnits(amount, currency);
  return new Money(Math.abs(signed), currency);
}
