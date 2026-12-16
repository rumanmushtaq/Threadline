"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseOrThrow, runAction } from "@/server/action";
import { requirePermission } from "@/server/auth/current";
import {
  createCategory,
  deleteCategory,
  deleteExpenseCategory,
  saveExpenseCategory,
  updateCategory,
} from "@/server/categories";
import { db } from "@/server/db";

function refresh() {
  revalidatePath("/categories");
  revalidatePath("/products");
  revalidatePath("/products/new");
  revalidatePath("/stocks");
  revalidatePath("/settings");
  revalidatePath("/shop");
  revalidatePath("/expenses");
}

export async function createCategoryAction(input: unknown) {
  return runAction(async () => {
    const user = await requirePermission("category.manage");
    const created = await createCategory(db, user.id, input);
    refresh();
    return created;
  });
}

export async function updateCategoryAction(input: unknown) {
  return runAction(async () => {
    const user = await requirePermission("category.manage");
    const updated = await updateCategory(db, user.id, input);
    refresh();
    return updated;
  });
}

export async function deleteCategoryAction(input: unknown) {
  return runAction(async () => {
    const user = await requirePermission("category.manage");
    const res = await deleteCategory(db, user.id, input);
    refresh();
    return res;
  });
}

export async function saveExpenseCategoryAction(input: unknown) {
  return runAction(async () => {
    const user = await requirePermission("category.manage");
    const res = await saveExpenseCategory(db, user.id, input);
    refresh();
    return res;
  });
}

export async function deleteExpenseCategoryAction(input: unknown) {
  return runAction(async () => {
    const user = await requirePermission("category.manage");
    const { id } = parseOrThrow(z.object({ id: z.uuid() }), input);
    const res = await deleteExpenseCategory(db, user.id, id);
    refresh();
    return res;
  });
}
