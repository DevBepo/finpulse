import { inspect } from "node:util";
import { expect, it } from "vitest";
import { readConfig } from "../src/config.js";

const databaseUrl = "postgresql://finpulse@127.0.0.1/finpulse_dev";

it("defaults APP_TIMEZONE to São Paulo, port to 3000, and PLUGGY_MODE to mock", () => {
  expect(readConfig({ DATABASE_URL: databaseUrl })).toEqual({
    databaseUrl,
    timeZone: "America/Sao_Paulo",
    port: 3000,
    syncStaleLockTimeoutMs: 600_000,
    pluggy: {
      mode: "mock",
    },
  });
});

it("reads explicit timezone, port, and mock Pluggy settings without credentials", () => {
  expect(
    readConfig({
      DATABASE_URL: databaseUrl,
      APP_TIMEZONE: "UTC",
      API_PORT: "4000",
      PLUGGY_MODE: "mock",
    }),
  ).toEqual({
    databaseUrl,
    timeZone: "UTC",
    port: 4000,
    syncStaleLockTimeoutMs: 600_000,
    pluggy: {
      mode: "mock",
    },
  });
});

it("reads live Pluggy credentials when PLUGGY_MODE=live", () => {
  expect(
    readConfig({
      DATABASE_URL: databaseUrl,
      PLUGGY_MODE: "live",
      PLUGGY_CLIENT_ID: "client-123",
      PLUGGY_CLIENT_SECRET: "secret-456",
      PLUGGY_ITEM_ID: "item-789",
    }),
  ).toEqual({
    databaseUrl,
    timeZone: "America/Sao_Paulo",
    port: 3000,
    syncStaleLockTimeoutMs: 600_000,
    pluggy: {
      mode: "live",
      clientId: "client-123",
      clientSecret: "secret-456",
      itemId: "item-789",
    },
  });
});

it("requires Pluggy credentials only when PLUGGY_MODE=live and rejects invalid modes", () => {
  expect(() =>
    readConfig({
      DATABASE_URL: databaseUrl,
      PLUGGY_MODE: "live",
      PLUGGY_CLIENT_ID: "   ",
    }),
  ).toThrow(/PLUGGY_CLIENT_ID[\s\S]*PLUGGY_CLIENT_SECRET[\s\S]*PLUGGY_ITEM_ID/);

  expect(() =>
    readConfig({
      DATABASE_URL: databaseUrl,
      PLUGGY_MODE: "sandbox",
    }),
  ).toThrow(/PLUGGY_MODE/);
});

it("rejects invalid database URLs, timezones, and TCP ports at startup", () => {
  expect(() =>
    readConfig({
      DATABASE_URL: "https://example.com/finpulse_dev",
      APP_TIMEZONE: "Brazil/Imaginary",
      API_PORT: "65536",
    }),
  ).toThrow(/DATABASE_URL[\s\S]*APP_TIMEZONE[\s\S]*API_PORT/);

  for (const invalidUrl of [
    "postgresql://finpulse@127.0.0.1",
    "postgresql://finpulse@127.0.0.1/",
    "postgresql://finpulse@127.0.0.1//",
  ]) {
    expect(() => readConfig({ DATABASE_URL: invalidUrl })).toThrow(
      /DATABASE_URL/,
    );
  }
});

it("does not leak DATABASE_URL or Pluggy secrets when config validation fails", () => {
  const placeholderSecret = "placeholder_secret_password_123";
  let thrown: unknown;

  try {
    readConfig({
      DATABASE_URL: `postgresql://finpulse:${placeholderSecret}@127.0.0.1:notaport/finpulse_dev`,
      PLUGGY_MODE: "live",
      PLUGGY_CLIENT_SECRET: "top_secret_pluggy_value_999",
    });
  } catch (error) {
    thrown = error;
  }

  expect(thrown).toBeInstanceOf(Error);
  expect(String(thrown)).toMatch(/DATABASE_URL/);
  expect(inspect(thrown)).not.toContain(placeholderSecret);
  expect(inspect(thrown)).not.toContain("top_secret_pluggy_value_999");
});

it("accepts a positive stale-lock timeout and rejects unsafe values", () => {
  expect(
    readConfig({
      DATABASE_URL: databaseUrl,
      SYNC_STALE_LOCK_TIMEOUT_MS: "120000",
    }),
  ).toMatchObject({ syncStaleLockTimeoutMs: 120000 });
  for (const value of ["0", "-1", "1.5", "no", "9007199254740992"]) {
    expect(() =>
      readConfig({
        DATABASE_URL: databaseUrl,
        SYNC_STALE_LOCK_TIMEOUT_MS: value,
      }),
    ).toThrow(/SYNC_STALE_LOCK_TIMEOUT_MS/);
  }
});
