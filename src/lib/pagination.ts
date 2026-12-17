import { z } from "zod";

/** Rows-per-page choices for paged lists. Anything else in the URL falls back to the default. */
export const PAGE_SIZES = [10, 25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 25;

/** `?page=` and `?limit=` from the URL; bad values are ignored rather than rejected. */
export const pagingSchema = {
  page: z.coerce.number().int().min(1).optional().catch(1),
  limit: z.coerce
    .number()
    .int()
    .refine((v) => (PAGE_SIZES as readonly number[]).includes(v))
    .optional()
    .catch(undefined),
};

export function pageInfo(total: number, page: number | undefined, limit: number | undefined) {
  const size = limit ?? DEFAULT_PAGE_SIZE;
  const current = page ?? 1;
  return { page: current, limit: size, offset: (current - 1) * size, pageCount: Math.max(1, Math.ceil(total / size)) };
}
