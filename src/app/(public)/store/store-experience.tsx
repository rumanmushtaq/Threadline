"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { StoreItem, StoreSection } from "@/server/store";
import { ProductPopout, type PickRect } from "./product-popout";

/**
 * Each category is a room with its own soft colour: the page washes into it as the shopper
 * wanders in, the arches take its tint, and its title takes the darker ink.
 */
const ROOMS = [
  { wash: "#efe7db", arch: "#e2d5c1", ink: "#7a5b3e" }, // sand
  { wash: "#e8ebe1", arch: "#d3dbc6", ink: "#55654a" }, // sage
  { wash: "#f1e4dc", arch: "#e7cfc0", ink: "#8d5640" }, // clay
  { wash: "#e5e9ec", arch: "#d0dae2", ink: "#4b5f71" }, // mist
  { wash: "#f0eadb", arch: "#e6dab9", ink: "#7b6732" }, // butter
  { wash: "#ede4e8", arch: "#dfd0d8", ink: "#76566a" }, // mauve
];
const ENTRANCE = { wash: "#f4efe7", arch: "#e9dfd0", ink: "#7a5b3e" };
const roomLook = (i: number) => (i < 0 ? ENTRANCE : ROOMS[i % ROOMS.length]);

type Props = { sections: StoreSection[]; brand: string; currency: string; maxOrderQuantity: number };

