import { z } from "zod";
import {
  DEFAULT_APP_TIMEZONE,
  isValidTimeZone,
} from "./domain/accounting-date.js";

const databaseNamePattern = /^\/[^/\s]+$/;

const optionalTrimmedString = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : undefined;
  });

const envSchema = z
  .object({
    DATABASE_URL: z
      .url({ protocol: /^postgres(?:ql)?$/, hostname: /.+/ })
      .refine((url) => {
        const parsed = URL.parse(url);
        return parsed === null || databaseNamePattern.test(parsed.pathname);
      }, "Expected a database name in DATABASE_URL"),
    APP_TIMEZONE: z
      .string()
      .refine(isValidTimeZone, "Expected a valid timezone")
      .default(DEFAULT_APP_TIMEZONE),
    API_PORT: z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.number().int().min(1).max(65_535))
      .default(3000),
    SYNC_STALE_LOCK_TIMEOUT_MS: z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER))
      .default(600_000),
    PLUGGY_MODE: z.enum(["mock", "live"]).default("mock"),
    PLUGGY_CLIENT_ID: optionalTrimmedString,
    PLUGGY_CLIENT_SECRET: optionalTrimmedString,
    PLUGGY_ITEM_ID: optionalTrimmedString,
  })
  .superRefine((env, ctx) => {
    if (env.PLUGGY_MODE !== "live") {
      return;
    }

    if (!env.PLUGGY_CLIENT_ID) {
      ctx.addIssue({
        code: "custom",
        path: ["PLUGGY_CLIENT_ID"],
        message: "PLUGGY_CLIENT_ID is required when PLUGGY_MODE=live",
      });
    }
    if (!env.PLUGGY_CLIENT_SECRET) {
      ctx.addIssue({
        code: "custom",
        path: ["PLUGGY_CLIENT_SECRET"],
        message: "PLUGGY_CLIENT_SECRET is required when PLUGGY_MODE=live",
      });
    }
    if (!env.PLUGGY_ITEM_ID) {
      ctx.addIssue({
        code: "custom",
        path: ["PLUGGY_ITEM_ID"],
        message: "PLUGGY_ITEM_ID is required when PLUGGY_MODE=live",
      });
    }
  });

export type PluggyConfig =
  | { readonly mode: "mock" }
  | {
      readonly mode: "live";
      readonly clientId: string;
      readonly clientSecret: string;
      readonly itemId: string;
    };

export type AppConfig = {
  readonly databaseUrl: string;
  readonly timeZone: string;
  readonly port: number;
  readonly syncStaleLockTimeoutMs: number;
  readonly pluggy: PluggyConfig;
};

export function readConfig(env: NodeJS.ProcessEnv): AppConfig {
  const parsed = envSchema.parse(env);

  const pluggy: PluggyConfig =
    parsed.PLUGGY_MODE === "live"
      ? {
          mode: "live",
          clientId: parsed.PLUGGY_CLIENT_ID as string,
          clientSecret: parsed.PLUGGY_CLIENT_SECRET as string,
          itemId: parsed.PLUGGY_ITEM_ID as string,
        }
      : { mode: "mock" };

  return {
    databaseUrl: parsed.DATABASE_URL,
    timeZone: parsed.APP_TIMEZONE,
    port: parsed.API_PORT,
    syncStaleLockTimeoutMs: parsed.SYNC_STALE_LOCK_TIMEOUT_MS,
    pluggy,
  };
}
