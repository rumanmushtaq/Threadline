import { asc, eq, sql } from "drizzle-orm";
import { AUDIENCE_LABEL, AUDIENCES, SIZE_LABEL, SIZES, SIZES_BY_AUDIENCE, type Audience, type SizeFormat } from "@/lib/sizes";
import { sizeInputSchema } from "@/lib/validation/size";
import { parseOrThrow } from "./action";
import { logActivity } from "./activity";
import type { Database, Executor } from "./db";
import { orderItems, productSizes, shopSales, sizes, stockBatches } from "./db/schema";
import { AppError, pgCode } from "./errors";

export type SizeRow = {
  id: string;
  code: string;
  label: string;
  format: SizeFormat;
  audiences: Audience[];
  sortOrder: number;
  isActive: boolean;
  productCount: number;
  piecesOnHand: number;
  hasHistory: boolean;
  createdAt: Date;
};

export async function listSizes(db: Executor, opts: { activeOnly?: boolean; format?: SizeFormat; audience?: Audience } = {}): Promise<SizeRow[]> {
  const rows = await db.execute<{
    id: string;
    code: string;
    label: string;
    format: SizeFormat;
    audiences: Audience[];
    sort_order: number;
    is_active: boolean;
    product_count: number;
    pieces_on_hand: number;
    has_history: boolean;
    created_at: string;
  }>(sql`
    SELECT s.id, s.code, s.label, s.format, s.audiences, s.sort_order, s.is_active, s.created_at,
           coalesce((SELECT count(DISTINCT ps.product_id)::int FROM product_sizes ps WHERE ps.size = s.code AND (ps.on_hand > 0 OR ps.reserved > 0 OR ps.sold > 0)), 0) AS product_count,
           coalesce((SELECT sum(ps.on_hand)::int FROM product_sizes ps WHERE ps.size = s.code), 0) AS pieces_on_hand,
           (
             EXISTS (SELECT 1 FROM product_sizes ps WHERE ps.size = s.code AND (ps.on_hand > 0 OR ps.reserved > 0 OR ps.sold > 0))
             OR EXISTS (SELECT 1 FROM order_items oi WHERE oi.size = s.code)
             OR EXISTS (SELECT 1 FROM shop_sales ss WHERE ss.size = s.code)
             OR EXISTS (SELECT 1 FROM product_sizes ps JOIN inventory_transactions it ON it.product_size_id = ps.id WHERE ps.size = s.code)
           ) AS has_history
      FROM sizes s
     ORDER BY s.sort_order ASC, s.code ASC
  `);

  return rows.rows
    .map((r) => ({
      id: r.id,
      code: r.code,
      label: r.label,
      format: r.format,
      audiences: Array.isArray(r.audiences) ? r.audiences : ["adult" as Audience],
      sortOrder: Number(r.sort_order),
      isActive: r.is_active,
      productCount: Number(r.product_count),
      piecesOnHand: Number(r.pieces_on_hand),
      hasHistory: Boolean(r.has_history),
      createdAt: new Date(r.created_at),
    }))
    .filter((r) => (opts.activeOnly ? r.isActive : true))
    .filter((r) => (opts.format ? r.format === opts.format : true))
    .filter((r) => (opts.audience ? r.audiences.includes(opts.audience) : true));
}

/** Active sizes grouped by audience + label lookup + ordered code list, with fallback to static defaults. */
export async function getSizeCatalog(db: Executor) {
  const rows = await db
    .select({
      code: sizes.code,
      label: sizes.label,
      format: sizes.format,
      audiences: sizes.audiences,
      sortOrder: sizes.sortOrder,
    })
    .from(sizes)
    .where(eq(sizes.isActive, true))
    .orderBy(asc(sizes.sortOrder), asc(sizes.code));

  if (!rows.length) {
    return {
      codes: [...SIZES] as string[],
      labels: { ...SIZE_LABEL } as Record<string, string>,
      byAudience: {
        kids: [...SIZES_BY_AUDIENCE.kids],
        youth: [...SIZES_BY_AUDIENCE.youth],
        adult: [...SIZES_BY_AUDIENCE.adult],
      } as Record<Audience, string[]>,
    };
  }

  const byAudience: Record<Audience, string[]> = { kids: [], youth: [], adult: [] };
  const labels: Record<string, string> = {};
  const codes: string[] = [];

  for (const r of rows) {
    codes.push(r.code);
    labels[r.code] = r.label;
    for (const a of AUDIENCES) {
      if (r.audiences.includes(a)) byAudience[a].push(r.code);
    }
  }

  return { codes, labels, byAudience };
}

/**
 * Products are created per group (Kids / Youth / Adult) from that group's active sizes,
 * so a change that leaves a group with none would block new products for it.
 * Locks the (small) sizes table so two concurrent hides cannot both pass.
 */
