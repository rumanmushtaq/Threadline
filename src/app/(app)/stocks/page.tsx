import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth/current";
import { can } from "@/server/auth/permissions";
import { getCapitalSummary } from "@/server/capital";
import { db } from "@/server/db";
import { listCategories } from "@/server/products";
import { getSettings } from "@/server/settings";
import { batchFiltersSchema, listStockBatchesPage, listStocks, restockOptions, stockFiltersSchema } from "@/server/stocks";
import { StocksBoard } from "./stocks-board";

export const metadata: Metadata = { title: "Stocks" };

export default async function StocksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePageUser("stock.view");
  const params = await searchParams;
  const tab = params.tab === "history" ? "history" : "stocks";
  // Both tabs share the search, category, page and rows-per-page parameters, so each
  // only reads them while it is the open tab. The KPI cards then cover all stock.
  const stockFilters = stockFiltersSchema.parse(tab === "stocks" ? params : {});
  const batchFilters = batchFiltersSchema.parse(tab === "history" ? params : {});
  const settings = await getSettings(db);

  const [stocks, batches, categories, options, capital] = await Promise.all([
    listStocks(db, stockFilters, settings.lowStockThreshold),
    listStockBatchesPage(db, batchFilters),
    listCategories(db),
    can(user.role, "inventory.stock_in") ? restockOptions(db) : [],
    can(user.role, "capital.view") ? getCapitalSummary(db) : null,
  ]);

  return (
    <StocksBoard
      rows={stocks.rows}
      summary={stocks.summary}
      stockPaging={{ page: stocks.page, pageCount: stocks.pageCount, total: stocks.total, limit: stocks.limit }}
      batches={batches.rows.map((b) => ({ ...b, createdAt: b.createdAt.toISOString() }))}
      batchPaging={{ page: batches.page, pageCount: batches.pageCount, total: batches.total, limit: batches.limit }}
      categories={categories}
      options={options}
      currency={settings.currencySymbol}
      threshold={settings.lowStockThreshold}
      currentCapitalMinor={capital ? capital.currentCapitalMinor : null}
      initialTab={tab}
    />
  );
}
