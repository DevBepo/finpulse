import {
  transactionsListResponseSchema,
  transactionsQuerySchema,
} from "@finpulse/contracts";
import type { FastifyInstance } from "fastify";
import type { LedgerService } from "../../domain/ledger.js";

export function registerTransactionRoutes(
  app: FastifyInstance,
  ledger: LedgerService,
) {
  app.get("/api/transactions", async (request, reply) => {
    const filters = transactionsQuerySchema.safeParse(request.query);
    if (!filters.success)
      return reply.code(400).send({
        code: "INVALID_TRANSACTION_FILTERS",
        message:
          "Use a valid month (YYYY-MM), Account, Category and description search.",
      });
    const transactions = await ledger.listTransactions(filters.data);
    return transactionsListResponseSchema.parse({
      transactions: transactions.map((row) => ({
        ...row,
        occurredAt: row.occurredAt.toISOString(),
      })),
    });
  });
}