export function StoreExperience(props: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  // Lets a focused arch (keyboard) bring itself to the middle.
  const bringIntoView = useRef<(el: HTMLElement) => void>(() => {});
  const pickedRef = useRef(false);
  const [room, setRoom] = useState(-1);
  const [started, setStarted] = useState(false);
  const [picked, setPicked] = useState<{ item: StoreItem; rect: PickRect } | null>(null);
  const total = props.sections.reduce((n, s) => n + s.items.length, 0);

  // The gallery runs sideways; the wheel, a trackpad, a swipe in any direction or the arrow keys walk it.
  useEffect(() => {
    const vp = viewport.current!;
    const tr = track.current!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let target = 0;
    let x = 0;
    let max = 0;
    let rooms: { start: number; end: number }[] = [];
    let depths: { el: HTMLElement; centre: number; depth: number }[] = [];
    let shownRoom = -1;
    let walked = false;
    let raf = 0;
    let last = performance.now();

    const measure = () => {
      max = Math.max(0, tr.scrollWidth - vp.clientWidth);
      target = Math.min(target, max);
      const origin = tr.getBoundingClientRect().left;
      rooms = [...tr.querySelectorAll<HTMLElement>("[data-room]")].map((el) => ({ start: el.offsetLeft, end: el.offsetLeft + el.offsetWidth }));
      depths = [...tr.querySelectorAll<HTMLElement>("[data-depth]")].map((el) => {
        const r = (el.parentElement ?? el).getBoundingClientRect();
        return { el, centre: r.left - origin + r.width / 2, depth: Number(el.dataset.depth) };
      });
    };
    const move = (d: number) => {
      if (pickedRef.current) return;
      target = Math.min(max, Math.max(0, target + d));
    };
    bringIntoView.current = (el) => {
      const r = el.getBoundingClientRect();
      target = Math.min(max, Math.max(0, target + r.left + r.width / 2 - vp.getBoundingClientRect().left - vp.clientWidth / 2));
    };

    const wheel = (e: WheelEvent) => {
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      move(d * (e.deltaMode === 1 ? 40 : 1));
    };
    let touch: { x: number; y: number } | null = null;
    const touchStart = (e: TouchEvent) => (touch = { x: e.touches[0].clientX, y: e.touches[0].clientY });
    const touchMove = (e: TouchEvent) => {
      if (!touch) return;
      const dx = touch.x - e.touches[0].clientX;
      const dy = touch.y - e.touches[0].clientY;
      move((Math.abs(dx) > Math.abs(dy) ? dx : dy) * 1.6);
      touch = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    };
    const touchEnd = () => (touch = null);
    const key = (e: KeyboardEvent) => {
      const step = vp.clientWidth * 0.6;
      if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(e.key)) move(step);
      else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key)) move(-step);
      else if (e.key === "Home") move(-max);
      else if (e.key === "End") move(max);
    };

    const frame = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      // Eased walk: about a tenth of the way per 60 Hz frame, the same on any refresh rate.
      x = reduced ? target : x + (target - x) * (1 - Math.pow(0.9, dt / 16.7));
      if (Math.abs(target - x) < 0.1) x = target;
      tr.style.transform = `translate3d(${-x}px, 0, 0)`;
      const middle = x + vp.clientWidth / 2;
      // Pieces drift a little against the arches as they pass: a touch of depth.
      if (!reduced) for (const d of depths) d.el.style.transform = `translate3d(${(d.centre - middle) * -d.depth}px, 0, 0)`;
      let current = middle < (rooms[0]?.start ?? Infinity) ? -1 : rooms.length;
      rooms.forEach((r, i) => {
        if (middle >= r.start && middle < r.end) current = i;
      });
      if (current !== shownRoom) {
        shownRoom = current;
        setRoom(current);
      }
      if (!walked && x > 40) {
        walked = true;
        setStarted(true);
      }
      if (bar.current) bar.current.style.transform = `scaleX(${max ? x / max : 0})`;
      raf = requestAnimationFrame(frame);
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(vp);
    ro.observe(tr);
    // Pictures change the widths as they load.
    tr.addEventListener("load", measure, true);
    window.addEventListener("wheel", wheel, { passive: true });
    window.addEventListener("touchstart", touchStart, { passive: true });
    window.addEventListener("touchmove", touchMove, { passive: true });
    window.addEventListener("touchend", touchEnd);
    window.addEventListener("keydown", key);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      tr.removeEventListener("load", measure, true);
      window.removeEventListener("wheel", wheel);
      window.removeEventListener("touchstart", touchStart);
      window.removeEventListener("touchmove", touchMove);
      window.removeEventListener("touchend", touchEnd);
      window.removeEventListener("keydown", key);
    };
  }, []);

  const pick = (item: StoreItem, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    pickedRef.current = true;
    setPicked({ item, rect: { left: r.left, top: r.top, width: r.width, height: r.height } });
  };
  const look = roomLook(room >= props.sections.length ? props.sections.length - 1 : room);
  const hero = props.sections.flatMap((s) => s.items).slice(0, 3);

  return (
    <>
      <div
        ref={viewport}
        className="atelier-room relative h-full w-full touch-none overflow-hidden select-none"
        style={{ "--wash": look.wash, "--ink": look.ink } as React.CSSProperties}
      >
        <div aria-hidden className={cn("atelier-floor transition-opacity duration-700", room < 0 && "max-lg:opacity-0")} />

        <div ref={track} className="relative flex h-full w-max items-center will-change-transform">
          {/* Entrance: the welcome, with three pieces already floating in their arches. */}
          <div className="flex h-full w-screen shrink-0 flex-col justify-center gap-8 px-[7vw] lg:flex-row lg:items-center lg:gap-10">
            <div className="max-w-xl space-y-6">
              <p className="text-[11px] font-semibold tracking-[0.32em] uppercase" style={{ color: ENTRANCE.ink }}>
                {props.brand} · The Atelier
              </p>
              <h1 className="font-display text-[clamp(44px,7.5vw,112px)] leading-[0.95] font-light tracking-tight">
                A quiet room
                <br />
                for <em className="italic" style={{ color: ENTRANCE.ink }}>good clothes</em>.
              </h1>
              <p className="max-w-md text-base text-muted-foreground sm:text-lg">
                {total} {total === 1 ? "piece" : "pieces"}, each resting in its own arch. Scroll to wander through.
              </p>
            </div>
            {hero.length > 0 && (
              <div className="relative order-first flex h-[var(--ah)] w-full items-end justify-center [--ah:30svh] [--aw:calc(30svh*0.64)] lg:order-none lg:w-auto lg:flex-1 lg:-translate-y-8 lg:[--ah:clamp(300px,54svh,560px)] lg:[--aw:calc(clamp(300px,54svh,560px)*0.64)]">
                {hero.map((item, i) => (
                  <div
                    key={item.slug}
                    className={cn("absolute bottom-0 left-1/2", i === 0 && "z-10")}
                    style={{ transform: `translateX(${[-50, -112, 12][i]}%) scale(${i ? 0.82 : 1})`, transformOrigin: "bottom center" }}
                  >
                    <Arch item={item} look={ENTRANCE} index={i} currency={props.currency} onPick={pick} onFocus={(el) => bringIntoView.current(el)} caption={false} />
                  </div>
                ))}
              </div>
            )}
          </div>

          {props.sections.map((section, i) => {
            const r = roomLook(i);
            return (
              <section key={section.key} data-room className="flex h-full shrink-0 items-center gap-[var(--gap)] pr-[var(--gap)]" aria-label={section.title}>
                <div className="w-[clamp(220px,28vw,420px)] shrink-0 space-y-4 pl-[var(--gap)]">
                  <p className="text-[11px] font-semibold tracking-[0.32em] uppercase" style={{ color: r.ink }}>
                    Room {String(i + 1).padStart(2, "0")}
                  </p>
                  <h2 className="font-display text-[clamp(40px,5.5vw,84px)] leading-[0.95] font-light italic">{section.title}</h2>
                  <div className="h-px w-16" style={{ background: r.ink }} />
                  <p className="text-sm text-muted-foreground">
                    {section.items.length} {section.items.length === 1 ? "piece" : "pieces"}
                  </p>
                </div>
                {section.items.map((item, j) => (
                  <Arch key={item.slug} item={item} look={r} index={j} currency={props.currency} onPick={pick} onFocus={(el) => bringIntoView.current(el)} />
                ))}
              </section>
            );
          })}

          {/* The end of the walk. */}
          <div className="flex h-full w-[min(86vw,620px)] shrink-0 flex-col items-start justify-center gap-5 px-[var(--gap)]">
            <p className="text-[11px] font-semibold tracking-[0.32em] text-muted-foreground uppercase">That&apos;s the whole room</p>
            <p className="font-display text-[clamp(32px,4.5vw,64px)] leading-[1] font-light">
              New pieces arrive <em className="italic">often</em>.
            </p>
            <Link href="/shop" className="group inline-flex items-center gap-2 border-b border-foreground/40 pb-1 text-base font-medium hover:border-foreground">
              See everything in the shop <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
            </Link>
          </div>
        </div>

        {/* Afternoon light through a window, and a little paper grain. */}
        <div aria-hidden className="atelier-light" />
        <div aria-hidden className="atelier-grain" />

        {/* Where you are, and how far along. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 px-5 pb-5 sm:px-8 sm:pb-7">
          <p key={room} className="truncate font-display text-lg italic motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 sm:text-xl" style={{ color: look.ink }}>
            {room < 0 ? "The entrance" : room >= props.sections.length ? "Thank you for visiting" : props.sections[room].title}
          </p>
          <div className="flex shrink-0 items-center gap-3">
            <span className={cn("hidden text-xs font-medium tracking-[0.2em] whitespace-nowrap sm:inline text-muted-foreground uppercase transition-opacity duration-700", started && "opacity-0")}>Scroll to wander</span>
            <div className="h-px w-24 overflow-hidden bg-foreground/15 sm:w-32">
              <div ref={bar} className="h-full w-full origin-left scale-x-0" style={{ background: look.ink }} />
            </div>
          </div>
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

/**
 * One piece in its arch. A clean AI cut-out floats on its own above a soft shadow; a piece
 * without one yet shows its photo as a small framed print until the AI has made it.
 */
function Arch({
  item,
  look,
  index,
  currency,
  caption = true,
  onPick,
  onFocus,
}: {
  item: StoreItem;
  look: { arch: string; ink: string };
  index: number;
  currency: string;
  caption?: boolean;
  onPick: (item: StoreItem, el: HTMLElement) => void;
  onFocus: (el: HTMLElement) => void;
}) {
  const picture = useRef<HTMLImageElement>(null);
  const cutout = item.cutoutThumbUrl ?? item.cutoutUrl;
  const photo = item.photoThumbUrl ?? item.photoUrl;
  // Different pieces bob out of step, so the room breathes instead of marching.
  const delay = `${-((index * 1.7) % 6)}s`;
  return (
    <figure className="w-[var(--aw)] shrink-0">
      <button
        type="button"
        onClick={(e) => onPick(item, picture.current ?? e.currentTarget)}
        onFocus={(e) => onFocus(e.currentTarget)}
        className="group relative block h-[var(--ah)] w-full outline-none"
        aria-label={`${item.name}, ${formatMoney(item.price, currency)}`}
        style={{ "--arch": look.arch } as React.CSSProperties}
      >
        <span className={cn("atelier-arch absolute inset-0 transition-transform duration-500 group-hover:scale-[1.015] group-focus-visible:ring-2 group-focus-visible:ring-foreground/40", index % 3 === 1 && "atelier-arch-lined")} />
        <span className="atelier-shadow" style={{ animationDelay: delay }} />
        <span data-depth="0.07" className="absolute inset-x-[11%] top-[17%] bottom-[11%] flex items-end justify-center">
          {cutout ? (
            // eslint-disable-next-line @next/next/no-img-element -- CDN or local storage URL
            <img ref={picture} src={cutout} alt="" loading="lazy" draggable={false} className="atelier-float max-h-full max-w-full object-contain" style={{ animationDelay: delay }} />
          ) : photo ? (
            <span className="atelier-float atelier-print mb-[6%] w-[86%]" style={{ animationDelay: delay, rotate: `${index % 2 ? 2 : -2}deg` }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- CDN or local storage URL */}
              <img ref={picture} src={photo} alt="" loading="lazy" draggable={false} className="aspect-[4/5] w-full rounded-[6px] bg-white object-contain" />
            </span>
          ) : null}
        </span>
      </button>
      {caption && (
        <figcaption className="mt-3 h-[52px] text-center">
          <span className="line-clamp-1 font-display text-base sm:text-lg">{item.name}</span>
          <span className="block text-sm text-muted-foreground tabular">{formatMoney(item.price, currency)}</span>
        </figcaption>
      )}
    </figure>
  );
}
