import { eq, sql } from "drizzle-orm";
import { categoryDeleteSchema, categoryInputSchema, expenseCategoryManageSchema } from "@/lib/validation/category";
import { parseOrThrow } from "./action";
import { logActivity } from "./activity";
import type { Database, Executor } from "./db";
import { categories, expenseCategories, expenses, products, stockBatches } from "./db/schema";
import { AppError, pgCode } from "./errors";

export type CategoryDetail = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  productCount: number;
  activeProductCount: number;
  totalPieces: number;
  purchaseValueMinor: number;
  targetValueMinor: number;
  createdAt: Date;
};

export type ExpenseCategoryDetail = {
  id: string;
  name: string;
  isActive: boolean;
  expenseCount: number;
  totalSpentMinor: number;
  createdAt: Date;
};

function makeSlug(raw: string) {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export async function listCategoriesDetailed(db: Executor): Promise<CategoryDetail[]> {
  const rows = await db.execute<{
    id: string;
    name: string;
    slug: string;
    description: string | null;
    sort_order: number;
    is_active: boolean;
    product_count: number;
    active_product_count: number;
    total_pieces: number;
    purchase_value_minor: string;
    target_value_minor: string;
    created_at: string;
  }>(sql`
    WITH per_prod AS (
      SELECT p.id, p.category_id, p.status, p.purchase_price_minor::bigint AS cost, p.selling_price_minor::bigint AS price,
             coalesce(sum(ps.on_hand), 0)::bigint AS on_hand
        FROM products p
        LEFT JOIN product_sizes ps ON ps.product_id = p.id
       GROUP BY p.id
    )
    SELECT c.id, c.name, c.slug, c.description, c.sort_order, c.is_active, c.created_at,
           count(pp.id)::int AS product_count,
           count(pp.id) FILTER (WHERE pp.status = 'active')::int AS active_product_count,
           coalesce(sum(pp.on_hand) FILTER (WHERE pp.status = 'active'), 0)::int AS total_pieces,
           coalesce(sum(pp.cost * pp.on_hand) FILTER (WHERE pp.status = 'active'), 0) AS purchase_value_minor,
           coalesce(sum(pp.price * pp.on_hand) FILTER (WHERE pp.status = 'active'), 0) AS target_value_minor
      FROM categories c
      LEFT JOIN per_prod pp ON pp.category_id = c.id
     GROUP BY c.id
     ORDER BY c.sort_order ASC, c.name ASC
  `);

  return rows.rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    description: r.description,
    sortOrder: Number(r.sort_order),
    isActive: r.is_active,
    productCount: Number(r.product_count),
    activeProductCount: Number(r.active_product_count),
    totalPieces: Number(r.total_pieces),
    purchaseValueMinor: Number(r.purchase_value_minor),
    targetValueMinor: Number(r.target_value_minor),
    createdAt: new Date(r.created_at),
  }));
}

export async function createCategory(db: Database, actorId: string, raw: unknown) {
  const input = parseOrThrow(categoryInputSchema, raw);
  const slug = makeSlug(input.slug || input.name);
  if (!slug) throw new AppError("Enter a valid category name with letters or numbers.", "VALIDATION", { name: ["Use letters or numbers"] });
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(categories)
        .values({
          name: input.name,
          slug,
          description: input.description || null,
          sortOrder: input.sortOrder,
          isActive: input.isActive,
        })
        .returning();
      await logActivity(tx, {
        userId: actorId,
        action: "category.created",
        entityType: "category",
        entityId: row.id,
        metadata: { name: row.name },
      });
      return row;
    });
  } catch (err) {
    if (pgCode(err) === "23505") {
      throw new AppError("A category with this name or slug already exists.", "CONFLICT", { name: ["Already exists"] });
    }
    throw err;
  }
}

export async function updateCategory(db: Database, actorId: string, raw: unknown) {
  const input = parseOrThrow(categoryInputSchema, raw);
  if (!input.id) throw new AppError("Category ID is required.", "VALIDATION");
  const slug = makeSlug(input.slug || input.name);
  if (!slug) throw new AppError("Enter a valid category slug.", "VALIDATION", { slug: ["Use letters or numbers"] });
  try {
    return await db.transaction(async (tx) => {
      const [before] = await tx.select().from(categories).where(eq(categories.id, input.id!)).for("update");
      if (!before) throw new AppError("Category not found.", "NOT_FOUND");
      const [updated] = await tx
        .update(categories)
        .set({
          name: input.name,
          slug,
          description: input.description || null,
          sortOrder: input.sortOrder,
          isActive: input.isActive,
        })
        .where(eq(categories.id, input.id!))
        .returning();
      await logActivity(tx, {
        userId: actorId,
        action: "category.updated",
        entityType: "category",
        entityId: updated.id,
        metadata: { name: updated.name },
      });
      return updated;
    });
  } catch (err) {
    if (pgCode(err) === "23505") {
      throw new AppError("A category with this name or slug already exists.", "CONFLICT", { name: ["Already exists"] });
    }
    throw err;
  }
}

