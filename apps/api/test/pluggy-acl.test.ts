import { describe, expect, it } from "vitest";
import { decimalToSignedMinorUnits } from "../src/adapters/pluggy/money-conversion.js";
import {
  translatePluggyAccount,
  translatePluggyAccounts,
  translatePluggyTransaction,
} from "../src/adapters/pluggy/translator.js";
import { toAccountingDate } from "../src/domain/accounting-date.js";
import { Money } from "../src/domain/money.js";
import { OpenFinanceInvalidPayloadError } from "../src/domain/open-finance.js";

describe("Pluggy ACL account translation", () => {
  it("normalizes Checking Account and Credit Card balances to exact integer minor units without float drift", () => {
    const accounts = translatePluggyAccounts([
      {
        id: "pluggy-checking-1",
        itemId: "item-1",
        type: "BANK",
        subtype: "CHECKING_ACCOUNT",
        number: "0001-9",
        balance: 19.99,
        name: "Conta Corrente",
        marketingName: "Banco Inter Checking",
        currencyCode: "BRL",
        creditData: null,
      },
      {
        id: "pluggy-credit-1",
        itemId: "item-1",
        type: "CREDIT",
        subtype: "CREDIT_CARD",
        number: "5432",
        balance: 100.1,
        name: "Cartao Inter",
        marketingName: "Banco Inter Mastercard Black",
        currencyCode: "BRL",
        creditData: {
          creditLimit: 15000.55,
        },
      },
      {
        id: "pluggy-savings-1",
        itemId: "item-1",
        type: "BANK",
        subtype: "SAVINGS_ACCOUNT",
        number: "0002-0",
        balance: 500,
        name: "Poupanca",
        marketingName: null,
        currencyCode: "BRL",
        creditData: null,
      },
    ]);

    expect(accounts).toEqual([
      {
        provider: "pluggy",
        externalId: "pluggy-checking-1",
        name: "Banco Inter Checking",
        type: "CHECKING",
        balanceMinorUnits: 1999,
        currency: "BRL",
        creditLimit: null,
      },
      {
        provider: "pluggy",
        externalId: "pluggy-credit-1",
        name: "Banco Inter Mastercard Black",
        type: "CREDIT_CARD",
        balanceMinorUnits: 10010,
        currency: "BRL",
        creditLimit: new Money(1500055, "BRL"),
      },
    ]);
  });

  it("preserves negative overdrawn checking balances as exact signed integer minor units", () => {
    const account = translatePluggyAccount({
      id: "pluggy-checking-overdraft",
      itemId: "item-1",
      type: "BANK",
      subtype: "CHECKING_ACCOUNT",
      number: "0001-9",
      balance: -45.67,
      name: "Conta Corrente",
      marketingName: null,
      currencyCode: "BRL",
      creditData: null,
    });

    expect(account).toEqual({
      provider: "pluggy",
      externalId: "pluggy-checking-overdraft",
      name: "Conta Corrente",
      type: "CHECKING",
      balanceMinorUnits: -4567,
      currency: "BRL",
      creditLimit: null,
    });
  });
});

