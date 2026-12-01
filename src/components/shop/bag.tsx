"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Loader2, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { placeBagOrderAction } from "@/app/(public)/bag/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/lib/format";
import { SIZE_LABEL, type Size } from "@/lib/sizes";
import { cn } from "@/lib/utils";
import { bagOrderSchema } from "@/lib/validation/order";

/** One piece in the bag. Price and stock are what the customer saw; the server checks both again. */
export type BagItem = { slug: string; name: string; size: Size; price: number; currency: string; imageUrl: string | null; max: number; quantity: number };
export type BagCustomer = { name: string; phone: string | null; whatsapp: string | null; address: string | null; city: string | null };

// The bag lives in this browser (localStorage), shared by every tab, and is sent only when ordering.
const KEY = "threadline-bag";
const EVENT = "threadline-bag";
const EMPTY: BagItem[] = [];
let cache: { raw: string | null; items: BagItem[] } = { raw: null, items: EMPTY };

function read(): BagItem[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return EMPTY;
  }
  if (raw === cache.raw) return cache.items;
  let items = EMPTY;
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) items = parsed;
  } catch {
    // A damaged bag starts empty.
  }
  cache = { raw, items };
  return items;
}

function write(items: BagItem[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // Private mode or full storage: the bag simply does not persist.
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useBag() {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export function addToBag(item: Omit<BagItem, "quantity">, quantity = 1) {
  const items = read();
  const i = items.findIndex((x) => x.slug === item.slug && x.size === item.size);
  const next = [...items];
  if (i >= 0) next[i] = { ...next[i], ...item, quantity: Math.min(item.max, next[i].quantity + quantity) };
  else next.push({ ...item, quantity: Math.min(item.max, quantity) });
  write(next);
}

function setQuantity(slug: string, size: Size, quantity: number) {
  write(read().flatMap((x) => (x.slug === slug && x.size === size ? (quantity > 0 ? [{ ...x, quantity: Math.min(x.max, quantity) }] : []) : [x])));
}

export const BAG_TARGET_ID = "bag-target";

/**
 * The "into the bag" moment: a copy of the product photo flies from where it was clicked
 * to the bag button, shrinking and fading, then the bag gives a little bounce.
 */
export function flyToBag(from: DOMRect, imageUrl: string | null) {
  const target = document.getElementById(BAG_TARGET_ID);
  if (!target || !imageUrl || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const to = target.getBoundingClientRect();
  const img = document.createElement("img");
  img.src = imageUrl;
  img.alt = "";
  Object.assign(img.style, {
    position: "fixed",
    left: `${from.left}px`,
    top: `${from.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
    objectFit: "contain",
    borderRadius: "18px",
    zIndex: "100",
    pointerEvents: "none",
    filter: "drop-shadow(0 20px 30px rgb(0 0 0 / 0.45))",
  });
  document.body.appendChild(img);
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const scale = Math.max(0.06, Math.min(to.width / from.width, to.height / from.height) * 0.8);
  const fly = img.animate(
    [
      { transform: "translate(0, 0) scale(1) rotate(0deg)", opacity: 1 },
      { transform: `translate(${dx * 0.35}px, ${dy * 0.35 - 120}px) scale(0.55) rotate(-8deg)`, opacity: 1, offset: 0.45 },
      { transform: `translate(${dx}px, ${dy}px) scale(${scale}) rotate(10deg)`, opacity: 0.2 },
    ],
    { duration: 850, easing: "cubic-bezier(.5,0,.3,1)" },
  );
  fly.onfinish = () => {
    img.remove();
    target.animate([{ transform: "scale(1)" }, { transform: "scale(1.28)" }, { transform: "scale(0.94)" }, { transform: "scale(1)" }], { duration: 450, easing: "ease-out" });
  };
}

/** Bag icon with the piece count; opens the bag. */
export function BagButton({ customer }: { customer: BagCustomer | null }) {
  const items = useBag();
  const [open, setOpen] = useState(false);
  const count = items.reduce((n, i) => n + i.quantity, 0);
  return (
    <>
      <button
        id={BAG_TARGET_ID}
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Shopping bag, ${count} ${count === 1 ? "piece" : "pieces"}`}
        className="relative grid size-9 place-items-center rounded-full border transition hover:border-brand/60 hover:text-brand"
      >
        <ShoppingBag className="size-4" />
        {count > 0 && (
          <span className="absolute -top-1.5 -right-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-brand px-1 text-[10px] font-bold text-brand-foreground tabular">
            {count}
          </span>
        )}
      </button>
      <BagSheet open={open} onOpenChange={setOpen} customer={customer} />
    </>
  );
}

type Placed = { orderNumber: string; totalMinor: number };

function BagSheet({ open, onOpenChange, customer }: { open: boolean; onOpenChange: (o: boolean) => void; customer: BagCustomer | null }) {
  const items = useBag();
  const pathname = usePathname();
  const [step, setStep] = useState<"bag" | "details">("bag");
  const [placed, setPlaced] = useState<Placed | null>(null);
  const currency = items[0]?.currency ?? "Rs.";
  const total = items.reduce((n, i) => n + i.price * i.quantity, 0);
  const count = items.reduce((n, i) => n + i.quantity, 0);

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) {
          setStep("bag");
          setPlaced(null);
        }
      }}
    >
      {/* The sheet opens outside the page wrapper, so it takes the luxe colours itself. */}
      <SheetContent side="right" className="dark luxe gap-0 overflow-y-auto text-foreground data-[side=right]:w-full sm:data-[side=right]:max-w-md">
        {placed ? (
          <div className="flex h-full flex-col items-center justify-center gap-5 p-6 text-center">
            <div className="grid size-16 place-items-center rounded-full bg-brand/15 text-brand">
              <CheckCircle2 className="size-8" />
            </div>
            <div className="space-y-2">
              <SheetTitle className="font-display text-3xl">Order placed</SheetTitle>
              <SheetDescription>
                Order <span className="font-mono font-semibold text-foreground">{placed.orderNumber}</span> · {formatMoney(placed.totalMinor, currency)}. We will call
                or WhatsApp you to confirm before dispatch.
              </SheetDescription>
            </div>
            <div className="flex gap-2">
              <Button asChild className="rounded-xl">
                <a href="/account">Track in my orders</a>
              </Button>
              <Button variant="outline" className="rounded-xl" onClick={() => onOpenChange(false)}>
                Keep shopping
              </Button>
            </div>
          </div>
        ) : (
          <>
            <SheetHeader className="border-b pb-4">
              <SheetTitle className="font-display text-2xl">{step === "bag" ? "Your bag" : "Delivery details"}</SheetTitle>
              <SheetDescription>
                {items.length === 0
                  ? "Your bag is empty."
                  : `${count} ${count === 1 ? "piece" : "pieces"} · pay in cash when ${count === 1 ? "it arrives" : "they arrive"}.`}
              </SheetDescription>
            </SheetHeader>

            {step === "bag" ? (
              <>
                <ul className="flex-1 divide-y">
                  {items.map((i) => (
                    <li key={`${i.slug}-${i.size}`} className="flex gap-3 p-4">
                      {i.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- CDN or local storage URL
                        <img src={i.imageUrl} alt="" className="h-20 w-16 shrink-0 rounded-xl bg-white object-cover" />
                      ) : (
                        <div className="h-20 w-16 shrink-0 rounded-xl bg-muted" />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <Link href={`/p/${i.slug}`} className="line-clamp-2 font-medium leading-snug hover:text-brand" onClick={() => onOpenChange(false)}>
                          {i.name}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          Size {SIZE_LABEL[i.size]} ({i.size}) · {formatMoney(i.price, i.currency)} each
                        </p>
                        <div className="flex items-center justify-between pt-1">
                          <div className="inline-flex items-center rounded-lg border">
                            <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="One less" onClick={() => setQuantity(i.slug, i.size, i.quantity - 1)}>
                              <Minus />
                            </Button>
                            <span className="w-7 text-center text-sm tabular">{i.quantity}</span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-8"
                              aria-label="One more"
                              disabled={i.quantity >= i.max}
                              onClick={() => setQuantity(i.slug, i.size, i.quantity + 1)}
                            >
                              <Plus />
                            </Button>
                          </div>
                          <button
                            type="button"
                            onClick={() => setQuantity(i.slug, i.size, 0)}
                            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="size-3.5" /> Remove
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="sticky bottom-0 space-y-3 border-t bg-popover p-4">
                  <div className="flex justify-between text-base font-semibold">
                    <span>Total</span>
                    <span className="tabular">{formatMoney(total, currency)}</span>
                  </div>
                  {customer ? (
                    <Button size="lg" className="h-12 w-full rounded-xl text-base" disabled={!items.length} onClick={() => setStep("details")}>
                      Checkout
                    </Button>
                  ) : (
                    <Button asChild size="lg" className={cn("h-12 w-full rounded-xl text-base", !items.length && "pointer-events-none opacity-50")}>
                      <Link href={`/account/login?next=${encodeURIComponent(pathname)}&reason=order`}>Sign in to checkout</Link>
                    </Button>
                  )}
                  <p className="text-center text-xs text-muted-foreground">Delivery charge is confirmed on the call.</p>
                </div>
              </>
            ) : (
              <CheckoutForm customer={customer!} items={items} total={total} currency={currency} onBack={() => setStep("bag")} onPlaced={setPlaced} />
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

const detailsSchema = bagOrderSchema.omit({ items: true });
type Details = z.input<typeof detailsSchema>;

function CheckoutForm(props: { customer: BagCustomer; items: BagItem[]; total: number; currency: string; onBack: () => void; onPlaced: (p: Placed) => void }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Details, unknown, z.output<typeof detailsSchema>>({
    resolver: zodResolver(detailsSchema),
    defaultValues: {
      customerName: props.customer.name,
      phone: props.customer.phone ?? "",
      whatsapp: props.customer.whatsapp ?? "",
      address: props.customer.address ?? "",
      city: props.customer.city ?? "",
      notes: "",
      website: "",
    },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async () => {
    setError(null);
    const res = await placeBagOrderAction({
      ...form.getValues(),
      items: props.items.map((i) => ({ slug: i.slug, size: i.size, quantity: i.quantity })),
    });
    if (!res.ok) {
      for (const [k, v] of Object.entries(res.fieldErrors ?? {})) {
        if (v?.[0] && k in form.getValues()) form.setError(k as keyof Details, { message: v[0] });
      }
      setError(res.error);
      return;
    }
    write([]);
    props.onPlaced({ orderNumber: res.data.orderNumber, totalMinor: res.data.totalMinor });
    router.refresh();
  });

  const field = (name: keyof Details, label: string, extra: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`bag-${name}`}>{label}</Label>
      <Input id={`bag-${name}`} aria-invalid={!!errors[name]} {...extra} {...form.register(name)} />
      {errors[name] && <p className="text-xs text-destructive">{errors[name]?.message}</p>}
    </div>
  );

  return (
    <form onSubmit={submit} noValidate className="flex flex-1 flex-col">
      <div className="flex-1 space-y-4 p-4">
        {field("customerName", "Full name", { autoComplete: "name" })}
        <div className="grid gap-4 sm:grid-cols-2">
          {field("phone", "Phone number", { type: "tel", inputMode: "tel", autoComplete: "tel", placeholder: "03001234567" })}
          {field("whatsapp", "WhatsApp (optional)", { type: "tel", inputMode: "tel", placeholder: "If different" })}
        </div>
        {field("address", "Delivery address", { autoComplete: "street-address", placeholder: "House, street, area" })}
        {field("city", "City", { autoComplete: "address-level2" })}
        <div className="space-y-1.5">
          <Label htmlFor="bag-notes">Notes (optional)</Label>
          <Textarea id="bag-notes" rows={2} placeholder="Delivery time, landmark…" {...form.register("notes")} />
        </div>
        {/* Honeypot for bots — hidden from people and screen readers. */}
        <input type="text" tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px] h-0 w-0 opacity-0" {...form.register("website")} />
        {error && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
      </div>
      <div className="sticky bottom-0 space-y-3 border-t bg-popover p-4">
        <div className="flex justify-between text-base font-semibold">
          <span>Total</span>
          <span className="tabular">{formatMoney(props.total, props.currency)}</span>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" className="h-12 rounded-xl" onClick={props.onBack}>
            Back
          </Button>
          <Button type="submit" size="lg" className="h-12 flex-1 rounded-xl text-base" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" />} Place order
          </Button>
        </div>
      </div>
    </form>
  );
}
