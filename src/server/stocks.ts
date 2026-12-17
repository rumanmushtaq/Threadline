import { desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { toMinor } from "@/lib/format";
import { AUDIENCES, sortSizes, type Audience } from "@/lib/sizes";
import { restockSchema } from "@/lib/validation/stock";
import { parseOrThrow } from "./action";
import { logActivity } from "./activity";
import { applyCapitalChange } from "./capital";
import type { Database, Executor } from "./db";
import { categories, products, productSizes, sizes, stockBatches, users } from "./db/schema";
import { AppError } from "./errors";
import { applyStockChange } from "./inventory";
import { getSizeCatalog } from "./sizes";
import { fileUrl } from "./storage";

type Num = string | number | null;
const n = (v: Num) => Number(v ?? 0);

export const stockFiltersSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  category: z.string().trim().max(40).optional().catch(undefined),
  audience: z.enum(AUDIENCES).optional().catch(undefined),
  stock: z.enum(["in", "low", "out"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).optional().catch(1),
});

export type StockFilters = z.infer<typeof stockFiltersSchema>;

const STOCKS_PAGE = 25;

export async function listStocks(db: Executor, f: StockFilters, lowStockThreshold: number) {
  const conds = [sql`p.status = 'active'`];
  if (f.q) {
    const term = `%${f.q.replace(/[%_\\]/g, "\\$&")}%`;
    conds.push(sql`(p.name ILIKE ${term} OR p.sku ILIKE ${term})`);
  }
  if (f.category === "uncategorized") {
    conds.push(sql`p.category_id IS NULL`);
  } else if (f.category && /^[0-9a-f-]{36}$/i.test(f.category)) {
    conds.push(sql`p.category_id = ${f.category}`);
  }
  if (f.audience) conds.push(sql`p.audience = ${f.audience}`);
  if (f.stock === "out") conds.push(sql`coalesce(agg.available, 0) = 0`);
  if (f.stock === "low") conds.push(sql`coalesce(agg.available, 0) > 0 AND coalesce(agg.available, 0) <= ${lowStockThreshold}`);
  if (f.stock === "in") conds.push(sql`coalesce(agg.available, 0) > 0`);

  const where = sql.join(conds, sql` AND `);
  const page = f.page ?? 1;

  const [sizeCatalog, rowsResult, totalsResult] = await Promise.all([
    getSizeCatalog(db),
    db.execute<{
      id: string;
      sku: string;
      name: string;
      audience: Audience;
      category_id: string | null;
      category_name: string | null;
      purchase_price_minor: number;
      selling_price_minor: number;
      on_hand: number;
      reserved: number;
      available: number;
      sold: number;
      thumb_key: string | null;
      sizes_json: { size: string; onHand: number; reserved: number; available: number; sold: number }[];
      total: number;
    }>(sql`
      WITH agg AS (
        SELECT ps.product_id,
               coalesce(sum(ps.on_hand), 0)::int AS on_hand,
               coalesce(sum(ps.reserved), 0)::int AS reserved,
               coalesce(sum(ps.on_hand - ps.reserved), 0)::int AS available,
               coalesce(sum(ps.sold), 0)::int AS sold,
               coalesce(
                 jsonb_agg(
                   jsonb_build_object(
                     'size', ps.size,
                     'onHand', ps.on_hand,
                     'reserved', ps.reserved,
                     'available', ps.on_hand - ps.reserved,
                     'sold', ps.sold
                   )
                 ),
                 '[]'::jsonb
               ) AS sizes_json
          FROM product_sizes ps
         GROUP BY ps.product_id
      )
      SELECT p.id, p.sku, p.name, p.audience, p.category_id, c.name AS category_name,
             p.purchase_price_minor, p.selling_price_minor,
             coalesce(agg.on_hand, 0)::int AS on_hand,
             coalesce(agg.reserved, 0)::int AS reserved,
             coalesce(agg.available, 0)::int AS available,
             coalesce(agg.sold, 0)::int AS sold,
             coalesce(agg.sizes_json, '[]'::jsonb) AS sizes_json,
             (SELECT coalesce(pi.thumb_key, pi.storage_key) FROM product_images pi WHERE pi.product_id = p.id ORDER BY (pi.kind = 'original') DESC, pi.created_at LIMIT 1) AS thumb_key,
             count(*) OVER()::int AS total
        FROM products p
        LEFT JOIN categories c ON c.id = p.category_id
        LEFT JOIN agg ON agg.product_id = p.id
       WHERE ${where}
       ORDER BY p.created_at DESC
       LIMIT ${STOCKS_PAGE} OFFSET ${(page - 1) * STOCKS_PAGE}
    `),
    db.execute<Record<string, Num>>(sql`
      WITH agg AS (
        SELECT ps.product_id,
               coalesce(sum(ps.on_hand), 0)::bigint AS on_hand,
               coalesce(sum(ps.reserved), 0)::bigint AS reserved,
               coalesce(sum(ps.on_hand - ps.reserved), 0)::bigint AS available,
               coalesce(sum(ps.sold), 0)::bigint AS sold
          FROM product_sizes ps
         GROUP BY ps.product_id
      )
      SELECT count(*)::int AS products,
             coalesce(sum(coalesce(agg.on_hand, 0)), 0) AS on_hand,
             coalesce(sum(coalesce(agg.reserved, 0)), 0) AS reserved,
             coalesce(sum(coalesce(agg.available, 0)), 0) AS available,
             coalesce(sum(coalesce(agg.sold, 0)), 0) AS sold,
             coalesce(sum(p.purchase_price_minor::bigint * coalesce(agg.on_hand, 0)), 0) AS purchase_value_minor,
             coalesce(sum(p.selling_price_minor::bigint * coalesce(agg.on_hand, 0)), 0) AS target_value_minor
        FROM products p
        LEFT JOIN agg ON agg.product_id = p.id
       WHERE ${where}
    `),
  ]);

  const t = totalsResult.rows[0] ?? {};
  const totalPurchaseValueMinor = n(t.purchase_value_minor);
  const totalTargetValueMinor = n(t.target_value_minor);
  const total = rowsResult.rows[0]?.total ?? 0;

  return {
    rows: rowsResult.rows.map((r) => {
      const onHand = n(r.on_hand);
      const purchaseValueMinor = onHand * r.purchase_price_minor;
      const targetValueMinor = onHand * r.selling_price_minor;
      return {
        id: r.id,
        sku: r.sku,
        name: r.name,
        audience: r.audience,
        categoryId: r.category_id,
        categoryName: r.category_name,
        purchasePriceMinor: r.purchase_price_minor,
        sellingPriceMinor: r.selling_price_minor,
        onHand,
        reserved: n(r.reserved),
        available: n(r.available),
        sold: n(r.sold),
        purchaseValueMinor,
        targetValueMinor,
        estimatedProfitMinor: targetValueMinor - purchaseValueMinor,
        thumbUrl: fileUrl(r.thumb_key),
        sizes: sortSizes(Array.isArray(r.sizes_json) ? r.sizes_json : [], sizeCatalog.codes),
      };
    }),
    summary: {
      products: n(t.products),
      onHand: n(t.on_hand),
      reserved: n(t.reserved),
      available: n(t.available),
      sold: n(t.sold),
      purchaseValueMinor: totalPurchaseValueMinor,
      targetValueMinor: totalTargetValueMinor,
      estimatedProfitMinor: totalTargetValueMinor - totalPurchaseValueMinor,
    },
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / STOCKS_PAGE)),
  };
}

