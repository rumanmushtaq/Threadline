"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseOrThrow, runAction } from "@/server/action";
import { requirePermission } from "@/server/auth/current";
import { db } from "@/server/db";
import { createSize, deleteSize, updateSize } from "@/server/sizes";

function refresh() {
  revalidatePath("/sizes");
  revalidatePath("/products");
  revalidatePath("/products/new");
  revalidatePath("/stocks");
  revalidatePath("/inventory");
}

export async function createSizeAction(input: unknown) {
  return runAction(async () => {
    const user = await requirePermission("size.manage");
    const created = await createSize(db, user.id, input);
    refresh();
    return created;
  });
}

export async function updateSizeAction(input: unknown) {
  return runAction(async () => {
    const user = await requirePermission("size.manage");
    const updated = await updateSize(db, user.id, input);
    refresh();
    return updated;
  });
}

export async function deleteSizeAction(input: unknown) {
  return runAction(async () => {
    const user = await requirePermission("size.manage");
    const { id } = parseOrThrow(z.object({ id: z.uuid() }), input);
    const res = await deleteSize(db, user.id, id);
    refresh();
    return res;
  });
}
