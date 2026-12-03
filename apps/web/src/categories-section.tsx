import type { CategoryDto } from "@finpulse/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import {
  createCategory,
  deleteCategory,
  fetchCategories,
  renameCategory,
} from "./categories-api.js";
import { SUMMARY_QUERY_KEY } from "./summary-section.js";

export const CATEGORIES_QUERY_KEY = ["categories"] as const;

export function CategoriesSection() {
  const queryClient = useQueryClient();
  const [newName, setNewName] = useState("");
  const [editingCategory, setEditingCategory] = useState<{
    id: string;
    originalName: string;
    draftName: string;
  } | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const categoriesQuery = useQuery({
    queryKey: CATEGORIES_QUERY_KEY,
    queryFn: ({ signal }) => fetchCategories(signal),
  });

  const createMutation = useMutation({
    mutationFn: (name: string) => createCategory(name),
    onSuccess: async () => {
      setNewName("");
      setFeedbackError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ["transactions"] }),
        queryClient.invalidateQueries({ queryKey: SUMMARY_QUERY_KEY }),
      ]);
    },
    onError: (error) => {
      setFeedbackError(
        error instanceof Error ? error.message : "Unable to create category.",
      );
    },
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      renameCategory(id, name),
    onSuccess: async () => {
      setEditingCategory(null);
      setFeedbackError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ["transactions"] }),
        queryClient.invalidateQueries({ queryKey: SUMMARY_QUERY_KEY }),
      ]);
    },
    onError: (error) => {
      setFeedbackError(
        error instanceof Error ? error.message : "Unable to rename category.",
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCategory(id),
    onSuccess: async (_result, deletedId) => {
      if (editingCategory?.id === deletedId) {
        setEditingCategory(null);
      }
      setFeedbackError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ["transactions"] }),
        queryClient.invalidateQueries({ queryKey: SUMMARY_QUERY_KEY }),
      ]);
    },
    onError: (error) => {
      setFeedbackError(
        error instanceof Error ? error.message : "Unable to delete category.",
      );
    },
  });

  function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newName.trim().length === 0) {
      setFeedbackError("Category name cannot be empty.");
      return;
    }
    setFeedbackError(null);
    createMutation.mutate(newName);
  }

  function startEditing(category: CategoryDto) {
    setFeedbackError(null);
    setEditingCategory({
      id: category.id,
      originalName: category.name,
      draftName: category.name,
    });
  }

  function handleRenameSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingCategory) {
      return;
    }
    if (editingCategory.draftName.trim().length === 0) {
      setFeedbackError("Category name cannot be empty.");
      return;
    }
    setFeedbackError(null);
    renameMutation.mutate({
      id: editingCategory.id,
      name: editingCategory.draftName,
    });
  }

  return (
    <section
      aria-labelledby="categories-heading"
      className="rounded-2xl border border-[#d6e1db] bg-white p-6 shadow-sm"
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2
            id="categories-heading"
            className="text-lg font-semibold text-[#182b25]"
          >
            Categories
          </h2>
          <p className="text-sm text-[#52655e]">
            Organize your Transactions with custom Categories. Uncategorized is
            always available as a protected fallback.
          </p>
        </div>
      </div>

      <form
        onSubmit={handleCreateSubmit}
        className="mb-4 flex flex-col gap-2 sm:flex-row"
      >
        <label htmlFor="new-category-name" className="sr-only">
          New category name
        </label>
        <input
          id="new-category-name"
          type="text"
          value={newName}
          onChange={(event) => {
            setNewName(event.target.value);
            if (feedbackError) {
              setFeedbackError(null);
            }
          }}
          placeholder="e.g. Pets, Education"
          maxLength={80}
          className="flex-1 rounded-xl border border-[#d6e1db] bg-white px-3.5 py-2 text-sm text-[#182b25] placeholder-[#72857e] focus:border-[#175135] focus:outline-none"
        />
        <button
          type="submit"
          disabled={createMutation.isPending}
          className="rounded-xl bg-[#182b25] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#243f36] disabled:opacity-60"
        >
          {createMutation.isPending ? "Adding…" : "Add category"}
        </button>
      </form>

      {feedbackError ? (
        <p
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800"
        >
          {feedbackError}
        </p>
      ) : null}

      {categoriesQuery.isPending ? (
        <p className="py-4 text-sm text-[#52655e]">Loading categories…</p>
      ) : categoriesQuery.isError ? (
        <p
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          {categoriesQuery.error instanceof Error
            ? categoriesQuery.error.message
            : "Unable to load categories."}
        </p>
      ) : (
        <ul className="divide-y divide-[#e4ebe7]">
          {categoriesQuery.data.map((category) => {
            const isEditing = editingCategory?.id === category.id;

            return (
              <li
                key={category.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                {isEditing && editingCategory ? (
                  <form
                    onSubmit={handleRenameSubmit}
                    className="flex w-full flex-wrap items-center gap-2"
                  >
                    <label
                      htmlFor={`edit-category-${category.id}`}
                      className="sr-only"
                    >
                      {`Category name for ${editingCategory.originalName}`}
                    </label>
                    <input
                      id={`edit-category-${category.id}`}
                      type="text"
                      value={editingCategory.draftName}
                      maxLength={80}
                      onChange={(event) => {
                        setEditingCategory({
                          ...editingCategory,
                          draftName: event.target.value,
                        });
                        if (feedbackError) {
                          setFeedbackError(null);
                        }
                      }}
                      className="min-w-44 flex-1 rounded-lg border border-[#d6e1db] bg-white px-3 py-1.5 text-sm text-[#182b25] focus:border-[#175135] focus:outline-none"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={renameMutation.isPending}
                        className="rounded-lg bg-[#175135] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#12402a] disabled:opacity-60"
                      >
                        {renameMutation.isPending ? "Saving…" : "Save"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCategory(null);
                          setFeedbackError(null);
                        }}
                        className="rounded-lg border border-[#d6e1db] px-3 py-1.5 text-xs font-medium text-[#182b25] transition hover:bg-[#f1f5f3]"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-[#182b25]">
                        {category.name}
                      </span>
                      {category.isSystem ? (
                        <span className="rounded-full bg-[#edf0ef] px-2.5 py-0.5 text-xs font-medium text-[#384841]">
                          Protected
                        </span>
                      ) : null}
                    </div>

                    {!category.isSystem ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          aria-label={`Rename ${category.name}`}
                          onClick={() => startEditing(category)}
                          className="rounded-lg border border-[#d6e1db] px-3 py-1.5 text-xs font-medium text-[#182b25] transition hover:bg-[#f1f5f3]"
                        >
                          Rename
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${category.name}`}
                          disabled={deleteMutation.isPending}
                          onClick={() => {
                            setFeedbackError(null);
                            deleteMutation.mutate(category.id);
                          }}
                          className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-60"
                        >
                          Delete
                        </button>
                      </div>
                    ) : null}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
