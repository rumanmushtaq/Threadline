import { z } from "zod";

export const categoryInputSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2, "Enter a category name").max(60, "Keep the name under 60 characters"),
  slug: z
    .string()
    .trim()
    .max(60, "Keep the slug under 60 characters")
    .regex(/^[a-z0-9-]*$/, "Use lowercase letters, numbers and hyphens only")
    .optional()
    .default(""),
  description: z.string().trim().max(200, "Keep description under 200 characters").optional().default(""),
  sortOrder: z.number().int().min(0).max(10_000).optional().default(0),
  isActive: z.boolean().default(true),
});

export type CategoryInput = z.infer<typeof categoryInputSchema>;

export const categoryDeleteSchema = z.object({
  id: z.uuid(),
  unassign: z.boolean().optional().default(false),
});

export const expenseCategoryManageSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2, "Enter a category name").max(40, "Keep the name under 40 characters"),
  isActive: z.boolean().default(true),
});
