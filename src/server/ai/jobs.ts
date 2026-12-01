import { and, eq, inArray, sql } from "drizzle-orm";
import type { Executor } from "../db";
import { aiGenerationJobs, productImages, products } from "../db/schema";

/**
 * Queues AI generation for a product. The partial unique index allows only one
 * pending/processing job per product, so duplicates are silently skipped.
 */
export async function enqueueGeneration(
  tx: Executor,
  productId: string,
  requestedBy: string | null,
  requestedProvider: string | null = null,
  mode: "full" | "cutout" = "full",
) {
  const [job] = await tx
    .insert(aiGenerationJobs)
    .values({ productId, requestedBy, requestedProvider, mode, maxAttempts: Number(process.env.AI_MAX_ATTEMPTS ?? 3) })
    .onConflictDoNothing()
    .returning({ id: aiGenerationJobs.id });
  return job ?? null;
}

export async function activeJobFor(tx: Executor, productId: string) {
  const [job] = await tx
    .select({ id: aiGenerationJobs.id, status: aiGenerationJobs.status })
    .from(aiGenerationJobs)
    .where(and(eq(aiGenerationJobs.productId, productId), inArray(aiGenerationJobs.status, ["pending", "processing"])))
    .limit(1);
  return job ?? null;
}

/**
 * Active products that have no store cut-out yet. `skipRecentFailures` leaves out products whose
 * cut-out failed in the last 7 days, so the daily run does not spend the free allowance on the
 * same hopeless photo every morning (the admin button still retries them).
 */
export async function productsMissingCutout(tx: Executor, opts: { skipRecentFailures?: boolean } = {}) {
  return tx
    .select({ id: products.id })
    .from(products)
    .where(
      and(
        eq(products.status, "active"),
        sql`NOT EXISTS (SELECT 1 FROM ${productImages} pi WHERE pi.product_id = ${products.id} AND pi.kind = 'cutout' AND pi.review = 'approved')`,
        opts.skipRecentFailures
          ? sql`NOT EXISTS (SELECT 1 FROM ${aiGenerationJobs} j WHERE j.product_id = ${products.id} AND j.mode = 'cutout' AND j.status = 'failed' AND j.updated_at > now() - interval '7 days')`
          : undefined,
      ),
    );
}

/** Queues a cut-out-only job for every product still missing one; returns how many were queued. */
export async function enqueueMissingCutouts(tx: Executor, requestedBy: string | null, opts: { skipRecentFailures?: boolean } = {}) {
  let queued = 0;
  for (const p of await productsMissingCutout(tx, opts)) if (await enqueueGeneration(tx, p.id, requestedBy, null, "cutout")) queued++;
  return queued;
}
