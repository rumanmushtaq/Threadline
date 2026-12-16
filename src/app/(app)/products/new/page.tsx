import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { aiConfigured } from "@/server/ai/provider";
import { requirePageUser } from "@/server/auth/current";
import { db } from "@/server/db";
import { listCategories } from "@/server/products";
import { getSettings } from "@/server/settings";
import { getSizeCatalog } from "@/server/sizes";
import { ProductWizard } from "./product-wizard";

export const metadata: Metadata = { title: "Create product" };

export default async function NewProductPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePageUser("product.create");
  const params = await searchParams;
  const initialCategoryId = typeof params.categoryId === "string" && /^[0-9a-f-]{36}$/i.test(params.categoryId) ? params.categoryId : null;
  const [categories, settings, sizeCatalog] = await Promise.all([listCategories(db), getSettings(db), getSizeCatalog(db)]);
  const ai = aiConfigured();
  return (
    <>
      <PageHeader
        title="Create a product"
        description={`Six quick steps. The SKU${ai ? ", public link and AI photos are" : " and public link are"} created for you after saving.`}
      />
      <ProductWizard
        categories={categories}
        currency={settings.currencySymbol}
        aiEnabled={ai}
        sizesByAudience={sizeCatalog.byAudience}
        sizeLabels={sizeCatalog.labels}
        initialCategoryId={initialCategoryId}
      />
    </>
  );
}
