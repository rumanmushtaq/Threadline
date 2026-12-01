import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { customers, inventoryTransactions, orderItems, orders, productSizes, publicProductLinks, settings, stockReservations } from "@/server/db/schema";
import { expirePendingOrders, placeBagOrder, placeOrder, transitionOrder } from "@/server/orders";
import { createProduct, setProductPublished } from "@/server/products";
import { getPublicProduct } from "@/server/public-products";
import { db, productInput, resetDb, seedUsers, testDb, testImage } from "./helpers";

let ids: { adminId: string; staffId: string };
let ipCounter = 0;
const ip = () => `10.1.${Math.floor(ipCounter / 250)}.${ipCounter++ % 250}`;

const customer = {
  customerName: "Ayesha Khan",
  phone: "0300 1234567",
  whatsapp: "",
  address: "House 12, Street 4, Gulberg III",
  city: "Lahore",
  notes: "",
};

async function product(sizes: { size: "M" | "L" | "XL"; quantity: number }[] = [{ size: "M", quantity: 5 }]) {
  const quantity = sizes.reduce((s, r) => s + r.quantity, 0);
  return createProduct(db, ids.staffId, productInput({ quantity, sizes }), await testImage());
}

async function sizeRow(productId: string, size: "M" | "L" | "XL") {
  const [r] = await db.select().from(productSizes).where(sql`product_id = ${productId} AND size = ${size}`);
  return r;
}

beforeEach(async () => {
  await resetDb();
  ids = await seedUsers();
});
afterAll(() => testDb.close());

