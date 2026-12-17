"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/action";
import { requirePermission } from "@/server/auth/current";
import { can } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { restockProduct } from "@/server/stocks";

export async function restockProductAction(input: unknown) {
  return runAction(async () => {
    const user = await requirePermission("inventory.stock_in");
    const res = await restockProduct(db, user.id, input, { canEditPrices: can(user.role, "product.edit") });
    revalidatePath("/stocks");
    revalidatePath("/inventory");
    revalidatePath("/products");
    revalidatePath(`/products/${res.productId}`);
    revalidatePath("/capital");
    revalidatePath("/dashboard");
    return res;
  });
}
