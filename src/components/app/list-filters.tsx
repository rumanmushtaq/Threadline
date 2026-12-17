"use client";

import { Search, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * Reads and writes list filters in the URL. Changing a filter always returns to page 1,
 * so a narrower result never lands on an empty page.
 */
export function useListParams() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  const replace = (next: URLSearchParams) => {
    const qs = next.toString();
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };

  const update = (changes: Record<string, string | null | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value && value !== "all") next.set(key, value);
      else next.delete(key);
    }
    next.delete("page");
    replace(next);
  };

  /** Removes these keys (and the page), keeping everything else, e.g. the open tab. */
  const clear = (keys: string[]) => {
    const next = new URLSearchParams(params);
    for (const key of [...keys, "page"]) next.delete(key);
    replace(next);
  };

  return { params, pending, update, clear, replace };
}

/** Search box bound to `?q=`, applied 300 ms after typing stops. */
export function SearchBox({
  placeholder,
  label,
  className,
  onSearch,
  value: urlValue,
}: {
  placeholder: string;
  label: string;
  className?: string;
  /** Current `q` from the URL. */
  value: string;
  onSearch: (q: string | null) => void;
}) {
  const [q, setQ] = useState(urlValue);

  // Follow the URL when it changes elsewhere, e.g. "Clear filters" or the back button.
  const [seen, setSeen] = useState(urlValue);
  if (urlValue !== seen) {
    setSeen(urlValue);
    setQ(urlValue);
  }

  useEffect(() => {
    if (q.trim() === urlValue) return;
    const t = setTimeout(() => onSearch(q.trim() || null), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce on typing only
  }, [q]);

  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="pr-8 pl-9" aria-label={label} />
      {q && (
        <button
          type="button"
          onClick={() => {
            setQ("");
            onSearch(null);
          }}
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
          aria-label="Clear search"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
