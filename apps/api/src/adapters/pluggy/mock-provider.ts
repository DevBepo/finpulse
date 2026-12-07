import {
  DEFAULT_APP_TIMEZONE,
  toAccountingDate,
} from "../../domain/accounting-date.js";
import type {
  FetchTransactionsParams,
  OpenFinanceProvider,
  ProviderAccount,
  ProviderTransaction,
} from "../../domain/open-finance.js";
import {
  PLUGGY_PROVIDER_NAME,
  type RawPluggyAccount,
  type RawPluggyTransaction,
} from "./raw-types.js";
import {
  translatePluggyAccounts,
  translatePluggyTransactions,
} from "./translator.js";

const MOCK_CHECKING_ACCOUNT_ID = "mock-inter-checking-001";
const MOCK_CREDIT_CARD_ACCOUNT_ID = "mock-inter-credit-001";

type MonthAnchor = {
  readonly currentYear: number;
  readonly currentMonth: number;
  readonly previousYear: number;
  readonly previousMonth: number;
  readonly previousMonthLastDay: number;
};

function getSaoPauloMonthAnchor(referenceDate: Date): MonthAnchor {
  const isoDate = toAccountingDate(referenceDate, DEFAULT_APP_TIMEZONE);
  const [yearStr, monthStr] = isoDate.split("-");
  const currentYear = Number.parseInt(yearStr ?? "2026", 10);
  const currentMonth = Number.parseInt(monthStr ?? "4", 10);

  const previousMonth = currentMonth === 1 ? 12 : currentMonth - 1;
  const previousYear = currentMonth === 1 ? currentYear - 1 : currentYear;
  const previousMonthLastDay = new Date(
    Date.UTC(previousYear, previousMonth, 0),
  ).getUTCDate();

  return {
    currentYear,
    currentMonth,
    previousYear,
    previousMonth,
    previousMonthLastDay,
  };
}

