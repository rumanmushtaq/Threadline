"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/action";
import { requestMeta } from "@/server/auth/current";
import { getCurrentCustomer } from "@/server/customer-session";
import { db } from "@/server/db";
import { AppError } from "@/server/errors";
import { placeBagOrder } from "@/server/orders";

/** Orders everything in the shopping bag at once. Like single orders, it needs a signed-in shopper. */
export async function placeBagOrderAction(input: unknown) {
  return runAction(async () => {
    const account = await getCurrentCustomer();
    if (!account) throw new AppError("Sign in to place your order.", "UNAUTHENTICATED");
    const { ip } = await requestMeta();
    const res = await placeBagOrder(db, input, { ip, customerAccountId: account.id });
    revalidatePath("/account");
    revalidatePath("/shop");
    revalidatePath("/store");
    return res;
  });
}
