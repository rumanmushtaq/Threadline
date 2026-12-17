import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getCapitalSummary, listCapitalTransactions, recordCapitalAdjustment, setBaseCapital } from "@/server/capital";
import { createCategory, deleteCategory, listCategoriesDetailed, updateCategory } from "@/server/categories";
import { businessToday } from "@/server/date-range";
import { capitalTransactions, categories, expenses } from "@/server/db/schema";
import { addExpense, cancelExpense, listExpenseCategories } from "@/server/expenses";
import { recordStockMovement } from "@/server/inventory";
import { createProduct, deleteProduct, getProductDetail } from "@/server/products";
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
    expect((await listSizes(db)).find((s) => s.id === created.id)?.hasHistory).toBe(true);
  });

  it("keeps at least one active size in every group", async () => {
    const all = await listSizes(db);
    const xl = all.find((s) => s.code === "XL")!;
    const l = all.find((s) => s.code === "L")!;
    const m = all.find((s) => s.code === "M")!;
    const hide = (s: typeof xl) => updateSize(db, ids.adminId, { ...s, isActive: false });

    // Adult = M, L, XL. Hiding two is fine, the last one is refused.
    await hide(xl);
    await hide(l);
    await expect(hide(m)).rejects.toThrow(/Adult would have no active sizes/);
    await expect(deleteSize(db, ids.adminId, m.id)).rejects.toThrow(/no active sizes/);
    expect((await listSizes(db)).find((s) => s.code === "M")?.isActive).toBe(true);
  });

  it("renames the size inside stock batch history too", async () => {
    const created = await createSize(db, ids.adminId, {
      code: "XXL",
      label: "Double Extra Large",
      format: "alpha",
      audiences: ["adult"],
      sortOrder: 70,
      isActive: true,
    });
    const product = await createProduct(
      db,
      ids.staffId,
      productInput({ audience: "adult", quantity: 5, sizes: [{ size: "XXL", quantity: 5 }] }),
      await testImage(),
    );
    await updateSize(db, ids.adminId, { ...created, code: "2XL", label: "2XL" });

    const detail = await getProductDetail(db, product.id);
    expect(detail?.sizes.find((s) => s.size === "2XL")?.onHand).toBe(5);
    const batches = await listStockBatches(db);
    expect(batches.flatMap((b) => b.sizeBreakdown.map((x) => x.size))).toContain("2XL");
    expect(batches.flatMap((b) => b.sizeBreakdown.map((x) => x.size))).not.toContain("XXL");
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

  it("records past purchases and sales by hand, without touching stock (50000 - 43800 + 50150 = 56350)", async () => {
    await setBaseCapital(db, ids.adminId, { amount: 50_000, mode: "set_base", note: "Opening capital" });
    await recordCapitalAdjustment(db, ids.adminId, { kind: "stock_purchase", amount: 43_800, note: "First batch, before the app" });
    await recordCapitalAdjustment(db, ids.adminId, { kind: "sale_income", amount: 50_150, note: "First batch sold" });

    const summary = await getCapitalSummary(db);
    expect(summary.baseCapitalMinor).toBe(5_000_000);
    expect(summary.purchasesMinor).toBe(4_380_000);
    expect(summary.salesMinor).toBe(5_015_000);
    expect(summary.capitalInMinor).toBe(0);
    expect(summary.currentCapitalMinor).toBe(5_635_000);
    // The calculation shown on the page adds up.
    expect(
      summary.baseCapitalMinor + summary.capitalInMinor - summary.capitalOutMinor - summary.purchasesMinor + summary.salesMinor - summary.expensesMinor,
    ).toBe(summary.currentCapitalMinor);

    const purchases = await listCapitalTransactions(db, { group: "purchases" });
    expect(purchases.rows.map((r) => r.amountDeltaMinor)).toEqual([-4_380_000]);
    const sales = await listCapitalTransactions(db, { group: "sales" });
    expect(sales.rows.map((r) => r.balanceAfterMinor)).toEqual([5_635_000]);

    // No stock exists behind these entries.
    expect((await listStocks(db, {}, 5)).summary.onHand).toBe(0);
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
    const batch = await restockProduct(
      db,
      ids.adminId,
      {
        productId: prod.id,
        purchasePrice: 550,
        sellingPrice: 1300,
        updateProductPrices: true,
        supplier: "Lahore Wholesale",
        note: "Restock batch",
        lines: [{ size: "M", quantity: 10 }, { size: "XL", quantity: 5 }],
      },
      { canEditPrices: true },
    );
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

describe("capital stays correct", () => {
  it("does not let staff change product prices through Add Stock", async () => {
    const prod = await createProduct(db, ids.staffId, productInput({ purchasePrice: 500, sellingPrice: 1200 }), await testImage());
    const batch = await restockProduct(
      db,
      ids.staffId,
      { productId: prod.id, purchasePrice: 100, sellingPrice: 200, updateProductPrices: true, lines: [{ size: "M", quantity: 2 }] },
      { canEditPrices: false },
    );
    expect(batch.totalCostMinor).toBe(20_000); // the batch still uses the cost they entered
    const detail = await getProductDetail(db, prod.id);
    expect(detail?.purchasePriceMinor).toBe(50_000);
    expect(detail?.sellingPriceMinor).toBe(120_000);
  });

  it("reverses a cancelled expense once, and leaves pre-ledger expenses out of capital", async () => {
    await setBaseCapital(db, ids.adminId, { amount: 10_000, mode: "set_base", note: "Start" });
    const [cat] = await listExpenseCategories(db);
    const today = businessToday();

    const exp = await addExpense(db, ids.adminId, { categoryId: cat.id, amount: 500, spentOn: today, paymentMethod: "cash" });
    expect((await getCapitalSummary(db)).currentCapitalMinor).toBe(950_000);
    await cancelExpense(db, ids.adminId, exp.id);
    expect((await getCapitalSummary(db)).currentCapitalMinor).toBe(1_000_000);

    // An expense saved before the capital ledger existed has no capital entry.
    const [old] = await db
      .insert(expenses)
      .values({ categoryId: cat.id, amountMinor: 500_000, spentAt: new Date(), paymentMethod: "cash", recordedBy: ids.adminId })
      .returning({ id: expenses.id });
    await cancelExpense(db, ids.adminId, old.id);
    expect((await getCapitalSummary(db)).currentCapitalMinor).toBe(1_000_000);
  });

  it("refunds only the cost of pieces still on hand when a product is deleted", async () => {
    await setBaseCapital(db, ids.adminId, { amount: 10_000, mode: "set_base", note: "Start" });
    const prod = await createProduct(
      db,
      ids.staffId,
      productInput({ quantity: 10, sizes: [{ size: "M", quantity: 10 }], purchasePrice: 100 }),
      await testImage(),
    );
    expect((await getCapitalSummary(db)).currentCapitalMinor).toBe(1_000_000 - 100_000);

    await recordStockMovement(db, ids.adminId, { productId: prod.id, kind: "stock_out", reason: "Damaged", lines: [{ size: "M", quantity: 4 }] });
    await deleteProduct(db, ids.adminId, prod.id);

    const summary = await getCapitalSummary(db);
    expect(summary.currentCapitalMinor).toBe(1_000_000 - 40_000); // the 4 damaged pieces stay spent
    expect(summary.purchasesMinor).toBe(40_000);
    expect(summary.capitalInMinor).toBe(0);
  });
});