function saoPauloIso(
  year: number,
  month: number,
  day: number,
  time: string,
): string {
  const y = String(year).padStart(4, "0");
  const m = String(month).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${y}-${m}-${d}T${time}-03:00`;
}

function buildMockRawAccounts(): RawPluggyAccount[] {
  return [
    {
      id: MOCK_CHECKING_ACCOUNT_ID,
      itemId: "mock-inter-item-001",
      type: "BANK",
      subtype: "CHECKING_ACCOUNT",
      number: "0001-9",
      balance: 8420.5,
      name: "Conta Corrente",
      marketingName: "Banco Inter Checking",
      currencyCode: "BRL",
      creditData: null,
    },
    {
      id: MOCK_CREDIT_CARD_ACCOUNT_ID,
      itemId: "mock-inter-item-001",
      type: "CREDIT",
      subtype: "CREDIT_CARD",
      number: "5432",
      balance: 1849.4,
      name: "Cartao Inter",
      marketingName: "Banco Inter Mastercard Black",
      currencyCode: "BRL",
      creditData: {
        creditLimit: 15000.0,
      },
    },
  ];
}

function buildMockRawTransactions(
  anchor: MonthAnchor,
): Readonly<Record<string, RawPluggyTransaction[]>> {
  const prevBillId = `mock-inter-bill-${String(anchor.previousYear).padStart(4, "0")}-${String(anchor.previousMonth).padStart(2, "0")}`;
  const currBillId = `mock-inter-bill-${String(anchor.currentYear).padStart(4, "0")}-${String(anchor.currentMonth).padStart(2, "0")}`;

  const checkingTransactions: RawPluggyTransaction[] = [
    {
      id: "mock-tx-chk-salary",
      accountId: MOCK_CHECKING_ACCOUNT_ID,
      date: saoPauloIso(
        anchor.previousYear,
        anchor.previousMonth,
        5,
        "09:00:00",
      ),
      description: "TED Salario Mensal",
      type: "CREDIT",
      amount: 9500.0,
      currencyCode: "BRL",
      category: "Salary",
      status: "POSTED",
    },
    {
      id: "mock-tx-chk-rent",
      accountId: MOCK_CHECKING_ACCOUNT_ID,
      date: saoPauloIso(
        anchor.previousYear,
        anchor.previousMonth,
        8,
        "10:15:00",
      ),
      description: "PIX Aluguel Apartamento",
      type: "DEBIT",
      amount: -2400.0,
      currencyCode: "BRL",
      category: "Rent",
      status: "POSTED",
    },
    {
      id: "mock-tx-chk-grocery",
      accountId: MOCK_CHECKING_ACCOUNT_ID,
      date: saoPauloIso(
        anchor.previousYear,
        anchor.previousMonth,
        12,
        "17:40:00",
      ),
      description: "Supermercado Verdemar",
      type: "DEBIT",
      amount: -312.45,
      currencyCode: "BRL",
      category: "Supermarkets",
      status: "POSTED",
    },
    {
      id: "mock-tx-chk-bill-payment",
      accountId: MOCK_CHECKING_ACCOUNT_ID,
      date: saoPauloIso(
        anchor.previousYear,
        anchor.previousMonth,
        15,
        "14:00:00",
      ),
      description: "Pagamento Fatura Cartao Inter",
      type: "DEBIT",
      amount: -1650.0,
      currencyCode: "BRL",
      category: "Credit card payment",
      status: "POSTED",
    },
    {
      id: "mock-tx-chk-utilities",
      accountId: MOCK_CHECKING_ACCOUNT_ID,
      date: saoPauloIso(
        anchor.previousYear,
        anchor.previousMonth,
        20,
        "11:30:00",
      ),
      description: "CEMIG Energia Eletrica",
      type: "DEBIT",
      amount: -218.9,
      currencyCode: "BRL",
      category: "Electricity",
      status: "POSTED",
    },
  ];

  const creditCardTransactions: RawPluggyTransaction[] = [
    {
      id: "mock-tx-cc-subscription",
      accountId: MOCK_CREDIT_CARD_ACCOUNT_ID,
      date: saoPauloIso(
        anchor.previousYear,
        anchor.previousMonth,
        6,
        "08:00:00",
      ),
      description: "Spotify Brasil",
      type: "DEBIT",
      amount: 34.9,
      currencyCode: "BRL",
      category: "Streaming",
      status: "POSTED",
      creditCardMetadata: {
        billId: prevBillId,
      },
    },
    {
      id: "mock-tx-cc-transport",
      accountId: MOCK_CREDIT_CARD_ACCOUNT_ID,
      date: saoPauloIso(
        anchor.previousYear,
        anchor.previousMonth,
        10,
        "19:20:00",
      ),
      description: "Uber *Trip",
      type: "DEBIT",
      amount: 42.5,
      currencyCode: "BRL",
      category: "Taxi and ride-hailing",
      status: "POSTED",
      creditCardMetadata: {
        billId: prevBillId,
      },
    },
    {
      id: "mock-tx-cc-health",
      accountId: MOCK_CREDIT_CARD_ACCOUNT_ID,
      date: saoPauloIso(
        anchor.previousYear,
        anchor.previousMonth,
        11,
        "15:10:00",
      ),
      description: "Drogaria Araujo",
      type: "DEBIT",
      amount: 89.9,
      currencyCode: "BRL",
      category: "Pharmacy",
      status: "POSTED",
      creditCardMetadata: {
        billId: prevBillId,
      },
    },
    {
      id: "mock-tx-cc-installment-2-of-3",
      accountId: MOCK_CREDIT_CARD_ACCOUNT_ID,
      date: saoPauloIso(
        anchor.previousYear,
        anchor.previousMonth,
        14,
        "13:05:00",
      ),
      description: "Kabum Eletronicos",
      type: "DEBIT",
      amount: 299.9,
      currencyCode: "BRL",
      category: "Electronics",
      status: "POSTED",
      creditCardMetadata: {
        installmentNumber: 2,
        totalInstallments: 3,
        billId: prevBillId,
      },
    },
    {
      id: "mock-tx-cc-bill-payment",
      accountId: MOCK_CREDIT_CARD_ACCOUNT_ID,
      date: saoPauloIso(
        anchor.previousYear,
        anchor.previousMonth,
        15,
        "14:05:00",
      ),
      description: "Pagamento Recebido - Fatura Inter",
      type: "CREDIT",
      amount: -1650.0,
      currencyCode: "BRL",
      category: "Credit card payment",
      status: "POSTED",
      creditCardMetadata: {
        billId: prevBillId,
      },
    },
    {
      id: "mock-tx-cc-refund",
      accountId: MOCK_CREDIT_CARD_ACCOUNT_ID,
      date: saoPauloIso(
        anchor.previousYear,
        anchor.previousMonth,
        18,
        "12:45:00",
      ),
      description: "Estorno Amazon Marketplace",
      type: "CREDIT",
      amount: -129.9,
      currencyCode: "BRL",
      category: "Online shopping",
      status: "POSTED",
      creditCardMetadata: {
        billId: prevBillId,
      },
    },
    {
      id: "mock-tx-cc-leisure",
      accountId: MOCK_CREDIT_CARD_ACCOUNT_ID,
      date: saoPauloIso(
        anchor.previousYear,
        anchor.previousMonth,
        21,
        "20:30:00",
      ),
      description: "Cinemark Shopping",
      type: "DEBIT",
      amount: 76.0,
      currencyCode: "BRL",
      category: "Entertainment",
      status: "POSTED",
      creditCardMetadata: {
        billId: prevBillId,
      },
    },
    {
      id: "mock-tx-cc-uncategorized",
      accountId: MOCK_CREDIT_CARD_ACCOUNT_ID,
      date: saoPauloIso(
        anchor.previousYear,
        anchor.previousMonth,
        24,
        "16:00:00",
      ),
      description: "Clube de Beneficios Inter",
      type: "DEBIT",
      amount: 49.9,
      currencyCode: "BRL",
      category: "Inter Club Special",
      status: "POSTED",
      creditCardMetadata: {
        billId: prevBillId,
      },
    },
    {
      id: "mock-tx-cc-late-night-boundary",
      accountId: MOCK_CREDIT_CARD_ACCOUNT_ID,
      date: saoPauloIso(
        anchor.previousYear,
        anchor.previousMonth,
        anchor.previousMonthLastDay,
        "23:30:00",
      ),
      description: "Restaurante Meia-Noite",
      type: "DEBIT",
      amount: 118.4,
      currencyCode: "BRL",
      category: "Restaurants",
      status: "POSTED",
      creditCardMetadata: {
        billId: prevBillId,
      },
    },
    {
      id: "mock-tx-cc-pending",
      accountId: MOCK_CREDIT_CARD_ACCOUNT_ID,
      date: saoPauloIso(anchor.currentYear, anchor.currentMonth, 1, "00:15:00"),
      description: "Padaria Artesanal",
      type: "DEBIT",
      amount: 38.75,
      currencyCode: "BRL",
      category: "Food",
      status: "PENDING",
      creditCardMetadata: {
        billId: currBillId,
      },
    },
  ];

  return {
    [MOCK_CHECKING_ACCOUNT_ID]: checkingTransactions,
    [MOCK_CREDIT_CARD_ACCOUNT_ID]: creditCardTransactions,
  };
}

export type MockPluggyProviderOptions = {
  readonly referenceDate?: Date;
};

export function createMockPluggyProvider(
  options: MockPluggyProviderOptions = {},
): OpenFinanceProvider {
  const anchor = getSaoPauloMonthAnchor(options.referenceDate ?? new Date());
  const rawAccounts = buildMockRawAccounts();
  const rawTransactionsByAccount = buildMockRawTransactions(anchor);

  return {
    providerName: PLUGGY_PROVIDER_NAME,

    async fetchAccounts(): Promise<ProviderAccount[]> {
      return translatePluggyAccounts(rawAccounts);
    },

    async fetchTransactions(
      params: FetchTransactionsParams,
    ): Promise<ProviderTransaction[]> {
      const rawList = rawTransactionsByAccount[params.accountExternalId] ?? [];
      const translated = translatePluggyTransactions(rawList, {
        accountExternalId: params.accountExternalId,
        accountType: params.accountType,
      });

      const fromMs = params.from.getTime();
      const toMs = params.to?.getTime();

      return translated.filter((tx) => {
        const ms = tx.occurredAt.getTime();
        if (ms < fromMs) {
          return false;
        }
        if (toMs !== undefined && ms > toMs) {
          return false;
        }
        return true;
      });
    },
  };
}
