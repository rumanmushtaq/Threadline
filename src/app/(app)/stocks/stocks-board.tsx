"use client";

import { Boxes, CircleDollarSign, History, PackageCheck, Plus, TrendingUp, Wallet, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Kpi } from "@/components/app/kpi";
import { SearchBox, useListParams } from "@/components/app/list-filters";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { useCan } from "@/components/app/permissions";
import { StockBadge } from "@/components/products/badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDateTime, formatMoney, formatNumber, formatPercent } from "@/lib/format";
import { AUDIENCE_LABEL, AUDIENCES, type Audience } from "@/lib/sizes";
import { STOCK_SORT_LABEL, STOCK_SORTS } from "@/lib/stock-list";
import { cn } from "@/lib/utils";
import type { RestockProductOption } from "@/server/stocks";
import { Thumb } from "../products/products-table";
import { AddStockDialog } from "./add-stock-dialog";

type StockRow = {
  id: string;
  sku: string;
  name: string;
  audience: Audience;
  categoryId: string | null;
  categoryName: string | null;
  purchasePriceMinor: number;
  sellingPriceMinor: number;
  onHand: number;
  reserved: number;
  available: number;
  sold: number;
  purchaseValueMinor: number;
  targetValueMinor: number;
  estimatedProfitMinor: number;
  thumbUrl: string | null;
  sizes: { size: string; onHand: number; reserved: number; available: number; sold: number }[];
};

type BatchRow = {
  id: string;
  batchNumber: string;
  productId: string;
  sku: string;
  productName: string;
  categoryName: string | null;
  quantity: number;
  unitCostMinor: number;
  unitTargetPriceMinor: number;
  totalCostMinor: number;
  supplier: string | null;
  note: string | null;
  sizeBreakdown: { size: string; quantity: number }[];
  userName: string | null;
  createdAt: string;
};

type Summary = {
  products: number;
  onHand: number;
  reserved: number;
  available: number;
  sold: number;
  purchaseValueMinor: number;
  targetValueMinor: number;
  estimatedProfitMinor: number;
};

type Paging = { page: number; pageCount: number; total: number; limit: number };

type Tab = "stocks" | "history";

/** URL keys each tab's filters use. Switching tabs clears them so one tab's search doesn't leak into the other. */
const FILTER_KEYS = ["q", "category", "audience", "stock", "sort", "limit", "page"];

