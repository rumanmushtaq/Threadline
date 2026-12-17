import { and, count, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { pageInfo, pagingSchema } from "@/lib/pagination";
import type { Executor } from "../db";
import { aiGenerationJobs, products, users } from "../db/schema";
import { fileUrl } from "../storage";

export const JOB_STATUSES = ["pending", "processing", "completed", "failed"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const jobFiltersSchema = z.object({
  status: z.enum(JOB_STATUSES).optional().catch(undefined),
  q: z.string().trim().max(100).optional().catch(undefined),
  provider: z.string().trim().max(40).optional().catch(undefined),
  ...pagingSchema,
});

export type JobFilters = z.infer<typeof jobFiltersSchema>;

/** One page of AI jobs, newest first. `counts` covers every job, whatever the filters. */
export async function listJobs(db: Executor, f: JobFilters = {}) {
  const conds: SQL[] = [];
  if (f.status) conds.push(eq(aiGenerationJobs.status, f.status));
  if (f.provider) conds.push(eq(aiGenerationJobs.provider, f.provider));
  if (f.q) {
    const term = `%${f.q.replace(/[%_\\]/g, "\\$&")}%`;
    conds.push(or(ilike(products.name, term), ilike(products.sku, term), ilike(aiGenerationJobs.lastError, term))!);
  }
  const where = conds.length ? and(...conds) : undefined;

  const [{ total }] = await db
    .select({ total: count() })
    .from(aiGenerationJobs)
    .innerJoin(products, eq(products.id, aiGenerationJobs.productId))
    .where(where);
  const paging = pageInfo(total, f.page, f.limit);

  const [counts, rows] = await Promise.all([
    db
      .select({ status: aiGenerationJobs.status, n: sql<number>`count(*)::int` })
      .from(aiGenerationJobs)
      .groupBy(aiGenerationJobs.status),
    db
      .select({
        id: aiGenerationJobs.id,
        status: aiGenerationJobs.status,
        provider: aiGenerationJobs.provider,
        attempts: aiGenerationJobs.attempts,
        maxAttempts: aiGenerationJobs.maxAttempts,
        lastError: aiGenerationJobs.lastError,
        runAfter: aiGenerationJobs.runAfter,
        startedAt: aiGenerationJobs.startedAt,
        finishedAt: aiGenerationJobs.finishedAt,
        createdAt: aiGenerationJobs.createdAt,
        productId: products.id,
        productName: products.name,
        sku: products.sku,
        requestedBy: users.name,
        thumbKey: sql<string | null>`(SELECT coalesce(pi.thumb_key, pi.storage_key) FROM product_images pi WHERE pi.job_id = ai_generation_jobs.id AND pi.kind = 'marketing' ORDER BY pi.variant LIMIT 1)`,
        originalKey: sql<string | null>`(SELECT coalesce(pi.thumb_key, pi.storage_key) FROM product_images pi WHERE pi.product_id = products.id AND pi.kind = 'original' LIMIT 1)`,
      })
      .from(aiGenerationJobs)
      .innerJoin(products, eq(products.id, aiGenerationJobs.productId))
      .leftJoin(users, eq(users.id, aiGenerationJobs.requestedBy))
      .where(where)
      .orderBy(desc(aiGenerationJobs.createdAt), desc(aiGenerationJobs.id))
      .limit(paging.limit)
      .offset(paging.offset),
  ]);
  const byStatus = Object.fromEntries(counts.map((c) => [c.status, c.n])) as Partial<Record<JobStatus, number>>;
  return {
    counts: byStatus,
    total,
    page: paging.page,
    limit: paging.limit,
    pageCount: paging.pageCount,
    rows: rows.map((r) => ({ ...r, thumbUrl: fileUrl(r.thumbKey), originalUrl: fileUrl(r.originalKey) })),
  };
}
