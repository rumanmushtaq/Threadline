"use client";

import { Check, ShoppingBag, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { addToBag, flyToBag } from "@/components/shop/bag";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/format";
import { SIZE_LABEL, type Size } from "@/lib/sizes";
import { cn } from "@/lib/utils";
import type { StoreItem } from "@/server/store";

export type PickRect = { left: number; top: number; width: number; height: number };

/**
 * The piece leaves the shop window: its picture flies from where it hung to the middle of the screen
 * while the store blurs behind it, and the details slide in beside it.
 */
export function ProductPopout({
  picked,
  currency,
  maxOrderQuantity,
  onClose,
}: {
  picked: { item: StoreItem; rect: PickRect };
  currency: string;
  maxOrderQuantity: number;
  onClose: () => void;
}) {
  const { item, rect } = picked;
  const img = useRef<HTMLImageElement>(null);
  const firstAvailable = item.sizes.find((s) => s.available > 0)?.size ?? null;
  const [size, setSize] = useState<Size | null>(firstAvailable);
  const [added, setAdded] = useState(false);
  const url = item.cutoutUrl ?? item.photoUrl;

  useEffect(() => {
    const el = img.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // FLIP: start the picture exactly over the piece in its arch, then let it fly to its place.
    const end = el.getBoundingClientRect();
    const dx = rect.left + rect.width / 2 - (end.left + end.width / 2);
    const dy = rect.top + rect.height / 2 - (end.top + end.height / 2);
    const s = Math.max(0.05, Math.min(rect.width / end.width, rect.height / end.height));
    el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 0.7 },
        { transform: "translate(0, 0) scale(1.03) rotate(-1deg)", opacity: 1, offset: 0.75 },
        { transform: "translate(0, 0) scale(1) rotate(0deg)", opacity: 1 },
      ],
      { duration: 750, easing: "cubic-bezier(.2,.8,.2,1)" },
    );
  }, [rect]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const selected = item.sizes.find((s) => s.size === size);
  const add = () => {
    if (!size || !selected) return;
    addToBag({ slug: item.slug, name: item.name, size, price: item.price, currency, imageUrl: url, max: Math.min(selected.available, maxOrderQuantity) });
    if (img.current) flyToBag(img.current.getBoundingClientRect(), url);
    setAdded(true);
    setTimeout(onClose, 900);
  };

  return (
    <div
      role="dialog"
      aria-modal
      aria-label={item.name}
      className="fixed inset-0 z-40 flex items-center justify-center bg-background/55 p-4 backdrop-blur-2xl motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <button type="button" onClick={onClose} aria-label="Close" className="absolute top-5 right-5 grid size-11 place-items-center rounded-full border bg-card/80 backdrop-blur hover:border-brand/60">
        <X className="size-5" />
      </button>
      <div className="grid w-full max-w-5xl items-center gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:gap-12">
        <div className="relative grid place-items-center">
          <div aria-hidden className="absolute inset-[8%] rounded-full bg-[radial-gradient(circle,color-mix(in_oklch,var(--brand)_28%,transparent),transparent_70%)] blur-2xl" />
          {url && (
            // eslint-disable-next-line @next/next/no-img-element -- CDN or local storage URL
            <img
              ref={img}
              src={url}
              alt={item.name}
              className={cn(
                "relative max-h-[50svh] w-auto max-w-[80%] object-contain md:max-h-[68svh]",
                item.cutoutUrl ? "drop-shadow-[0_30px_40px_rgb(60_40_20/0.28)]" : "rounded-2xl border-[10px] border-white bg-white shadow-[0_30px_60px_-20px_rgb(60_40_20/0.35)]",
              )}
            />
          )}
        </div>
        <div className="space-y-5 rounded-[2rem] border bg-card/85 p-5 backdrop-blur-md sm:p-7 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-right-6 motion-safe:delay-200 motion-safe:fill-mode-both motion-safe:duration-500">
          <div className="space-y-2">
            <h2 className="font-display text-3xl leading-tight font-light sm:text-4xl">{item.name}</h2>
            <p className="text-2xl font-semibold tabular">{formatMoney(item.price, currency)}</p>
            <p className="text-xs text-muted-foreground">Cash on delivery · delivery across the country</p>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">Size{selected && <span className="text-muted-foreground"> · {SIZE_LABEL[selected.size]}</span>}</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Size">
              {item.sizes.map((s) => {
                const out = s.available <= 0;
                return (
                  <button
                    key={s.size}
                    type="button"
                    role="radio"
                    aria-checked={size === s.size}
                    disabled={out}
                    onClick={() => setSize(s.size)}
                    className={cn(
                      "flex h-14 min-w-16 flex-col items-center justify-center rounded-2xl border px-3 text-base font-semibold transition",
                      size === s.size ? "border-foreground bg-foreground text-background" : "hover:border-brand/60",
                      out && "cursor-not-allowed text-muted-foreground/50 line-through",
                    )}
                  >
                    {s.size}
                    <span className={cn("text-[10px] font-medium", size === s.size ? "text-background/70" : "text-muted-foreground")}>
                      {out ? "Sold out" : s.available <= 5 ? `${s.available} left` : SIZE_LABEL[s.size]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button size="lg" className="h-13 flex-1 rounded-full text-base" disabled={!size || added} onClick={add}>
              {added ? (
                <>
                  <Check /> In your bag
                </>
              ) : (
                <>
                  <ShoppingBag /> Add to bag
                </>
              )}
            </Button>
            <Button asChild size="lg" variant="outline" className="h-13 rounded-full">
              <Link href={`/p/${item.slug}`}>Full details</Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
