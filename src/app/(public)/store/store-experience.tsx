"use client";

import { useProgress } from "@react-three/drei";
import { ArrowRight } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { StoreItem, StoreSection } from "@/server/store";
import { ProductPopout, type PickRect } from "./product-popout";
import { layoutStreet, STREET } from "./street-layout";
import type { StreetView } from "./street-scene";

// three.js only runs in the browser.
const StreetScene = dynamic(() => import("./street-scene").then((m) => m.StreetScene), { ssr: false });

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
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Props = { sections: StoreSection[]; brand: string; currency: string; maxOrderQuantity: number };

/**
 * Threadline Street: scroll (or swipe up) to walk down the street; move the mouse (or swipe
 * sideways) to step towards and look at the shops on the left or the right. Tap a piece to see it.
 */
export function StoreExperience(props: Props) {
  const webgl = useSyncExternalStore(subscribeNothing, hasWebGL, () => true);
  const touch = useSyncExternalStore(subscribeNothing, () => window.matchMedia("(pointer: coarse)").matches, () => false);
  const lowPower = useSyncExternalStore(subscribeNothing, () => window.matchMedia("(max-width: 768px), (pointer: coarse)").matches, () => false);
  const { shops, endZ } = useMemo(() => layoutStreet(props.sections), [props.sections]);
  const prices = useMemo(
    () => Object.fromEntries(props.sections.flatMap((s) => s.items.map((i) => [i.slug, formatMoney(i.price, props.currency)]))),
    [props.sections, props.currency],
  );
  const { progress, active } = useProgress();
  const loading = active || progress < 100;
  const walk = useRef(0);
  const steer = useRef(0);
  const bar = useRef<HTMLDivElement>(null);
  const pickedRef = useRef(false);
  const [view, setView] = useState<StreetView>({ left: null, right: null, focus: 0, place: "gate" });
  const [picked, setPicked] = useState<{ item: StoreItem; rect: PickRect } | null>(null);
  const total = props.sections.reduce((n, s) => n + s.items.length, 0);
  const length = STREET.walkStartZ - (endZ + 5);

  useEffect(() => {
    const walkBy = (d: number) => {
      if (pickedRef.current) return;
      walk.current = clamp(walk.current + d, 0, length);
      if (bar.current) bar.current.style.transform = `scaleY(${walk.current / length})`;
    };
    const steerTo = (v: number) => {
      if (!pickedRef.current) steer.current = clamp(v, -1, 1);
    };
    // Mouse: where the pointer is across the screen is where the shopper looks.
    const pointer = (e: PointerEvent) => {
      if (e.pointerType === "mouse") steerTo(((e.clientX / window.innerWidth) * 2 - 1) * 1.2);
    };
    const leave = (e: MouseEvent) => {
      if (!e.relatedTarget) steerTo(0);
    };
    const wheel = (e: WheelEvent) => {
      const unit = e.deltaMode === 1 ? 40 : 1;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) steerTo(steer.current + e.deltaX * unit * 0.004);
      else walkBy(e.deltaY * unit * 0.006);
    };
    // Touch: swipe up to walk on, sideways to turn (dragging the view, like a photo sphere).
    let last: { x: number; y: number } | null = null;
    const touchStart = (e: TouchEvent) => (last = { x: e.touches[0].clientX, y: e.touches[0].clientY });
    const touchMove = (e: TouchEvent) => {
      if (!last) return;
      const t = e.touches[0];
      walkBy((last.y - t.clientY) * 0.02);
      steerTo(steer.current - (t.clientX - last.x) * 0.006);
      last = { x: t.clientX, y: t.clientY };
    };
    const touchEnd = () => (last = null);
    const key = (e: KeyboardEvent) => {
      if (["ArrowUp", "PageDown", " "].includes(e.key)) walkBy(1.6);
      else if (["ArrowDown", "PageUp"].includes(e.key)) walkBy(-1.6);
      else if (e.key === "ArrowRight") steerTo(steer.current + 0.5);
      else if (e.key === "ArrowLeft") steerTo(steer.current - 0.5);
    };
    window.addEventListener("pointermove", pointer);
    document.addEventListener("mouseout", leave);
    window.addEventListener("wheel", wheel, { passive: true });
    window.addEventListener("touchstart", touchStart, { passive: true });
    window.addEventListener("touchmove", touchMove, { passive: true });
    window.addEventListener("touchend", touchEnd);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointermove", pointer);
      document.removeEventListener("mouseout", leave);
      window.removeEventListener("wheel", wheel);
      window.removeEventListener("touchstart", touchStart);
      window.removeEventListener("touchmove", touchMove);
      window.removeEventListener("touchend", touchEnd);
      window.removeEventListener("keydown", key);
    };
  }, [length]);

  if (!webgl) {
    return (
      <div className="grid h-full place-items-center p-6 text-center">
        <div className="max-w-sm space-y-4">
          <p className="font-display text-3xl">Threadline Street needs a newer browser</p>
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

  return (
    <>
      <div className="relative h-full w-full touch-none overflow-hidden select-none">
        <StreetScene
          shops={shops}
          endZ={endZ}
          brand={props.brand}
          prices={prices}
          walk={walk}
          steer={steer}
          lowPower={lowPower}
          onView={setView}
          onPick={(item, rect) => {
            pickedRef.current = true;
            setPicked({ item, rect });
          }}
        />

        {/* Loading veil while the street and the clothes load. */}
        <div className={cn("pointer-events-none absolute inset-0 grid place-items-center bg-background transition-opacity duration-700", loading ? "opacity-100" : "opacity-0")}>
          <div className="space-y-3 text-center">
            <p className="font-display text-3xl">Opening Threadline Street…</p>
            <div className="mx-auto h-1 w-48 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-brand transition-[width] duration-300" style={{ width: `${Math.round(progress)}%` }} />
            </div>
          </div>
        </div>

        {/* At the gateway: the invitation. */}
        <div
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 bg-gradient-to-t from-background/90 via-background/50 to-transparent px-4 pt-20 pb-8 text-center transition-opacity duration-700",
            view.place === "gate" && !loading ? "opacity-100" : "opacity-0",
          )}
        >
          <p className="text-[11px] font-semibold tracking-[0.32em] text-brand uppercase">Welcome to</p>
          <h1 className="font-display text-4xl leading-tight font-light sm:text-6xl">
            Threadline <em className="italic">Street</em>
          </h1>
          <p className="max-w-md text-sm text-muted-foreground sm:text-base">
            {total} {total === 1 ? "piece" : "pieces"} hanging in the shop windows.{" "}
            {touch ? "Swipe up to walk, swipe sideways to look at each side." : "Scroll to walk, move your mouse left or right to look at each side."}
          </p>
        </div>

        {/* On the street: the shop on each side, the one you face picked out. */}
        <div
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 px-5 pb-6 transition-opacity duration-500 sm:px-8",
            view.place !== "gate" && !picked ? "opacity-100" : "opacity-0",
          )}
        >
          <ShopLabel title={view.left} side="left" focused={view.focus === -1} />
          <p className="hidden shrink-0 rounded-full bg-background/75 px-3 py-1 text-xs text-muted-foreground backdrop-blur sm:block">Tap a piece to see it</p>
          <ShopLabel title={view.right} side="right" focused={view.focus === 1} />
        </div>

        {/* The end of the street. */}
        <div
          className={cn(
            "absolute inset-x-0 top-6 flex justify-center transition-opacity duration-700",
            view.place === "end" && !picked ? "opacity-100" : "pointer-events-none opacity-0",
          )}
        >
          <Link href="/shop" className="group inline-flex items-center gap-2 rounded-full bg-background/85 px-5 py-2.5 text-sm font-medium shadow-sm backdrop-blur hover:bg-background">
            See everything in the shop <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
          </Link>
        </div>

        {/* How far down the street. */}
        <div aria-hidden className="pointer-events-none absolute top-1/2 right-3 h-40 w-[3px] -translate-y-1/2 overflow-hidden rounded-full bg-foreground/10 sm:right-5">
          <div ref={bar} className="h-full w-full origin-top scale-y-0 rounded-full bg-brand transition-transform duration-300" />
        </div>
      </div>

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

function ShopLabel({ title, side, focused }: { title: string | null; side: "left" | "right"; focused: boolean }) {
  return (
    <div className={cn("min-w-0 flex-1", side === "right" && "text-right")}>
      {title && (
        <p
          key={title}
          className={cn(
            "inline-block max-w-full truncate rounded-2xl bg-background/80 px-3 py-1.5 font-display backdrop-blur transition-all duration-300 motion-safe:animate-in motion-safe:fade-in",
            focused ? "text-xl text-foreground shadow-md sm:text-2xl" : "text-sm text-muted-foreground sm:text-base",
          )}
        >
          {side === "left" ? "← " : ""}
          {title}
          {side === "right" ? " →" : ""}
        </p>
      )}
    </div>
  );
}
