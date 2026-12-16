import { z } from "zod";

const money = (label: string) =>
  z
    .number({ error: `Enter the ${label}` })
    .finite()
    .max(10_000_000, "That price is too high")
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Use at most 2 decimals");

export const restockSchema = z
  .object({
    productId: z.uuid({ error: "Choose a product" }),
    purchasePrice: money("purchase price").nonnegative("Cannot be negative"),
    sellingPrice: money("target sale price").positive("Target sale price must be above 0"),
    updateProductPrices: z.boolean().default(true),
    supplier: z.string().trim().max(80, "Keep supplier under 80 characters").optional().default(""),
    note: z.string().trim().max(300, "Keep note under 300 characters").optional().default(""),
    lines: z
      .array(
        z.object({
          size: z.string().trim().min(1).max(30),
          quantity: z.number().int("Use a whole number").min(0, "Cannot be negative").max(100_000),
        }),
      )
      .min(1, "Enter quantity for at least one size"),
  })
  .superRefine((v, ctx) => {
    const total = v.lines.reduce((s, l) => s + l.quantity, 0);
    if (total <= 0) {
      ctx.addIssue({ code: "custom", path: ["lines"], message: "Enter at least 1 piece to add" });
    }
  });

export type RestockInput = z.infer<typeof restockSchema>;
