"use client";

import { useProgress } from "@react-three/drei";
import { Check, Mouse, ShoppingBag, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { addToBag, flyToBag } from "@/components/shop/bag";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/format";
import { SIZE_LABEL, type Size } from "@/lib/sizes";
import { cn } from "@/lib/utils";
import type { StoreItem, StoreSection } from "@/server/store";
import type { PickRect, TourStop } from "./store-scene";
import { layoutStore, type WallKey } from "./store-layout";

// three.js only runs in the browser.
const StoreScene = dynamic(() => import("./store-scene").then((m) => m.StoreScene), { ssr: false });

// Checked once: every test opens a WebGL context, and browsers only allow a handful at a time.
let webglSupport: boolean | undefined;
function hasWebGL() {
  if (webglSupport === undefined) {
    try {
      const c = document.createElement("canvas");
      const gl = c.getContext("webgl2") || c.getContext("webgl");
      webglSupport = !!gl;
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      webglSupport = false;
    }
  }
  return webglSupport;
}
const subscribeNothing = () => () => {};

/** What each part of the scroll tour is called on screen. */
const STOP_WALLS: Partial<Record<TourStop, WallKey[]>> = {
  back: ["back"],
  right: ["right"],
  left: ["left"],
  "door-walls": ["frontLeft", "frontRight"],
};
const STOP_LABEL: Record<TourStop, string> = {
  outside: "",
  door: "",
  enter: "Welcome in",
  back: "Back wall",
  right: "Right wall",
  left: "Left wall",
  "door-walls": "By the door",
};

export function StoreExperience(props: { sections: StoreSection[]; brand: string; currency: string; maxOrderQuantity: number }) {
  const webgl = useSyncExternalStore(subscribeNothing, hasWebGL, () => true);
  const lowPower = useSyncExternalStore(
    subscribeNothing,
    () => window.matchMedia("(max-width: 768px), (pointer: coarse)").matches,
    () => false,
  );
  const [stop, setStop] = useState<TourStop>("outside");
  const [picked, setPicked] = useState<{ item: StoreItem; rect: PickRect } | null>(null);
  const { progress, active } = useProgress();
  const loading = active || progress < 100;
  // How far the shopper has scrolled through the tour, 0 to 1. The camera follows it smoothly.
  const target = useRef(0);
  const bar = useRef<HTMLDivElement>(null);
  const pickedRef = useRef(false);
  const inside = stop !== "outside" && stop !== "door";

  // Everything moves with the scroll: mouse wheel, trackpad, a swipe on phones, or the arrow keys.
  useEffect(() => {
    const move = (d: number) => {
      if (pickedRef.current) return;
      target.current = Math.min(1, Math.max(0, target.current + d));
      if (bar.current) bar.current.style.transform = `scaleY(${target.current})`;
    };
    const wheel = (e: WheelEvent) => move(e.deltaY * 0.00042);
    let lastY: number | null = null;
    const touchStart = (e: TouchEvent) => (lastY = e.touches[0].clientY);
    const touchMove = (e: TouchEvent) => {
      if (lastY === null) return;
      move((lastY - e.touches[0].clientY) * 0.0006);
      lastY = e.touches[0].clientY;
    };
    const touchEnd = () => (lastY = null);
    const key = (e: KeyboardEvent) => {
      if (["ArrowDown", "PageDown", " "].includes(e.key)) move(0.08);
      if (["ArrowUp", "PageUp"].includes(e.key)) move(-0.08);
    };
    window.addEventListener("wheel", wheel, { passive: true });
    window.addEventListener("touchstart", touchStart, { passive: true });
    window.addEventListener("touchmove", touchMove, { passive: true });
    window.addEventListener("touchend", touchEnd);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("wheel", wheel);
      window.removeEventListener("touchstart", touchStart);
      window.removeEventListener("touchmove", touchMove);
      window.removeEventListener("touchend", touchEnd);
      window.removeEventListener("keydown", key);
    };
  }, []);

  // The categories hanging on the wall in front of the shopper, for the caption.
  const layout = useMemo(() => layoutStore(props.sections), [props.sections]);
  const walls = STOP_WALLS[stop];
  const onWall = walls ? [...new Set(layout.signs.filter((s) => walls.includes(s.wall)).map((s) => s.title))] : [];

  if (!webgl) {
    return (
      <div className="grid h-full place-items-center p-6 text-center">
        <div className="max-w-sm space-y-4">
          <p className="font-display text-3xl">The 3D store needs a newer browser</p>
          <p className="text-muted-foreground">
            This device can&apos;t show 3D. Every piece is in the{" "}
            <Link href="/shop" className="text-brand underline underline-offset-4">
              shop
            </Link>{" "}
            as usual.
          </p>
        </div>
      </div>
    );
  }

  const total = props.sections.reduce((n, s) => n + s.items.length, 0);

  return (
    <>
      <div className="relative h-full w-full touch-none overflow-hidden select-none">
        <StoreScene
          sections={props.sections}
          brand={props.brand}
          target={target}
          lowPower={lowPower}
          onStop={setStop}
          onPick={(item, rect) => {
            if (!inside) return;
            pickedRef.current = true;
            setPicked({ item, rect });
          }}
        />

        {/* Loading veil while the shop front and the clothes load. */}
        <div
          className={cn(
            "pointer-events-none absolute inset-0 grid place-items-center bg-background transition-opacity duration-700",
            loading ? "opacity-100" : "opacity-0",
          )}
        >
          <div className="space-y-3 text-center">
            <p className="font-display text-3xl">Opening the doors…</p>
            <div className="mx-auto h-1 w-48 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-brand transition-[width] duration-300" style={{ width: `${Math.round(progress)}%` }} />
            </div>
          </div>
        </div>

        {/* Outside: the invitation to scroll in. */}
        <div
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-4 bg-gradient-to-t from-background via-background/70 to-transparent px-4 pt-24 pb-10 text-center transition-opacity duration-700",
            stop === "outside" && !loading ? "opacity-100" : "opacity-0",
          )}
        >
          <p className="text-[11px] font-semibold tracking-[0.3em] text-brand uppercase">{props.brand} · 3D store</p>
          <h1 className="font-display text-4xl leading-tight font-light sm:text-6xl">
            Step <em className="font-medium text-brand">inside</em>
          </h1>
          <p className="max-w-md text-sm text-muted-foreground sm:text-base">{total} pieces hanging on the rails. Scroll to walk in.</p>
          <Mouse className="size-7 text-brand motion-safe:animate-bounce" aria-hidden />
        </div>

        {/* Inside: which wall this is and what hangs on it. */}
        <div
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-1.5 px-4 pb-6 text-center transition-opacity duration-500",
            inside ? "opacity-100" : "opacity-0",
          )}
        >
          <p key={stop} className="font-display text-2xl font-light motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 sm:text-3xl">
            {STOP_LABEL[stop]}
            {onWall.length > 0 && <span className="text-brand"> · {onWall.join(", ")}</span>}
          </p>
          <p className="rounded-full bg-background/70 px-3 py-1 text-xs text-muted-foreground backdrop-blur">
            {stop === "door-walls" ? "Scroll up to walk back" : "Keep scrolling"} · tap a piece to see it · drag to look around
          </p>
        </div>

        {/* Scroll progress along the right edge. */}
        <div aria-hidden className="pointer-events-none absolute top-1/2 right-3 h-40 w-[3px] -translate-y-1/2 overflow-hidden rounded-full bg-foreground/10 sm:right-5">
          <div ref={bar} className="h-full w-full origin-top scale-y-0 rounded-full bg-brand transition-transform duration-300" />
        </div>
      </div>

      {/* Outside the scroll area, so the details can scroll on small phones. */}
      {picked && (
        <ProductPopout
          picked={picked}
          currency={props.currency}
          maxOrderQuantity={props.maxOrderQuantity}
          onClose={() => {
            pickedRef.current = false;
            setPicked(null);
          }}
        />
      )}
    </>
  );
}