export function StocksBoard({
  rows,
  summary,
  stockPaging,
  batches,
  batchPaging,
  categories,
  options,
  currency,
  threshold,
  currentCapitalMinor,
  initialTab,
}: {
  rows: StockRow[];
  summary: Summary;
  stockPaging: Paging;
  batches: BatchRow[];
  batchPaging: Paging;
  categories: { id: string; name: string }[];
  options: RestockProductOption[];
  currency: string;
  threshold: number;
  currentCapitalMinor: number | null;
  initialTab: Tab;
}) {
  const can = useCan();
  const canStockIn = can("inventory.stock_in");
  const { params, pending, update, clear, replace } = useListParams();
  const [tab, setTab] = useState<Tab>(initialTab);

  const activeCategory = params.get("category");
  const stockFilterKeys = ["q", "category", "audience", "stock", "sort"];
  const batchFilterKeys = ["q", "category"];
  const activeFilters = (tab === "stocks" ? stockFilterKeys : batchFilterKeys).filter((k) => params.get(k)).length;
  const overallMargin = summary.targetValueMinor > 0 ? summary.estimatedProfitMinor / summary.targetValueMinor : NaN;

  const restockDialog = (extra?: { categoryId?: string | null; productId?: string; trigger?: React.ReactElement }) => (
    <AddStockDialog
      categories={categories}
      options={options}
      currency={currency}
      currentCapitalMinor={currentCapitalMinor}
      initialCategoryId={extra?.categoryId}
      initialProductId={extra?.productId}
      trigger={extra?.trigger}
    />
  );

  const categorySelect = (
    <Select value={params.get("category") ?? "all"} onValueChange={(v) => update({ category: v })}>
      <SelectTrigger className="w-full sm:w-44" aria-label="Filter by category">
        <SelectValue placeholder="All categories" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All categories</SelectItem>
        {categories.map((c) => (
          <SelectItem key={c.id} value={c.id}>
            {c.name}
          </SelectItem>
        ))}
        <SelectItem value="uncategorized">Uncategorized</SelectItem>
      </SelectContent>
    </Select>
  );

  const clearButton = activeFilters > 0 && (
    <Button variant="ghost" size="sm" onClick={() => clear(tab === "stocks" ? stockFilterKeys : batchFilterKeys)}>
      <X /> Clear filters ({activeFilters})
    </Button>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Stocks & Pricing"
        description="Track stocks left, unit purchase price, total purchase value, target sale value, and restock directly by category."
        actions={canStockIn && restockDialog({ categoryId: activeCategory })}
      />

      <section className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Kpi
          size="sm"
          icon={Boxes}
          label="Stocks left"
          value={`${formatNumber(summary.available)} pcs`}
          note={`${formatNumber(summary.onHand)} on hand · ${formatNumber(summary.reserved)} reserved · ${formatNumber(summary.sold)} sold`}
        />
        <Kpi
          size="sm"
          icon={Wallet}
          label="Total purchase value"
          value={formatMoney(summary.purchaseValueMinor, currency)}
          note={`across ${formatNumber(summary.products)} active product${summary.products === 1 ? "" : "s"}`}
        />
        <Kpi
          size="sm"
          icon={CircleDollarSign}
          label="Total target price value"
          value={formatMoney(summary.targetValueMinor, currency)}
          note="if all remaining stocks sell at target"
        />
        <Kpi
          size="sm"
          icon={TrendingUp}
          label="Target gross profit"
          value={formatMoney(summary.estimatedProfitMinor, currency)}
          note={`${formatPercent(overallMargin)} gross margin`}
          tone={summary.estimatedProfitMinor < 0 ? "bad" : undefined}
          accent
        />
      </section>

      <Tabs
        value={tab}
        onValueChange={(v) => {
          const nextTab = v as Tab;
          setTab(nextTab);
          // A new tab starts unfiltered on its first page.
          const next = new URLSearchParams(params);
          for (const key of FILTER_KEYS) next.delete(key);
          if (nextTab === "history") next.set("tab", "history");
          else next.delete("tab");
          replace(next);
        }}
      >
        <TabsList>
          <TabsTrigger value="stocks">
            <PackageCheck className="size-3.5" /> Current stocks ({formatNumber(stockPaging.total)})
          </TabsTrigger>
          <TabsTrigger value="history">
            <History className="size-3.5" /> Purchase batches ({formatNumber(batchPaging.total)})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="stocks" className="mt-4 space-y-3">
          <div className={cn("flex flex-col gap-2 rounded-xl border bg-card p-2 sm:flex-row sm:flex-wrap sm:items-center", pending && "opacity-70")}>
            <SearchBox
              value={tab === "stocks" ? (params.get("q") ?? "") : ""}
              onSearch={(q) => update({ q })}
              placeholder="Search product, SKU or category"
              label="Search stocks"
              className="w-full sm:w-72"
            />
            {categorySelect}
            <Select value={params.get("audience") ?? "all"} onValueChange={(v) => update({ audience: v })}>
              <SelectTrigger className="w-full sm:w-36" aria-label="Filter by group">
                <SelectValue placeholder="All groups" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All groups</SelectItem>
                {AUDIENCES.map((a) => (
                  <SelectItem key={a} value={a}>
                    {AUDIENCE_LABEL[a]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={params.get("stock") ?? "all"} onValueChange={(v) => update({ stock: v })}>
              <SelectTrigger className="w-full sm:w-36" aria-label="Filter by stock level">
                <SelectValue placeholder="Any stock" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any stock</SelectItem>
                <SelectItem value="in">In stock</SelectItem>
                <SelectItem value="low">Low stock (≤ {threshold})</SelectItem>
                <SelectItem value="out">Out of stock</SelectItem>
              </SelectContent>
            </Select>
            <Select value={params.get("sort") ?? "newest"} onValueChange={(v) => update({ sort: v === "newest" ? null : v })}>
              <SelectTrigger className="w-full sm:w-48" aria-label="Sort stocks">
                <span className="text-muted-foreground">Sort:</span>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STOCK_SORTS.map((s) => (
                  <SelectItem key={s} value={s}>
                    {STOCK_SORT_LABEL[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {clearButton}
          </div>

          {rows.length === 0 ? (
            <EmptyState
              icon={PackageCheck}
              title={activeFilters ? "No stocks match these filters" : "No stocks yet"}
              description={activeFilters ? "Try another search or clear the filters." : "Add a product to start tracking stock."}
              action={canStockIn && !activeFilters && restockDialog()}
            />
          ) : (
            <>
              {/* The table scrolls sideways inside this box when it is wider than the screen. */}
              <div className="overflow-hidden rounded-xl border bg-card">
                <Table className="min-w-[1080px]">
                  <TableHeader className="bg-muted/40">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="pl-4">Product</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Stocks left (by size)</TableHead>
                      <TableHead className="text-right">Purchase / pc</TableHead>
                      <TableHead className="text-right">Target / pc</TableHead>
                      <TableHead className="text-right">Total purchase</TableHead>
                      <TableHead className="text-right">Total target</TableHead>
                      <TableHead className="text-right">Est. profit</TableHead>
                      {canStockIn && <TableHead className="pr-4 text-right">Restock</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="pl-4">
                          <Link href={`/products/${r.id}`} className="flex items-center gap-3">
                            <Thumb url={r.thumbUrl} name={r.name} />
                            <div className="max-w-56 min-w-0">
                              <p className="truncate font-medium hover:underline" title={r.name}>
                                {r.name}
                              </p>
                              <p className="font-mono text-xs text-muted-foreground">
                                {r.sku} · <span className="font-sans">{AUDIENCE_LABEL[r.audience]}</span>
                              </p>
                            </div>
                          </Link>
                        </TableCell>
                        <TableCell>
                          {r.categoryName ? (
                            <Badge variant="secondary">{r.categoryName}</Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">Uncategorized</span>
                          )}
                        </TableCell>
                        <TableCell className="min-w-52">
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold tabular">{formatNumber(r.available)} left</span>
                              <StockBadge available={r.available} threshold={threshold} />
                            </div>
                            <div className="flex max-w-64 flex-wrap gap-1">
                              {r.sizes.map((s) => (
                                <span
                                  key={s.size}
                                  className={cn(
                                    "rounded border px-1.5 py-0.5 text-[11px] tabular",
                                    s.available > 0 ? "bg-background font-medium" : "border-dashed text-muted-foreground/60",
                                  )}
                                >
                                  {s.size}: {s.available}
                                </span>
                              ))}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular text-muted-foreground">{formatMoney(r.purchasePriceMinor, currency)}</TableCell>
                        <TableCell className="text-right tabular font-medium">{formatMoney(r.sellingPriceMinor, currency)}</TableCell>
                        <TableCell className="text-right tabular">{formatMoney(r.purchaseValueMinor, currency)}</TableCell>
                        <TableCell className="text-right tabular font-medium">{formatMoney(r.targetValueMinor, currency)}</TableCell>
                        <TableCell className={cn("text-right tabular font-semibold", r.estimatedProfitMinor < 0 ? "text-destructive" : "text-success")}>
                          {formatMoney(r.estimatedProfitMinor, currency)}
                        </TableCell>
                        {canStockIn && (
                          <TableCell className="pr-4 text-right">
                            {restockDialog({
                              categoryId: r.categoryId,
                              productId: r.id,
                              trigger: (
                                <Button size="sm" variant="outline">
                                  <Plus /> Add stock
                                </Button>
                              ),
                            })}
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow className="hover:bg-transparent">
                      <TableCell className="pl-4 font-medium" colSpan={2}>
                        Totals for all {formatNumber(summary.products)} matching product{summary.products === 1 ? "" : "s"}
                      </TableCell>
                      <TableCell className="font-semibold tabular">
                        {formatNumber(summary.available)} left ({formatNumber(summary.onHand)} on hand)
                      </TableCell>
                      <TableCell colSpan={2} />
                      <TableCell className="text-right font-semibold tabular">{formatMoney(summary.purchaseValueMinor, currency)}</TableCell>
                      <TableCell className="text-right font-semibold tabular">{formatMoney(summary.targetValueMinor, currency)}</TableCell>
                      <TableCell className={cn("text-right font-semibold tabular", summary.estimatedProfitMinor < 0 ? "text-destructive" : "text-success")}>
                        {formatMoney(summary.estimatedProfitMinor, currency)}
                      </TableCell>
                      {canStockIn && <TableCell />}
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>
              <Pagination {...stockPaging} noun="products" />
            </>
          )}
        </TabsContent>

        <TabsContent value="history" className="mt-4 space-y-3">
          <div className={cn("flex flex-col gap-2 rounded-xl border bg-card p-2 sm:flex-row sm:flex-wrap sm:items-center", pending && "opacity-70")}>
            <SearchBox
              value={tab === "history" ? (params.get("q") ?? "") : ""}
              onSearch={(q) => update({ q })}
              placeholder="Search batch, product, SKU, supplier or note"
              label="Search purchase batches"
              className="w-full sm:w-80"
            />
            {categorySelect}
            {clearButton}
          </div>

          {batches.length === 0 ? (
            <EmptyState
              icon={History}
              title={activeFilters ? "No batches match these filters" : "No stock purchase batches yet"}
              description={activeFilters ? "Try another search or clear the filters." : "Every product creation and restock records a purchase batch here."}
            />
          ) : (
            <>
              <div className="overflow-hidden rounded-xl border bg-card">
                <Table className="min-w-[1000px]">
                  <TableHeader className="bg-muted/40">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="pl-4">Batch</TableHead>
                      <TableHead>When</TableHead>
                      <TableHead>Product</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Sizes added</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">Purchase / pc</TableHead>
                      <TableHead className="text-right">Target / pc</TableHead>
                      <TableHead className="pr-4 text-right">Total cost</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {batches.map((b) => (
                      <TableRow key={b.id}>
                        <TableCell className="pl-4">
                          <span className="font-mono font-medium">{b.batchNumber}</span>
                          {b.supplier && <p className="max-w-44 truncate text-xs text-muted-foreground">{b.supplier}</p>}
                          {b.note && (
                            <p className="max-w-44 truncate text-xs text-muted-foreground" title={b.note}>
                              {b.note}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {formatDateTime(b.createdAt)}
                          {b.userName && <span className="block text-xs">{b.userName}</span>}
                        </TableCell>
                        <TableCell>
                          <Link href={`/products/${b.productId}`} className="block max-w-56 truncate font-medium hover:underline" title={b.productName}>
                            {b.productName}
                          </Link>
                          <div className="font-mono text-xs text-muted-foreground">{b.sku}</div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{b.categoryName ?? "—"}</TableCell>
                        <TableCell>
                          <div className="flex max-w-56 flex-wrap gap-1">
                            {b.sizeBreakdown.map((sb) => (
                              <span key={sb.size} className="rounded border px-1.5 py-0.5 text-[11px] tabular">
                                {sb.size}: +{sb.quantity}
                              </span>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-medium tabular">{formatNumber(b.quantity)}</TableCell>
                        <TableCell className="text-right tabular text-muted-foreground">{formatMoney(b.unitCostMinor, currency)}</TableCell>
                        <TableCell className="text-right tabular">{formatMoney(b.unitTargetPriceMinor, currency)}</TableCell>
                        <TableCell className="pr-4 text-right font-semibold tabular">{formatMoney(b.totalCostMinor, currency)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <Pagination {...batchPaging} noun="batches" />
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
