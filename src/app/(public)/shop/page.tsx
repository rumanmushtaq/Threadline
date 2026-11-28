import { ArrowDown, Banknote, ChevronLeft, ChevronRight, Search, Shirt, X } from "lucide-react";
import { ShopCard } from "@/components/shop/shop-card";
import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMoney } from "@/lib/format";
import { AUDIENCE_LABEL, AUDIENCES } from "@/lib/sizes";
import { cn } from "@/lib/utils";
import { db } from "@/server/db";
import { getCurrentCustomer } from "@/server/customer-session";
import { getSettings } from "@/server/settings";
import { listShop, SHOP_PAGE_SIZE, shopFiltersSchema, type ShopFilters, type ShopItem } from "@/server/public-products";
import { PublicHeader } from "../public-header";

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings(db);
  return {
    title: { absolute: `Shop · ${s.brandName}` },
    description: s.brandTagline ?? `Everything on sale at ${s.brandName}.`,
    openGraph: { title: `${s.brandName} — shop`, description: s.brandTagline ?? undefined, type: "website" },
  };
}

const SORT_LABEL = { newest: "Newest", "price-asc": "Price: low to high", "price-desc": "Price: high to low" } as const;

/** Builds a shop URL from the current filters plus changes; changing a filter goes back to page 1. */
function shopHref(f: ShopFilters, change: Partial<ShopFilters>) {
  const next = { ...f, page: 1, ...change };
  const qs = new URLSearchParams();
  if (next.q) qs.set("q", next.q);
  if (next.category) qs.set("category", next.category);
  if (next.audience) qs.set("audience", next.audience);
  if (next.sort !== "newest") qs.set("sort", next.sort);
  if (next.page > 1) qs.set("page", String(next.page));
  const s = qs.toString();
  return s ? `/shop?${s}` : "/shop";
}

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "shrink-0 rounded-full border px-3.5 py-1.5 text-sm whitespace-nowrap transition",
        active ? "border-foreground bg-foreground text-background" : "hover:border-foreground/50",
      )}
    >
      {children}
    </Link>
  );
}