async function assertEveryGroupHasActiveSize(tx: Executor) {
  const rows = await tx.select({ audiences: sizes.audiences, isActive: sizes.isActive }).from(sizes).for("update");
  const empty = AUDIENCES.filter((a) => !rows.some((r) => r.isActive && r.audiences.includes(a)));
  if (empty.length) {
    const names = empty.map((a) => AUDIENCE_LABEL[a]).join(" and ");
    throw new AppError(
      `${names} would have no active sizes left. Keep at least one active size in every group.`,
      "VALIDATION",
      { audiences: [`${names} needs at least one active size`] },
    );
  }
}

export async function createSize(db: Database, actorId: string, raw: unknown) {
  const input = parseOrThrow(sizeInputSchema, raw);
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(sizes)
        .values({
          code: input.code,
          label: input.label,
          format: input.format,
          audiences: input.audiences,
          sortOrder: input.sortOrder,
          isActive: input.isActive,
        })
        .returning();
      await logActivity(tx, {
        userId: actorId,
        action: "size.created",
        entityType: "size",
        entityId: row.id,
        metadata: { code: row.code, format: row.format },
      });
      return row;
    });
  } catch (err) {
    if (pgCode(err) === "23505") {
      throw new AppError("A size with this code already exists.", "CONFLICT", { code: ["Already exists"] });
    }
    throw err;
  }
}

export async function updateSize(db: Database, actorId: string, raw: unknown) {
  const input = parseOrThrow(sizeInputSchema, raw);
  const id = input.id;
  if (!id) throw new AppError("Size ID is required.", "VALIDATION");
  try {
    return await db.transaction(async (tx) => {
      const [before] = await tx.select().from(sizes).where(eq(sizes.id, id)).for("update");
      if (!before) throw new AppError("Size not found.", "NOT_FOUND");

      const [updated] = await tx
        .update(sizes)
        .set({
          code: input.code,
          label: input.label,
          format: input.format,
          audiences: input.audiences,
          sortOrder: input.sortOrder,
          isActive: input.isActive,
        })
        .where(eq(sizes.id, id))
        .returning();

      if (before.code !== input.code) {
        await tx.update(productSizes).set({ size: input.code }).where(eq(productSizes.size, before.code));
        await tx.update(orderItems).set({ size: input.code }).where(eq(orderItems.size, before.code));
        await tx.update(shopSales).set({ size: input.code }).where(eq(shopSales.size, before.code));
        // Stock batch history keeps a per-size breakdown; rename the code inside it too.
        await tx
          .update(stockBatches)
          .set({
            sizeBreakdown: sql`(
              SELECT jsonb_agg(CASE WHEN e->>'size' = ${before.code} THEN jsonb_set(e, '{size}', to_jsonb(${input.code}::text)) ELSE e END ORDER BY i)
                FROM jsonb_array_elements(${stockBatches.sizeBreakdown}) WITH ORDINALITY AS t(e, i)
            )`,
          })
          .where(sql`${stockBatches.sizeBreakdown} @> jsonb_build_array(jsonb_build_object('size', ${before.code}::text))`);
      }

      if (before.isActive !== input.isActive || before.audiences.join() !== input.audiences.join()) {
        await assertEveryGroupHasActiveSize(tx);
      }

      await logActivity(tx, {
        userId: actorId,
        action: "size.updated",
        entityType: "size",
        entityId: updated.id,
        metadata: { code: updated.code, from: before.code, format: updated.format },
      });
      return updated;
    });
  } catch (err) {
    if (pgCode(err) === "23505") {
      throw new AppError("Another size already uses this code.", "CONFLICT", { code: ["Already exists"] });
    }
    throw err;
  }
}

export async function deleteSize(db: Database, actorId: string, id: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(sizes).where(eq(sizes.id, id)).for("update");
    if (!row) throw new AppError("Size not found.", "NOT_FOUND");

    const [usage] = (
      await tx.execute<{ stock_used: boolean; orders_used: boolean; sales_used: boolean; txn_used: boolean }>(sql`
        SELECT
          EXISTS (SELECT 1 FROM product_sizes ps WHERE ps.size = ${row.code} AND (ps.on_hand > 0 OR ps.reserved > 0 OR ps.sold > 0)) AS stock_used,
          EXISTS (SELECT 1 FROM order_items oi WHERE oi.size = ${row.code}) AS orders_used,
          EXISTS (SELECT 1 FROM shop_sales ss WHERE ss.size = ${row.code}) AS sales_used,
          EXISTS (SELECT 1 FROM product_sizes ps JOIN inventory_transactions it ON it.product_size_id = ps.id WHERE ps.size = ${row.code}) AS txn_used
      `)
    ).rows;

    if (usage.stock_used || usage.orders_used || usage.sales_used || usage.txn_used) {
      throw new AppError(
        "This size has stock, orders, or sales history and cannot be deleted. Hide it instead so new products stop using it.",
        "CONFLICT",
      );
    }

    // Safe to remove empty zero-stock placeholder rows that have no history.
    await tx.delete(productSizes).where(eq(productSizes.size, row.code));
    await tx.delete(sizes).where(eq(sizes.id, id));
    await assertEveryGroupHasActiveSize(tx);
    await logActivity(tx, {
      userId: actorId,
      action: "size.deleted",
      entityType: "size",
      entityId: id,
      metadata: { code: row.code },
    });
    return { code: row.code };
  });
}
