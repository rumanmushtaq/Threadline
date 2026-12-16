import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth/current";
import { listCategoriesDetailed, listExpenseCategoriesDetailed } from "@/server/categories";
import { db } from "@/server/db";
import { getSettings } from "@/server/settings";
import { CategoriesBoard } from "./categories-board";

export const metadata: Metadata = { title: "Categories" };

export default async function CategoriesPage() {
  await requirePageUser("category.view");
  const [categories, expenseCategories, settings] = await Promise.all([
    listCategoriesDetailed(db),
    listExpenseCategoriesDetailed(db),
    getSettings(db),
  ]);
  return <CategoriesBoard categories={categories} expenseCategories={expenseCategories} currency={settings.currencySymbol} />;
}
