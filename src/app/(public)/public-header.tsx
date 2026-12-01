import { Store, UserRound } from "lucide-react";
import Link from "next/link";
import { LogoMark } from "@/components/brand/logo-mark";
import { BagButton } from "@/components/shop/bag";
import { cn } from "@/lib/utils";

/** Header for customer pages: the brand leads back to the product list; sign in or your account on the right. */
export function PublicHeader({
  brand,
  tagline,
  customer,
  wide,
}: {
  brand: string;
  tagline?: string | null;
  customer?: { name: string; phone?: string | null; whatsapp?: string | null; address?: string | null; city?: string | null } | null;
  /** Match the full-width shop layout instead of the narrower product pages. */
  wide?: boolean;
}) {
  return (
    <header className="sticky top-0 z-20 border-b bg-background/90 backdrop-blur">
      <div className={cn("mx-auto flex h-14 items-center justify-between gap-4 px-4 sm:px-6", wide ? "max-w-[1600px] lg:px-10" : "max-w-6xl")}>
        <Link href="/shop" className="flex items-center gap-2.5 font-display text-xl tracking-tight">
          <LogoMark size={30} />
          <span className="hidden min-[420px]:inline">{brand}</span>
        </Link>
        <nav className="flex items-center gap-3 text-sm sm:gap-5">
          {tagline && <span className="hidden text-xs text-muted-foreground lg:block">{tagline}</span>}
          <Link href="/store" className="flex items-center gap-1.5 font-medium whitespace-nowrap text-brand underline-offset-4 hover:underline">
            <Store className="size-4" />
            <span className="hidden sm:inline">Threadline Street</span>
            <span className="sm:hidden">Street</span>
          </Link>
          <Link href="/shop" className="hidden font-medium underline-offset-4 hover:underline sm:inline">
            All products
          </Link>
          {customer ? (
            <Link href="/account" className="flex items-center gap-1.5 font-medium underline-offset-4 hover:underline">
              <UserRound className="size-4" />
              <span className="max-w-28 truncate">{customer.name.split(" ")[0]}</span>
            </Link>
          ) : (
            <Link href="/account/login" className="rounded-full border px-3 py-1.5 font-medium whitespace-nowrap transition hover:border-foreground/50 sm:px-3.5">
              Sign in
            </Link>
          )}
          {/* Only the fields the checkout form fills in go to the browser. */}
          <BagButton
            customer={
              customer
                ? { name: customer.name, phone: customer.phone ?? null, whatsapp: customer.whatsapp ?? null, address: customer.address ?? null, city: customer.city ?? null }
                : null
            }
          />
        </nav>
      </div>
    </header>
  );
}
