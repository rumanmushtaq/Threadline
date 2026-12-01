import type { Metadata } from "next";
import { db } from "@/server/db";
import { getCurrentCustomer } from "@/server/customer-session";
import { storeSections } from "@/server/store";
import { PublicHeader } from "../public-header";
import { StoreExperience } from "./store-experience";

export async function generateMetadata(): Promise<Metadata> {
  return { title: { absolute: "3D store · Threadline" }, description: "Walk into the store and pick your pieces off the rails." };
}

export default async function StorePage() {
  const [store, customer] = await Promise.all([storeSections(db), getCurrentCustomer()]);
  return (
    <div className="flex h-svh flex-col overflow-hidden">
      <PublicHeader brand={store.brand} customer={customer} wide />
      <main className="relative min-h-0 flex-1">
        <StoreExperience sections={store.sections} brand={store.brand} currency={store.currency} maxOrderQuantity={store.maxOrderQuantity} />
      </main>
    </div>
  );
}
