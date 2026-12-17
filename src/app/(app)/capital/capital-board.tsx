"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowDownLeft,
  ArrowDownToLine,
  ArrowUpRight,
  Coins,
  HandCoins,
  Landmark,
  Loader2,
  Plus,
  Receipt,
  Search,
  SlidersHorizontal,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { Kpi } from "@/components/app/kpi";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime, formatMoney, formatNumber, fromMinor } from "@/lib/format";
import { applyServerErrors } from "@/lib/form-errors";
import { cn } from "@/lib/utils";
import {
  CAPITAL_ADJUSTMENT_KINDS,
  capitalAdjustmentSchema,
  setBaseCapitalSchema,
  type CapitalAdjustmentInput,
  type CapitalAdjustmentKind,
  type SetBaseCapitalInput,
} from "@/lib/validation/capital";
import type { CapitalTxnType } from "@/server/capital";
import { Pager } from "../products/products-table";
import { recordCapitalAdjustmentAction, setBaseCapitalAction } from "./actions";

type Summary = {
  currency: string;
  baseCapitalMinor: number;
  currentCapitalMinor: number;
  capitalInMinor: number;
  capitalOutMinor: number;
  purchasesMinor: number;
  salesMinor: number;
  expensesMinor: number;
  netChangeMinor: number;
  txnCount: number;
};

type TxnRow = {
  id: number;
  type: CapitalTxnType;
  amountDeltaMinor: number;
  balanceAfterMinor: number;
  referenceType: string | null;
  referenceId: string | null;
  description: string;
  note: string | null;
  userName: string | null;
  createdAt: string;
};

const TYPE_META: Record<CapitalTxnType, { label: string; badge: string }> = {
  base_set: { label: "Base amount", badge: "bg-primary/10 text-primary border-transparent" },
  capital_in: { label: "Capital added", badge: "bg-success/12 text-success border-transparent" },
  capital_out: { label: "Withdrawn", badge: "bg-warning/15 text-warning-foreground dark:text-warning border-transparent" },
  stock_purchase: { label: "Stock purchase", badge: "bg-destructive/10 text-destructive border-transparent" },
  sale_income: { label: "Sale income", badge: "bg-success/12 text-success border-transparent" },
  sale_reversal: { label: "Sale cancelled", badge: "bg-destructive/10 text-destructive border-transparent" },
  expense: { label: "Expense", badge: "bg-destructive/10 text-destructive border-transparent" },
  expense_reversal: { label: "Expense cancelled", badge: "bg-success/12 text-success border-transparent" },
};

function referenceHref(type: string | null, id: string | null): string | null {
  if (!type || !id) return null;
  if (type === "product") return `/products/${id}`;
  if (type === "order") return `/orders/${id}`;
  if (type === "shop_sale") return "/sales";
  if (type === "expense") return "/expenses";
  if (type === "stock_batch") return "/stocks?tab=history";
  return null;
}