export async function deleteCategory(db: Database, actorId: string, raw: unknown) {
  const input = parseOrThrow(categoryDeleteSchema, raw);
  return db.transaction(async (tx) => {
    const [cat] = await tx.select().from(categories).where(eq(categories.id, input.id)).for("update");
    if (!cat) throw new AppError("Category not found.", "NOT_FOUND");

    const [{ n }] = (await tx.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM products WHERE category_id = ${input.id}`)).rows;
    if (Number(n) > 0 && !input.unassign) {
      throw new AppError(
        `This category is assigned to ${n} product${n === 1 ? "" : "s"}. Confirm unassigning those products or hide the category instead.`,
        "CONFLICT",
      );
    }

    await tx.update(products).set({ categoryId: null }).where(eq(products.categoryId, input.id));
    await tx.update(stockBatches).set({ categoryId: null }).where(eq(stockBatches.categoryId, input.id));
    await tx.delete(categories).where(eq(categories.id, input.id));
    await logActivity(tx, {
      userId: actorId,
      action: "category.deleted",
      entityType: "category",
      entityId: input.id,
      metadata: { name: cat.name, unassignedProducts: Number(n) },
    });
    return { name: cat.name };
  });
}

export async function listExpenseCategoriesDetailed(db: Executor): Promise<ExpenseCategoryDetail[]> {
  const rows = await db.execute<{
    id: string;
    name: string;
    is_active: boolean;
    expense_count: number;
    total_spent_minor: string;
    created_at: string;
  }>(sql`
    SELECT ec.id, ec.name, ec.is_active, ec.created_at,
           count(e.id) FILTER (WHERE e.cancelled_at IS NULL)::int AS expense_count,
           coalesce(sum(e.amount_minor) FILTER (WHERE e.cancelled_at IS NULL), 0) AS total_spent_minor
      FROM expense_categories ec
      LEFT JOIN expenses e ON e.category_id = ec.id
     GROUP BY ec.id
     ORDER BY ec.name ASC
  `);
  return rows.rows.map((r) => ({
    id: r.id,
    name: r.name,
    isActive: r.is_active,
    expenseCount: Number(r.expense_count),
    totalSpentMinor: Number(r.total_spent_minor),
    createdAt: new Date(r.created_at),
  }));
}

export async function saveExpenseCategory(db: Database, actorId: string, raw: unknown) {
  const input = parseOrThrow(expenseCategoryManageSchema, raw);
  try {
    return await db.transaction(async (tx) => {
      if (input.id) {
        const [updated] = await tx
          .update(expenseCategories)
          .set({ name: input.name, isActive: input.isActive })
          .where(eq(expenseCategories.id, input.id))
          .returning();
        if (!updated) throw new AppError("Expense category not found.", "NOT_FOUND");
        await logActivity(tx, {
          userId: actorId,
          action: "expense.category_updated",
          entityType: "expense_category",
          entityId: updated.id,
          metadata: { name: updated.name },
        });
        return updated;
      }
      const [created] = await tx
        .insert(expenseCategories)
        .values({ name: input.name, isActive: input.isActive })
        .returning();
      await logActivity(tx, {
        userId: actorId,
        action: "expense.category_added",
        entityType: "expense_category",
        entityId: created.id,
        metadata: { name: created.name },
      });
      return created;
    });
  } catch (err) {
    if (pgCode(err) === "23505") {
      throw new AppError("That expense category already exists.", "CONFLICT", { name: ["Already exists"] });
    }
    throw err;
  }
}

export async function deleteExpenseCategory(db: Database, actorId: string, id: string) {
  return db.transaction(async (tx) => {
    const [cat] = await tx.select().from(expenseCategories).where(eq(expenseCategories.id, id)).for("update");
    if (!cat) throw new AppError("Expense category not found.", "NOT_FOUND");
    const [used] = await tx.select({ id: expenses.id }).from(expenses).where(eq(expenses.categoryId, id)).limit(1);
    if (used) {
      throw new AppError("This expense category has recorded expenses and cannot be deleted. Hide it instead.", "CONFLICT");
    }
    await tx.delete(expenseCategories).where(eq(expenseCategories.id, id));
    await logActivity(tx, {
      userId: actorId,
      action: "expense.category_deleted",
      entityType: "expense_category",
      entityId: id,
      metadata: { name: cat.name },
    });
    return { name: cat.name };
  });
}
