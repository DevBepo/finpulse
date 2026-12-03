import { summaryQuerySchema, summaryResponseSchema } from "@finpulse/contracts";
import type { FastifyInstance } from "fastify";
import {
  SummaryAmountOutOfRangeError,
  type SummaryRepository,
} from "../../domain/summary.js";

export function registerSummaryRoutes(
  app: FastifyInstance,
  repository: SummaryRepository,
) {
  app.get("/api/summary", async (request, reply) => {
    const query = summaryQuerySchema.safeParse(request.query);
    if (!query.success)
      return reply.code(400).send({
        code: "INVALID_MONTH",
        message: "Month must use YYYY-MM with a valid year and month.",
      });
    try {
      return summaryResponseSchema.parse(
        await repository.summarize(query.data.month),
      );
    } catch (error) {
      if (error instanceof SummaryAmountOutOfRangeError)
        return reply.code(422).send({
          code: "SUMMARY_AMOUNT_OUT_OF_RANGE",
          message: error.message,
        });
      throw error;
    }
  });
}
