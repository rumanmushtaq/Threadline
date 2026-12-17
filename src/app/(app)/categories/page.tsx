import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth/current";
import { can } from "@/server/auth/permissions";
import { listCategoriesDetailed, listExpenseCategoriesDetailed } from "@/server/categories";
import { db } from "@/server/db";
import { getSettings } from "@/server/settings";
import { CategoriesBoard } from "./categories-board";

export const metadata: Metadata = { title: "Categories" };

export default async function CategoriesPage() {
  const user = await requirePageUser("category.view");
  // Expense totals are money information: only for users who may see expenses.
  const [categories, expenseCategories, settings] = await Promise.all([
    listCategoriesDetailed(db),
    can(user.role, "expense.view") ? listExpenseCategoriesDetailed(db) : null,
    getSettings(db),
  ]);
  return <CategoriesBoard categories={categories} expenseCategories={expenseCategories} currency={settings.currencySymbol} />;
}
