"use client";

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatNumber } from "@/lib/format";
import { DEFAULT_PAGE_SIZE, PAGE_SIZES } from "@/lib/pagination";
import { cn } from "@/lib/utils";

/** Page numbers to show: always the first and last, the current page and its neighbours, "…" for gaps. */
export function pageWindow(page: number, pageCount: number): (number | "gap")[] {
  const keep = new Set([1, pageCount, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pageCount));
  // Fill a single hidden page instead of showing "…" for it.
  if (keep.has(3) && !keep.has(2)) keep.add(2);
  if (keep.has(pageCount - 2) && !keep.has(pageCount - 1)) keep.add(pageCount - 1);
  const sorted = [...keep].sort((a, b) => a - b);
  const out: (number | "gap")[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push("gap");
    out.push(p);
  });
  return out;
}

/**
 * Pagination driven by the URL (`page` and `limit`), so pages can be shared and the
 * back button works. Shows the range, page numbers and a rows-per-page picker.
 */
export function Pagination({
  page,
  pageCount,
  total,
  limit,
  noun = "items",
  className,
}: {
  page: number;
  pageCount: number;
  total: number;
  limit: number;
  noun?: string;
  className?: string;
}) {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  if (total === 0) return null;

  const href = (p: number) => {
    const next = new URLSearchParams(params);
    if (p > 1) next.set("page", String(p));
    else next.delete("page");
    const qs = next.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };

  const setLimit = (value: string) => {
    const next = new URLSearchParams(params);
    if (Number(value) === DEFAULT_PAGE_SIZE) next.delete("limit");
    else next.set("limit", value);
    next.delete("page");
    startTransition(() => router.replace(`${pathname}?${next}`, { scroll: false }));
  };

  const current = Math.min(page, pageCount);
  const from = (current - 1) * limit + 1;
  const to = Math.min(current * limit, total);

  const navButton = (target: number, disabled: boolean, label: string, icon: React.ReactNode) =>
    disabled ? (
      <Button variant="outline" size="icon" disabled aria-label={label}>
        {icon}
      </Button>
    ) : (
      <Button variant="outline" size="icon" asChild>
        <Link href={href(target)} scroll={false} aria-label={label}>
          {icon}
        </Link>
      </Button>
    );

  return (
    <nav
      aria-label="Pagination"
      className={cn("flex flex-col gap-3 text-sm sm:flex-row sm:items-center sm:justify-between", pending && "opacity-70", className)}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-muted-foreground">
        <span className="tabular">
          Showing <span className="font-medium text-foreground">{formatNumber(from)}</span>–
          <span className="font-medium text-foreground">{formatNumber(to)}</span> of{" "}
          <span className="font-medium text-foreground">{formatNumber(total)}</span> {noun}
        </span>
        <label className="flex items-center gap-2">
          <span>Rows per page</span>
          <Select value={String(limit)} onValueChange={setLimit}>
            <SelectTrigger className="w-[4.5rem]" aria-label="Rows per page">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAGE_SIZES.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>

      {pageCount > 1 && (
        <div className="flex items-center gap-1">
          {navButton(1, current <= 1, "First page", <ChevronsLeft />)}
          {navButton(current - 1, current <= 1, "Previous page", <ChevronLeft />)}
          {/* Page numbers on wider screens; a short "2 / 9" on phones. */}
          <span className="px-2 tabular text-muted-foreground sm:hidden">
            {current} / {pageCount}
          </span>
          <div className="hidden items-center gap-1 sm:flex">
            {pageWindow(current, pageCount).map((p, i) =>
              p === "gap" ? (
                <span key={`gap-${i}`} className="px-1 text-muted-foreground" aria-hidden>
                  …
                </span>
              ) : p === current ? (
                <Button key={p} size="sm" className="h-8 min-w-8 px-2 tabular" aria-current="page">
                  {p}
                </Button>
              ) : (
                <Button key={p} variant="ghost" size="sm" className="h-8 min-w-8 px-2 tabular" asChild>
                  <Link href={href(p)} scroll={false} aria-label={`Page ${p}`}>
                    {p}
                  </Link>
                </Button>
              ),
            )}
          </div>
          {navButton(current + 1, current >= pageCount, "Next page", <ChevronRight />)}
          {navButton(pageCount, current >= pageCount, "Last page", <ChevronsRight />)}
        </div>
      )}
    </nav>
  );
}
