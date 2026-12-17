"use client";

import { ExternalLink, Loader2, PackagePlus, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useCan } from "@/components/app/permissions";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney, formatNumber, fromMinor } from "@/lib/format";
import { AUDIENCE_LABEL } from "@/lib/sizes";
import type { RestockProductOption } from "@/server/stocks";
import { restockProductAction } from "./actions";

export function AddStockDialog({
  categories,
  options,
  currency,
  currentCapitalMinor,
  initialCategoryId,
  initialProductId,
  trigger,
}: {
  categories: { id: string; name: string }[];
  options: RestockProductOption[];
  currency: string;
  currentCapitalMinor: number | null;
  initialCategoryId?: string | null;
  initialProductId?: string;
  trigger?: React.ReactNode;
}) {
  const router = useRouter();
  const canEditPrices = useCan()("product.edit");
  const [open, setOpen] = useState(false);

  const initialProduct = initialProductId ? options.find((o) => o.id === initialProductId) : undefined;
  const defaultCat = initialProduct
    ? initialProduct.categoryId ?? "uncategorized"
    : initialCategoryId ?? "all";

  const [categoryFilter, setCategoryFilter] = useState<string>(defaultCat);
  const [productId, setProductId] = useState<string>(initialProduct?.id ?? "");
  const [qty, setQty] = useState<Record<string, string>>({});
  const [purchasePrice, setPurchasePrice] = useState<string>(
    initialProduct ? String(fromMinor(initialProduct.purchasePriceMinor)) : "",
  );
  const [sellingPrice, setSellingPrice] = useState<string>(
    initialProduct ? String(fromMinor(initialProduct.sellingPriceMinor)) : "",
  );
  const [updatePrices, setUpdatePrices] = useState(true);
  const [supplier, setSupplier] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const filteredProducts = useMemo(() => {
    if (categoryFilter === "all") return options;
    if (categoryFilter === "uncategorized") return options.filter((o) => !o.categoryId);
    return options.filter((o) => o.categoryId === categoryFilter);
  }, [options, categoryFilter]);

  const product = useMemo(() => options.find((o) => o.id === productId), [options, productId]);

  const selectProduct = (id: string) => {
    setProductId(id);
    const p = options.find((o) => o.id === id);
    if (p) {
      setPurchasePrice(String(fromMinor(p.purchasePriceMinor)));
      setSellingPrice(String(fromMinor(p.sellingPriceMinor)));
    }
    setQty({});
    setError(null);
  };

  const resetToInitial = () => {
    setCategoryFilter(defaultCat);
    setProductId(initialProduct?.id ?? "");
    setPurchasePrice(initialProduct ? String(fromMinor(initialProduct.purchasePriceMinor)) : "");
    setSellingPrice(initialProduct ? String(fromMinor(initialProduct.sellingPriceMinor)) : "");
    setQty({});
    setUpdatePrices(true);
    setSupplier("");
    setNote("");
    setError(null);
  };

  const totalQty = useMemo(() => {
    if (!product) return 0;
    return product.sizes.reduce((s, row) => s + Math.max(0, Math.trunc(Number(qty[row.size] || 0))), 0);
  }, [product, qty]);

  const unitPurchase = Number(purchasePrice) || 0;
  const unitTarget = Number(sellingPrice) || 0;
  const batchCostMinor = Math.round(unitPurchase * 100) * totalQty;
  const batchTargetMinor = Math.round(unitTarget * 100) * totalQty;
  const batchProfitMinor = batchTargetMinor - batchCostMinor;
  const newCapitalMinor = currentCapitalMinor !== null ? currentCapitalMinor - batchCostMinor : null;

  const newProductHref =
    categoryFilter && categoryFilter !== "all" && categoryFilter !== "uncategorized"
      ? `/products/new?categoryId=${categoryFilter}`
      : "/products/new";

  const submit = async () => {
    if (!product) {
      setError("Choose a product first.");
      return;
    }
    setSaving(true);
    setError(null);
    const lines = product.sizes.map((s) => ({
      size: s.size,
      quantity: Math.max(0, Math.trunc(Number(qty[s.size] || 0))),
    }));
    const res = await restockProductAction({
      productId: product.id,
      purchasePrice: Number(purchasePrice),
      sellingPrice: Number(sellingPrice),
      updateProductPrices: canEditPrices && updatePrices,
      supplier,
      note,
      lines,
    });
    setSaving(false);
    if (!res.ok) {
      setError(Object.values(res.fieldErrors ?? {})[0]?.[0] ?? res.error);
      return;
    }
    toast.success(`Added ${res.data.quantity} pcs to ${res.data.productName}`, {
      description: `Batch ${res.data.batchNumber} · Cost ${formatMoney(res.data.totalCostMinor, currency)}`,
    });
    setOpen(false);
    resetToInitial();
    router.refresh();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) resetToInitial();
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus /> Add stock
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PackagePlus className="size-5" /> Add stock to inventory
          </DialogTitle>
          <DialogDescription>
            Choose a category to restock an existing product, or create a new product in that category.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {!initialProduct && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>1. Category</Label>
                <Select
                  value={categoryFilter}
                  onValueChange={(v) => {
                    setCategoryFilter(v);
                    setProductId("");
                    setQty({});
                    setError(null);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Choose category" />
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
              </div>

              <div className="space-y-1.5">
                <Label>2. Product in category</Label>
                <Select value={productId} onValueChange={selectProduct}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={filteredProducts.length ? "Choose product" : "No products here"} />
                  </SelectTrigger>
                  <SelectContent>
                    {filteredProducts.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} ({p.available} left)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {!initialProduct && (
            <div className="flex items-center justify-between rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
              <span>Buying a brand-new product design in this category?</span>
              <Link href={newProductHref} className="inline-flex items-center gap-1 font-medium text-foreground hover:underline">
                Create new product <ExternalLink className="size-3" />
              </Link>
            </div>
          )}

          {product && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2.5 text-sm">
                <div>
                  <p className="font-medium">{product.name}</p>
                  <p className="text-xs text-muted-foreground">
                    <span className="font-mono">{product.sku}</span> · {AUDIENCE_LABEL[product.audience]}
                    {product.categoryName ? ` · ${product.categoryName}` : ""}
                  </p>
                </div>
                <span className="text-xs font-medium tabular text-muted-foreground">{formatNumber(product.available)} left right now</span>
              </div>

              <div className="space-y-2">
                <Label>Quantities to add by size</Label>
                <div className="divide-y rounded-lg border">
                  {product.sizes.map((s) => (
                    <div key={s.size} className="flex items-center justify-between gap-3 px-3 py-2">
                      <Label htmlFor={`rs-${s.size}`} className="flex items-center gap-3">
                        <span className="grid h-7 min-w-10 place-items-center rounded bg-primary px-2 text-xs font-semibold text-primary-foreground">
                          {s.size}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {s.label} · <span className="tabular">{s.onHand} on hand</span>
                        </span>
                      </Label>
                      <Input
                        id={`rs-${s.size}`}
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={1}
                        placeholder="0"
                        className="w-24 text-right tabular"
                        value={qty[s.size] ?? ""}
                        onChange={(e) => setQty((prev) => ({ ...prev, [s.size]: e.target.value }))}
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="rs-cost">Purchase price / piece</Label>
                  <div className="relative">
                    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">{currency}</span>
                    <Input
                      id="rs-cost"
                      type="number"
                      min={0}
                      step="0.01"
                      className="pl-11 tabular"
                      value={purchasePrice}
                      onChange={(e) => setPurchasePrice(e.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rs-target">Target sale price / piece</Label>
                  <div className="relative">
                    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">{currency}</span>
                    <Input
                      id="rs-target"
                      type="number"
                      min={0.01}
                      step="0.01"
                      className="pl-11 tabular"
                      value={sellingPrice}
                      onChange={(e) => setSellingPrice(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {canEditPrices && (
                <label className="flex items-center justify-between rounded-lg border px-3 py-2.5 text-sm">
                  <span>
                    <span className="block font-medium">Update product default prices</span>
                    <span className="text-xs text-muted-foreground">Apply this purchase & target price to the product record.</span>
                  </span>
                  <Switch checked={updatePrices} onCheckedChange={setUpdatePrices} />
                </label>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="rs-supplier">Supplier (optional)</Label>
                  <Input id="rs-supplier" placeholder="e.g. Shah Alam Market" value={supplier} onChange={(e) => setSupplier(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rs-note">Batch note (optional)</Label>
                  <Textarea id="rs-note" rows={1} placeholder="e.g. Restock batch #2" value={note} onChange={(e) => setNote(e.target.value)} />
                </div>
              </div>

              {totalQty > 0 && (
                <div className="space-y-1.5 rounded-xl border bg-muted/40 p-3.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Pieces added</span>
                    <span className="font-semibold tabular">{formatNumber(totalQty)} pcs</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Total purchase cost</span>
                    <span className="font-semibold tabular text-destructive">−{formatMoney(batchCostMinor, currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Target sales value</span>
                    <span className="font-semibold tabular">{formatMoney(batchTargetMinor, currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Expected gross profit</span>
                    <span className="font-semibold tabular text-success">{formatMoney(batchProfitMinor, currency)}</span>
                  </div>
                  {newCapitalMinor !== null && (
                    <>
                      <div className="my-1 border-t" />
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Business base balance after purchase</span>
                        <span className="font-semibold tabular">
                          {formatMoney(currentCapitalMinor!, currency)} → {formatMoney(newCapitalMinor, currency)}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}

          {error && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={saving || !product}>
            {saving && <Loader2 className="animate-spin" />} Add stock
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
