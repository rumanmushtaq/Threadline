import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getCapitalSummary, listCapitalTransactions, recordCapitalAdjustment, setBaseCapital } from "@/server/capital";
import { createCategory, deleteCategory, listCategoriesDetailed, updateCategory } from "@/server/categories";
import { businessToday } from "@/server/date-range";
import { capitalTransactions, categories } from "@/server/db/schema";
import { createProduct, getProductDetail } from "@/server/products";
import { recordShopSale } from "@/server/shop-sales";
import { createSize, deleteSize, listSizes, updateSize } from "@/server/sizes";
import { listStockBatches, listStocks, restockProduct } from "@/server/stocks";
import { db, productInput, resetDb, seedUsers, testDb, testImage } from "./helpers";

let ids: { adminId: string; staffId: string };
beforeEach(async () => {
  await resetDb();
  ids = await seedUsers();
});
afterAll(() => testDb.close());

describe("sizes CRUD", () => {
  it("supports creating, updating, reading, and deleting sizes across formats", async () => {
    const initial = await listSizes(db);
    expect(initial.map((s) => s.code)).toEqual(["XS", "S", "M", "L", "XL"]);

    const numeric = await createSize(db, ids.adminId, {
      code: "32",
      label: "Waist 32",
      format: "numeric",
      audiences: ["adult"],
      sortOrder: 60,
      isActive: true,
    });
    expect(numeric.code).toBe("32");

    const updated = await updateSize(db, ids.adminId, {
      id: numeric.id,
      code: "W32",
      label: "Waist 32 Inches",
      format: "numeric",
      audiences: ["youth", "adult"],
      sortOrder: 65,
      isActive: true,
    });
    expect(updated.code).toBe("W32");
    expect(updated.audiences).toEqual(["youth", "adult"]);

    const deleted = await deleteSize(db, ids.adminId, numeric.id);
    expect(deleted.code).toBe("W32");
    expect((await listSizes(db)).some((s) => s.id === numeric.id)).toBe(false);
  });

  it("blocks deleting a size that has stock or sales history", async () => {
    const created = await createSize(db, ids.adminId, {
      code: "XXL",
      label: "Double Extra Large",
      format: "alpha",
      audiences: ["adult"],
      sortOrder: 70,
      isActive: true,
    });
    await createProduct(
      db,
      ids.staffId,
      productInput({ audience: "adult", quantity: 5, sizes: [{ size: "XXL", quantity: 5 }] }),
      await testImage(),
    );
    await expect(deleteSize(db, ids.adminId, created.id)).rejects.toThrow(/cannot be deleted/i);
  });
});

describe("categories CRUD", () => {
  it("creates, updates, reads stats, and deletes categories safely", async () => {
    const cat = await createCategory(db, ids.adminId, {
      name: "Winter Shawls",
      description: "Warm wool and pashmina shawls",
      sortOrder: 1,
      isActive: true,
    });
    expect(cat.slug).toBe("winter-shawls");

    await createProduct(db, ids.staffId, productInput({ categoryId: cat.id }), await testImage());
    const detailed = await listCategoriesDetailed(db);
    const found = detailed.find((c) => c.id === cat.id)!;
    expect(found.productCount).toBe(1);
    expect(found.totalPieces).toBe(45);

    await updateCategory(db, ids.adminId, {
      id: cat.id,
      name: "Luxury Shawls",
      slug: "luxury-shawls",
      description: "Updated desc",
      sortOrder: 2,
      isActive: true,
    });

    // Cannot delete without unassign: true when products exist
    await expect(deleteCategory(db, ids.adminId, { id: cat.id, unassign: false })).rejects.toThrow(/assigned to 1 product/i);
    await deleteCategory(db, ids.adminId, { id: cat.id, unassign: true });

    const remaining = await db.select().from(categories).where(eq(categories.id, cat.id));
    expect(remaining).toHaveLength(0);
  });
});