describe("Pluggy ACL sign normalization and initial classification heuristics", () => {
  it("normalizes Checking Account negative debits to EXPENSE and positive credits to INCOME", () => {
    const expense = translatePluggyTransaction(
      {
        id: "tx-chk-expense",
        accountId: "acc-chk-1",
        date: "2026-03-10T14:22:00.000Z",
        description: "Supermercado Verdemar",
        type: "DEBIT",
        amount: -312.45,
        currencyCode: "BRL",
        category: "Supermarkets",
        status: "POSTED",
      },
      { accountExternalId: "acc-chk-1", accountType: "CHECKING" },
    );

    const income = translatePluggyTransaction(
      {
        id: "tx-chk-salary",
        accountId: "acc-chk-1",
        date: "2026-03-05T11:00:00.000Z",
        description: "TED Salario Empresa",
        type: "CREDIT",
        amount: 9500.0,
        currencyCode: "BRL",
        category: "Salary",
        status: "POSTED",
      },
      { accountExternalId: "acc-chk-1", accountType: "CHECKING" },
    );

    expect(expense.amount).toEqual(new Money(31245, "BRL"));
    expect(expense.kind).toBe("EXPENSE");
    expect(income.amount).toEqual(new Money(950000, "BRL"));
    expect(income.kind).toBe("INCOME");
  });

  it.each(["Pagamento recebido", "Payment received"])(
    "uses %s as a bill-payment signal only on Credit Card credits",
    (description) => {
      const raw = {
        id: "payment",
        date: "2026-03-01",
        description,
        amount: 100,
      };
      expect(
        translatePluggyTransaction(raw, {
          accountExternalId: "checking",
          accountType: "CHECKING",
        }).kind,
      ).toBe("INCOME");
      expect(
        translatePluggyTransaction(
          { ...raw, amount: -100 },
          {
            accountExternalId: "card",
            accountType: "CREDIT_CARD",
          },
        ).kind,
      ).toBe("INTERNAL_TRANSFER");
      expect(
        translatePluggyTransaction(raw, {
          accountExternalId: "card",
          accountType: "CREDIT_CARD",
        }).kind,
      ).toBe("EXPENSE");
    },
  );

  it("classifies Checking Account bill payments and own-account transfers as INTERNAL_TRANSFER", () => {
    const billPaymentByDescription = translatePluggyTransaction(
      {
        id: "tx-chk-bill-1",
        accountId: "acc-chk-1",
        date: "2026-03-15T15:00:00.000Z",
        description: "Pagamento Fatura Cartao Inter",
        type: "DEBIT",
        amount: -1650.0,
        currencyCode: "BRL",
        category: "Transfer",
        status: "POSTED",
      },
      { accountExternalId: "acc-chk-1", accountType: "CHECKING" },
    );

    const ownTransferByCategory = translatePluggyTransaction(
      {
        id: "tx-chk-own-cat",
        accountId: "acc-chk-1",
        date: "2026-03-16T10:00:00.000Z",
        description: "PIX Enviado",
        type: "DEBIT",
        amount: -500.0,
        currencyCode: "BRL",
        category: "Same person transfer",
        status: "POSTED",
      },
      { accountExternalId: "acc-chk-1", accountType: "CHECKING" },
    );

    const ownTransferCreditBySameTaxDocument = translatePluggyTransaction(
      {
        id: "tx-chk-own-doc",
        accountId: "acc-chk-1",
        date: "2026-03-17T10:00:00.000Z",
        description: "PIX Recebido",
        type: "CREDIT",
        amount: 750.25,
        currencyCode: "BRL",
        category: "Transfers",
        status: "POSTED",
        paymentData: {
          payer: {
            name: "Jonas Domingues",
            documentNumber: { type: "CPF", value: "123.456.789-00" },
          },
          receiver: {
            name: "Jonas Domingues",
            documentNumber: { type: "CPF", value: "12345678900" },
          },
        },
      },
      { accountExternalId: "acc-chk-1", accountType: "CHECKING" },
    );

    expect(billPaymentByDescription.kind).toBe("INTERNAL_TRANSFER");
    expect(billPaymentByDescription.amount).toEqual(new Money(165000, "BRL"));
    expect(ownTransferByCategory.kind).toBe("INTERNAL_TRANSFER");
    expect(ownTransferByCategory.amount).toEqual(new Money(50000, "BRL"));
    expect(ownTransferCreditBySameTaxDocument.kind).toBe("INTERNAL_TRANSFER");
    expect(ownTransferCreditBySameTaxDocument.amount).toEqual(
      new Money(75025, "BRL"),
    );
  });

  it("normalizes Credit Card positive debits to EXPENSE, bill-payment credits to INTERNAL_TRANSFER, and other credits to REFUND", () => {
    const purchase = translatePluggyTransaction(
      {
        id: "tx-cc-purchase",
        accountId: "acc-cc-1",
        date: "2026-03-12T18:30:00.000Z",
        description: "iFood *Restaurante",
        type: "DEBIT",
        amount: 19.99,
        currencyCode: "BRL",
        category: "Food",
        status: "POSTED",
      },
      { accountExternalId: "acc-cc-1", accountType: "CREDIT_CARD" },
    );

    const billPaymentCredit = translatePluggyTransaction(
      {
        id: "tx-cc-bill-credit",
        accountId: "acc-cc-1",
        date: "2026-03-15T15:05:00.000Z",
        description: "Pagamento Recebido - Fatura Inter",
        type: "CREDIT",
        amount: -1650.0,
        currencyCode: "BRL",
        category: "Credit card payment",
        status: "POSTED",
      },
      { accountExternalId: "acc-cc-1", accountType: "CREDIT_CARD" },
    );

    const refundCredit = translatePluggyTransaction(
      {
        id: "tx-cc-refund",
        accountId: "acc-cc-1",
        date: "2026-03-18T12:00:00.000Z",
        description: "Estorno Amazon Marketplace",
        type: "CREDIT",
        amount: -129.9,
        currencyCode: "BRL",
        category: "Online shopping",
        status: "POSTED",
      },
      { accountExternalId: "acc-cc-1", accountType: "CREDIT_CARD" },
    );

    expect(purchase.amount).toEqual(new Money(1999, "BRL"));
    expect(purchase.kind).toBe("EXPENSE");

    expect(billPaymentCredit.amount).toEqual(new Money(165000, "BRL"));
    expect(billPaymentCredit.kind).toBe("INTERNAL_TRANSFER");

    expect(refundCredit.amount).toEqual(new Money(12990, "BRL"));
    expect(refundCredit.kind).toBe("REFUND");
  });

  it("avoids floating-point drift on decimal amounts and supports foreign currency amountInAccountCurrency", () => {
    expect(decimalToSignedMinorUnits(19.99, "BRL")).toBe(1999);
    expect(decimalToSignedMinorUnits(0.29, "BRL")).toBe(29);
    expect(decimalToSignedMinorUnits(1.005, "BRL")).toBe(101);
    expect(decimalToSignedMinorUnits(1e-2, "BRL")).toBe(1);
    expect(decimalToSignedMinorUnits(-0, "BRL")).toBe(0);
    expect(Object.is(decimalToSignedMinorUnits(-0, "BRL"), -0)).toBe(false);

    const foreignPurchase = translatePluggyTransaction(
      {
        id: "tx-cc-usd",
        accountId: "acc-cc-1",
        date: "2026-03-20T15:00:00.000Z",
        description: "GitHub Copilot",
        type: "DEBIT",
        amount: 10.0,
        amountInAccountCurrency: 57.89,
        currencyCode: "USD",
        category: "Software",
        status: "POSTED",
      },
      {
        accountExternalId: "acc-cc-1",
        accountType: "CREDIT_CARD",
        accountCurrency: "BRL",
      },
    );

    expect(foreignPurchase.amount).toEqual(new Money(5789, "BRL"));
    expect(foreignPurchase.kind).toBe("EXPENSE");
  });
});

