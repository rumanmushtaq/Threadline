import { Banknote, ChevronLeft, ChevronRight, PhoneCall, Search, Shirt, Truck, X } from "lucide-react";
import { ShopCard } from "@/components/shop/shop-card";
import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AUDIENCE_LABEL, AUDIENCES } from "@/lib/sizes";
import { cn } from "@/lib/utils";
import { db } from "@/server/db";
import { getCurrentCustomer } from "@/server/customer-session";
import { getSettings } from "@/server/settings";
import { listShop, SHOP_PAGE_SIZE, shopFiltersSchema, type ShopFilters } from "@/server/public-products";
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
    <>
      <PublicHeader brand={shop.brand} tagline={shop.tagline} customer={customer} wide />
      <main className="mx-auto max-w-[1600px] space-y-8 px-4 py-6 sm:px-6 lg:space-y-10 lg:px-10 lg:py-10">
        {/* Header band: brand promise on the left, how buying works on the right. */}
        <section className="relative overflow-hidden rounded-[2rem] border bg-card px-5 py-6 sm:px-10 sm:py-12">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_90%_0%,color-mix(in_oklch,var(--brand)_26%,transparent),transparent_55%),radial-gradient(ellipse_at_0%_100%,color-mix(in_oklch,var(--brand)_12%,transparent),transparent_50%)]"
          />
          <div className="relative grid gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <div className="space-y-3">
              <p className="text-[11px] font-semibold tracking-[0.24em] text-brand uppercase">{shop.brand} · The collection</p>
              <h1 className="font-display text-4xl leading-[0.95] tracking-tight sm:text-6xl lg:text-7xl">
                {categoryName ?? "Shop"}
                {f.audience && <span className="text-muted-foreground"> · {AUDIENCE_LABEL[f.audience]}</span>}
              </h1>
              <p className="max-w-xl text-sm text-muted-foreground sm:text-base">
                {shop.tagline ? `${shop.tagline} · ` : ""}
                {shop.total} {shop.total === 1 ? "piece" : "pieces"}
                {filtered ? " found" : " to choose from"}
              </p>
            </div>
            {/* Phone: one line of small pills; larger screens: three tiles. */}
            <ul className="flex flex-wrap gap-1.5 sm:hidden">
              {["Cash on delivery", "Nationwide delivery", "Confirmed by call"].map((t) => (
                <li key={t} className="rounded-full border bg-background/60 px-2.5 py-1 text-[11px] font-medium">
                  {t}
                </li>
              ))}
            </ul>
            <ul className="hidden grid-cols-3 gap-3 sm:grid">
              {[
                { icon: Banknote, title: "Cash on delivery", text: "Pay when it arrives" },
                { icon: Truck, title: "Nationwide", text: "Delivery across the country" },
                { icon: PhoneCall, title: "We confirm", text: "By call or WhatsApp" },
              ].map((t) => (
                <li key={t.title} className="min-w-40 rounded-2xl border bg-background/60 p-4 backdrop-blur">
                  <t.icon className="size-5 text-brand" strokeWidth={1.75} />
                  <p className="mt-2 text-sm font-semibold">{t.title}</p>
                  <p className="text-xs leading-snug text-muted-foreground">{t.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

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
    </>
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