describe("business base amount and capital ledger", () => {
  it("tracks base amount -> purchase -> sale exact running balance (50000 - 43800 + 50150 = 56350)", async () => {
    await setBaseCapital(db, ids.adminId, { amount: 50_000, mode: "set_base", note: "Opening capital" });

    // Purchase 20 pieces @ Rs. 2,190 = Rs. 43,800; target price Rs. 2,600
    const p = await createProduct(
      db,
      ids.staffId,
      productInput({
        quantity: 20,
        sizes: [{ size: "M", quantity: 20 }],
        purchasePrice: 2190,
        sellingPrice: 2600,
      }),
      await testImage(),
    );

    let summary = await getCapitalSummary(db);
    expect(summary.baseCapitalMinor).toBe(5_000_000);
    expect(summary.purchasesMinor).toBe(4_380_000);
    expect(summary.currentCapitalMinor).toBe(620_000); // Rs. 6,200

    // Sell 19 pieces @ Rs. 2,500 + 1 piece @ Rs. 2,650 = Rs. 50,150
    await recordShopSale(db, ids.adminId, {
      productId: p.id,
      size: "M",
      quantity: 19,
      unitPrice: 2500,
      soldOn: businessToday(),
      note: "Bulk buyer discount",
    });
    await recordShopSale(db, ids.adminId, {
      productId: p.id,
      size: "M",
      quantity: 1,
      unitPrice: 2650,
      soldOn: businessToday(),
    });

    summary = await getCapitalSummary(db);
    expect(summary.salesMinor).toBe(5_015_000);
    expect(summary.currentCapitalMinor).toBe(5_635_000); // Rs. 56,350

    await recordCapitalAdjustment(db, ids.adminId, { kind: "capital_in", amount: 1000, note: "Extra cash" });
    summary = await getCapitalSummary(db);
    expect(summary.currentCapitalMinor).toBe(5_735_000);

    const ledger = await listCapitalTransactions(db, {});
    expect(ledger.rows).toHaveLength(5);
    // Ledger is immutable at DB level
    await expect(db.delete(capitalTransactions)).rejects.toThrow();
  });
});

describe("stocks module and category restocking", () => {
  it("calculates stock left, purchase value, target value, and restocks into existing category products", async () => {
    const [cat] = await db.select().from(categories).limit(1);
    await setBaseCapital(db, ids.adminId, { amount: 100_000, mode: "set_base", note: "Start" });

    const prod = await createProduct(
      db,
      ids.staffId,
      productInput({
        categoryId: cat.id,
        quantity: 10,
        sizes: [{ size: "M", quantity: 4 }, { size: "L", quantity: 6 }],
        purchasePrice: 500,
        sellingPrice: 1200,
      }),
      await testImage(),
    );

    const initialStocks = await listStocks(db, { category: cat.id }, 5);
    expect(initialStocks.summary.available).toBe(10);
    expect(initialStocks.summary.purchaseValueMinor).toBe(500_000); // 10 * 500
    expect(initialStocks.summary.targetValueMinor).toBe(1_200_000); // 10 * 1200
    expect(initialStocks.summary.estimatedProfitMinor).toBe(700_000);

    // Restock same category product with 15 more pieces @ Rs. 550 cost, Rs. 1,300 target
    const batch = await restockProduct(db, ids.staffId, {
      productId: prod.id,
      purchasePrice: 550,
      sellingPrice: 1300,
      updateProductPrices: true,
      supplier: "Lahore Wholesale",
      note: "Restock batch",
      lines: [{ size: "M", quantity: 10 }, { size: "XL", quantity: 5 }],
    });
    expect(batch.batchNumber).toBe("STK-000002");
    expect(batch.totalCostMinor).toBe(825_000); // 15 * 550

    const detail = await getProductDetail(db, prod.id);
    expect(detail?.purchasePriceMinor).toBe(55_000);
    expect(detail?.sellingPriceMinor).toBe(130_000);
    expect(detail?.sizes.find((s) => s.size === "M")?.onHand).toBe(14);
    expect(detail?.sizes.find((s) => s.size === "XL")?.onHand).toBe(5);

    const batches = await listStockBatches(db);
    expect(batches).toHaveLength(2);

    const capital = await getCapitalSummary(db);
    expect(capital.purchasesMinor).toBe(500_000 + 825_000);
    expect(capital.currentCapitalMinor).toBe(10_000_000 - 1_325_000);
  });
});
