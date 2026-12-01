import type { Metadata } from "next";
import { db } from "@/server/db";
import { getCurrentCustomer } from "@/server/customer-session";
import { cutoutsOnly, storeSections } from "@/server/store";
import { PublicHeader } from "../public-header";
import { StoreExperience } from "./store-experience";

export async function generateMetadata(): Promise<Metadata> {
  return { title: { absolute: "The Atelier · Threadline" }, description: "Wander through a quiet room of clothes, each piece resting in its own arch." };
}

export default async function StorePage() {
  const [store, customer] = await Promise.all([storeSections(db), getCurrentCustomer()]);
  return (
    // The store is light and calm, unlike the rest of the customer pages.
    <div className="atelier flex h-svh flex-col overflow-hidden bg-background text-foreground">
      <PublicHeader brand={store.brand} customer={customer} wide />
      <main className="relative min-h-0 flex-1">
        <StoreExperience sections={cutoutsOnly(store.sections)} brand={store.brand} currency={store.currency} maxOrderQuantity={store.maxOrderQuantity} />
      </main>
    </div>
  );
}