describe("placing orders", () => {
  it("creates an order with a price snapshot and reserves stock", async () => {
    const p = await product();
    const res = await placeOrder(db, { slug: p.slug, size: "M", quantity: 2, ...customer }, { ip: ip() });
    expect(res.orderNumber).toBe("ORD-000001");
    expect(res.totalMinor).toBe(300000);
    const m = await sizeRow(p.id, "M");
    expect([m.onHand, m.reserved]).toEqual([5, 2]);
    const [o] = await db.select().from(orders);
    expect(o.status).toBe("pending");
    expect(o.phone).toBe("03001234567");
  });

  it("never oversells: 20 simultaneous orders for 5 pieces, exactly 5 succeed", async () => {
    const p = await product();
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) =>
        placeOrder(db, { slug: p.slug, size: "M", quantity: 1, ...customer, phone: `0300${String(1000000 + i)}` }, { ip: ip() }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    const m = await sizeRow(p.id, "M");
    expect([m.onHand, m.reserved]).toEqual([5, 5]);
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(orders);
    expect(n).toBe(5);
  });

  it("rejects too many pieces, unknown sizes, sold-out sizes and unpublished products", async () => {
    const p = await product();
    await expect(placeOrder(db, { slug: p.slug, size: "M", quantity: 6, ...customer }, { ip: ip() })).rejects.toThrow(/Only 5 left/);
    await expect(placeOrder(db, { slug: p.slug, size: "XS", quantity: 1, ...customer }, { ip: ip() })).rejects.toThrow(/not offered/);
    await expect(placeOrder(db, { slug: p.slug, size: "L", quantity: 1, ...customer }, { ip: ip() })).rejects.toThrow(/sold out/);
    await expect(placeOrder(db, { slug: p.slug, size: "M", quantity: 1, ...customer, phone: "12" }, { ip: ip() })).rejects.toThrow(/highlighted/);
    await setProductPublished(db, ids.adminId, p.id, false);
    await expect(placeOrder(db, { slug: p.slug, size: "M", quantity: 1, ...customer }, { ip: ip() })).rejects.toThrow(/no longer available/);
  });

  it("rate-limits order spam per connection and per phone, even in parallel", async () => {
    const p = await createProduct(db, ids.staffId, productInput(), await testImage());
    // One phone: 3 orders, then blocked — even from different connections.
    for (let i = 0; i < 3; i++) await placeOrder(db, { slug: p.slug, size: "L", quantity: 1, ...customer }, { ip: ip() });
    await expect(placeOrder(db, { slug: p.slug, size: "L", quantity: 1, ...customer }, { ip: ip() })).rejects.toThrow(/Too many orders/);
    // One connection: 10 parallel orders with different phones get through, the rest are blocked.
    const results = await Promise.allSettled(
      Array.from({ length: 14 }, (_, i) => placeOrder(db, { slug: p.slug, size: "L", quantity: 1, ...customer, phone: `0311${1000000 + i}` }, { ip: "9.9.9.9" })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(10);
  });

  it("does not let an anonymous order rewrite a saved customer", async () => {
    const p = await product();
    await placeOrder(db, { slug: p.slug, size: "M", quantity: 1, ...customer }, { ip: ip() });
    await placeOrder(db, { slug: p.slug, size: "M", quantity: 1, ...customer, customerName: "Someone Else", address: "Another address 99" }, { ip: ip() });
    const [c] = await db.select().from(customers);
    expect([c.name, c.address]).toEqual([customer.customerName, customer.address]);
    const snapshots = (await db.select({ n: orders.customerName }).from(orders)).map((r) => r.n).sort();
    expect(snapshots).toEqual(["Ayesha Khan", "Someone Else"]);
  });
});

describe("shopping bag orders", () => {
  const slugOf = async (productId: string) => (await db.select().from(publicProductLinks).where(eq(publicProductLinks.productId, productId)))[0].slug;

  it("places several pieces in one order, reserves each and totals them", async () => {
    const a = await product([{ size: "M", quantity: 5 }]);
    const b = await product([{ size: "L", quantity: 3 }]);
    const res = await placeBagOrder(
      db,
      {
        ...customer,
        items: [
          { slug: await slugOf(a.id), size: "M", quantity: 1 },
          { slug: await slugOf(b.id), size: "L", quantity: 2 },
          { slug: (await slugOf(a.id)).toLowerCase(), size: "M", quantity: 1 }, // same piece again: merged
        ],
      },
      { ip: ip() },
    );
    expect(res.lines).toHaveLength(2);
    const items = await db.select().from(orderItems);
    expect(items.map((i) => [i.size, i.quantity]).sort()).toEqual([["L", 2], ["M", 2]]);
    expect(res.totalMinor).toBe(items.reduce((n, i) => n + i.unitPriceMinor * i.quantity, 0));
    expect((await sizeRow(a.id, "M")).reserved).toBe(2);
    expect((await sizeRow(b.id, "L")).reserved).toBe(2);
  });

  it("refuses the whole bag when one piece is short, and changes nothing", async () => {
    const a = await product([{ size: "M", quantity: 5 }]);
    const b = await product([{ size: "L", quantity: 1 }]);
    const bag = { ...customer, items: [{ slug: await slugOf(a.id), size: "M", quantity: 1 }, { slug: await slugOf(b.id), size: "L", quantity: 2 }] };
    await expect(placeBagOrder(db, bag, { ip: ip() })).rejects.toThrow(/Only 1 left in size L/);
    await expect(placeBagOrder(db, { ...customer, items: [] }, { ip: ip() })).rejects.toThrow(/highlighted/);
    await db.update(settings).set({ maxOrderQuantity: 2 });
    await expect(
      placeBagOrder(db, { ...customer, items: [{ slug: await slugOf(a.id), size: "M", quantity: 2 }, { slug: await slugOf(b.id), size: "L", quantity: 1 }] }, { ip: ip() }),
    ).rejects.toThrow(/up to 2 pieces/);
    expect(await db.select().from(orders)).toHaveLength(0);
    expect((await sizeRow(a.id, "M")).reserved).toBe(0);
  });
});

describe("order workflow", () => {
  it("delivered orders deduct stock permanently; cancelled orders release it", async () => {
    const p = await product([{ size: "M", quantity: 5 }, { size: "L", quantity: 3 }]);
    const a = await placeOrder(db, { slug: p.slug, size: "M", quantity: 2, ...customer }, { ip: ip() });
    const b = await placeOrder(db, { slug: p.slug, size: "L", quantity: 3, ...customer }, { ip: ip() });
    const [oa] = await db.select().from(orders).where(eq(orders.orderNumber, a.orderNumber));
    const [ob] = await db.select().from(orders).where(eq(orders.orderNumber, b.orderNumber));

    for (const to of ["confirmed", "processing", "dispatched", "delivered"] as const) await transitionOrder(db, ids.adminId, { id: oa.id, to });
    const m = await sizeRow(p.id, "M");
    expect([m.onHand, m.reserved, m.sold]).toEqual([3, 0, 2]);

    await transitionOrder(db, ids.adminId, { id: ob.id, to: "cancelled", reason: "Customer changed mind" });
    const l = await sizeRow(p.id, "L");
    expect([l.onHand, l.reserved, l.sold]).toEqual([3, 0, 0]);

    const res = await db.select({ status: stockReservations.status }).from(stockReservations);
    expect(res.map((r) => r.status).sort()).toEqual(["consumed", "released"]);
    const ledgerTypes = (await db.select({ t: inventoryTransactions.type }).from(inventoryTransactions)).map((r) => r.t);
    expect(ledgerTypes).toEqual(expect.arrayContaining(["reserve", "sale", "release"]));
  });

  it("refuses invalid transitions", async () => {
    const p = await product();
    const a = await placeOrder(db, { slug: p.slug, size: "M", quantity: 1, ...customer }, { ip: ip() });
    const [o] = await db.select().from(orders).where(eq(orders.orderNumber, a.orderNumber));
    await expect(transitionOrder(db, ids.adminId, { id: o.id, to: "delivered" })).rejects.toThrow(/cannot be marked/);
    await transitionOrder(db, ids.adminId, { id: o.id, to: "cancelled" });
    await expect(transitionOrder(db, ids.adminId, { id: o.id, to: "confirmed" })).rejects.toThrow(/cannot be marked/);
  });

  it("with the on_confirm policy, stock is reserved only at confirmation", async () => {
    await db.update(settings).set({ reservationPolicy: "on_confirm" });
    const p = await product();
    const a = await placeOrder(db, { slug: p.slug, size: "M", quantity: 4, ...customer }, { ip: ip() });
    expect((await sizeRow(p.id, "M")).reserved).toBe(0);
    const [o] = await db.select().from(orders).where(eq(orders.orderNumber, a.orderNumber));
    await transitionOrder(db, ids.adminId, { id: o.id, to: "confirmed" });
    expect((await sizeRow(p.id, "M")).reserved).toBe(4);
  });

  it("expires stale pending orders and frees their stock", async () => {
    const p = await product();
    await placeOrder(db, { slug: p.slug, size: "M", quantity: 3, ...customer }, { ip: ip() });
    await db.update(orders).set({ createdAt: new Date(Date.now() - 100 * 3_600_000) });
    expect(await expirePendingOrders(db)).toEqual({ expired: 1 });
    const [o] = await db.select().from(orders);
    expect(o.status).toBe("cancelled");
    expect((await sizeRow(p.id, "M")).reserved).toBe(0);
  });
});

describe("public product data", () => {
  it("exposes only customer-facing fields", async () => {
    const p = await product();
    const pub = await getPublicProduct(db, p.slug.toLowerCase());
    expect(pub).not.toBeNull();
    const json = JSON.stringify(pub);
    for (const secret of ["purchase", "cost", "80000", "createdBy", p.id, ids.staffId, "margin"]) expect(json).not.toContain(secret);
    expect(pub!.sizes).toEqual([{ size: "M", available: 5 }, { size: "L", available: 0 }, { size: "XL", available: 0 }]);
  });

  it("hides unpublished products", async () => {
    const p = await product();
    await setProductPublished(db, ids.adminId, p.id, false);
    expect(await getPublicProduct(db, p.slug)).toBeNull();
  });
});

describe("large amounts", () => {
  it("customer totals beyond 2^31 minor units do not overflow", async () => {
    const { listCustomers } = await import("@/server/orders");
    const p = await product();
    await placeOrder(db, { slug: p.slug, size: "M", quantity: 1, ...customer }, { ip: ip() });
    await db.update(orders).set({ status: "delivered", totalMinor: 5_000_000_000 });
    const res = await listCustomers(db, {});
    expect(res.rows[0].delivered).toBe(5_000_000_000);
  });
});
