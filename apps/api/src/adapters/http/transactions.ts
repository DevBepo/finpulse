import {
  apiErrorResponseSchema,
  transactionsListResponseSchema,
  transactionsQuerySchema,
  updateTransactionRequestSchema,
} from "@finpulse/contracts";
import type { FastifyInstance } from "fastify";
import type { LedgerService } from "../../domain/ledger.js";

export function registerTransactionRoutes(
  app: FastifyInstance,
  ledger: LedgerService,
) {
  app.patch<{ Params: { id: string } }>(
    "/api/transactions/:id",
    async (request, reply) => {
      const parsed = updateTransactionRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send(
          apiErrorResponseSchema.parse({
            code: "INVALID_TRANSACTION_UPDATE",
            message:
              "Provide a Category ID, a valid Transaction kind, or both.",
          }),
        );
      }

      const result = await ledger.updateOverrides(
        request.params.id,
        parsed.data,
      );
      if (result === "invalid_category") {
        return reply.code(400).send(
          apiErrorResponseSchema.parse({
            code: "INVALID_TRANSACTION_CATEGORY",
            message: "That Category no longer exists.",
          }),
        );
      }
      if (result === "transaction_not_found") {
        return reply.code(404).send(
          apiErrorResponseSchema.parse({
            code: "TRANSACTION_NOT_FOUND",
            message: "Transaction not found.",
          }),
        );
      }
      return reply.code(204).send();
    },
  );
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
