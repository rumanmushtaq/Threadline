import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth/current";
import { can } from "@/server/auth/permissions";
import { getCapitalSummary } from "@/server/capital";
import { db } from "@/server/db";
import { listCategories } from "@/server/products";
import { getSettings } from "@/server/settings";
import { listStockBatches, listStocks, restockOptions, stockFiltersSchema } from "@/server/stocks";
import { StocksBoard } from "./stocks-board";

export const metadata: Metadata = { title: "Stocks" };

export default async function StocksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePageUser("stock.view");
  const params = await searchParams;
  const filters = stockFiltersSchema.parse(params);
  const initialTab = params.tab === "history" ? "history" : "stocks";
  const settings = await getSettings(db);

  const [stocks, batches, categories, options, capital] = await Promise.all([
    listStocks(db, filters, settings.lowStockThreshold),
    listStockBatches(db, 60),
    listCategories(db),
    can(user.role, "inventory.stock_in") ? restockOptions(db) : [],
    can(user.role, "capital.view") ? getCapitalSummary(db) : null,
  ]);

  return (
    <StocksBoard
      rows={stocks.rows}
      summary={stocks.summary}
      batches={batches.map((b) => ({ ...b, createdAt: b.createdAt.toISOString() }))}
      categories={categories}
      options={options}
      currency={settings.currencySymbol}
      threshold={settings.lowStockThreshold}
      currentCapitalMinor={capital ? capital.currentCapitalMinor : null}
      page={stocks.page}
      pageCount={stocks.pageCount}
      total={stocks.total}
      initialTab={initialTab}
    />
  );
}
