import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { formatMoney, toMinor } from "@/lib/format";
import { capitalAdjustmentSchema, setBaseCapitalSchema, type CapitalAdjustmentKind } from "@/lib/validation/capital";
import { parseOrThrow } from "./action";
import { logActivity } from "./activity";
import type { Database, Executor } from "./db";
import { capitalTransactions, settings } from "./db/schema";
import { getSettings } from "./settings";

export type CapitalTxnType = (typeof capitalTransactions.$inferInsert)["type"];

export type CapitalChange = {
  type: CapitalTxnType;
  amountDeltaMinor: number;
  baseDeltaMinor?: number;
  referenceType?: string | null;
  referenceId?: string | null;
  description: string;
  note?: string | null;
  userId?: string | null;
};

/**
 * Atomically updates the business cash balance (and optionally base capital) inside an
 * existing DB transaction and appends an immutable entry to `capital_transactions`.
 */
export async function applyCapitalChange(tx: Executor, c: CapitalChange) {
  await getSettings(tx);
  const dCurrent = Math.trunc(c.amountDeltaMinor);
  const dBase = Math.trunc(c.baseDeltaMinor ?? 0);

  const [updated] = await tx
    .update(settings)
    .set({
      currentCapitalMinor: sql`${settings.currentCapitalMinor} + ${dCurrent}`,
      ...(dBase !== 0 ? { baseCapitalMinor: sql`${settings.baseCapitalMinor} + ${dBase}` } : {}),
    })
    .where(eq(settings.id, 1))
    .returning({
      baseCapitalMinor: settings.baseCapitalMinor,
      currentCapitalMinor: settings.currentCapitalMinor,
    });

  await tx.insert(capitalTransactions).values({
    type: c.type,
    amountDeltaMinor: dCurrent,
    balanceAfterMinor: updated.currentCapitalMinor,
    referenceType: c.referenceType ?? null,
    referenceId: c.referenceId ?? null,
    description: c.description.slice(0, 300),
    note: c.note ? c.note.slice(0, 300) : null,
    userId: c.userId ?? null,
  });

  return updated;
}

/**
 * Net amount the ledger already holds for one record, e.g. an expense or a shop sale.
 * Records made before the capital ledger existed have no entry and return 0, so undoing
 * them must not touch the balance.
 */
export async function postedCapitalMinor(tx: Executor, referenceType: string, referenceId: string, types: CapitalTxnType[]) {
  const [row] = await tx
    .select({ total: sql<string | null>`sum(${capitalTransactions.amountDeltaMinor})` })
    .from(capitalTransactions)
    .where(
      and(
        eq(capitalTransactions.referenceType, referenceType),
        eq(capitalTransactions.referenceId, referenceId),
        inArray(capitalTransactions.type, types),
      ),
    );
  return Number(row?.total ?? 0);
}

export async function setBaseCapital(db: Database, actorId: string, raw: unknown) {
  const input = parseOrThrow(setBaseCapitalSchema, raw);
  const targetMinor = toMinor(input.amount);

  return db.transaction(async (tx) => {
    const s = await getSettings(tx);
    const [locked] = await tx.select().from(settings).where(eq(settings.id, 1)).for("update");
    const cur = locked ?? s;

    let amountDeltaMinor = 0;
    let baseDeltaMinor = 0;
    let description = "";

    if (input.mode === "set_base") {
      baseDeltaMinor = targetMinor - cur.baseCapitalMinor;
      amountDeltaMinor = baseDeltaMinor;
      description =
        cur.baseCapitalMinor === 0
          ? `Starting base amount set to ${formatMoney(targetMinor, cur.currencySymbol)}`
          : `Base amount updated from ${formatMoney(cur.baseCapitalMinor, cur.currencySymbol)} to ${formatMoney(targetMinor, cur.currencySymbol)}`;
    } else {
      amountDeltaMinor = targetMinor - cur.currentCapitalMinor;
      // If base capital was still 0 and there are no prior transactions, align base capital too.
      const [{ count }] = (await tx.execute<{ count: number }>(sql`SELECT count(*)::int AS count FROM capital_transactions`)).rows;
      if (Number(count) === 0 && cur.baseCapitalMinor === 0) {
        baseDeltaMinor = targetMinor;
      }
      description = `Current balance set to ${formatMoney(targetMinor, cur.currencySymbol)}`;
    }

    const updated = await applyCapitalChange(tx, {
      type: "base_set",
      amountDeltaMinor,
      baseDeltaMinor,
      referenceType: "settings",
      referenceId: "1",
      description,
      note: input.note || null,
      userId: actorId,
    });

    await logActivity(tx, {
      userId: actorId,
      action: "capital.base_set",
      entityType: "capital",
      entityId: "1",
      metadata: {
        mode: input.mode,
        amountMinor: targetMinor,
        baseCapitalMinor: updated.baseCapitalMinor,
        currentCapitalMinor: updated.currentCapitalMinor,
      },
    });

    return updated;
  });
}

const ADJUSTMENT_META: Record<CapitalAdjustmentKind, { sign: 1 | -1; description: string; action: string }> = {
  capital_in: { sign: 1, description: "Capital added", action: "capital.added" },
  capital_out: { sign: -1, description: "Capital withdrawn", action: "capital.withdrawn" },
  // Recorded by hand, with no product or stock behind them: purchases and sales made outside the app.
  stock_purchase: { sign: -1, description: "Past stock purchase", action: "capital.past_purchase" },
  sale_income: { sign: 1, description: "Past sales income", action: "capital.past_sale" },
};