export type RestockProductOption = {
  id: string;
  sku: string;
  name: string;
  audience: Audience;
  categoryId: string | null;
  categoryName: string | null;
  purchasePriceMinor: number;
  sellingPriceMinor: number;
  onHand: number;
  available: number;
  sizes: { size: string; label: string; onHand: number; reserved: number }[];
};

/** Active products and their allowed sizes, used by the "Add Stock" category-first dialog. */
export async function restockOptions(db: Executor): Promise<RestockProductOption[]> {
  const [sizeCatalog, prods, sizeRows] = await Promise.all([
    getSizeCatalog(db),
    db
      .select({
        id: products.id,
        sku: products.sku,
        name: products.name,
        audience: products.audience,
        categoryId: products.categoryId,
        categoryName: categories.name,
        purchasePriceMinor: products.purchasePriceMinor,
        sellingPriceMinor: products.sellingPriceMinor,
      })
      .from(products)
      .leftJoin(categories, eq(categories.id, products.categoryId))
      .where(eq(products.status, "active"))
      .orderBy(products.name),
    db.select().from(productSizes),
  ]);

  const byProd = new Map<string, Map<string, { onHand: number; reserved: number }>>();
  for (const sr of sizeRows) {
    let map = byProd.get(sr.productId);
    if (!map) {
      map = new Map();
      byProd.set(sr.productId, map);
    }
    map.set(sr.size, { onHand: sr.onHand, reserved: sr.reserved });
  }

  return prods.map((p) => {
    const existing = byProd.get(p.id) ?? new Map<string, { onHand: number; reserved: number }>();
    const allowedForGroup = sizeCatalog.byAudience[p.audience] ?? [];
    const allCodes = Array.from(new Set([...existing.keys(), ...allowedForGroup]));
    const mergedSizes = sortSizes(
      allCodes.map((code) => {
        const cur = existing.get(code) ?? { onHand: 0, reserved: 0 };
        return {
          size: code,
          label: sizeCatalog.labels[code] ?? code,
          onHand: cur.onHand,
          reserved: cur.reserved,
        };
      }),
      sizeCatalog.codes,
    );
    const onHand = mergedSizes.reduce((s, r) => s + r.onHand, 0);
    const reserved = mergedSizes.reduce((s, r) => s + r.reserved, 0);
    return {
      ...p,
      onHand,
      available: onHand - reserved,
      sizes: mergedSizes,
    };
  });
}

