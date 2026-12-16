import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth/current";
import { capitalFilterSchema, getCapitalSummary, listCapitalTransactions } from "@/server/capital";
import { db } from "@/server/db";
import { CapitalBoard } from "./capital-board";

export const metadata: Metadata = { title: "Business Capital" };

export default async function CapitalPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePageUser("capital.view");
  const params = await searchParams;
  const filters = capitalFilterSchema.parse(params);
  const [summary, ledger] = await Promise.all([getCapitalSummary(db), listCapitalTransactions(db, filters)]);

  return (
    <CapitalBoard
      summary={summary}
      group={filters.group ?? "all"}
      ledger={{
        ...ledger,
        rows: ledger.rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
      }}
    />
  );
}
