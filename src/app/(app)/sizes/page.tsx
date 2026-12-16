import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth/current";
import { db } from "@/server/db";
import { listSizes } from "@/server/sizes";
import { SizesBoard } from "./sizes-board";

export const metadata: Metadata = { title: "Sizes" };

export default async function SizesPage() {
  await requirePageUser("size.view");
  const rows = await listSizes(db);
  return <SizesBoard initialSizes={rows} />;
}