export async function recordCapitalAdjustment(db: Database, actorId: string, raw: unknown) {
  const input = parseOrThrow(capitalAdjustmentSchema, raw);
  const minor = toMinor(input.amount);
  const meta = ADJUSTMENT_META[input.kind];

  return db.transaction(async (tx) => {
    const s = await getSettings(tx);
    const updated = await applyCapitalChange(tx, {
      type: input.kind,
      amountDeltaMinor: meta.sign * minor,
      referenceType: "manual",
      description: `${meta.description} (${formatMoney(minor, s.currencySymbol)})`,
      note: input.note,
      userId: actorId,
    });

    await logActivity(tx, {
      userId: actorId,
      action: meta.action,
      entityType: "capital",
      entityId: "1",
      metadata: { amountMinor: minor, note: input.note },
    });

    return updated;
  });
}

type Num = string | number | null;
const n = (v: Num) => Number(v ?? 0);

export async function getCapitalSummary(db: Executor) {
  const [s, aggRows] = await Promise.all([
    getSettings(db),
    db.execute<Record<string, Num>>(sql`
      SELECT
        coalesce(sum(amount_delta_minor) FILTER (WHERE type = 'capital_in'), 0) AS capital_in,
        coalesce(sum(-amount_delta_minor) FILTER (WHERE type = 'capital_out'), 0) AS capital_out,
        coalesce(sum(-amount_delta_minor) FILTER (WHERE type = 'stock_purchase'), 0) AS purchases,
        coalesce(sum(amount_delta_minor) FILTER (WHERE type IN ('sale_income', 'sale_reversal')), 0) AS sales,
        coalesce(sum(-amount_delta_minor) FILTER (WHERE type IN ('expense', 'expense_reversal')), 0) AS expenses,
        count(*)::int AS txn_count
      FROM capital_transactions
    `),
  ]);

  const agg = aggRows.rows[0] ?? {};
  return {
    currency: s.currencySymbol,
    baseCapitalMinor: s.baseCapitalMinor,
    currentCapitalMinor: s.currentCapitalMinor,
    capitalInMinor: n(agg.capital_in),
    capitalOutMinor: n(agg.capital_out),
    purchasesMinor: n(agg.purchases),
    salesMinor: n(agg.sales),
    expensesMinor: n(agg.expenses),
    netChangeMinor: s.currentCapitalMinor - s.baseCapitalMinor,
    txnCount: n(agg.txn_count),
  };
}

export const capitalFilterSchema = z.object({
  group: z.enum(["all", "capital", "purchases", "sales", "expenses"]).optional().catch("all"),
  q: z.string().trim().max(100).optional().catch(undefined),
  page: z.coerce.number().int().min(1).optional().catch(1),
});

const CAPITAL_PAGE = 30;

export async function listCapitalTransactions(db: Executor, f: z.infer<typeof capitalFilterSchema>) {
  const conds = [sql`1 = 1`];
  if (f.group === "capital") conds.push(sql`ct.type IN ('base_set', 'capital_in', 'capital_out')`);
  if (f.group === "purchases") conds.push(sql`ct.type = 'stock_purchase'`);
  if (f.group === "sales") conds.push(sql`ct.type IN ('sale_income', 'sale_reversal')`);
  if (f.group === "expenses") conds.push(sql`ct.type IN ('expense', 'expense_reversal')`);
  if (f.q) {
    const term = `%${f.q.replace(/[%_\\]/g, "\\$&")}%`;
    conds.push(sql`(ct.description ILIKE ${term} OR coalesce(ct.note, '') ILIKE ${term})`);
  }
  const where = sql.join(conds, sql` AND `);
  const page = f.page ?? 1;

  const rows = await db.execute<{
    id: number;
    type: CapitalTxnType;
    amount_delta_minor: string;
    balance_after_minor: string;
    reference_type: string | null;
    reference_id: string | null;
    description: string;
    note: string | null;
    user_name: string | null;
    created_at: string;
    total: number;
  }>(sql`
    SELECT ct.id, ct.type, ct.amount_delta_minor, ct.balance_after_minor,
           ct.reference_type, ct.reference_id, ct.description, ct.note,
           u.name AS user_name, ct.created_at, count(*) OVER()::int AS total
      FROM capital_transactions ct
      LEFT JOIN users u ON u.id = ct.user_id
     WHERE ${where}
     ORDER BY ct.id DESC
     LIMIT ${CAPITAL_PAGE} OFFSET ${(page - 1) * CAPITAL_PAGE}
  `);

  const total = rows.rows[0]?.total ?? 0;
  return {
    rows: rows.rows.map((r) => ({
      id: Number(r.id),
      type: r.type,
      amountDeltaMinor: Number(r.amount_delta_minor),
      balanceAfterMinor: Number(r.balance_after_minor),
      referenceType: r.reference_type,
      referenceId: r.reference_id,
      description: r.description,
      note: r.note,
      userName: r.user_name,
      createdAt: new Date(r.created_at),
    })),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / CAPITAL_PAGE)),
  };
}
