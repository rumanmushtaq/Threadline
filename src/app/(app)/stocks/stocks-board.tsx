"use client";

import { Boxes, CircleDollarSign, History, PackageCheck, Plus, Search, TrendingUp, Wallet, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Kpi } from "@/components/app/kpi";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { useCan } from "@/components/app/permissions";
import { StockBadge } from "@/components/products/badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDateTime, formatMoney, formatNumber, formatPercent } from "@/lib/format";
import { AUDIENCE_LABEL, AUDIENCES, type Audience } from "@/lib/sizes";
import { cn } from "@/lib/utils";
import type { RestockProductOption } from "@/server/stocks";
import { Pager, Thumb } from "../products/products-table";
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

export function StocksBoard({
  rows,
  summary,
  batches,
  categories,
  options,
  currency,
  threshold,
  currentCapitalMinor,
  page,
  pageCount,
  total,
  initialTab,
}: {
  rows: StockRow[];
  summary: Summary;
  batches: BatchRow[];
  categories: { id: string; name: string }[];
  options: RestockProductOption[];
  currency: string;
  threshold: number;
  currentCapitalMinor: number | null;
  page: number;
  pageCount: number;
  total: number;
  initialTab: "stocks" | "history";
}) {
  const can = useCan();
  const canStockIn = can("inventory.stock_in");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [tab, setTab] = useState<"stocks" | "history">(initialTab);

  const update = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value && value !== "all") next.set(key, value);
    else next.delete(key);
    next.delete("page");
    startTransition(() => router.replace(`${pathname}?${next}`, { scroll: false }));
  };

  useEffect(() => {
    if (q === (params.get("q") ?? "")) return;
    const t = setTimeout(() => update("q", q.trim() || null), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce search
  }, [q]);

  const activeCategory = params.get("category");
  const anyFilter = ["q", "category", "audience", "stock"].some((k) => params.get(k));
  const overallMargin = summary.targetValueMinor > 0 ? summary.estimatedProfitMinor / summary.targetValueMinor : NaN;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stocks & Pricing"
        description="Track stocks left, unit purchase price, total purchase value, target sale value, and restock directly by category."
        actions={
          canStockIn && (
            <AddStockDialog
              categories={categories}
              options={options}
              currency={currency}
              currentCapitalMinor={currentCapitalMinor}
              initialCategoryId={activeCategory}
            />
          )
        }
      />

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          icon={Boxes}
          label="Stocks left"
          value={`${formatNumber(summary.available)} pcs`}
          note={`${formatNumber(summary.onHand)} on hand · ${formatNumber(summary.reserved)} reserved · ${formatNumber(summary.sold)} sold`}
        />
        <Kpi
          icon={Wallet}
          label="Total purchase value"
          value={formatMoney(summary.purchaseValueMinor, currency)}
          note={`across ${formatNumber(summary.products)} active product${summary.products === 1 ? "" : "s"}`}
        />
        <Kpi
          icon={CircleDollarSign}
          label="Total target price value"
          value={formatMoney(summary.targetValueMinor, currency)}
          note="if all remaining stocks sell at target"
        />
        <Kpi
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
          const nextTab = v as "stocks" | "history";
          setTab(nextTab);
          const next = new URLSearchParams(params);
          if (nextTab === "history") next.set("tab", "history");
          else next.delete("tab");
          startTransition(() => router.replace(`${pathname}?${next}`, { scroll: false }));
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="stocks">
              <PackageCheck className="size-3.5" /> Current stocks ({formatNumber(summary.products)})
            </TabsTrigger>
            <TabsTrigger value="history">
              <History className="size-3.5" /> Stock purchase batches ({batches.length})
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="stocks" className="mt-4 space-y-4">
          <div className={cn("flex flex-wrap items-center gap-2 transition-opacity", pending && "opacity-70")}>
            <div className="relative min-w-56 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search product or SKU" className="pl-9" aria-label="Search stocks" />
            </div>

            <Select value={params.get("category") ?? "all"} onValueChange={(v) => update("category", v)}>
              <SelectTrigger className="w-48" aria-label="Filter by category">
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

            <Select value={params.get("audience") ?? "all"} onValueChange={(v) => update("audience", v)}>
              <SelectTrigger className="w-36" aria-label="Filter by group">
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

            <Select value={params.get("stock") ?? "all"} onValueChange={(v) => update("stock", v)}>
              <SelectTrigger className="w-36" aria-label="Filter by stock level">
                <SelectValue placeholder="Any stock" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any stock</SelectItem>
                <SelectItem value="in">In stock</SelectItem>
                <SelectItem value="low">Low stock</SelectItem>
                <SelectItem value="out">Out of stock</SelectItem>
              </SelectContent>
            </Select>

            {anyFilter && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setQ("");
                  startTransition(() => router.replace(pathname));
                }}
              >
                <X /> Clear
              </Button>
            )}
          </div>

          {rows.length === 0 ? (
            <EmptyState
              icon={PackageCheck}
              title="No stocks match these filters"
              description="Add a new product or clear the filters to see your stocks."
              action={
                canStockIn && (
                  <AddStockDialog
                    categories={categories}
                    options={options}
                    currency={currency}
                    currentCapitalMinor={currentCapitalMinor}
                  />
                )
              }
            />
          ) : (
            <div className="space-y-4">
              <div className="overflow-x-auto rounded-xl border bg-card">
                <Table>
                  <TableHeader>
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
                            <div className="min-w-0">
                              <p className="truncate font-medium hover:underline">{r.name}</p>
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
                        <TableCell>
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold tabular">{formatNumber(r.available)} left</span>
                              <StockBadge available={r.available} threshold={threshold} />
                            </div>
                            <div className="flex flex-wrap gap-1">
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
                            <AddStockDialog
                              categories={categories}
                              options={options}
                              currency={currency}
                              currentCapitalMinor={currentCapitalMinor}
                              initialCategoryId={r.categoryId}
                              initialProductId={r.id}
                              trigger={
                                <Button size="sm" variant="outline">
                                  <Plus /> Add stock
                                </Button>
                              }
                            />
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow className="hover:bg-transparent">
                      <TableCell className="pl-4 font-medium" colSpan={2}>
                        Filtered totals · {formatNumber(summary.products)} product{summary.products === 1 ? "" : "s"}
                      </TableCell>
                      <TableCell className="font-semibold tabular">{formatNumber(summary.available)} left ({formatNumber(summary.onHand)} on hand)</TableCell>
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
              <Pager page={page} pageCount={pageCount} total={total} />
            </div>
          )}
        </TabsContent>

        <TabsContent value="history" className="mt-4">
          {batches.length === 0 ? (
            <EmptyState
              icon={History}
              title="No stock purchase batches yet"
              description="Every product creation and restock records a purchase batch here."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border bg-card">
              <Table>
                <TableHeader>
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
                        {b.supplier && <p className="text-xs text-muted-foreground">{b.supplier}</p>}
                        {b.note && <p className="max-w-44 truncate text-xs text-muted-foreground">{b.note}</p>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {formatDateTime(b.createdAt)}
                        {b.userName && <span className="block text-xs">{b.userName}</span>}
                      </TableCell>
                      <TableCell>
                        <Link href={`/products/${b.productId}`} className="font-medium hover:underline">
                          {b.productName}
                        </Link>
                        <div className="font-mono text-xs text-muted-foreground">{b.sku}</div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{b.categoryName ?? "—"}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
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
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
