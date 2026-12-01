import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { sortSizes, type Audience, type Size } from "@/lib/sizes";
import type { Executor } from "./db";
import { categories, productImages, products, productSizes, publicProductLinks } from "./db/schema";
import { getSettings } from "./settings";
import { fileUrl } from "./storage";

/** One piece hanging in a Threadline Street shop window. Only what a customer may see. */
export type StoreItem = {
  slug: string;
  name: string;
  price: number;
  audience: Audience;
  /** The garment cut out on a transparent background, when the AI has made one (big copy and arch-size copy). */
  cutoutUrl: string | null;
  cutoutThumbUrl: string | null;
  /** The usual product photo: shown framed when there is no cut-out, and in the product view. */
  photoUrl: string | null;
  photoThumbUrl: string | null;
  sizes: { size: Size; available: number }[];
};

/** A shop on Threadline Street: one per category, plus "More pieces" for the rest. */
export type StoreSection = { key: string; title: string; items: StoreItem[] };

/**
 * The store shows each piece alone, as its clean AI cut-out, never a photo with its background.
 * Pieces still waiting for their cut-out stay in the shop until the AI has made it; only while no
 * piece has one yet does the store fall back to photos, so it is never empty.
 */
export function cutoutsOnly(sections: StoreSection[]): StoreSection[] {
  if (!sections.some((s) => s.items.some((i) => i.cutoutUrl))) return sections;
  return sections.map((s) => ({ ...s, items: s.items.filter((i) => i.cutoutUrl) })).filter((s) => s.items.length > 0);
}

/** Everything the store shows: in-stock, published products grouped by category (biggest first). */
export async function storeSections(db: Executor) {
  const settings = await getSettings(db);
  // Each returns "display|thumb" so one subquery gives both copies.
  const cutout = sql<string | null>`(SELECT coalesce(pi.display_key, pi.thumb_key) || '|' || pi.thumb_key FROM ${productImages} pi
    WHERE pi.product_id = ${products.id} AND pi.kind = 'cutout' AND pi.review = 'approved' ORDER BY pi.created_at DESC LIMIT 1)`;
  const photo = sql<string | null>`(SELECT pi.display_key || '|' || pi.thumb_key FROM ${productImages} pi
    WHERE pi.product_id = ${products.id} AND pi.kind IN ('ai_model', 'photo', 'original') AND pi.display_key IS NOT NULL AND pi.review = 'approved'
    ORDER BY (pi.kind <> 'original') DESC, pi.created_at DESC, pi.variant LIMIT 1)`;
  const urls = (pair: string | null) => (pair ? pair.split("|").map((k) => fileUrl(k)) : [null, null]);

  const rows = await db
    .select({
      id: products.id,
      slug: publicProductLinks.slug,
      name: products.name,
      price: products.sellingPriceMinor,
      audience: products.audience,
      category: categories.name,
      categorySlug: categories.slug,
      cutout,
      photo,
    })
    .from(publicProductLinks)
    .innerJoin(products, eq(products.id, publicProductLinks.productId))
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .where(and(eq(publicProductLinks.isActive, true), eq(products.isPublished, true), eq(products.status, "active")))
    .orderBy(sql`${products.createdAt} DESC`);

  const sizeRows = rows.length
    ? await db
        .select({ productId: productSizes.productId, size: productSizes.size, onHand: productSizes.onHand, reserved: productSizes.reserved })
        .from(productSizes)
        .where(inArray(productSizes.productId, rows.map((r) => r.id)))
        .orderBy(asc(productSizes.size))
    : [];

  const sections = new Map<string, StoreSection>();
  for (const r of rows) {
    const sizes = sortSizes(sizeRows.filter((s) => s.productId === r.id)).map((s) => ({ size: s.size, available: Math.max(0, s.onHand - s.reserved) }));
    // The store shows what can be bought today; sold-out pieces stay in the normal shop.
    if (!sizes.some((s) => s.available > 0)) continue;
    const key = r.categorySlug ?? "more";
    const section = sections.get(key) ?? { key, title: r.category ?? "More pieces", items: [] };
    section.items.push({
      slug: r.slug,
      name: r.name,
      price: r.price,
      audience: r.audience,
      cutoutUrl: urls(r.cutout)[0],
      cutoutThumbUrl: urls(r.cutout)[1],
      photoUrl: urls(r.photo)[0],
      photoThumbUrl: urls(r.photo)[1],
      sizes,
    });
    sections.set(key, section);
  }
  return {
    sections: [...sections.values()].sort((a, b) => b.items.length - a.items.length),
    currency: settings.currencySymbol,
    brand: settings.brandName,
    maxOrderQuantity: settings.maxOrderQuantity,
  };
}