export default async function ShopPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const f = shopFiltersSchema.parse({ q: one(raw.q), category: one(raw.category), audience: one(raw.audience), sort: one(raw.sort), page: one(raw.page) });
  const [shop, customer] = await Promise.all([listShop(db, f), getCurrentCustomer()]);
  const filtered = !!(f.q || f.category || f.audience);
  const page = Math.min(f.page, shop.pages);
  const first = (page - 1) * SHOP_PAGE_SIZE + 1;
  const last = first + shop.items.length - 1;
  const categoryName = shop.categories.find((c) => c.slug === f.category)?.name;
  // The big opening is for the first visit only; a filtered or later page gets a short title.
  const featured = shop.items.filter((i) => i.imageUrl && i.available > 0).slice(0, 3);
  const showHero = !filtered && page === 1 && featured.length > 0;

  const search = (className?: string) => (
    // A plain GET form: works before scripts load, and the result is a shareable URL.
    <form action="/shop" method="get" role="search" className={cn("relative", className)}>
      {f.category && <input type="hidden" name="category" value={f.category} />}
      {f.audience && <input type="hidden" name="audience" value={f.audience} />}
      {f.sort !== "newest" && <input type="hidden" name="sort" value={f.sort} />}
      <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input name="q" defaultValue={f.q} maxLength={80} placeholder="Search products" aria-label="Search products" className="h-11 rounded-full bg-card pl-10" />
    </form>
  );

  return (
    <div className="relative overflow-x-clip">
      {/* Warm copper glow behind the top of the page. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[60rem] bg-[radial-gradient(ellipse_70%_55%_at_85%_0%,color-mix(in_oklch,var(--brand)_28%,transparent),transparent_70%),radial-gradient(ellipse_50%_40%_at_0%_30%,color-mix(in_oklch,var(--brand)_10%,transparent),transparent_70%)]"
      />
      <PublicHeader brand={shop.brand} tagline={shop.tagline} customer={customer} wide />
      <div className="relative mx-auto max-w-[1600px] px-4 pt-6 pb-10 sm:px-6 lg:px-10 lg:pb-16">
        {showHero ? (
          <Hero brand={shop.brand} total={shop.total} featured={featured} currency={shop.currency} />
        ) : (
          <section className="relative space-y-3 pt-4 sm:pt-8">
            <p className="text-[11px] font-semibold tracking-[0.3em] text-brand uppercase">{shop.brand} · The collection</p>
            <h1 className="font-display text-5xl leading-[0.95] font-light tracking-tight sm:text-7xl">
              {categoryName ?? (f.q ? <>“{f.q}”</> : "The collection")}
              {f.audience && <em className="font-medium text-brand"> · {AUDIENCE_LABEL[f.audience]}</em>}
            </h1>
            <p className="text-muted-foreground">
              {shop.total} {shop.total === 1 ? "piece" : "pieces"}
              {filtered ? " found" : ""}
            </p>
          </section>
        )}
      </div>

      <Ribbon />

      <main id="collection" className="mx-auto max-w-[1600px] scroll-mt-20 space-y-8 px-4 py-10 sm:px-6 lg:px-10 lg:py-14">
        <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10 xl:gap-14">
          {/* Laptop: filters in a side column that stays in view. */}
          <aside className="hidden lg:block" aria-label="Filters">
            <div className="sticky top-20 space-y-8">
              {search()}
              <FilterGroup title="Category">
                <SideLink href={shopHref(f, { category: "" })} active={!f.category}>
                  All products
                </SideLink>
                {shop.categories.map((c) => (
                  <SideLink key={c.slug} href={shopHref(f, { category: c.slug })} active={f.category === c.slug} count={c.count}>
                    {c.name}
                  </SideLink>
                ))}
              </FilterGroup>
              <FilterGroup title="Who it's for">
                <div className="flex flex-wrap gap-2">
                  <Chip href={shopHref(f, { audience: undefined })} active={!f.audience}>
                    Everyone
                  </Chip>
                  {AUDIENCES.map((a) => (
                    <Chip key={a} href={shopHref(f, { audience: a })} active={f.audience === a}>
                      {AUDIENCE_LABEL[a]}
                    </Chip>
                  ))}
                </div>
              </FilterGroup>
              <FilterGroup title="Sort by">
                {(Object.keys(SORT_LABEL) as (keyof typeof SORT_LABEL)[]).map((s) => (
                  <SideLink key={s} href={shopHref(f, { sort: s })} active={f.sort === s}>
                    {SORT_LABEL[s]}
                  </SideLink>
                ))}
              </FilterGroup>
            </div>
          </aside>

          <div className="min-w-0 space-y-6">
            {/* Phone and tablet: the same filters as scrolling chips. */}
            <div className="space-y-3 lg:hidden">
              {search()}
              <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6" aria-label="Categories">
                <Chip href={shopHref(f, { category: "" })} active={!f.category}>
                  All
                </Chip>
                {shop.categories.map((c) => (
                  <Chip key={c.slug} href={shopHref(f, { category: c.slug })} active={f.category === c.slug}>
                    {c.name} <span className="opacity-60">{c.count}</span>
                  </Chip>
                ))}
              </div>
              <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6" aria-label="Who it's for and sort">
                <Chip href={shopHref(f, { audience: undefined })} active={!f.audience}>
                  Everyone
                </Chip>
                {AUDIENCES.map((a) => (
                  <Chip key={a} href={shopHref(f, { audience: a })} active={f.audience === a}>
                    {AUDIENCE_LABEL[a]}
                  </Chip>
                ))}
                <span className="mx-1 w-px shrink-0 bg-border" aria-hidden />
                {(Object.keys(SORT_LABEL) as (keyof typeof SORT_LABEL)[]).map((s) => (
                  <Chip key={s} href={shopHref(f, { sort: s })} active={f.sort === s}>
                    {SORT_LABEL[s]}
                  </Chip>
                ))}
              </div>
            </div>

            {showHero && (
              <h2 className="font-display text-4xl font-light tracking-tight sm:text-5xl">
                The <em className="font-medium text-brand">collection</em>
              </h2>
            )}
            {shop.items.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
                <p>
                  Showing{" "}
                  <span className="font-medium text-foreground tabular">
                    {first}–{last}
                  </span>{" "}
                  of <span className="font-medium text-foreground tabular">{shop.total}</span>
                  {f.q && (
                    <>
                      {" "}
                      for “<span className="text-foreground">{f.q}</span>”
                    </>
                  )}
                </p>
                {filtered && (
                  <Link href="/shop" className="flex items-center gap-1 font-medium text-foreground underline-offset-4 hover:underline">
                    <X className="size-3.5" /> Clear filters
                  </Link>
                )}
              </div>
            )}

            {shop.items.length ? (
              <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 2xl:grid-cols-4">
                {shop.items.map((item, i) => (
                  <ShopCard key={item.slug} item={item} currency={shop.currency} index={i} />
                ))}
              </div>
            ) : (
              <div className="grid place-items-center gap-3 rounded-[2rem] border border-dashed py-24 text-center">
                <Shirt className="size-8 text-muted-foreground" />
                <p className="font-medium">{filtered ? "Nothing matches these filters" : "New arrivals are coming soon"}</p>
                {filtered && (
                  <Button asChild variant="outline" size="sm">
                    <Link href="/shop">Show all products</Link>
                  </Button>
                )}
              </div>
            )}

            {shop.pages > 1 && (
              <nav className="flex items-center justify-center gap-3 pt-6" aria-label="Pages">
                <Button asChild variant="outline" className={cn("rounded-full", f.page <= 1 && "pointer-events-none opacity-50")}>
                  <Link href={shopHref(f, { page: f.page - 1 })} aria-disabled={f.page <= 1}>
                    <ChevronLeft /> Previous
                  </Link>
                </Button>
                <span className="text-sm text-muted-foreground tabular">
                  Page {page} of {shop.pages}
                </span>
                <Button asChild variant="outline" className={cn("rounded-full", f.page >= shop.pages && "pointer-events-none opacity-50")}>
                  <Link href={shopHref(f, { page: f.page + 1 })} aria-disabled={f.page >= shop.pages}>
                    Next <ChevronRight />
                  </Link>
                </Button>
              </nav>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

/** Opening: headline and buttons on the left, three in-stock pieces in tilted frames on the right. */
function Hero({ brand, total, featured, currency }: { brand: string; total: number; featured: ShopItem[]; currency: string }) {
  const [left, middle, right] = featured.length >= 3 ? featured : [undefined, featured[0], featured[1]];
  return (
    <section className="grid items-center gap-10 py-6 sm:py-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-16 lg:py-16">
      <div className="space-y-7 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4 motion-safe:duration-700">
        <p className="text-[11px] font-semibold tracking-[0.3em] text-brand uppercase">{brand} · The collection</p>
        <h1 className="font-display text-6xl leading-[0.92] font-light tracking-tight sm:text-7xl xl:text-8xl">
          Wear the <em className="font-medium text-brand">quiet</em> confidence.
        </h1>
        <p className="max-w-md text-base leading-relaxed text-muted-foreground sm:text-lg">
          {total} pieces picked one by one. Order in a minute and pay in cash when it reaches you.
        </p>
        <div className="flex flex-wrap gap-3">
          <a
            href="#collection"
            className="inline-flex h-13 items-center gap-2 rounded-full bg-brand px-7 font-semibold text-brand-foreground shadow-[0_18px_40px_-12px_color-mix(in_oklch,var(--brand)_70%,transparent)] transition hover:-translate-y-0.5 hover:brightness-110"
          >
            Shop the collection <ArrowDown className="size-4" />
          </a>
          <span className="inline-flex h-13 items-center gap-2 rounded-full border px-6 font-medium">
            <Banknote className="size-4 text-brand" /> Cash on delivery
          </span>
        </div>
      </div>

      <div className="relative mx-auto aspect-[10/7] w-full max-w-[44rem]">
        {left && <Frame item={left} className="top-[8%] left-0 w-[36%] -rotate-6" />}
        {middle && <Frame item={middle} className="top-0 left-[31%] z-10 w-[40%]" priority />}
        {right && <Frame item={right} className="top-[12%] right-0 w-[34%] rotate-6" />}
        {middle && (
          <Link
            href={`/p/${middle.slug}`}
            className="absolute bottom-[2%] left-[33%] z-20 rounded-2xl border bg-background/80 px-4 py-3 shadow-2xl backdrop-blur-md transition hover:border-brand/60 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:delay-500 motion-safe:fill-mode-both motion-safe:duration-700"
          >
            <p className="max-w-48 truncate text-xs text-muted-foreground">{middle.name}</p>
            <p className="text-lg font-semibold tabular">{formatMoney(middle.price, currency)}</p>
          </Link>
        )}
      </div>
    </section>
  );
}

function Frame({ item, className, priority }: { item: ShopItem; className: string; priority?: boolean }) {
  return (
    <Link
      href={`/p/${item.slug}`}
      aria-label={item.name}
      className={cn(
        "group absolute aspect-[4/5] overflow-hidden rounded-[1.75rem] border bg-white shadow-[0_40px_80px_-24px_rgb(0_0_0/0.75)] transition duration-500 hover:z-30 hover:-translate-y-2 hover:rotate-0 motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-700",
        className,
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- CDN or local storage URL */}
      <img src={item.imageUrl!} alt="" loading={priority ? "eager" : "lazy"} className="size-full object-cover transition duration-700 group-hover:scale-105" />
    </Link>
  );
}

/** Slanted copper band with the buying promises, scrolling slowly. */
function Ribbon() {
  const line = ["Cash on delivery", "Nationwide delivery", "Confirmed on call", "Pay when it arrives"];
  const run = (
    <span className="flex shrink-0 items-center">
      {[...line, ...line].map((t, i) => (
        <span key={i} className="flex items-center">
          <span className="px-6">{t}</span>
          <span aria-hidden>✦</span>
        </span>
      ))}
    </span>
  );
  return (
    <div className="relative z-10 -mx-4 -rotate-[1.2deg] overflow-hidden bg-brand py-3.5 text-xs font-bold tracking-[0.22em] text-brand-foreground uppercase shadow-[0_20px_50px_-20px_color-mix(in_oklch,var(--brand)_80%,transparent)] sm:text-sm">
      <div className="marquee flex w-max" aria-label="Cash on delivery, nationwide delivery, confirmed on call">
        {run}
        <span aria-hidden className="flex">
          {run}
        </span>
      </div>
    </div>
  );
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2.5">
      <p className="px-3 text-[11px] font-semibold tracking-[0.2em] text-muted-foreground uppercase">{title}</p>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function SideLink({ href, active, count, children }: { href: string; active: boolean; count?: number; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm transition",
        active ? "bg-foreground font-medium text-background" : "text-foreground/80 hover:bg-muted hover:text-foreground",
      )}
    >
      <span className="truncate">{children}</span>
      {count !== undefined && <span className={cn("text-xs tabular", active ? "text-background/70" : "text-muted-foreground")}>{count}</span>}
    </Link>
  );
}
