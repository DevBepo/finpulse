import type { PluggyConfig } from "../../config.js";
import type { OpenFinanceProvider } from "../../domain/open-finance.js";
import { createLivePluggyProvider } from "./live-provider.js";
import { createMockPluggyProvider } from "./mock-provider.js";

export { mapPluggyCategory } from "./category-mapper.js";
export { mapPluggyError } from "./errors.js";
export { classifyPluggyTransaction } from "./heuristics.js";
export {
  createLivePluggyProvider,
  type LivePluggyProviderOptions,
  type PluggyCursorPage,
  type PluggyPageResponse,
  type PluggySdkClient,
  type PluggyTransactionCursorOptions,
  type RawPluggyItem,
} from "./live-provider.js";
export {
  createMockPluggyProvider,
  type MockPluggyProviderOptions,
} from "./mock-provider.js";
export {
  decimalToNonNegativeMoney,
  decimalToSignedMinorUnits,
} from "./money-conversion.js";
export {
  PLUGGY_PROVIDER_NAME,
  type RawPluggyAccount,
  type RawPluggyCreditCardMetadata,
  type RawPluggyCreditData,
  type RawPluggyPaymentData,
  type RawPluggyPaymentParticipant,
  type RawPluggyTransaction,
} from "./raw-types.js";
export {
  type TranslateTransactionContext,
  translatePluggyAccount,
  translatePluggyAccounts,
  translatePluggyTransaction,
  translatePluggyTransactions,
} from "./translator.js";

export function createOpenFinanceProvider(
  config: PluggyConfig,
): OpenFinanceProvider {
  if (config.mode === "live") {
    return createLivePluggyProvider({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      itemId: config.itemId,
    });
  }

  return createMockPluggyProvider();
}
