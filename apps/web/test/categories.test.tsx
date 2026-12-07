import {
  apiErrorResponseSchema,
  type CategoriesListResponse,
  categoriesListResponseSchema,
  categoryResponseSchema,
  createCategoryRequestSchema,
  healthResponseSchema,
  updateCategoryRequestSchema,
} from "@finpulse/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "../src/app.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function createDefaultCategoriesFixture(): CategoriesListResponse["categories"] {
  return [
    { id: "cat-food", slug: "food", name: "Food", isSystem: false },
    { id: "cat-housing", slug: "housing", name: "Housing", isSystem: false },
    {
      id: "cat-transport",
      slug: "transport",
      name: "Transport",
      isSystem: false,
    },
    { id: "cat-pets", slug: null, name: "Pets", isSystem: false },
    {
      id: "cat-uncategorized",
      slug: "uncategorized",
      name: "Uncategorized",
      isSystem: true,
    },
  ];
}

it("lists Categories and hides edit and delete controls on the protected Uncategorized Category", async () => {
  const categories = createDefaultCategoriesFixture();

  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url === "/api/health") {
      return Response.json(
        healthResponseSchema.parse({ status: "ok", database: "up" }),
      );
    }
    if (url === "/api/categories") {
      return Response.json(categoriesListResponseSchema.parse({ categories }));
    }
    return new Response("Not Found", { status: 404 });
  });

  render(<App />);

  const categoriesSection = await screen.findByRole("region", {
    name: "Categories",
  });
  expect(await within(categoriesSection).findByText("Food")).toBeDefined();
  expect(within(categoriesSection).getByText("Pets")).toBeDefined();
  expect(within(categoriesSection).getByText("Uncategorized")).toBeDefined();
  expect(within(categoriesSection).getByText("Protected")).toBeDefined();

  expect(
    within(categoriesSection).getByRole("button", { name: "Rename Pets" }),
  ).toBeDefined();
  expect(
    within(categoriesSection).getByRole("button", { name: "Delete Pets" }),
  ).toBeDefined();

  expect(
    within(categoriesSection).queryByRole("button", {
      name: /rename uncategorized/i,
    }),
  ).toBeNull();
  expect(
    within(categoriesSection).queryByRole("button", {
      name: /delete uncategorized/i,
    }),
  ).toBeNull();
});

it("creates a custom Category and shows clear conflict and validation errors", async () => {
  const user = userEvent.setup();
  let categories = createDefaultCategoriesFixture();

  vi.stubGlobal(
    "fetch",
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "/api/health") {
        return Response.json(
          healthResponseSchema.parse({ status: "ok", database: "up" }),
        );
      }

      if (url === "/api/categories" && method === "GET") {
        return Response.json(
          categoriesListResponseSchema.parse({ categories }),
        );
      }

      if (url === "/api/categories" && method === "POST") {
        const body = createCategoryRequestSchema.parse(
          JSON.parse(String(init?.body ?? "{}")),
        );
        const trimmed = body.name.trim();
        if (trimmed.length === 0) {
          return Response.json(
            apiErrorResponseSchema.parse({
              code: "INVALID_CATEGORY_NAME",
              message: "Category name cannot be empty.",
            }),
            { status: 400 },
          );
        }
        const duplicate = categories.some(
          (item) => item.name.trim().toLowerCase() === trimmed.toLowerCase(),
        );
        if (duplicate) {
          return Response.json(
            apiErrorResponseSchema.parse({
              code: "CATEGORY_NAME_CONFLICT",
              message: `A category named "${trimmed}" already exists.`,
            }),
            { status: 409 },
          );
        }

        const created = {
          id: "cat-education",
          slug: null,
          name: trimmed,
          isSystem: false,
        };
        categories = [...categories, created];
        return Response.json(
          categoryResponseSchema.parse({ category: created }),
          { status: 201 },
        );
      }

      return new Response("Not Found", { status: 404 });
    },
  );

  render(<App />);

  const categoriesSection = await screen.findByRole("region", {
    name: "Categories",
  });
  await within(categoriesSection).findByText("Food");

  const nameInput = within(categoriesSection).getByLabelText(
    "New category name",
  ) as HTMLInputElement;
  const addButton = within(categoriesSection).getByRole("button", {
    name: "Add category",
  });

  await user.type(nameInput, "   ");
  await user.click(addButton);
  expect(await within(categoriesSection).findByRole("alert")).toHaveProperty(
    "textContent",
    "Category name cannot be empty.",
  );

  await user.clear(nameInput);
  await user.type(nameInput, "  fOoD  ");
  await user.click(addButton);
  expect(await within(categoriesSection).findByRole("alert")).toHaveProperty(
    "textContent",
    'A category named "fOoD" already exists.',
  );
  expect(nameInput.value).toBe("  fOoD  ");

  await user.clear(nameInput);
  await user.type(nameInput, "  Education  ");
  await user.click(addButton);

  expect(await within(categoriesSection).findByText("Education")).toBeDefined();
  expect(nameInput.value).toBe("");
  expect(within(categoriesSection).queryByRole("alert")).toBeNull();
});

