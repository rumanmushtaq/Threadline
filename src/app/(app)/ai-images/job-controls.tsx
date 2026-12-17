"use client";

import { Box, Loader2, RotateCw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
import { toast } from "sonner";
import { SearchBox, useListParams } from "@/components/app/list-filters";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { makeStoreCutoutsAction, regenerateImagesAction } from "../products/actions";

/** Re-renders the page every 10 s while jobs are running. */
export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(t);
  }, [router]);
  return null;
}

/** Status tabs, search and provider filter for the jobs table. Filters live in the URL. */
export function JobFilters({ providers, counts }: { providers: { value: string; label: string }[]; counts: Partial<Record<string, number>> }) {
  const { params, pending, update, clear } = useListParams();
  const keys = ["status", "q", "provider"];
  const active = keys.filter((k) => params.get(k)).length;
  const total = Object.values(counts).reduce<number>((a, b) => a + (b ?? 0), 0);
  const tab = (value: string, label: string, n: number) => (
    <TabsTrigger value={value}>
      {label} <span className="text-muted-foreground tabular">{n}</span>
    </TabsTrigger>
  );
  return (
    <div className={cn("mb-3 space-y-2", pending && "opacity-70")}>
      <Tabs value={params.get("status") ?? "all"} onValueChange={(v) => update({ status: v })}>
        <div className="overflow-x-auto">
          <TabsList>
            {tab("all", "All", total)}
            {tab("pending", "Queued", counts.pending ?? 0)}
            {tab("processing", "Generating", counts.processing ?? 0)}
            {tab("completed", "Ready", counts.completed ?? 0)}
            {tab("failed", "Failed", counts.failed ?? 0)}
          </TabsList>
        </div>
      </Tabs>
      <div className="flex flex-col gap-2 rounded-xl border bg-card p-2 sm:flex-row sm:items-center">
        <SearchBox
          value={params.get("q") ?? ""}
          onSearch={(q) => update({ q })}
          placeholder="Search product, SKU or error"
          label="Search AI jobs"
          className="w-full sm:w-80"
        />
        <Select value={params.get("provider") ?? "all"} onValueChange={(v) => update({ provider: v })}>
          <SelectTrigger className="w-full sm:w-56" aria-label="Filter by AI provider">
            <SelectValue placeholder="All providers" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All providers</SelectItem>
            {providers.map((p) => (
              <SelectItem key={p.value} value={p.value}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {active > 0 && (
          <Button variant="ghost" size="sm" onClick={() => clear(keys)}>
            <X /> Clear filters ({active})
          </Button>
        )}
      </div>
    </div>
  );
}

export function JobRetryButton({ productId, label }: { productId: string; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await regenerateImagesAction({ id: productId });
          if (res.ok) toast.success("Generation queued");
          else toast.error(res.error);
          router.refresh();
        })
      }
    >
      <RotateCw className={pending ? "animate-spin" : ""} /> {label}
    </Button>
  );
}

/** "Make missing cut-outs": queues one for every product still missing it. */
export function StoreCutoutsButton({ missing }: { missing: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending || missing === 0}
      onClick={() =>
        start(async () => {
          const res = await makeStoreCutoutsAction();
          if (!res.ok) return void toast.error(res.error);
          toast.success(res.data.queued ? `${res.data.queued} cut-outs queued` : "Every product is already queued");
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" /> : <Box />} Make missing cut-outs
    </Button>
  );
}
