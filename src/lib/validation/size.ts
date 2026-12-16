import { z } from "zod";
import { AUDIENCES, SIZE_FORMATS } from "@/lib/sizes";

export const sizeInputSchema = z.object({
  id: z.uuid().optional(),
  code: z
    .string()
    .trim()
    .min(1, "Enter a size code (e.g. XXL, 32, 4-5Y)")
    .max(30, "Keep the size code under 30 characters")
    .regex(/^[A-Za-z0-9][A-Za-z0-9./+\-\s]*$/, "Use letters, numbers, -, /, or +"),
  label: z.string().trim().min(1, "Enter a display label").max(60, "Keep the label under 60 characters"),
  format: z.enum(SIZE_FORMATS, { error: "Choose a size format" }),
  audiences: z.array(z.enum(AUDIENCES)).min(1, "Select at least one group (Kids, Youth, or Adult)"),
  sortOrder: z.number({ error: "Enter a sort order" }).int("Use a whole number").min(0, "Cannot be negative").max(10_000),
  isActive: z.boolean().default(true),
});

export type SizeInput = z.infer<typeof sizeInputSchema>;
