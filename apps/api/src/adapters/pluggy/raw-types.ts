export const PLUGGY_PROVIDER_NAME = "pluggy";

export type RawPluggyCreditData = {
  readonly creditLimit?: number | null;
};

export type RawPluggyAccount = {
  readonly id: string;
  readonly itemId?: string;
  readonly type: string;
  readonly subtype?: string | null;
  readonly number?: string;
  readonly balance: number;
  readonly name: string;
  readonly marketingName?: string | null;
  readonly currencyCode?: string | null;
  readonly creditData?: RawPluggyCreditData | null;
};

export type RawPluggyPaymentParticipant = {
  readonly name?: string | null;
  readonly documentNumber?: {
    readonly value?: string | null;
    readonly type?: string | null;
  } | null;
  readonly accountNumber?: string | null;
};

export type RawPluggyPaymentData = {
  readonly payer?: RawPluggyPaymentParticipant | null;
  readonly receiver?: RawPluggyPaymentParticipant | null;
  readonly paymentMethod?: string | null;
  readonly reason?: string | null;
};

export type RawPluggyCreditCardMetadata = {
  readonly installmentNumber?: number | null;
  readonly totalInstallments?: number | null;
  readonly billId?: string | null;
  readonly purchaseDate?: Date | string | null;
};

export type RawPluggyTransaction = {
  readonly id: string;
  readonly accountId?: string;
  readonly date: Date | string;
  readonly description: string;
  readonly descriptionRaw?: string | null;
  readonly type?: string | null;
  readonly amount: number;
  readonly amountInAccountCurrency?: number | null;
  readonly currencyCode?: string | null;
  readonly category?: string | null;
  readonly categoryId?: string | null;
  readonly status?: string | null;
  readonly operationType?: string | null;
  readonly paymentData?: RawPluggyPaymentData | null;
  readonly creditCardMetadata?: RawPluggyCreditCardMetadata | null;
};
