import Link from "next/link";
import { cn } from "@/lib/utils";

export function Kpi({
  icon: Icon,
  label,
  value,
  note,
  href,
  accent,
  tone,
  size = "md",
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  note?: string;
  href?: string;
  accent?: boolean;
  tone?: "warn" | "bad";
  /** "sm": a compact card for pages where the list matters more than the totals. */
  size?: "sm" | "md";
}) {
  const sm = size === "sm";
  const body = (
    <div
      className={cn(
        "h-full rounded-xl border transition",
        sm ? "px-3 py-2.5" : "p-4",
        accent ? "bg-primary text-primary-foreground" : "bg-card",
        href && "hover:border-foreground/25",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className={cn("truncate font-medium", sm ? "text-[11px]" : "text-xs", accent ? "text-primary-foreground/70" : "text-muted-foreground")}>{label}</p>
        <Icon
          className={cn(
            "shrink-0",
            sm ? "size-3.5" : "size-4",
            tone === "warn" ? "text-warning" : tone === "bad" ? "text-destructive" : accent ? "text-brand" : "text-muted-foreground",
          )}
        />
      </div>
      <p className={cn("truncate font-semibold tracking-tight tabular", sm ? "mt-1 text-base sm:text-lg" : "mt-2 text-xl sm:text-2xl")}>{value}</p>
      {note && (
        <p className={cn("truncate", sm ? "mt-0.5 text-[11px]" : "mt-1 text-xs", accent ? "text-primary-foreground/60" : "text-muted-foreground")} title={note}>
          {note}
        </p>
      )}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}