export async function listStockBatches(db: Executor, limit = 50) {
  return db
    .select({
      id: stockBatches.id,
      batchNumber: stockBatches.batchNumber,
      productId: stockBatches.productId,
      sku: products.sku,
      productName: products.name,
      categoryName: categories.name,
      quantity: stockBatches.quantity,
      unitCostMinor: stockBatches.unitCostMinor,
      unitTargetPriceMinor: stockBatches.unitTargetPriceMinor,
      totalCostMinor: stockBatches.totalCostMinor,
      supplier: stockBatches.supplier,
      note: stockBatches.note,
      sizeBreakdown: stockBatches.sizeBreakdown,
      userName: users.name,
      createdAt: stockBatches.createdAt,
    })
    .from(stockBatches)
    .innerJoin(products, eq(products.id, stockBatches.productId))
    .leftJoin(categories, eq(categories.id, stockBatches.categoryId))
    .leftJoin(users, eq(users.id, stockBatches.recordedBy))
    .orderBy(desc(stockBatches.createdAt))
    .limit(limit);
}

/**
 * Adds a new stock purchase batch to an existing product (restocking in the same category),
 * updates stock per size, logs stock_batches, and deducts total cost from the business base amount.
 */
/** `canEditPrices`: only users allowed to edit products may overwrite the product's own prices. */
export async function restockProduct(db: Database, actorId: string, raw: unknown, opts: { canEditPrices: boolean }) {
  const input = parseOrThrow(restockSchema, raw);
  const unitCostMinor = toMinor(input.purchasePrice);
  const unitTargetPriceMinor = toMinor(input.sellingPrice);

  return db.transaction(async (tx) => {
    const [product] = await tx
      .select()
      .from(products)
      .where(eq(products.id, input.productId))
      .for("update");
    if (!product) throw new AppError("Product not found.", "NOT_FOUND");
    if (product.status === "archived") {
      throw new AppError("This product is archived. Restore it before adding stock.", "VALIDATION");
    }

    if (input.updateProductPrices && opts.canEditPrices) {
      await tx
        .update(products)
        .set({
          purchasePriceMinor: unitCostMinor,
          sellingPriceMinor: unitTargetPriceMinor,
        })
        .where(eq(products.id, product.id));
    }

    const existingSizes = await tx
      .select({ id: productSizes.id, size: productSizes.size })
      .from(productSizes)
      .where(eq(productSizes.productId, product.id));
    const sizeMap = new Map(existingSizes.map((s) => [s.size, s.id]));

    const activeSizes = await tx.select({ code: sizes.code }).from(sizes).where(eq(sizes.isActive, true));
    const validSizeCodes = new Set(activeSizes.map((s) => s.code));

    const applied: { size: string; quantity: number }[] = [];
    for (const line of input.lines) {
      if (line.quantity <= 0) continue;
      let productSizeId = sizeMap.get(line.size);
      if (!productSizeId) {
        if (!validSizeCodes.has(line.size)) {
          throw new AppError(`Size ${line.size} does not exist.`, "VALIDATION", { lines: [`Unknown size ${line.size}`] });
        }
        const [inserted] = await tx
          .insert(productSizes)
          .values({ productId: product.id, size: line.size })
          .returning({ id: productSizes.id });
        productSizeId = inserted.id;
        sizeMap.set(line.size, productSizeId);
      }

      await applyStockChange(tx, {
        productSizeId,
        type: "stock_in",
        onHand: line.quantity,
        reason: input.note || (input.supplier ? `Restock from ${input.supplier}` : "Stock purchase"),
        userId: actorId,
      });
      applied.push({ size: line.size, quantity: line.quantity });
    }

    const totalQty = applied.reduce((s, l) => s + l.quantity, 0);
    if (totalQty <= 0) throw new AppError("Enter at least 1 piece to add.", "VALIDATION");

    const totalCostMinor = unitCostMinor * totalQty;

    const [batch] = await tx
      .insert(stockBatches)
      .values({
        productId: product.id,
        categoryId: product.categoryId,
        quantity: totalQty,
        unitCostMinor,
        unitTargetPriceMinor,
        totalCostMinor,
        supplier: input.supplier || null,
        note: input.note || null,
        sizeBreakdown: applied,
        recordedBy: actorId,
      })
      .returning({ id: stockBatches.id, batchNumber: stockBatches.batchNumber });

    if (totalCostMinor > 0) {
      await applyCapitalChange(tx, {
        type: "stock_purchase",
        amountDeltaMinor: -totalCostMinor,
        referenceType: "stock_batch",
        referenceId: batch.id,
        description: `Stock purchase ${batch.batchNumber}: ${product.name} (${product.sku}) · ${totalQty} pcs`,
        note: input.note || input.supplier || null,
        userId: actorId,
      });
    }

    await logActivity(tx, {
      userId: actorId,
      action: "stock.purchased",
      entityType: "product",
      entityId: product.id,
      metadata: {
        batchNumber: batch.batchNumber,
        sku: product.sku,
        quantity: totalQty,
        totalCostMinor,
        lines: applied,
      },
    });

    return {
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      quantity: totalQty,
      totalCostMinor,
    };
  });
}