/**
 * The piece leaves the rail: its picture flies from where it hung to the middle of the screen
 * while the store blurs behind it, and the details slide in beside it.
 */
function ProductPopout({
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
    // FLIP: start the picture exactly over the garment in the store, then let it fly to its place.
    const end = el.getBoundingClientRect();
    const dx = rect.left + rect.width / 2 - (end.left + end.width / 2);
    const dy = rect.top + rect.height / 2 - (end.top + end.height / 2);
    const s = Math.max(0.05, Math.min(rect.width / end.width, rect.height / end.height));
    el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${s}) rotate(-4deg)`, opacity: 0.6 },
        { transform: "translate(0, 0) scale(1.04) rotate(1deg)", opacity: 1, offset: 0.75 },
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
    addToBag({ slug: item.slug, name: item.name, size, price: item.price, currency, imageUrl: item.cutoutUrl ?? item.photoUrl, max: Math.min(selected.available, maxOrderQuantity) });
    if (img.current) flyToBag(img.current.getBoundingClientRect(), url);
    setAdded(true);
    setTimeout(onClose, 900);
  };

  return (
    <div
      role="dialog"
      aria-modal
      aria-label={item.name}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xl motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <button type="button" onClick={onClose} aria-label="Close" className="absolute top-5 right-5 grid size-11 place-items-center rounded-full border bg-background/70 backdrop-blur hover:border-brand/60">
        <X className="size-5" />
      </button>
      <div className="grid w-full max-w-5xl items-center gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:gap-12">
        <div className="relative grid place-items-center">
          <div aria-hidden className="absolute inset-[10%] rounded-full bg-[radial-gradient(circle,color-mix(in_oklch,var(--brand)_35%,transparent),transparent_70%)] blur-2xl" />
          {url && (
            // eslint-disable-next-line @next/next/no-img-element -- CDN or local storage URL
            <img
              ref={img}
              src={url}
              alt={item.name}
              className={cn(
                "relative max-h-[52svh] w-auto max-w-full object-contain drop-shadow-[0_40px_60px_rgb(0_0_0/0.6)] md:max-h-[72svh]",
                !item.cutoutUrl && "rounded-3xl bg-white",
              )}
            />
          )}
        </div>
        <div className="space-y-5 rounded-[2rem] border bg-background/85 p-5 backdrop-blur-md sm:p-7 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-right-6 motion-safe:delay-200 motion-safe:fill-mode-both motion-safe:duration-500">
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
            <Button size="lg" className="h-13 flex-1 rounded-xl text-base" disabled={!size || added} onClick={add}>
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
            <Button asChild size="lg" variant="outline" className="h-13 rounded-xl">
              <Link href={`/p/${item.slug}`}>Full details</Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
