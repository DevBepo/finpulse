import { describe, expect, it, vi } from "vitest";
import {
  createLivePluggyProvider,
  createMockPluggyProvider,
  createOpenFinanceProvider,
  type PluggySdkClient,
} from "../src/adapters/pluggy/index.js";
import { toAccountingDate } from "../src/domain/accounting-date.js";
import { Money } from "../src/domain/money.js";
import {
  OpenFinanceAuthenticationError,
  OpenFinanceConsentExpiredError,
  OpenFinanceProviderError,
  OpenFinanceRateLimitError,
  OpenFinanceUnavailableError,
} from "../src/domain/open-finance.js";

describe("Deterministic mock Pluggy provider (PLUGGY_MODE=mock)", () => {
  const referenceDate = new Date("2026-04-15T15:00:00.000Z");

  it("returns deterministic Banco Inter Checking Account and Credit Card balances", async () => {
    const providerA = createMockPluggyProvider({ referenceDate });
    const providerB = createMockPluggyProvider({ referenceDate });

    const accountsA = await providerA.fetchAccounts();
    const accountsB = await providerB.fetchAccounts();

    expect(accountsA).toEqual(accountsB);
    expect(accountsA).toHaveLength(2);

    const checking = accountsA.find((a) => a.type === "CHECKING");
    const creditCard = accountsA.find((a) => a.type === "CREDIT_CARD");

    expect(checking).toBeDefined();
    expect(checking?.provider).toBe("pluggy");
    expect(checking?.currency).toBe("BRL");
    expect(Number.isSafeInteger(checking?.balanceMinorUnits)).toBe(true);
    expect(checking?.creditLimit).toBeNull();

    expect(creditCard).toBeDefined();
    expect(creditCard?.provider).toBe("pluggy");
    expect(creditCard?.currency).toBe("BRL");
    expect(Number.isSafeInteger(creditCard?.balanceMinorUnits)).toBe(true);
    expect(creditCard?.creditLimit).toBeInstanceOf(Money);
  });

  it("reproduces purchases, 2/3 installment, matching bill-payment pair, Refund, Pending tx, and Sao Paulo month-boundary purchase", async () => {
    const provider = createMockPluggyProvider({ referenceDate });
    const accounts = await provider.fetchAccounts();
    const checking = accounts.find((a) => a.type === "CHECKING");
    const creditCard = accounts.find((a) => a.type === "CREDIT_CARD");
    if (!checking || !creditCard) {
      throw new Error("Expected mock Checking Account and Credit Card");
    }

    const from = new Date("2026-01-01T00:00:00.000Z");
    const checkingTxs = await provider.fetchTransactions({
      accountExternalId: checking.externalId,
      accountType: "CHECKING",
      from,
    });
    const creditTxs = await provider.fetchTransactions({
      accountExternalId: creditCard.externalId,
      accountType: "CREDIT_CARD",
      from,
    });
    const allTxs = [...checkingTxs, ...creditTxs];

    // Salary income on checking
    expect(
      checkingTxs.some(
        (tx) => tx.kind === "INCOME" && tx.defaultCategorySlug === "salary",
      ),
    ).toBe(true);

    // Purchases on both accounts
    expect(checkingTxs.some((tx) => tx.kind === "EXPENSE")).toBe(true);
    expect(creditTxs.some((tx) => tx.kind === "EXPENSE")).toBe(true);

    // Credit Card installment 2/3 with externalBillId
    const installmentTx = creditTxs.find(
      (tx) => tx.installmentNumber === 2 && tx.totalInstallments === 3,
    );
    expect(installmentTx).toBeDefined();
    expect(installmentTx?.kind).toBe("EXPENSE");
    expect(installmentTx?.externalBillId).toBeTruthy();

    // Matching bill-payment pair across Checking and Credit Card
    const checkingBillPayment = checkingTxs.find(
      (tx) => tx.kind === "INTERNAL_TRANSFER",
    );
    const creditBillPayment = creditTxs.find(
      (tx) => tx.kind === "INTERNAL_TRANSFER",
    );
    expect(checkingBillPayment).toBeDefined();
    expect(creditBillPayment).toBeDefined();
    expect(checkingBillPayment?.amount).toEqual(creditBillPayment?.amount);

    // Credit Card Refund
    const refundTx = creditTxs.find((tx) => tx.kind === "REFUND");
    expect(refundTx).toBeDefined();
    expect(refundTx?.amount.minorUnits).toBeGreaterThan(0);

    // Pending transaction
    expect(allTxs.some((tx) => tx.status === "PENDING")).toBe(true);

    // Late-night month-boundary purchase in America/Sao_Paulo:
    // UTC month differs from America/Sao_Paulo accounting month.
    const lateNightBoundaryTx = creditTxs.find((tx) => {
      const utcMonth = tx.occurredAt.toISOString().slice(0, 7);
      const saoPauloDate = toAccountingDate(tx.occurredAt, "America/Sao_Paulo");
      const saoPauloMonth = saoPauloDate.slice(0, 7);
      return utcMonth !== saoPauloMonth;
    });
    if (!lateNightBoundaryTx) {
      throw new Error("Expected a Sao Paulo month-boundary transaction");
    }
    expect(
      toAccountingDate(lateNightBoundaryTx.occurredAt, "America/Sao_Paulo"),
    ).toBe("2026-03-31");
    expect(lateNightBoundaryTx.occurredAt.toISOString().slice(0, 10)).toBe(
      "2026-04-01",
    );

    // Unknown provider category preserved and mapped to uncategorized
    const uncategorizedTx = allTxs.find(
      (tx) =>
        tx.defaultCategorySlug === "uncategorized" &&
        tx.providerCategory !== null,
    );
    expect(uncategorizedTx).toBeDefined();

    // Date range filtering works
    const filtered = await provider.fetchTransactions({
      accountExternalId: creditCard.externalId,
      accountType: "CREDIT_CARD",
      from: new Date("2026-04-01T00:00:00.000Z"),
    });
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.length).toBeLessThan(creditTxs.length);
    for (const tx of filtered) {
      expect(tx.occurredAt.getTime()).toBeGreaterThanOrEqual(
        new Date("2026-04-01T00:00:00.000Z").getTime(),
      );
    }
  });
});

