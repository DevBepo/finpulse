import { expect, it } from "vitest";
import {
  apiErrorResponseSchema,
  categoriesListResponseSchema,
  categoryResponseSchema,
  categorySchema,
  createCategoryRequestSchema,
  updateCategoryRequestSchema,
} from "../src/index.js";

it("parses valid category DTOs and list/item envelopes", () => {
  const uncategorized = {
    id: "cat-uncategorized",
    slug: "uncategorized",
    name: "Uncategorized",
    isSystem: true,
  };
  const custom = {
    id: "cat-pets",
    slug: null,
    name: "Pets",
    isSystem: false,
  };

  expect(categorySchema.parse(uncategorized)).toEqual(uncategorized);
  expect(categoryResponseSchema.parse({ category: custom })).toEqual({
    category: custom,
  });
  expect(
    categoriesListResponseSchema.parse({
      categories: [custom, uncategorized],
    }),
  ).toEqual({
    categories: [custom, uncategorized],
  });
});

it("validates category mutation payloads and structured error responses", () => {
  expect(createCategoryRequestSchema.parse({ name: "Pets" })).toEqual({
    name: "Pets",
  });
  expect(updateCategoryRequestSchema.parse({ name: "Pet Care" })).toEqual({
    name: "Pet Care",
  });
  expect(
    apiErrorResponseSchema.parse({
      code: "CATEGORY_NAME_CONFLICT",
      message: 'A category named "Pets" already exists.',
    }),
  ).toEqual({
    code: "CATEGORY_NAME_CONFLICT",
    message: 'A category named "Pets" already exists.',
  });
});

it.each([{}, { name: 123 }, { name: null }])(
  "rejects malformed category request payload %j",
  (payload) => {
    expect(() => createCategoryRequestSchema.parse(payload)).toThrow();
    expect(() => updateCategoryRequestSchema.parse(payload)).toThrow();
  },
);