describe("Pluggy ACL category mapping, installment extraction, and lifecycle metadata", () => {
  it("preserves raw providerCategory and maps English and Portuguese categories onto default slugs with uncategorized fallback", () => {
    const cases: Array<[string | null | undefined, string | null, string]> = [
      ["Eating out", "Eating out", "food"],
      ["Alimentação", "Alimentação", "food"],
      ["Rent", "Rent", "housing"],
      ["Taxi and ride-hailing", "Taxi and ride-hailing", "transport"],
      ["Pharmacy", "Pharmacy", "health"],
      ["Entertainment", "Entertainment", "leisure"],
      ["Streaming", "Streaming", "subscriptions"],
      ["Online shopping", "Online shopping", "shopping"],
      ["Salary", "Salary", "salary"],
      ["Bank fees", "Bank fees", "other"],
      ["Mystery Vendor 9000", "Mystery Vendor 9000", "uncategorized"],
      [null, null, "uncategorized"],
      ["   ", null, "uncategorized"],
    ];

    for (const [rawCategory, expectedProviderCategory, expectedSlug] of cases) {
      const tx = translatePluggyTransaction(
        {
          id: `tx-cat-${expectedSlug}-${rawCategory ?? "null"}`,
          accountId: "acc-cc-1",
          date: "2026-03-10T12:00:00.000Z",
          description: "Sample Purchase",
          type: "DEBIT",
          amount: 10,
          currencyCode: "BRL",
          category: rawCategory ?? null,
        },
        { accountExternalId: "acc-cc-1", accountType: "CREDIT_CARD" },
      );

      expect(tx.providerCategory).toBe(expectedProviderCategory);
      expect(tx.defaultCategorySlug).toBe(expectedSlug);
    }
  });

  it("extracts optional Credit Card installment metadata and billId while keeping them null on Checking Accounts", () => {
    const installmentTx = translatePluggyTransaction(
      {
        id: "tx-cc-inst-2-3",
        accountId: "acc-cc-1",
        date: "2026-03-14T16:15:00.000Z",
        description: "Kabum Eletronicos",
        type: "DEBIT",
        amount: 299.9,
        currencyCode: "BRL",
        category: "Electronics",
        status: "POSTED",
        creditCardMetadata: {
          installmentNumber: 2,
          totalInstallments: 3,
          billId: "pluggy-bill-2026-03",
        },
      },
      { accountExternalId: "acc-cc-1", accountType: "CREDIT_CARD" },
    );

    const checkingTx = translatePluggyTransaction(
      {
        id: "tx-chk-no-inst",
        accountId: "acc-chk-1",
        date: "2026-03-14T16:15:00.000Z",
        description: "Pix Loja",
        type: "DEBIT",
        amount: -50,
        currencyCode: "BRL",
        category: "Shopping",
        creditCardMetadata: {
          installmentNumber: 1,
          totalInstallments: 2,
          billId: "should-be-ignored",
        },
      },
      { accountExternalId: "acc-chk-1", accountType: "CHECKING" },
    );

    expect(installmentTx.installmentNumber).toBe(2);
    expect(installmentTx.totalInstallments).toBe(3);
    expect(installmentTx.externalBillId).toBe("pluggy-bill-2026-03");

    expect(checkingTx.installmentNumber).toBeNull();
    expect(checkingTx.totalInstallments).toBeNull();
    expect(checkingTx.externalBillId).toBeNull();
  });

  it("normalizes PENDING vs default POSTED status, preserves Sao Paulo month-boundary instants, and rejects malformed payloads", () => {
    const pendingLateNight = translatePluggyTransaction(
      {
        id: "tx-cc-late-night",
        accountId: "acc-cc-1",
        date: "2026-03-31T23:30:00-03:00",
        description: "Restaurante Meia-Noite",
        type: "DEBIT",
        amount: 88.5,
        currencyCode: "BRL",
        category: "Restaurants",
        status: "PENDING",
      },
      { accountExternalId: "acc-cc-1", accountType: "CREDIT_CARD" },
    );

    expect(pendingLateNight.status).toBe("PENDING");
    expect(pendingLateNight.occurredAt.toISOString()).toBe(
      "2026-04-01T02:30:00.000Z",
    );
    expect(
      toAccountingDate(pendingLateNight.occurredAt, "America/Sao_Paulo"),
    ).toBe("2026-03-31");

    const omittedStatus = translatePluggyTransaction(
      {
        id: "tx-cc-default-posted",
        accountId: "acc-cc-1",
        date: "2026-03-10T10:00:00.000Z",
        description: "Padaria",
        type: "DEBIT",
        amount: 15.0,
        currencyCode: "BRL",
      },
      { accountExternalId: "acc-cc-1", accountType: "CREDIT_CARD" },
    );
    expect(omittedStatus.status).toBe("POSTED");

    expect(() =>
      translatePluggyTransaction(
        {
          id: "tx-bad-date",
          accountId: "acc-cc-1",
          date: "not-a-date",
          description: "Broken",
          type: "DEBIT",
          amount: 10,
          currencyCode: "BRL",
        },
        { accountExternalId: "acc-cc-1", accountType: "CREDIT_CARD" },
      ),
    ).toThrow(OpenFinanceInvalidPayloadError);
  });
});
