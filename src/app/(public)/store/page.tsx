import type { Metadata } from "next";
import { db } from "@/server/db";
import { getCurrentCustomer } from "@/server/customer-session";
import { cutoutsOnly, storeSections } from "@/server/store";
import { PublicHeader } from "../public-header";
import { StoreExperience } from "./store-experience";

// Stock and the shopper change per request; never prerender at build time.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: { absolute: "Threadline Street" }, description: "Walk down Threadline Street and pick your pieces from the shop windows." };
}

export default async function StorePage() {
  const [store, customer] = await Promise.all([storeSections(db), getCurrentCustomer()]);
  return (
    // The street is bright daytime, unlike the rest of the customer pages.
    <div className="store-light flex h-svh flex-col overflow-hidden bg-background text-foreground">
      <PublicHeader brand={store.brand} customer={customer} wide />
      <main className="relative min-h-0 flex-1">
        <StoreExperience sections={cutoutsOnly(store.sections)} brand={store.brand} currency={store.currency} maxOrderQuantity={store.maxOrderQuantity} />
      </main>
    </div>
  );
}
