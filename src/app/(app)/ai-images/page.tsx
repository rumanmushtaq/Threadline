import { Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { AiStatusBadge } from "@/components/products/badges";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, timeAgo } from "@/lib/format";
import { defaultProviderName, PROVIDER_LABEL, PROVIDER_NAMES, providerConfigured, type ProviderName } from "@/server/ai/provider";
import { productsMissingCutout } from "@/server/ai/jobs";
import { JOB_STATUSES, jobFiltersSchema, listJobs } from "@/server/ai/queries";
import { requirePageUser } from "@/server/auth/current";
import { can } from "@/server/auth/permissions";
import { asc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { products as productsTable } from "@/server/db/schema";
import { getSettings } from "@/server/settings";
import { AutoRefresh, JobFilters, JobRetryButton, StoreCutoutsButton } from "./job-controls";
import { ManualPhotos } from "./manual-photos";

export const metadata: Metadata = { title: "AI product images" };

function duration(start: Date | null, end: Date | null) {
  if (!start || !end) return "—";
  const s = Math.round((end.getTime() - start.getTime()) / 1000);
  return s < 90 ? `${s}s` : `${Math.round(s / 60)} min`;
}

export default async function AiImagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePageUser("ai.view");
  const filters = jobFiltersSchema.parse(await searchParams);
  const filtered = Boolean(filters.status || filters.q || filters.provider);
  const [{ counts, rows, total, page, limit, pageCount }, products, settings, missingCutouts] = await Promise.all([
    listJobs(db, filters),
    db.select({ id: productsTable.id, sku: productsTable.sku, name: productsTable.name }).from(productsTable).where(eq(productsTable.status, "active")).orderBy(asc(productsTable.name)),
    getSettings(db),
    productsMissingCutout(db),
  ]);
  const active = (counts.pending ?? 0) + (counts.processing ?? 0);
  const provider = defaultProviderName();
  const configured = (PROVIDER_NAMES as readonly string[]).includes(provider) && providerConfigured(provider as ProviderName);

  return (
    <>
      <PageHeader
        title="AI product images"
        description="Generation jobs run in the background with automatic retries. Text on marketing cards is drawn by a fixed template, never by the AI. No AI yet? Add your own photos by hand."
        actions={<ManualPhotos products={products} logoOn={settings.photoLogo} />}
      />
      {active > 0 && <AutoRefresh />}
      {!configured && (
        <p className="mb-4 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          The AI provider <span className="font-medium">{provider}</span> has no API key yet, so jobs will fail with “AI provider not configured”. Products still save
          normally. Add the key to the server environment and use Retry.
        </p>
      )}
      {can(user.role, "ai.regenerate") && (
        <div className="mb-4 flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-medium">Store cut-outs</p>
            <p className="text-sm text-muted-foreground">
              {products.length - missingCutouts.length} of {products.length} products have a cut-out for the{" "}
              <Link href="/store" className="underline underline-offset-4" target="_blank">
                store
              </Link>
              : the piece alone, made by AI from its photo. The missing ones are made every morning within the free daily allowance; this button makes them now.
            </p>
          </div>
          <StoreCutoutsButton missing={missingCutouts.length} />
        </div>
      )}
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {JOB_STATUSES.map((s) => (
          <Link
            key={s}
            href={filters.status === s ? "/ai-images" : `/ai-images?status=${s}`}
            scroll={false}
            className={`flex items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2.5 transition hover:border-foreground/25 ${filters.status === s ? "ring-1 ring-foreground/30" : ""}`}
          >
            <AiStatusBadge status={s} />
            <span className="text-lg font-semibold tabular">{counts[s] ?? 0}</span>
          </Link>
        ))}
      </div>
      <JobFilters
        counts={counts}
        providers={PROVIDER_NAMES.map((p) => ({ value: p, label: PROVIDER_LABEL[p] }))}
      />
      {rows.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          title={filtered ? "No jobs match these filters" : "No generation jobs here"}
          description={filtered ? "Try another search or clear the filters." : "Every new product queues a job automatically."}
        />
      ) : (
        <div className="space-y-3">
        {/* The table scrolls sideways inside this box when it is wider than the screen. */}
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table className="min-w-[1000px]">
            <TableHeader className="bg-muted/40">
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Product</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Attempts</TableHead>
                <TableHead>Duration</TableHead>
                <TableHead>Queued</TableHead>
                <TableHead>Result</TableHead>
                <TableHead className="pr-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((j) => (
                <TableRow key={j.id}>
                  <TableCell className="pl-4">
                    <Link href={`/products/${j.productId}`} className="flex items-center gap-3">
                      {j.originalUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- storage URL
                        <img src={j.originalUrl} alt="" className="h-12 w-10 rounded border object-cover" />
                      ) : (
                        <div className="h-12 w-10 rounded bg-muted" />
                      )}
                      <div className="max-w-56 min-w-0">
                        <p className="truncate font-medium hover:underline" title={j.productName}>
                          {j.productName}
                        </p>
                        <p className="font-mono text-xs text-muted-foreground">{j.sku}</p>
                      </div>
                    </Link>
                  </TableCell>
                  <TableCell>
                    <AiStatusBadge status={j.status} />
                    {j.provider && <p className="mt-1 text-xs text-muted-foreground">via {PROVIDER_LABEL[j.provider as ProviderName] ?? j.provider}</p>}
                    {j.status === "pending" && j.attempts > 0 && (
                      <p className="mt-1 text-xs text-muted-foreground">retry {timeAgo(j.runAfter).replace(" ago", "")}</p>
                    )}
                  </TableCell>
                  <TableCell className="tabular">
                    {j.attempts}/{j.maxAttempts}
                  </TableCell>
                  <TableCell className="tabular text-muted-foreground">{duration(j.startedAt, j.finishedAt)}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {formatDateTime(j.createdAt)}
                    {j.requestedBy && <span className="block text-xs">by {j.requestedBy}</span>}
                  </TableCell>
                  <TableCell className="w-80 max-w-80">
                    {j.thumbUrl ? (
                      <Link href={`/products/${j.productId}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- storage URL */}
                        <img src={j.thumbUrl} alt="Marketing card" className="h-16 w-13 rounded border object-cover" />
                      </Link>
                    ) : j.lastError ? (
                      <p className="line-clamp-3 text-xs whitespace-normal text-destructive" title={j.lastError}>
                        {j.lastError}
                      </p>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="pr-4 text-right">
                    <div className="flex items-center justify-end gap-1">
                      {j.status === "failed" && can(user.role, "photo.upload") && (
                        <Link href={`/products/${j.productId}#photos`} className="rounded-md px-2 py-1 text-xs whitespace-nowrap text-muted-foreground hover:bg-muted hover:text-foreground">
                          Upload instead
                        </Link>
                      )}
                      {can(user.role, "ai.regenerate") && (j.status === "failed" || j.status === "completed") && (
                        <JobRetryButton productId={j.productId} label={j.status === "failed" ? "Retry" : "Regenerate"} />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <Pagination page={page} pageCount={pageCount} total={total} limit={limit} noun="jobs" />
        </div>
      )}
    </>
  );
}
