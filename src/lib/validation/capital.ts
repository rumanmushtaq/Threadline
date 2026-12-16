import { z } from "zod";

const capitalMoney = z
  .number({ error: "Enter an amount" })
  .finite()
  .min(0, "Cannot be negative")
  .max(1_000_000_000, "Amount is too large")
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Use at most 2 decimals");

export const setBaseCapitalSchema = z.object({
  amount: capitalMoney,
  mode: z.enum(["set_base", "set_current"]).default("set_base"),
  note: z.string().trim().max(300, "Keep note under 300 characters").optional().default(""),
});

export const capitalAdjustmentSchema = z.object({
  kind: z.enum(["capital_in", "capital_out"]),
  amount: capitalMoney.refine((v) => v > 0, "Enter an amount above 0"),
  note: z.string().trim().min(2, "Enter a short note").max(300, "Keep note under 300 characters"),
});

export type SetBaseCapitalInput = z.infer<typeof setBaseCapitalSchema>;
export type CapitalAdjustmentInput = z.infer<typeof capitalAdjustmentSchema>;