describe("Live Pluggy provider adapter (PLUGGY_MODE=live)", () => {
  function createStubClient(
    overrides: Partial<PluggySdkClient> = {},
  ): PluggySdkClient {
    return {
      fetchItem: vi.fn().mockResolvedValue({
        id: "item-inter-1",
        status: "UPDATED",
        executionStatus: "SUCCESS",
        error: null,
        consentExpiresAt: new Date("2027-01-01T00:00:00.000Z"),
      }),
      fetchAccounts: vi.fn().mockResolvedValue({
        results: [
          {
            id: "acc-chk-1",
            itemId: "item-inter-1",
            type: "BANK",
            subtype: "CHECKING_ACCOUNT",
            number: "0001",
            balance: 1234.56,
            name: "Conta Corrente",
            marketingName: "Banco Inter Checking",
            currencyCode: "BRL",
            creditData: null,
          },
          {
            id: "acc-cc-1",
            itemId: "item-inter-1",
            type: "CREDIT",
            subtype: "CREDIT_CARD",
            number: "9999",
            balance: 456.78,
            name: "Cartao Inter",
            marketingName: "Banco Inter Mastercard",
            currencyCode: "BRL",
            creditData: { creditLimit: 10000 },
          },
        ],
        page: 1,
        total: 2,
        totalPages: 1,
      }),
      fetchTransactionsCursor: vi.fn().mockResolvedValue({
        results: [],
        next: null,
      }),
      ...overrides,
    };
  }

  it("fetches accounts and paginates through all cursor pages with dateFrom/dateTo filters", async () => {
    const fetchTransactionsCursor = vi
      .fn()
      .mockResolvedValueOnce({
        results: [
          {
            id: "tx-page-1",
            accountId: "acc-cc-1",
            date: new Date("2026-03-10T12:00:00.000Z"),
            description: "Uber *Trip",
            type: "DEBIT",
            amount: 24.9,
            currencyCode: "BRL",
            category: "Taxi and ride-hailing",
            status: "POSTED",
            creditCardMetadata: null,
          },
        ],
        next: "/v2/transactions?accountId=acc-cc-1&after=cursor-page-2",
      })
      .mockResolvedValueOnce({
        results: [
          {
            id: "tx-page-2",
            accountId: "acc-cc-1",
            date: new Date("2026-03-11T12:00:00.000Z"),
            description: "Estorno Uber",
            type: "CREDIT",
            amount: -24.9,
            currencyCode: "BRL",
            category: "Taxi and ride-hailing",
            status: "POSTED",
            creditCardMetadata: null,
          },
        ],
        next: null,
      });

    const client = createStubClient({ fetchTransactionsCursor });
    const provider = createLivePluggyProvider({
      itemId: "item-inter-1",
      client,
      now: () => new Date("2026-04-15T12:00:00.000Z"),
    });

    const accounts = await provider.fetchAccounts();
    expect(accounts).toHaveLength(2);
    expect(accounts[0]?.balanceMinorUnits).toBe(123456);
    expect(accounts[1]?.creditLimit).toEqual(new Money(1000000, "BRL"));

    const from = new Date("2026-03-01T00:00:00.000Z");
    const to = new Date("2026-04-01T00:00:00.000Z");
    const txs = await provider.fetchTransactions({
      accountExternalId: "acc-cc-1",
      accountType: "CREDIT_CARD",
      from,
      to,
    });

    expect(fetchTransactionsCursor).toHaveBeenCalledTimes(2);
    expect(fetchTransactionsCursor).toHaveBeenNthCalledWith(1, "acc-cc-1", {
      dateFrom: "2026-03-01T00:00:00.000Z",
      dateTo: "2026-04-01T00:00:00.000Z",
    });
    expect(fetchTransactionsCursor).toHaveBeenNthCalledWith(2, "acc-cc-1", {
      dateFrom: "2026-03-01T00:00:00.000Z",
      dateTo: "2026-04-01T00:00:00.000Z",
      after: "cursor-page-2",
    });

    expect(txs).toHaveLength(2);
    expect(txs[0]?.kind).toBe("EXPENSE");
    expect(txs[0]?.amount).toEqual(new Money(2490, "BRL"));
    expect(txs[0]?.defaultCategorySlug).toBe("transport");
    expect(txs[1]?.kind).toBe("REFUND");
    expect(txs[1]?.amount).toEqual(new Money(2490, "BRL"));
  });

  it("propagates OpenFinanceConsentExpiredError when Open Finance consent is expired or revoked on the item", async () => {
    const expiredConsentClient = createStubClient({
      fetchItem: vi.fn().mockResolvedValue({
        id: "item-inter-1",
        status: "UPDATED",
        executionStatus: "SUCCESS",
        error: null,
        consentExpiresAt: new Date("2026-03-01T00:00:00.000Z"),
      }),
    });
    const providerExpired = createLivePluggyProvider({
      itemId: "item-inter-1",
      client: expiredConsentClient,
      now: () => new Date("2026-04-15T12:00:00.000Z"),
    });

    await expect(providerExpired.fetchAccounts()).rejects.toThrow(
      OpenFinanceConsentExpiredError,
    );

    const loginErrorClient = createStubClient({
      fetchItem: vi.fn().mockResolvedValue({
        id: "item-inter-1",
        status: "LOGIN_ERROR",
        executionStatus: "USER_AUTHORIZATION_NOT_GRANTED",
        error: {
          code: "USER_AUTHORIZATION_NOT_GRANTED",
          message: "Consent was revoked by the user",
        },
        consentExpiresAt: null,
      }),
    });
    const providerRevoked = createLivePluggyProvider({
      itemId: "item-inter-1",
      client: loginErrorClient,
      now: () => new Date("2026-04-15T12:00:00.000Z"),
    });

    await expect(providerRevoked.fetchAccounts()).rejects.toThrow(
      OpenFinanceConsentExpiredError,
    );
  });

  it("maps Pluggy SDK API errors to typed domain OpenFinanceProviderErrors", async () => {
    const scenarios: Array<{
      sdkError: unknown;
      expectedClass: new (...args: never[]) => OpenFinanceProviderError;
      expectedCode: string;
    }> = [
      {
        sdkError: {
          code: 403,
          codeDescription: "CONSENT_EXPIRED",
          message: "Open Finance consent expired",
        },
        expectedClass: OpenFinanceConsentExpiredError,
        expectedCode: "CONSENT_EXPIRED",
      },
      {
        sdkError: {
          code: 401,
          codeDescription: "INVALID_API_KEY",
          message: "Invalid credentials",
        },
        expectedClass: OpenFinanceAuthenticationError,
        expectedCode: "AUTHENTICATION_FAILED",
      },
      {
        sdkError: {
          code: 404,
          codeDescription: "ITEM_NOT_FOUND",
          message: "Item not found",
        },
        expectedClass: OpenFinanceProviderError,
        expectedCode: "ITEM_NOT_FOUND",
      },
      {
        sdkError: {
          code: 429,
          codeDescription: "RATE_LIMIT_EXCEEDED",
          message: "Too many requests",
        },
        expectedClass: OpenFinanceRateLimitError,
        expectedCode: "RATE_LIMITED",
      },
      {
        sdkError: {
          code: 503,
          message: "Service unavailable",
        },
        expectedClass: OpenFinanceUnavailableError,
        expectedCode: "PROVIDER_UNAVAILABLE",
      },
      {
        sdkError: Object.assign(new Error("connect ETIMEDOUT"), {
          code: "ETIMEDOUT",
        }),
        expectedClass: OpenFinanceUnavailableError,
        expectedCode: "PROVIDER_UNAVAILABLE",
      },
    ];

    for (const { sdkError, expectedClass, expectedCode } of scenarios) {
      const client = createStubClient({
        fetchTransactionsCursor: vi.fn().mockRejectedValue(sdkError),
      });
      const provider = createLivePluggyProvider({
        itemId: "item-inter-1",
        client,
      });

      let caught: unknown;
      try {
        await provider.fetchTransactions({
          accountExternalId: "acc-cc-1",
          accountType: "CREDIT_CARD",
          from: new Date("2026-03-01T00:00:00.000Z"),
        });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(expectedClass);
      expect((caught as OpenFinanceProviderError).code).toBe(expectedCode);
      expect((caught as OpenFinanceProviderError).provider).toBe("pluggy");
    }
  });

  it("creates mock or live providers via createOpenFinanceProvider factory", async () => {
    const mockProvider = createOpenFinanceProvider({ mode: "mock" });
    expect(mockProvider.providerName).toBe("pluggy");
    expect(await mockProvider.fetchAccounts()).toHaveLength(2);

    const liveProvider = createOpenFinanceProvider({
      mode: "live",
      clientId: "client-id",
      clientSecret: "client-secret",
      itemId: "item-id",
    });
    expect(liveProvider.providerName).toBe("pluggy");
  });
});