it("renames and deletes custom Categories and displays conflict and deletion error feedback", async () => {
  const user = userEvent.setup();
  let categories = createDefaultCategoriesFixture();
  let failNextDelete = true;

  vi.stubGlobal(
    "fetch",
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "/api/health") {
        return Response.json(
          healthResponseSchema.parse({ status: "ok", database: "up" }),
        );
      }

      if (url === "/api/categories" && method === "GET") {
        return Response.json(
          categoriesListResponseSchema.parse({ categories }),
        );
      }

      if (url.startsWith("/api/categories/") && method === "PATCH") {
        const id = url.slice("/api/categories/".length);
        const body = updateCategoryRequestSchema.parse(
          JSON.parse(String(init?.body ?? "{}")),
        );
        const trimmed = body.name.trim();
        const target = categories.find((item) => item.id === id);
        if (!target) {
          return Response.json(
            apiErrorResponseSchema.parse({
              code: "CATEGORY_NOT_FOUND",
              message: "Category not found.",
            }),
            { status: 404 },
          );
        }
        const duplicate = categories.some(
          (item) =>
            item.id !== id &&
            item.name.trim().toLowerCase() === trimmed.toLowerCase(),
        );
        if (duplicate) {
          return Response.json(
            apiErrorResponseSchema.parse({
              code: "CATEGORY_NAME_CONFLICT",
              message: `A category named "${trimmed}" already exists.`,
            }),
            { status: 409 },
          );
        }

        const updated = { ...target, name: trimmed };
        categories = categories.map((item) =>
          item.id === id ? updated : item,
        );
        return Response.json(
          categoryResponseSchema.parse({ category: updated }),
        );
      }

      if (url.startsWith("/api/categories/") && method === "DELETE") {
        const id = url.slice("/api/categories/".length);
        if (failNextDelete) {
          failNextDelete = false;
          return Response.json(
            apiErrorResponseSchema.parse({
              code: "DELETE_FAILED",
              message: "Temporary error deleting category.",
            }),
            { status: 500 },
          );
        }
        categories = categories.filter((item) => item.id !== id);
        return new Response(null, { status: 204 });
      }

      return new Response("Not Found", { status: 404 });
    },
  );

  render(<App />);

  const categoriesSection = await screen.findByRole("region", {
    name: "Categories",
  });
  await within(categoriesSection).findByText("Pets");

  await user.click(
    within(categoriesSection).getByRole("button", { name: "Rename Pets" }),
  );

  const editInput = within(categoriesSection).getByLabelText(
    "Category name for Pets",
  ) as HTMLInputElement;
  expect(editInput.value).toBe("Pets");

  await user.clear(editInput);
  await user.type(editInput, "  transport ");
  await user.click(
    within(categoriesSection).getByRole("button", { name: "Save" }),
  );

  expect(await within(categoriesSection).findByRole("alert")).toHaveProperty(
    "textContent",
    'A category named "transport" already exists.',
  );

  await user.clear(editInput);
  await user.type(editInput, "  Pet Care  ");
  await user.click(
    within(categoriesSection).getByRole("button", { name: "Save" }),
  );

  expect(await within(categoriesSection).findByText("Pet Care")).toBeDefined();
  expect(within(categoriesSection).queryByText("Pets")).toBeNull();
  expect(within(categoriesSection).queryByRole("alert")).toBeNull();

  await user.click(
    within(categoriesSection).getByRole("button", { name: "Delete Pet Care" }),
  );
  expect(await within(categoriesSection).findByRole("alert")).toHaveProperty(
    "textContent",
    "Temporary error deleting category.",
  );
  expect(within(categoriesSection).getByText("Pet Care")).toBeDefined();

  await user.click(
    within(categoriesSection).getByRole("button", { name: "Delete Pet Care" }),
  );
  await vi.waitFor(() => {
    expect(within(categoriesSection).queryByText("Pet Care")).toBeNull();
  });
  expect(within(categoriesSection).queryByRole("alert")).toBeNull();
});