export function CapitalBoard({
  summary,
  ledger,
  group,
}: {
  summary: Summary;
  ledger: { rows: TxnRow[]; total: number; page: number; pageCount: number };
  group: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [baseOpen, setBaseOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);

  const cur = summary.currency;
  const netAdjustment = summary.capitalInMinor - summary.capitalOutMinor;

  const updateParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value && value !== "all") next.set(key, value);
    else next.delete(key);
    next.delete("page");
    router.replace(`${pathname}?${next}`, { scroll: false });
  };

  useEffect(() => {
    if (q === (params.get("q") ?? "")) return;
    const t = setTimeout(() => updateParam("q", q.trim() || null), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce search
  }, [q]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Business Capital & Base Amount"
        description="Track your starting base amount, stock purchases, sales income, and expenses with a complete running balance."
        actions={
          <>
            <Button variant="outline" onClick={() => setAdjustOpen(true)}>
              <Plus /> Add entry
            </Button>
            <Button onClick={() => setBaseOpen(true)}>
              <SlidersHorizontal /> Set base amount
            </Button>
          </>
        }
      />

      {summary.baseCapitalMinor === 0 && summary.txnCount === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand/40 bg-brand/5 px-4 py-3 text-sm">
          <div>
            <p className="font-medium">Set your starting business base amount</p>
            <p className="text-xs text-muted-foreground">
              For example, set {formatMoney(5000000, cur)} as your starting capital. Every stock purchase will subtract from it and every sale will add to it automatically. Bought or sold before using the app? Record it with Add entry → Past purchase or Past sale.
            </p>
          </div>
          <Button size="sm" onClick={() => setBaseOpen(true)}>
            Set base amount
          </Button>
        </div>
      )}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Kpi
          icon={Landmark}
          label="Current business balance"
          value={formatMoney(summary.currentCapitalMinor, cur)}
          note={
            summary.netChangeMinor === 0
              ? "matches starting base"
              : `${summary.netChangeMinor > 0 ? "+" : "−"}${formatMoney(Math.abs(summary.netChangeMinor), cur)} vs base`
          }
          tone={summary.currentCapitalMinor < 0 ? "bad" : undefined}
          accent
        />
        <Kpi
          icon={Wallet}
          label="Starting base amount"
          value={formatMoney(summary.baseCapitalMinor, cur)}
          note="initial business capital"
        />
        <Kpi
          icon={ArrowDownToLine}
          label="Stock purchases"
          value={formatMoney(summary.purchasesMinor, cur)}
          note="deducted from balance"
        />
        <Kpi
          icon={HandCoins}
          label="Sales cash in"
          value={formatMoney(summary.salesMinor, cur)}
          note="shop sales + delivered orders"
        />
        <Kpi
          icon={Receipt}
          label="Business expenses"
          value={formatMoney(summary.expensesMinor, cur)}
          note="fuel, rent, packaging & more"
        />
        <Kpi
          icon={Coins}
          label="Capital added / withdrawn"
          value={`${netAdjustment >= 0 ? "+" : "−"}${formatMoney(Math.abs(netAdjustment), cur)}`}
          note={`+${formatMoney(summary.capitalInMinor, cur)} in · −${formatMoney(summary.capitalOutMinor, cur)} out`}
        />
      </section>

      {/* Live Formula Breakdown */}
      <section className="rounded-xl border bg-card p-4">
        <p className="mb-2 text-xs font-medium tracking-wider text-muted-foreground uppercase">Balance calculation</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm tabular">
          <FormulaItem label="Base" value={formatMoney(summary.baseCapitalMinor, cur)} />
          <Op>+</Op>
          <FormulaItem label="Added" value={formatMoney(summary.capitalInMinor, cur)} tone="good" />
          <Op>−</Op>
          <FormulaItem label="Withdrawn" value={formatMoney(summary.capitalOutMinor, cur)} />
          <Op>−</Op>
          <FormulaItem label="Purchases" value={formatMoney(summary.purchasesMinor, cur)} tone="bad" />
          <Op>+</Op>
          <FormulaItem label="Sales" value={formatMoney(summary.salesMinor, cur)} tone="good" />
          <Op>−</Op>
          <FormulaItem label="Expenses" value={formatMoney(summary.expensesMinor, cur)} tone="bad" />
          <Op>=</Op>
          <span className="rounded-lg bg-primary px-3 py-1 font-semibold text-primary-foreground">
            {formatMoney(summary.currentCapitalMinor, cur)}
          </span>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={group} onValueChange={(v) => updateParam("group", v)}>
          <TabsList>
            <TabsTrigger value="all">All ({formatNumber(summary.txnCount)})</TabsTrigger>
            <TabsTrigger value="capital">Base & Capital</TabsTrigger>
            <TabsTrigger value="purchases">Purchases</TabsTrigger>
            <TabsTrigger value="sales">Sales</TabsTrigger>
            <TabsTrigger value="expenses">Expenses</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="relative min-w-56 sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search description or note" className="pl-9" aria-label="Search capital ledger" />
        </div>
      </div>

      {ledger.rows.length === 0 ? (
        <EmptyState
          icon={Landmark}
          title="No capital movements yet"
          description="Set your base amount or record stock purchases and sales to build a complete financial trail."
          action={
            <Button onClick={() => setBaseOpen(true)}>
              <SlidersHorizontal /> Set base amount
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">When</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>By</TableHead>
                  <TableHead className="text-right">Change</TableHead>
                  <TableHead className="pr-4 text-right">Balance after</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ledger.rows.map((r) => {
                  const meta = TYPE_META[r.type];
                  const href = referenceHref(r.referenceType, r.referenceId);
                  const positive = r.amountDeltaMinor >= 0;
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="pl-4 whitespace-nowrap text-muted-foreground">{formatDateTime(r.createdAt)}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={meta.badge}>
                          {meta.label}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {href ? (
                          <Link href={href} className="font-medium hover:underline">
                            {r.description}
                          </Link>
                        ) : (
                          <span className="font-medium">{r.description}</span>
                        )}
                        {r.note && <p className="max-w-md truncate text-xs text-muted-foreground">{r.note}</p>}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{r.userName ?? "System"}</TableCell>
                      <TableCell className={cn("text-right font-medium tabular", positive ? "text-success" : "text-destructive")}>
                        <span className="inline-flex items-center gap-1">
                          {positive ? <ArrowDownLeft className="size-3.5" /> : <ArrowUpRight className="size-3.5" />}
                          {positive ? "+" : "−"}
                          {formatMoney(Math.abs(r.amountDeltaMinor), cur)}
                        </span>
                      </TableCell>
                      <TableCell className={cn("pr-4 text-right font-semibold tabular", r.balanceAfterMinor < 0 && "text-destructive")}>
                        {formatMoney(r.balanceAfterMinor, cur)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <Pager page={ledger.page} pageCount={ledger.pageCount} total={ledger.total} />
        </div>
      )}

      {baseOpen && (
        <SetBaseDialog
          currency={cur}
          baseMinor={summary.baseCapitalMinor}
          currentMinor={summary.currentCapitalMinor}
          onClose={() => setBaseOpen(false)}
          onSaved={() => {
            setBaseOpen(false);
            router.refresh();
          }}
        />
      )}

      {adjustOpen && (
        <CapitalAdjustDialog
          currency={cur}
          currentMinor={summary.currentCapitalMinor}
          onClose={() => setAdjustOpen(false)}
          onSaved={() => {
            setAdjustOpen(false);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function FormulaItem({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-2.5 py-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={cn("font-semibold", tone === "good" && "text-success", tone === "bad" && "text-destructive")}>{value}</span>
    </span>
  );
}

function Op({ children }: { children: React.ReactNode }) {
  return <span className="font-semibold text-muted-foreground">{children}</span>;
}

function SetBaseDialog({
  currency,
  baseMinor,
  currentMinor,
  onClose,
  onSaved,
}: {
  currency: string;
  baseMinor: number;
  currentMinor: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const form = useForm<z.input<typeof setBaseCapitalSchema>, unknown, SetBaseCapitalInput>({
    resolver: zodResolver(setBaseCapitalSchema),
    defaultValues: {
      amount: fromMinor(baseMinor || 0),
      mode: "set_base",
      note: "",
    },
  });
  const mode = form.watch("mode");
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    const res = await setBaseCapitalAction(values);
    if (!res.ok) return applyServerErrors(res, form.setError);
    toast.success("Business base amount updated");
    onSaved();
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Set business base amount</DialogTitle>
          <DialogDescription>
            Current starting base: {formatMoney(baseMinor, currency)} · Live balance: {formatMoney(currentMinor, currency)}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                form.setValue("mode", "set_base");
                form.setValue("amount", fromMinor(baseMinor));
              }}
              className={cn(
                "rounded-lg border p-3 text-left text-xs transition",
                mode === "set_base" ? "border-brand bg-brand/5 ring-1 ring-brand" : "hover:bg-muted/40",
              )}
            >
              <span className="block font-medium text-foreground">Starting base amount</span>
              <span className="text-muted-foreground">Shifts current balance by the change in base</span>
            </button>
            <button
              type="button"
              onClick={() => {
                form.setValue("mode", "set_current");
                form.setValue("amount", fromMinor(currentMinor));
              }}
              className={cn(
                "rounded-lg border p-3 text-left text-xs transition",
                mode === "set_current" ? "border-brand bg-brand/5 ring-1 ring-brand" : "hover:bg-muted/40",
              )}
            >
              <span className="block font-medium text-foreground">Set exact cash now</span>
              <span className="text-muted-foreground">Reconcile live balance to an exact amount</span>
            </button>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cap-amount">{mode === "set_base" ? "Base amount" : "Exact balance now"}</Label>
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">{currency}</span>
              <Input id="cap-amount" type="number" step="0.01" min={0} className="pl-11 tabular" aria-invalid={!!errors.amount} {...form.register("amount", { valueAsNumber: true })} />
            </div>
            {errors.amount && <p className="text-xs text-destructive">{errors.amount.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cap-note">Note (optional)</Label>
            <Textarea id="cap-note" rows={2} placeholder="e.g. Initial investment for winter collection" {...form.register("note")} />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="animate-spin" />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const ADJUST_TEXT: Record<CapitalAdjustmentKind, { tab: string; help: string; placeholder: string; saved: string }> = {
  capital_in: {
    tab: "Add capital (+)",
    help: "Cash the owner puts into the business.",
    placeholder: "e.g. Owner added funds for new stock",
    saved: "Capital added",
  },
  capital_out: {
    tab: "Withdraw cash (−)",
    help: "Cash the owner takes out of the business.",
    placeholder: "e.g. Owner profit draw",
    saved: "Capital withdrawn",
  },
  stock_purchase: {
    tab: "Past purchase (−)",
    help: "Clothes bought outside the app, e.g. before you started using it. Only the money is recorded; no stock is added. For new stock, use Stocks → Add stock.",
    placeholder: "e.g. First batch of clothes, bought before using the app",
    saved: "Past purchase recorded",
  },
  sale_income: {
    tab: "Past sale (+)",
    help: "Money from sales made outside the app, e.g. before you started using it. No stock is taken out. For new sales, use the Sold button or orders.",
    placeholder: "e.g. Sales of the first batch",
    saved: "Past sale recorded",
  },
};

function CapitalAdjustDialog({
  currency,
  currentMinor,
  onClose,
  onSaved,
}: {
  currency: string;
  currentMinor: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const form = useForm<z.input<typeof capitalAdjustmentSchema>, unknown, CapitalAdjustmentInput>({
    resolver: zodResolver(capitalAdjustmentSchema),
    defaultValues: {
      kind: "capital_in",
      amount: undefined,
      note: "",
    },
  });
  const kind = form.watch("kind");
  const text = ADJUST_TEXT[kind];
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    const res = await recordCapitalAdjustmentAction(values);
    if (!res.ok) return applyServerErrors(res, form.setError);
    toast.success(ADJUST_TEXT[values.kind].saved);
    onSaved();
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add an entry</DialogTitle>
          <DialogDescription>Live balance: {formatMoney(currentMinor, currency)}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="space-y-4">
          <Tabs value={kind} onValueChange={(v) => form.setValue("kind", v as CapitalAdjustmentKind)}>
            <TabsList className="grid h-auto w-full grid-cols-2">
              {CAPITAL_ADJUSTMENT_KINDS.map((k) => (
                <TabsTrigger key={k} value={k}>
                  {ADJUST_TEXT[k].tab}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <p className="text-xs text-muted-foreground">{text.help}</p>

          <div className="space-y-1.5">
            <Label htmlFor="adj-amount">Amount</Label>
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">{currency}</span>
              <Input id="adj-amount" type="number" step="0.01" min={0.01} className="pl-11 tabular" aria-invalid={!!errors.amount} {...form.register("amount", { valueAsNumber: true })} />
            </div>
            {errors.amount && <p className="text-xs text-destructive">{errors.amount.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="adj-note">Reason / note</Label>
            <Textarea id="adj-note" rows={2} placeholder={text.placeholder} aria-invalid={!!errors.note} {...form.register("note")} />
            {errors.note && <p className="text-xs text-destructive">{errors.note.message}</p>}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="animate-spin" />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
