import {
  OpenFinanceAuthenticationError,
  OpenFinanceConsentExpiredError,
  OpenFinanceProviderError,
  OpenFinanceRateLimitError,
  OpenFinanceUnavailableError,
} from "../../domain/open-finance.js";
import { PLUGGY_PROVIDER_NAME } from "./raw-types.js";

const CONSENT_ERROR_CODES = new Set([
  "CONSENT_EXPIRED",
  "CONSENT_REVOKED",
  "ITEM_LOGIN_ERROR",
  "USER_AUTHORIZATION_PENDING",
  "USER_AUTHORIZATION_NOT_GRANTED",
  "ACCOUNT_NEEDS_ACTION",
  "INVALID_CREDENTIALS",
]);

const CONSENT_MESSAGE_PATTERN =
  /consent.*(?:expired|revoked|invalid|renew)|autoriza[cç][aã]o.*expirad|login_error/i;

const NETWORK_ERROR_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPIPE",
  "ERR_GOT_REQUEST_ERROR",
  "ERR_TIMEOUT",
]);

type PluggyApiErrorShape = {
  code?: unknown;
  statusCode?: unknown;
  codeDescription?: unknown;
  message?: unknown;
};

function readStatusCode(error: PluggyApiErrorShape): number | undefined {
  if (typeof error.code === "number" && Number.isInteger(error.code)) {
    return error.code;
  }
  if (
    typeof error.statusCode === "number" &&
    Number.isInteger(error.statusCode)
  ) {
    return error.statusCode;
  }
  return undefined;
}

function readStringField(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : undefined;
}

export function mapPluggyError(error: unknown): OpenFinanceProviderError {
  if (error instanceof OpenFinanceProviderError) {
    return error;
  }

  if (typeof error === "object" && error !== null) {
    const record = error as PluggyApiErrorShape;
    const statusCode = readStatusCode(record);
    const codeDescription = readStringField(record.codeDescription);
    const stringCode =
      typeof record.code === "string" ? record.code.trim() : undefined;
    const rawMessage = readStringField(record.message) ?? "";

    const normalizedCode = (codeDescription ?? stringCode ?? "").toUpperCase();
    const statusOption = statusCode !== undefined ? { statusCode } : {};

    if (
      CONSENT_ERROR_CODES.has(normalizedCode) ||
      CONSENT_MESSAGE_PATTERN.test(rawMessage)
    ) {
      return new OpenFinanceConsentExpiredError(
        PLUGGY_PROVIDER_NAME,
        "Open Finance consent has expired or requires re-authorization. Renew your Banco Inter connection in Meu Pluggy and try syncing again.",
        { ...statusOption, cause: error },
      );
    }

    if (statusCode === 401 || statusCode === 403) {
      return new OpenFinanceAuthenticationError(
        PLUGGY_PROVIDER_NAME,
        "Meu Pluggy authentication failed. Verify PLUGGY_CLIENT_ID and PLUGGY_CLIENT_SECRET in backend configuration.",
        { statusCode, cause: error },
      );
    }

    if (statusCode === 404) {
      return new OpenFinanceProviderError(
        "Configured Meu Pluggy item or account was not found. Verify PLUGGY_ITEM_ID in backend configuration.",
        {
          provider: PLUGGY_PROVIDER_NAME,
          code: "ITEM_NOT_FOUND",
          retryable: false,
          statusCode,
          cause: error,
        },
      );
    }

    if (statusCode === 429) {
      return new OpenFinanceRateLimitError(
        PLUGGY_PROVIDER_NAME,
        "Meu Pluggy rate limit reached. Wait a moment and try syncing again.",
        { statusCode, cause: error },
      );
    }

    if (
      (statusCode !== undefined && statusCode >= 500) ||
      (stringCode !== undefined && NETWORK_ERROR_CODES.has(stringCode))
    ) {
      return new OpenFinanceUnavailableError(
        PLUGGY_PROVIDER_NAME,
        "Meu Pluggy is temporarily unavailable. Try syncing again shortly.",
        { ...statusOption, cause: error },
      );
    }

    if (rawMessage.length > 0) {
      return new OpenFinanceProviderError(
        `Meu Pluggy request failed: ${rawMessage}`,
        {
          provider: PLUGGY_PROVIDER_NAME,
          code: "UNKNOWN",
          retryable: false,
          ...statusOption,
          cause: error,
        },
      );
    }
  }

  return new OpenFinanceProviderError(
    "Unexpected error while communicating with Meu Pluggy.",
    {
      provider: PLUGGY_PROVIDER_NAME,
      code: "UNKNOWN",
      retryable: false,
      cause: error,
    },
  );
}
