"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/action";
import { requirePermission } from "@/server/auth/current";
import { recordCapitalAdjustment, setBaseCapital } from "@/server/capital";
import { db } from "@/server/db";

function refresh() {
  revalidatePath("/capital");
  revalidatePath("/dashboard");
  revalidatePath("/stocks");
}

export async function setBaseCapitalAction(input: unknown) {
  return runAction(async () => {
    const user = await requirePermission("capital.manage");
    const res = await setBaseCapital(db, user.id, input);
    refresh();
    return res;
  });
}

export async function recordCapitalAdjustmentAction(input: unknown) {
  return runAction(async () => {
    const user = await requirePermission("capital.manage");
    const res = await recordCapitalAdjustment(db, user.id, input);
    refresh();
    return res;
  });
}
