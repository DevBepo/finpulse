import { PluggyClient } from "pluggy-sdk";
import {
  type FetchTransactionsParams,
  OpenFinanceConsentExpiredError,
  type OpenFinanceProvider,
  type ProviderAccount,
  type ProviderTransaction,
} from "../../domain/open-finance.js";
import { mapPluggyError } from "./errors.js";
import {
  PLUGGY_PROVIDER_NAME,
  type RawPluggyAccount,
  type RawPluggyTransaction,
} from "./raw-types.js";
import {
  translatePluggyAccounts,
  translatePluggyTransactions,
} from "./translator.js";

const EXPIRED_ITEM_STATUSES = new Set([
  "LOGIN_ERROR",
  "WAITING_USER_ACTION",
  "WAITING_USER_INPUT",
]);

const EXPIRED_EXECUTION_ERROR_CODES = new Set([
  "USER_AUTHORIZATION_PENDING",
  "USER_AUTHORIZATION_NOT_GRANTED",
  "INVALID_CREDENTIALS",
  "INVALID_CREDENTIALS_MFA",
  "ACCOUNT_NEEDS_ACTION",
  "ACCOUNT_CREDENTIALS_RESET",
]);

export type RawPluggyItem = {
  readonly id: string;
  readonly status: string;
  readonly executionStatus?: string | null;
  readonly error?: {
    readonly code: string;
    readonly message: string;
  } | null;
  readonly consentExpiresAt?: Date | string | null;
};

export type PluggyCursorPage<T> = {
  readonly results: readonly T[];
  readonly next: string | null;
};

export type PluggyPageResponse<T> = {
  readonly results: readonly T[];
};

export type PluggyTransactionCursorOptions = {
  readonly dateFrom?: string;
  readonly dateTo?: string;
  readonly after?: string;
};

export interface PluggySdkClient {
  fetchItem(itemId: string): Promise<RawPluggyItem>;
  fetchAccounts(itemId: string): Promise<PluggyPageResponse<RawPluggyAccount>>;
  fetchTransactionsCursor(
    accountId: string,
    options?: PluggyTransactionCursorOptions,
  ): Promise<PluggyCursorPage<RawPluggyTransaction>>;
}

export type LivePluggyProviderOptions =
  | {
      readonly clientId: string;
      readonly clientSecret: string;
      readonly itemId: string;
      readonly client?: never;
      readonly now?: () => Date;
    }
  | {
      readonly itemId: string;
      readonly client: PluggySdkClient;
      readonly clientId?: never;
      readonly clientSecret?: never;
      readonly now?: () => Date;
    };

function assertItemConsentActive(item: RawPluggyItem, now: Date): void {
  if (item.consentExpiresAt !== null && item.consentExpiresAt !== undefined) {
    const expiresAt =
      item.consentExpiresAt instanceof Date
        ? item.consentExpiresAt
        : new Date(item.consentExpiresAt);
    if (
      !Number.isNaN(expiresAt.getTime()) &&
      expiresAt.getTime() <= now.getTime()
    ) {
      throw new OpenFinanceConsentExpiredError(
        PLUGGY_PROVIDER_NAME,
        `Open Finance consent expired on ${expiresAt.toISOString().slice(0, 10)}. Renew your Banco Inter connection in Meu Pluggy and try syncing again.`,
      );
    }
  }

  const errorCode = item.error?.code?.toUpperCase() ?? "";
  const executionStatus = item.executionStatus?.toUpperCase() ?? "";

  if (
    EXPIRED_ITEM_STATUSES.has(item.status.toUpperCase()) ||
    EXPIRED_EXECUTION_ERROR_CODES.has(errorCode) ||
    EXPIRED_EXECUTION_ERROR_CODES.has(executionStatus)
  ) {
    throw new OpenFinanceConsentExpiredError(
      PLUGGY_PROVIDER_NAME,
      "Open Finance consent requires re-authorization in Meu Pluggy. Renew your Banco Inter connection and try syncing again.",
    );
  }
}

function extractNextCursor(nextUrl: string | null): string | null {
  if (!nextUrl) {
    return null;
  }

  try {
    const parsed = new URL(nextUrl, "https://api.pluggy.ai");
    const after = parsed.searchParams.get("after");
    return after && after.length > 0 ? after : null;
  } catch {
    return null;
  }
}

export function createLivePluggyProvider(
  options: LivePluggyProviderOptions,
): OpenFinanceProvider {
  const sdkClient: PluggySdkClient =
    options.client ??
    new PluggyClient({
      clientId: options.clientId,
      clientSecret: options.clientSecret,
    });
  const now = options.now ?? (() => new Date());

  return {
    providerName: PLUGGY_PROVIDER_NAME,

    async fetchAccounts(): Promise<ProviderAccount[]> {
      try {
        const item = await sdkClient.fetchItem(options.itemId);
        assertItemConsentActive(item, now());

        const page = await sdkClient.fetchAccounts(options.itemId);
        return translatePluggyAccounts(page.results);
      } catch (error) {
        throw mapPluggyError(error);
      }
    },

    async fetchTransactions(
      params: FetchTransactionsParams,
    ): Promise<ProviderTransaction[]> {
      const baseFilters: PluggyTransactionCursorOptions = {
        dateFrom: params.from.toISOString(),
        ...(params.to ? { dateTo: params.to.toISOString() } : {}),
      };

      try {
        const allRaw: RawPluggyTransaction[] = [];
        let after: string | undefined;
        const seenCursors = new Set<string>();

        while (true) {
          const page = await sdkClient.fetchTransactionsCursor(
            params.accountExternalId,
            after ? { ...baseFilters, after } : baseFilters,
          );
          allRaw.push(...page.results);

          const nextCursor = extractNextCursor(page.next);
          if (!nextCursor || seenCursors.has(nextCursor)) {
            break;
          }
          seenCursors.add(nextCursor);
          after = nextCursor;
        }

        return translatePluggyTransactions(allRaw, {
          accountExternalId: params.accountExternalId,
          accountType: params.accountType,
        });
      } catch (error) {
        throw mapPluggyError(error);
      }
    },
  };
}
