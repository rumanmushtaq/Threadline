"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Banknote, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Loader2, Minus, PhoneCall, Plus, Share2, ShoppingBag, Truck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/lib/format";
import { AUDIENCE_LABEL, SIZE_LABEL, type Size } from "@/lib/sizes";
import { cn } from "@/lib/utils";
import { orderInputSchema } from "@/lib/validation/order";
import type { PublicProduct, ShopItem } from "@/server/public-products";
import { PublicHeader } from "../../public-header";
import { placeOrderAction } from "./actions";
import { ShopCard } from "@/components/shop/shop-card";
import { addToBag, flyToBag } from "@/components/shop/bag";
import { toast } from "sonner";

export type SavedCustomer = { name: string; phone: string | null; whatsapp: string | null; address: string | null; city: string | null };

type Placed = { orderNumber: string; totalMinor: number; productName: string; size: string; quantity: number };

export function ProductView({ product, customer, related }: { product: PublicProduct; customer: SavedCustomer | null; related: ShopItem[] }) {
  const router = useRouter();
  const firstAvailable = product.sizes.find((s) => s.available > 0)?.size ?? null;
  const [size, setSize] = useState<Size | null>(firstAvailable);
  const [qty, setQty] = useState(1);
  const [open, setOpen] = useState(false);
  const [placed, setPlaced] = useState<Placed | null>(null);

  const selected = product.sizes.find((s) => s.size === size);
  const maxQty = Math.min(selected?.available ?? 0, product.maxOrderQuantity);
  const soldOut = !firstAvailable;
  const totalLeft = product.sizes.reduce((n, s) => n + s.available, 0);
  const total = formatMoney(product.price * qty, product.currency);
  // Visitors can browse freely; ordering needs a shopper account (sign in, then back here).
  const startOrder = () => (customer ? setOpen(true) : router.push(`/account/login?next=${encodeURIComponent(`/p/${product.slug}`)}&reason=order`));

  return (
    <div className="relative overflow-x-clip">
      {/* Warm copper glow behind the top of the page, as on the shop. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[50rem] bg-[radial-gradient(ellipse_60%_50%_at_90%_0%,color-mix(in_oklch,var(--brand)_24%,transparent),transparent_70%)]"
      />
      <PublicHeader brand={product.brand} tagline={product.tagline} customer={customer} />

      <main className="relative mx-auto max-w-6xl px-4 pt-4 pb-32 sm:px-6 md:pt-6 md:pb-20">
        <nav aria-label="Breadcrumb" className="mb-4 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground md:mb-6">
          <Link href="/shop" className="shrink-0 hover:text-foreground">
            Shop
          </Link>
          {product.category && (
            <>
              <ChevronRight className="size-3 shrink-0" />
              <span className="shrink-0">{product.category}</span>
            </>
          )}
          <ChevronRight className="size-3 shrink-0" />
          <span className="truncate text-foreground">{product.name}</span>
        </nav>

        <div className="grid gap-8 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] md:gap-12 lg:gap-16">
          <Gallery images={product.images} name={product.name} soldOut={soldOut} />

          <section className="space-y-7 md:sticky md:top-20 md:self-start">
            <div className="space-y-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500">
              <p className="text-[11px] font-semibold tracking-[0.22em] text-brand uppercase">
                {[product.category, AUDIENCE_LABEL[product.audience]].filter(Boolean).join(" · ")}
              </p>
              <h1 className="font-display text-4xl leading-[1.02] font-light tracking-tight text-balance sm:text-6xl">{product.name}</h1>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <p className="text-3xl font-semibold tracking-tight tabular">{formatMoney(product.price, product.currency)}</p>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-brand/40 bg-brand/10 px-3 py-1 text-xs font-medium text-brand">
                  <Banknote className="size-3.5" /> Cash on delivery
                </span>
              </div>
              <StockLine soldOut={soldOut} totalLeft={totalLeft} />
            </div>

            {product.description && <p className="leading-relaxed whitespace-pre-line text-muted-foreground">{product.description}</p>}

            <div className="space-y-3">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm font-medium">
                  Size{selected && <span className="text-muted-foreground"> · {SIZE_LABEL[selected.size]}</span>}
                </p>
                {selected && selected.available > 0 && selected.available <= 5 && (
                  <p className="text-xs font-medium text-warning-foreground dark:text-warning">Only {selected.available} left in this size</p>
                )}
              </div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-2" role="radiogroup" aria-label="Size">
                {product.sizes.map((s) => {
                  const out = s.available <= 0;
                  const on = size === s.size;
                  return (
                    <button
                      key={s.size}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={out}
                      title={out ? "Sold out" : SIZE_LABEL[s.size]}
                      onClick={() => {
                        setSize(s.size);
                        setQty(1);
                      }}
                      className={cn(
                        "flex h-16 flex-col items-center justify-center rounded-2xl border text-base font-semibold transition-all duration-200",
                        on ? "scale-[1.03] border-foreground bg-foreground text-background shadow-lg shadow-foreground/15" : "bg-card hover:-translate-y-0.5 hover:border-foreground/50",
                        out && "cursor-not-allowed bg-muted/50 text-muted-foreground/60 hover:translate-y-0 hover:border-border",
                      )}
                    >
                      <span className={cn(out && "line-through")}>{s.size}</span>
                      <span className={cn("text-[10px] font-medium", on ? "text-background/70" : "text-muted-foreground")}>
                        {out ? "Sold out" : s.available <= 5 ? `${s.available} left` : SIZE_LABEL[s.size]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {!soldOut && (
              <div className="flex gap-3">
                <div className="inline-flex h-13 shrink-0 items-center rounded-xl border bg-card">
                  <Button type="button" variant="ghost" size="icon" aria-label="Decrease quantity" disabled={qty <= 1} onClick={() => setQty((q) => q - 1)}>
                    <Minus />
                  </Button>
                  <span className="w-8 text-center font-medium tabular" aria-live="polite">
                    {qty}
                  </span>
                  <Button type="button" variant="ghost" size="icon" aria-label="Increase quantity" disabled={qty >= maxQty} onClick={() => setQty((q) => q + 1)}>
                    <Plus />
                  </Button>
                </div>
                <div className="hidden flex-1 md:block">
                  <OrderButton soldOut={soldOut} total={total} onClick={startOrder} />
                </div>
              </div>
            )}
            {!soldOut && (
              <div className="flex gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="h-12 flex-1 rounded-xl"
                  disabled={!selected || selected.available <= 0}
                  onClick={(e) => {
                    if (!size || !selected) return;
                    addToBag(
                      { slug: product.slug, name: product.name, size, price: product.price, currency: product.currency, imageUrl: product.images[0]?.url ?? null, max: maxQty },
                      qty,
                    );
                    flyToBag(e.currentTarget.closest("main")?.querySelector("img")?.getBoundingClientRect() ?? e.currentTarget.getBoundingClientRect(), product.images[0]?.url ?? null);
                    toast.success(`${product.name} (${size}) added to your bag`);
                  }}
                >
                  <ShoppingBag /> Add to bag
                </Button>
              </div>
            )}
            {soldOut && (
              <div className="hidden md:block">
                <OrderButton soldOut total={total} onClick={startOrder} />
              </div>
            )}

            <ShareButton name={product.name} />

            <ul className="grid grid-cols-3 gap-2">
              {[
                { icon: Truck, title: "Nationwide", text: "Delivery across the country" },
                { icon: Banknote, title: "Pay on delivery", text: "Pay when you receive" },
                { icon: PhoneCall, title: "We confirm", text: "Call or WhatsApp before dispatch" },
              ].map((t) => (
                <li key={t.title} className="space-y-1.5 rounded-2xl border bg-card p-3 text-center">
                  <t.icon className="mx-auto size-5 text-brand" strokeWidth={1.75} />
                  <p className="text-xs font-semibold">{t.title}</p>
                  <p className="text-[11px] leading-snug text-muted-foreground">{t.text}</p>
                </li>
              ))}
            </ul>

            <div className="divide-y border-y">
              <Fold title="Product details" open>
                <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
                  {product.category && <DetailRow k="Category" v={product.category} />}
                  <DetailRow k="For" v={AUDIENCE_LABEL[product.audience]} />
                  <DetailRow k="Sizes" v={product.sizes.map((s) => s.size).join(", ")} />
                  <DetailRow k="Product code" v={<span className="font-mono text-xs">{product.sku}</span>} />
                </dl>
              </Fold>
              <Fold title="Delivery & payment">
                <ul className="list-disc space-y-1.5 pl-4">
                  <li>Delivery across the country.</li>
                  <li>Pay in cash when the parcel reaches you.</li>
                  <li>We call or WhatsApp you to confirm your order and the delivery charge before dispatch.</li>
                </ul>
              </Fold>
            </div>
          </section>
        </div>

        {related.length > 0 && (
          <section className="mt-20 space-y-6 md:mt-28" aria-labelledby="related-title">
            <div className="flex items-end justify-between gap-4">
              <div className="space-y-1">
                <p className="text-[11px] font-semibold tracking-[0.22em] text-brand uppercase">Complete the look</p>
                <h2 id="related-title" className="font-display text-3xl tracking-tight sm:text-4xl">
                  You may also like
                </h2>
              </div>
              <Link href="/shop" className="group flex shrink-0 items-center gap-1 text-sm font-medium">
                View all <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-6 md:grid-cols-4">
              {related.map((item, i) => (
                <ShopCard key={item.slug} item={item} currency={product.currency} index={i} />
              ))}
            </div>
          </section>
        )}
      </main>

      {/* Phone: the order button stays in reach, with the piece and total beside it. */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden">
        <div className="flex items-center gap-3">
          {product.images[0] && (
            // eslint-disable-next-line @next/next/no-img-element -- CDN or local storage URL
            <img src={product.images[0].url} alt="" className="size-12 shrink-0 rounded-xl object-cover ring-1 ring-foreground/10" />
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs text-muted-foreground">
              {size ? `Size ${size}` : "Choose a size"} · {qty} {qty === 1 ? "piece" : "pieces"}
            </p>
            <p className="font-semibold tabular">{total}</p>
          </div>
          <Button size="lg" className="h-12 shrink-0 rounded-xl px-6 text-base" disabled={soldOut} onClick={startOrder}>
            {soldOut ? "Sold out" : "Order now"}
          </Button>
        </div>
      </div>

      <Sheet
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setPlaced(null);
        }}
      >
        {/* The sheet opens outside the page wrapper, so it takes the luxe colours itself. */}
        <SheetContent side="right" className="dark luxe gap-0 overflow-y-auto text-foreground data-[side=right]:w-full sm:data-[side=right]:max-w-lg">
          {placed ? (
            <Confirmation placed={placed} currency={product.currency} onClose={() => setOpen(false)} />
          ) : (
            <OrderForm
              customer={customer}
              product={product}
              imageUrl={product.images[0]?.url ?? null}
              size={size}
              quantity={qty}
              onPlaced={(p) => setPlaced(p)}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

/**
 * Photos. Phone: swipe between them, with dots. Laptop: thumbnails on the left and a
 * large photo that zooms in under the mouse.
 */
function Gallery({ images, name, soldOut }: { images: PublicProduct["images"]; name: string; soldOut: boolean }) {
  const [active, setActive] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const image = images[active];
  const go = (i: number) => setActive((i + images.length) % images.length);

  if (!images.length) {
    return <div className="grid aspect-[4/5] place-items-center rounded-3xl bg-gradient-to-br from-muted to-accent" />;
  }

  return (
    <section className="min-w-0 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-700" aria-label="Photos">
      {/* Phone */}
      <div className="relative -mx-4 md:hidden">
        <div
          ref={strip}
          className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          onScroll={(e) => {
            const el = e.currentTarget;
            setActive(Math.round(el.scrollLeft / el.clientWidth));
          }}
        >
          {images.map((img, i) => (
            // eslint-disable-next-line @next/next/no-img-element -- CDN or local storage URL
            <img
              key={img.url}
              src={img.url}
              alt={i === 0 ? name : ""}
              loading={i === 0 ? "eager" : "lazy"}
              className={cn("aspect-[4/5] w-full shrink-0 snap-center bg-white object-cover", soldOut && "grayscale")}
            />
          ))}
        </div>
        {images.length > 1 && (
          <div className="absolute inset-x-0 bottom-3 flex justify-center gap-1.5">
            {images.map((img, i) => (
              <button
                key={img.url}
                type="button"
                aria-label={`Show photo ${i + 1}`}
                onClick={() => strip.current?.scrollTo({ left: i * strip.current.clientWidth, behavior: "smooth" })}
                className={cn("h-1.5 rounded-full bg-white/90 shadow transition-all", i === active ? "w-6" : "w-1.5 opacity-60")}
              />
            ))}
          </div>
        )}
        {soldOut && <SoldOutTag />}
      </div>

      {/* Laptop */}
      <div className={cn("hidden gap-3 md:grid", images.length > 1 && "grid-cols-[4.5rem_minmax(0,1fr)]")}>
        {images.length > 1 && (
          <div className="flex max-h-[min(80vh,46rem)] flex-col gap-2 overflow-y-auto [scrollbar-width:none]">
            {images.map((img, i) => (
              <button
                key={img.url}
                type="button"
                onClick={() => setActive(i)}
                aria-label={`Show photo ${i + 1}`}
                className={cn(
                  "shrink-0 overflow-hidden rounded-xl ring-2 ring-offset-2 ring-offset-background transition",
                  i === active ? "ring-foreground" : "opacity-60 ring-transparent hover:opacity-100",
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- CDN or local storage URL */}
                <img src={img.url} alt="" className="aspect-[4/5] w-full object-cover" />
              </button>
            ))}
          </div>
        )}
        <div
          className="group relative cursor-zoom-in overflow-hidden rounded-[2rem] border bg-white shadow-[0_40px_80px_-30px_rgb(0_0_0/0.7)]"
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            e.currentTarget.style.setProperty("--zx", `${((e.clientX - r.left) / r.width) * 100}%`);
            e.currentTarget.style.setProperty("--zy", `${((e.clientY - r.top) / r.height) * 100}%`);
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- CDN or local storage URL */}
          <img
            key={image.url}
            src={image.url}
            alt={name}
            className={cn(
              "aspect-[4/5] w-full object-cover transition-transform duration-300 ease-out [transform-origin:var(--zx,50%)_var(--zy,50%)] group-hover:scale-[1.8] motion-safe:animate-in motion-safe:fade-in",
              soldOut && "grayscale",
            )}
          />
          {images.length > 1 && (
            <>
              <GalleryArrow side="left" onClick={() => go(active - 1)} />
              <GalleryArrow side="right" onClick={() => go(active + 1)} />
              <span className="absolute right-4 bottom-4 rounded-full bg-background/85 px-2.5 py-1 text-xs font-medium tabular backdrop-blur-md">
                {active + 1} / {images.length}
              </span>
            </>
          )}
          {soldOut && <SoldOutTag />}
        </div>
      </div>
    </section>
  );
}

function GalleryArrow({ side, onClick }: { side: "left" | "right"; onClick: () => void }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={side === "left" ? "Previous photo" : "Next photo"}
      className={cn(
        "absolute top-1/2 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-background/90 opacity-0 shadow-lg backdrop-blur-md transition group-hover:opacity-100 hover:scale-105 focus-visible:opacity-100",
        side === "left" ? "left-4" : "right-4",
      )}
    >
      <Icon className="size-5" />
    </button>
  );
}

function SoldOutTag() {
  return (
    <span className="absolute top-4 left-4 rounded-full bg-foreground/90 px-3.5 py-1.5 text-[11px] font-semibold tracking-[0.18em] text-background uppercase">
      Sold out
    </span>
  );
}

function StockLine({ soldOut, totalLeft }: { soldOut: boolean; totalLeft: number }) {
  if (soldOut) return <p className="text-sm text-muted-foreground">Sold out for now. New stock may arrive soon.</p>;
  const few = totalLeft <= 5;
  return (
    <p className={cn("flex items-center gap-2 text-sm font-medium", few ? "text-warning-foreground dark:text-warning" : "text-success")}>
      <span className="relative flex size-2">
        <span className="absolute inline-flex size-full rounded-full bg-current opacity-50 motion-safe:animate-ping" />
        <span className="relative inline-flex size-2 rounded-full bg-current" />
      </span>
      {few ? `Selling fast: only ${totalLeft} left` : "In stock, ready to dispatch"}
    </p>
  );
}

/** Opens the phone's share sheet; on a laptop, opens WhatsApp with the link. */
function ShareButton({ name }: { name: string }) {
  return (
    <button
      type="button"
      onClick={async () => {
        const url = window.location.href;
        if (navigator.share) {
          await navigator.share({ title: name, url }).catch(() => {});
          return;
        }
        window.open(`https://wa.me/?text=${encodeURIComponent(`${name} ${url}`)}`, "_blank", "noopener");
      }}
      className="flex w-full items-center justify-center gap-2 text-sm font-medium text-muted-foreground transition hover:text-foreground"
    >
      <Share2 className="size-4" /> Share with a friend
    </button>
  );
}

function Fold({ title, open, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="group/fold py-4">
      <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-semibold [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-open/fold:rotate-180" />
      </summary>
      <div className="pt-3 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </details>
  );
}

function DetailRow({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="text-foreground">{v}</dd>
    </>
  );
}

function OrderButton({ soldOut, total, onClick }: { soldOut: boolean; total: string; onClick: () => void }) {
  return (
    <Button
      size="lg"
      className="group h-13 w-full gap-2 rounded-xl text-base shadow-lg shadow-foreground/15 transition-all hover:-translate-y-0.5 hover:shadow-xl"
      disabled={soldOut}
      onClick={onClick}
    >
      {soldOut ? (
        "Sold out"
      ) : (
        <>
          Order now · {total}
          <ArrowRight className="transition-transform group-hover:translate-x-0.5" />
        </>
      )}
    </Button>
  );
}

const formSchema = orderInputSchema.pick({ customerName: true, phone: true, whatsapp: true, address: true, city: true, notes: true, website: true });
type FormValues = z.input<typeof formSchema>;

function OrderForm({
  customer,
  product,
  imageUrl,
  size,
  quantity,
  onPlaced,
}: {
  customer: SavedCustomer | null;
  product: PublicProduct;
  imageUrl: string | null;
  size: Size | null;
  quantity: number;
  onPlaced: (p: Placed) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm<FormValues, unknown, z.output<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    // Filled in from the shopper's account; whatever they send is saved for next time.
    defaultValues: {
      customerName: customer?.name ?? "",
      phone: customer?.phone ?? "",
      whatsapp: customer?.whatsapp ?? "",
      address: customer?.address ?? "",
      city: customer?.city ?? "",
      notes: "",
      website: "",
    },
  });
  const { errors, isSubmitting } = form.formState;
  const notes = useWatch({ control: form.control, name: "notes" }) ?? "";

  const submit = form.handleSubmit(async () => {
    setError(null);
    // Send the raw inputs: the server parses them with the same schema.
    const values = form.getValues();
    const res = await placeOrderAction({ ...values, slug: product.slug, size, quantity });
    if (!res.ok) {
      for (const [k, v] of Object.entries(res.fieldErrors ?? {})) {
        if (v?.[0] && k in values) form.setError(k as keyof FormValues, { message: v[0] });
      }
      setError(res.fieldErrors?.quantity?.[0] ?? res.fieldErrors?.size?.[0] ?? res.error);
      return;
    }
    onPlaced(res.data);
  });

  const field = (name: keyof FormValues, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`o-${name}`}>{label}</Label>
      <Input id={`o-${name}`} aria-invalid={!!errors[name]} {...props} {...form.register(name)} />
      {errors[name] && <p className="text-xs text-destructive">{errors[name]?.message}</p>}
    </div>
  );

  return (
    <form onSubmit={submit} noValidate className="flex h-full flex-col">
      <SheetHeader className="border-b pb-4">
        <SheetTitle className="font-display text-2xl">Your order</SheetTitle>
        <SheetDescription>Check the piece, add where to deliver, and place your order.</SheetDescription>
      </SheetHeader>
      {/* What is being ordered */}
      <div className="flex gap-4 border-b p-4">
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- CDN or local storage URL
          <img src={imageUrl} alt="" className="h-24 w-20 shrink-0 rounded-xl object-cover ring-1 ring-black/5" />
        ) : (
          <div className="h-24 w-20 shrink-0 rounded-xl bg-muted" />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-medium leading-snug">{product.name}</p>
          <p className="text-xs text-muted-foreground">
            Size {size ? `${SIZE_LABEL[size]} (${size})` : "not chosen"} · {quantity} {quantity === 1 ? "piece" : "pieces"}
          </p>
          <p className="text-xs text-muted-foreground">{formatMoney(product.price, product.currency)} each</p>
          <p className="pt-1 font-semibold tabular">{formatMoney(product.price * quantity, product.currency)}</p>
        </div>
      </div>
      <p className="px-4 pt-4 text-xs font-medium tracking-[0.2em] text-muted-foreground uppercase">Delivery details</p>
      <div className="flex-1 space-y-4 px-4 pt-3 pb-4">
        {field("customerName", "Full name", { autoComplete: "name" })}
        <div className="grid gap-4 sm:grid-cols-2">
          {field("phone", "Phone number", { type: "tel", inputMode: "tel", autoComplete: "tel", placeholder: "03001234567" })}
          {field("whatsapp", "WhatsApp (optional)", { type: "tel", inputMode: "tel", placeholder: "If different" })}
        </div>
        {field("address", "Delivery address", { autoComplete: "street-address", placeholder: "House, street, area" })}
        {field("city", "City", { autoComplete: "address-level2" })}
        <div className="space-y-1.5">
          <div className="flex justify-between">
            <Label htmlFor="o-notes">Notes (optional)</Label>
            <span className="text-xs text-muted-foreground tabular">{notes.length}/500</span>
          </div>
          <Textarea id="o-notes" rows={3} placeholder="Delivery time, landmark…" {...form.register("notes")} />
          {errors.notes && <p className="text-xs text-destructive">{errors.notes.message}</p>}
        </div>
        {/* Honeypot for bots — hidden from people and screen readers. */}
        <input type="text" tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px] h-0 w-0 opacity-0" {...form.register("website")} />
        {error && <p className="rounded-lg bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}
      </div>
      <div className="sticky bottom-0 space-y-3 border-t bg-popover p-4">
        <div className="space-y-1.5 text-sm">
          <div className="flex justify-between text-muted-foreground">
            <span>Subtotal</span>
            <span className="tabular">{formatMoney(product.price * quantity, product.currency)}</span>
          </div>
          <div className="flex justify-between text-muted-foreground">
            <span>Delivery</span>
            <span>Confirmed on call</span>
          </div>
          <div className="flex justify-between text-base font-semibold">
            <span>Total</span>
            <span className="tabular">{formatMoney(product.price * quantity, product.currency)}</span>
          </div>
        </div>
        <Button type="submit" size="lg" className="h-12 w-full rounded-xl text-base" disabled={isSubmitting || !size}>
          {isSubmitting && <Loader2 className="animate-spin" />} Place order
        </Button>
        <p className="mt-2 text-center text-xs text-muted-foreground">We will call or WhatsApp you to confirm before dispatch.</p>
      </div>
    </form>
  );
}

function Confirmation({ placed, currency, onClose }: { placed: Placed; currency: string; onClose: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 p-6 text-center">
      <div className="grid size-16 place-items-center rounded-full bg-success/15 text-success">
        <CheckCircle2 className="size-8" />
      </div>
      <div className="space-y-2">
        <SheetTitle className="font-display text-3xl">Order placed</SheetTitle>
        <SheetDescription>Thank you! Keep your order number. We will contact you shortly to confirm delivery.</SheetDescription>
      </div>
      <div className="w-full space-y-2 rounded-xl border p-4 text-left text-sm">
        <Row k="Order number" v={<span className="font-mono font-semibold">{placed.orderNumber}</span>} />
        <Row k="Item" v={`${placed.productName} · ${placed.size}`} />
        <Row k="Quantity" v={placed.quantity} />
        <Row k="Total" v={<span className="font-semibold">{formatMoney(placed.totalMinor, currency)}</span>} />
      </div>
      <div className="flex gap-2">
        <Button asChild className="rounded-xl">
          <a href="/account">Track in my orders</a>
        </Button>
        <Button variant="outline" onClick={onClose} className="rounded-xl">
          <Check /> Done
        </Button>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{k}</span>
      <span>{v}</span>
    </div>
  );
}
