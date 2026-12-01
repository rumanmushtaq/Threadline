import { ArrowRight, ArrowUpRight, Shirt } from "lucide-react";
import Link from "next/link";
import { formatMoney } from "@/lib/format";
import { AUDIENCE_LABEL } from "@/lib/sizes";
import { cn } from "@/lib/utils";
import type { ShopItem } from "@/server/public-products";

/**
 * Shop card, "Noir Poster": the photo fills the card and fades to near-black at the bottom, where
 * the name, price and sizes sit in light text. Uploaded photos are often three poses on a white
 * sheet, so those are zoomed onto the middle pose; AI model shots are already framed and stay as
 * they are. On hover (laptops) the card gets a copper ring and glow and an "Order now" bar slides up.
 */
export function ShopCard({ item, currency, index }: { item: ShopItem; currency: string; index: number }) {
  const soldOut = item.available <= 0;
  const few = !soldOut && item.available <= 3;
  const zoom = item.aiPhoto ? "group-hover:scale-[1.05]" : "scale-[1.45] group-hover:scale-[1.52]";
  return (
    <Link
      href={`/p/${item.slug}`}
      className="group block h-full rounded-[1.75rem] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background focus-visible:outline-none motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4 motion-safe:fill-mode-both motion-safe:duration-500"
      style={{ animationDelay: `${Math.min(index, 12) * 50}ms` }}
    >
      <article className="relative isolate aspect-[5/8] overflow-hidden rounded-[1.75rem] border border-brand/25 bg-white transition-[translate,box-shadow,border-color] duration-500 ease-out group-hover:-translate-y-1 sm:group-hover:border-brand sm:group-hover:shadow-[0_0_0_1px_var(--brand),0_30px_70px_-20px_color-mix(in_oklch,var(--brand)_55%,transparent)]">
        {item.imageUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- CDN or local storage URL */}
            <img
              src={item.imageUrl}
              alt={item.name}
              loading={index < 4 ? "eager" : "lazy"}
              className={cn(
                "absolute inset-0 size-full origin-[50%_42%] object-cover transition duration-700 ease-out",
                zoom,
                item.hoverUrl && !soldOut && "group-hover:opacity-0",
                soldOut && "opacity-60 grayscale",
              )}
            />
            {item.hoverUrl && !soldOut && (
              // eslint-disable-next-line @next/next/no-img-element -- CDN or local storage URL
              <img
                src={item.hoverUrl}
                alt=""
                aria-hidden
                loading="lazy"
                className={cn(
                  "absolute inset-0 size-full origin-[50%_42%] object-cover opacity-0 transition duration-700 ease-out group-hover:opacity-100",
                  !item.aiPhoto && "scale-[1.45]",
                )}
              />
            )}
          </>
        ) : (
          <div className="absolute inset-0 grid place-items-center bg-gradient-to-br from-neutral-200 to-neutral-300">
            <Shirt className="size-10 text-neutral-500/50" strokeWidth={1.25} />
          </div>
        )}

        {/* Near-black fade from the bottom, so the light text always reads. */}
        <div aria-hidden className="absolute inset-0 bg-[linear-gradient(to_top,rgb(10_8_6/0.96)_0%,rgb(10_8_6/0.78)_32%,rgb(10_8_6/0)_58%)]" />

        {/* One badge at most, so the photo stays clean: scarcity first, then "New in". */}
        {few ? (
          <span className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-full bg-neutral-950/75 px-2.5 py-1 text-[11px] font-semibold text-amber-200 shadow-sm backdrop-blur-md sm:top-3.5 sm:left-3.5">
            <span className="relative flex size-1.5">
              <span className="absolute inline-flex size-full rounded-full bg-amber-400 opacity-70 motion-safe:animate-ping" />
              <span className="relative inline-flex size-1.5 rounded-full bg-amber-400" />
            </span>
            Only {item.available} left
          </span>
        ) : (
          item.isNew &&
          !soldOut && (
            <span className="absolute top-2.5 left-2.5 rounded-full bg-neutral-950/75 px-2.5 py-1 text-[11px] font-semibold text-amber-200 shadow-sm backdrop-blur-md sm:top-3.5 sm:left-3.5">
              New in
            </span>
          )
        )}

        {/* Phone: no hover, so a small arrow marks the card as tappable. */}
        {!soldOut && (
          <span aria-hidden className="absolute top-2.5 right-2.5 grid size-7 place-items-center rounded-full bg-neutral-950/70 text-white backdrop-blur-md sm:hidden">
            <ArrowUpRight className="size-3.5" />
          </span>
        )}

        <div className="absolute inset-x-0 bottom-0 p-3 text-white sm:p-5">
          {soldOut && (
            <span className="mb-2.5 inline-block rounded-full bg-white/90 px-3 py-1 text-[10px] font-semibold tracking-[0.18em] text-neutral-950 uppercase">
              Sold out
            </span>
          )}
          <p className="truncate text-[9px] font-semibold tracking-[0.18em] text-brand uppercase sm:text-[11px]">
            {[item.category, AUDIENCE_LABEL[item.audience]].filter(Boolean).join(" · ")}
          </p>
          <h2 className="mt-1 line-clamp-2 font-display text-[15px] leading-tight tracking-tight sm:text-xl">{item.name}</h2>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 sm:mt-3">
            <p className={cn("text-base font-bold tracking-tight tabular sm:text-xl", soldOut && "text-white/60")}>{formatMoney(item.price, currency)}</p>
            {!soldOut && item.sizes.length > 0 && (
              <div className="flex gap-1" aria-label={`Sizes: ${item.sizes.join(", ")}`}>
                {item.sizes.map((s) => (
                  <span key={s} className="rounded-md border border-white/40 px-1.5 py-0.5 text-[10px] font-semibold text-white/85 sm:text-[11px]">
                    {s}
                  </span>
                ))}
              </div>
            )}
          </div>
          {/* Laptop hover: the bar opens from zero height, sliding the text up. */}
          {!soldOut && (
            <div className="hidden grid-rows-[0fr] transition-[grid-template-rows] duration-500 ease-out group-hover:grid-rows-[1fr] sm:grid">
              <div className="overflow-hidden">
                <span className="mt-4 flex items-center justify-center gap-2 rounded-xl bg-brand py-3 text-sm font-semibold text-brand-foreground">
                  Order now <ArrowRight className="size-4" />
                </span>
              </div>
            </div>
          )}
        </div>
      </article>
    </Link>
  );
}
