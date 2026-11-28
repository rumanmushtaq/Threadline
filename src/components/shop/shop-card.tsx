import { ArrowUpRight, Shirt } from "lucide-react";
import Link from "next/link";
import { formatMoney } from "@/lib/format";
import { AUDIENCE_LABEL } from "@/lib/sizes";
import { cn } from "@/lib/utils";
import type { ShopItem } from "@/server/public-products";

/**
 * Shop card: the photo sits on a white plate inside a framed card (the photos are shot on white,
 * so the plate keeps them clean on the dark page). On hover the card lifts with a copper glow,
 * the photo zooms, a second photo fades in when there is one, and the Order pill turns copper.
 */
export function ShopCard({ item, currency, index }: { item: ShopItem; currency: string; index: number }) {
  const soldOut = item.available <= 0;
  const few = !soldOut && item.available <= 3;
  return (
    <Link
      href={`/p/${item.slug}`}
      className="group block h-full rounded-[1.75rem] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background focus-visible:outline-none motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4 motion-safe:fill-mode-both motion-safe:duration-500"
      style={{ animationDelay: `${Math.min(index, 12) * 50}ms` }}
    >
      <article className="relative flex h-full flex-col rounded-[1.75rem] border bg-gradient-to-b from-card to-background p-1.5 transition-[translate,box-shadow,border-color] duration-500 ease-out group-hover:-translate-y-1.5 group-hover:border-brand/45 group-hover:shadow-[0_30px_70px_-28px_color-mix(in_oklch,var(--brand)_55%,transparent)] sm:p-2">
        <div className="relative aspect-[4/5] overflow-hidden rounded-[1.35rem] bg-white">
          {item.imageUrl ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- CDN or local storage URL */}
              <img
                src={item.imageUrl}
                alt={item.name}
                loading={index < 4 ? "eager" : "lazy"}
                className={cn(
                  "size-full object-cover transition duration-700 ease-out group-hover:scale-[1.05]",
                  item.hoverUrl && !soldOut && "group-hover:opacity-0",
                  soldOut && "opacity-50 grayscale",
                )}
              />
              {item.hoverUrl && !soldOut && (
                // eslint-disable-next-line @next/next/no-img-element -- CDN or local storage URL
                <img
                  src={item.hoverUrl}
                  alt=""
                  aria-hidden
                  loading="lazy"
                  className="absolute inset-0 size-full scale-[1.05] object-cover opacity-0 transition duration-700 ease-out group-hover:scale-100 group-hover:opacity-100"
                />
              )}
            </>
          ) : (
            <div className="grid size-full place-items-center bg-gradient-to-br from-muted to-accent">
              <Shirt className="size-10 text-muted-foreground/40" strokeWidth={1.25} />
            </div>
          )}

          {/* One badge at most, so the photo stays clean: scarcity first, then "New in". */}
          {few ? (
            <span className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-full bg-neutral-950/85 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm backdrop-blur-md sm:top-3 sm:left-3">
              <span className="relative flex size-1.5">
                <span className="absolute inline-flex size-full rounded-full bg-amber-400 opacity-70 motion-safe:animate-ping" />
                <span className="relative inline-flex size-1.5 rounded-full bg-amber-400" />
              </span>
              Only {item.available} left
            </span>
          ) : (
            item.isNew &&
            !soldOut && (
              <span className="absolute top-2.5 left-2.5 rounded-full bg-brand px-2.5 py-1 text-[10px] font-semibold tracking-[0.16em] text-brand-foreground uppercase shadow-sm sm:top-3 sm:left-3">
                New in
              </span>
            )
          )}

          {soldOut && (
            <span className="absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full bg-neutral-950/90 px-4 py-1.5 text-[11px] font-semibold tracking-[0.18em] text-white uppercase">
              Sold out
            </span>
          )}
        </div>

        <div className="flex flex-1 flex-col gap-1.5 px-2 pt-3 pb-1.5 sm:px-2.5 sm:pt-3.5">
          <p className="truncate text-[10px] font-semibold tracking-[0.16em] text-brand uppercase sm:text-[11px]">
            {[item.category, AUDIENCE_LABEL[item.audience]].filter(Boolean).join(" · ")}
          </p>
          <h2 className="line-clamp-2 min-h-[2.6em] font-display text-[15px] leading-[1.3] tracking-tight transition-colors group-hover:text-brand sm:text-lg">{item.name}</h2>
          {!soldOut && item.sizes.length > 0 && (
            <p className="text-[11px] text-muted-foreground sm:text-xs">
              Sizes <span className="font-medium text-foreground/80">{item.sizes.join(" · ")}</span>
            </p>
          )}
          <div className="mt-auto flex items-center justify-between gap-2 pt-2">
            <p className={cn("text-base font-semibold tracking-tight tabular sm:text-lg", soldOut && "text-muted-foreground")}>
              {formatMoney(item.price, currency)}
            </p>
            <span
              aria-hidden
              className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-foreground px-2.5 text-xs font-semibold text-background transition-all duration-500 group-hover:bg-brand group-hover:text-brand-foreground sm:h-9 sm:px-3.5"
            >
              <span className="hidden sm:inline">{soldOut ? "View" : "Order"}</span>
              <ArrowUpRight className="size-4 transition-transform duration-500 group-hover:rotate-45" />
            </span>
          </div>
        </div>
      </article>
    </Link>
  );
}
