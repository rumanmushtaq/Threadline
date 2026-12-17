"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Boxes, CheckCircle2, Eye, EyeOff, FolderTree, Loader2, Pencil, Plus, Receipt, Search, Tags, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { Kpi } from "@/components/app/kpi";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { useCan } from "@/components/app/permissions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney, formatNumber } from "@/lib/format";
import { applyServerErrors } from "@/lib/form-errors";
import { categoryInputSchema, expenseCategoryManageSchema, type CategoryInput } from "@/lib/validation/category";
import type { CategoryDetail, ExpenseCategoryDetail } from "@/server/categories";
import type { z } from "zod";
import {
  createCategoryAction,
  deleteCategoryAction,
  deleteExpenseCategoryAction,
  saveExpenseCategoryAction,
  updateCategoryAction,
} from "./actions";

export function CategoriesBoard({
  categories,
  expenseCategories: expenseCategoriesProp,
  currency,
}: {
  categories: CategoryDetail[];
  /** null when the user may not see expenses: the expense section is left out. */
  expenseCategories: ExpenseCategoryDetail[] | null;
  currency: string;
}) {
  const showExpenses = expenseCategoriesProp !== null;
  const expenseCategories = useMemo(() => expenseCategoriesProp ?? [], [expenseCategoriesProp]);
  const can = useCan();
  const canManage = can("category.manage");
  const router = useRouter();
  const [tab, setTab] = useState<"product" | "expense">("product");
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "hidden">("all");
  const [editingProd, setEditingProd] = useState<CategoryDetail | "new" | null>(null);
  const [deletingProd, setDeletingProd] = useState<CategoryDetail | null>(null);
  const [editingExp, setEditingExp] = useState<ExpenseCategoryDetail | "new" | null>(null);
  const [deletingExp, setDeletingExp] = useState<ExpenseCategoryDetail | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const filteredProd = useMemo(() => {
    const term = q.trim().toLowerCase();
    return categories.filter((c) => {
      if (statusFilter === "active" && !c.isActive) return false;
      if (statusFilter === "hidden" && c.isActive) return false;
      if (term && !c.name.toLowerCase().includes(term) && !c.slug.toLowerCase().includes(term) && !(c.description ?? "").toLowerCase().includes(term)) {
        return false;
      }
      return true;
    });
  }, [categories, q, statusFilter]);

  const filteredExp = useMemo(() => {
    const term = q.trim().toLowerCase();
    return expenseCategories.filter((c) => {
      if (statusFilter === "active" && !c.isActive) return false;
      if (statusFilter === "hidden" && c.isActive) return false;
      if (term && !c.name.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [expenseCategories, q, statusFilter]);

  const activeCount = categories.filter((c) => c.isActive).length;
  const totalProducts = categories.reduce((s, c) => s + c.productCount, 0);
  const totalStockTarget = categories.reduce((s, c) => s + c.targetValueMinor, 0);
  const totalStockPieces = categories.reduce((s, c) => s + c.totalPieces, 0);

  const toggleProdActive = async (c: CategoryDetail) => {
    setBusyId(c.id);
    const res = await updateCategoryAction({
      id: c.id,
      name: c.name,
      slug: c.slug,
      description: c.description ?? "",
      sortOrder: c.sortOrder,
      isActive: !c.isActive,
    });
    setBusyId(null);
    if (!res.ok) return void toast.error(res.error);
    toast.success(c.isActive ? `Category "${c.name}" hidden` : `Category "${c.name}" activated`);
    router.refresh();
  };

  const confirmDeleteProd = async (unassign: boolean) => {
    if (!deletingProd) return;
    setBusyId(deletingProd.id);
    const res = await deleteCategoryAction({ id: deletingProd.id, unassign });
    setBusyId(null);
    if (!res.ok) return void toast.error(res.error);
    toast.success(`Category "${deletingProd.name}" deleted`);
    setDeletingProd(null);
    router.refresh();
  };

  const toggleExpActive = async (c: ExpenseCategoryDetail) => {
    setBusyId(c.id);
    const res = await saveExpenseCategoryAction({ id: c.id, name: c.name, isActive: !c.isActive });
    setBusyId(null);
    if (!res.ok) return void toast.error(res.error);
    toast.success(c.isActive ? `Expense category "${c.name}" hidden` : `Expense category "${c.name}" activated`);
    router.refresh();
  };

  const confirmDeleteExp = async () => {
    if (!deletingExp) return;
    setBusyId(deletingExp.id);
    const res = await deleteExpenseCategoryAction({ id: deletingExp.id });
    setBusyId(null);
    if (!res.ok) return void toast.error(res.error);
    toast.success(`Expense category "${deletingExp.name}" deleted`);
    setDeletingExp(null);
    router.refresh();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Categories"
        description="Create, edit, organize, or remove product and expense categories across your store."
        actions={
          canManage && (
            <Button onClick={() => (tab === "product" ? setEditingProd("new") : setEditingExp("new"))}>
              <Plus /> {tab === "product" ? "Add category" : "Add expense category"}
            </Button>
          )
        }
      />

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={Tags} label="Product categories" value={formatNumber(categories.length)} note={`${activeCount} active · ${categories.length - activeCount} hidden`} />
        {showExpenses && (
          <Kpi icon={CheckCircle2} label="Expense categories" value={formatNumber(expenseCategories.length)} note={`${expenseCategories.filter((e) => e.isActive).length} active`} />
        )}
        <Kpi icon={FolderTree} label="Categorized products" value={formatNumber(totalProducts)} note={`${formatNumber(totalStockPieces)} pcs on hand`} />
        <Kpi icon={Boxes} label="Category stock value" value={formatMoney(totalStockTarget, currency)} note="at target sale prices" />
      </section>

      <Tabs value={tab} onValueChange={(v) => setTab(v as "product" | "expense")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="product">
              <Tags className="size-3.5" /> Product categories ({categories.length})
            </TabsTrigger>
            {showExpenses && (
              <TabsTrigger value="expense">
                <Receipt className="size-3.5" /> Expense categories ({expenseCategories.length})
              </TabsTrigger>
            )}
          </TabsList>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-52 sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search categories" className="pl-9" aria-label="Search categories" />
            </div>
            <Tabs value={statusFilter} onValueChange={(v) => setStatusFilter(v as "all" | "active" | "hidden")}>
              <TabsList>
                <TabsTrigger value="all">All</TabsTrigger>
                <TabsTrigger value="active">Active</TabsTrigger>
                <TabsTrigger value="hidden">Hidden</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </div>

        <TabsContent value="product" className="mt-4">
          {filteredProd.length === 0 ? (
            <EmptyState
              icon={Tags}
              title="No product categories match"
              description="Add clothing categories like T-Shirts, Kurtas, or Winter Jackets."
              action={
                canManage && (
                  <Button onClick={() => setEditingProd("new")}>
                    <Plus /> Add category
                  </Button>
                )
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border bg-card">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-4">Category</TableHead>
                    <TableHead>Slug</TableHead>
                    <TableHead className="text-right">Products</TableHead>
                    <TableHead className="text-right">Stock left</TableHead>
                    <TableHead className="text-right">Purchase value</TableHead>
                    <TableHead className="text-right">Target value</TableHead>
                    <TableHead>Status</TableHead>
                    {canManage && <TableHead className="pr-4 text-right">Actions</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredProd.map((c) => (
                    <TableRow key={c.id} className={!c.isActive ? "opacity-65" : ""}>
                      <TableCell className="pl-4">
                        <Link href={`/stocks?category=${c.id}`} className="font-medium hover:underline">
                          {c.name}
                        </Link>
                        {c.description && <p className="max-w-xs truncate text-xs text-muted-foreground">{c.description}</p>}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">{c.slug}</TableCell>
                      <TableCell className="text-right tabular">
                        {formatNumber(c.activeProductCount)}
                        {c.productCount > c.activeProductCount && <span className="text-xs text-muted-foreground"> ({c.productCount} tot)</span>}
                      </TableCell>
                      <TableCell className="text-right tabular">{formatNumber(c.totalPieces)} pcs</TableCell>
                      <TableCell className="text-right tabular text-muted-foreground">{formatMoney(c.purchaseValueMinor, currency)}</TableCell>
                      <TableCell className="text-right tabular font-medium">{formatMoney(c.targetValueMinor, currency)}</TableCell>
                      <TableCell>
                        {c.isActive ? (
                          <Badge variant="outline" className="border-transparent bg-success/12 text-success">
                            Active
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="border-transparent bg-muted text-muted-foreground">
                            Hidden
                          </Badge>
                        )}
                      </TableCell>
                      {canManage && (
                        <TableCell className="pr-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-8"
                              title={c.isActive ? "Hide category" : "Show category"}
                              disabled={busyId === c.id}
                              onClick={() => toggleProdActive(c)}
                            >
                              {c.isActive ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                            </Button>
                            <Button variant="ghost" size="icon" className="size-8" title="Edit category" onClick={() => setEditingProd(c)}>
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-8 text-destructive hover:text-destructive"
                              title="Delete category"
                              disabled={busyId === c.id}
                              onClick={() => setDeletingProd(c)}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {showExpenses && (
        <TabsContent value="expense" className="mt-4">
          {filteredExp.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title="No expense categories match"
              description="Add categories for running costs like Fuel, Rent, or Packaging."
              action={
                canManage && (
                  <Button onClick={() => setEditingExp("new")}>
                    <Plus /> Add expense category
                  </Button>
                )
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border bg-card">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-4">Name</TableHead>
                    <TableHead className="text-right">Expenses recorded</TableHead>
                    <TableHead className="text-right">Total spent</TableHead>
                    <TableHead>Status</TableHead>
                    {canManage && <TableHead className="pr-4 text-right">Actions</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredExp.map((c) => (
                    <TableRow key={c.id} className={!c.isActive ? "opacity-65" : ""}>
                      <TableCell className="pl-4 font-medium">{c.name}</TableCell>
                      <TableCell className="text-right tabular">{formatNumber(c.expenseCount)}</TableCell>
                      <TableCell className="text-right tabular font-medium">{formatMoney(c.totalSpentMinor, currency)}</TableCell>
                      <TableCell>
                        {c.isActive ? (
                          <Badge variant="outline" className="border-transparent bg-success/12 text-success">
                            Active
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="border-transparent bg-muted text-muted-foreground">
                            Hidden
                          </Badge>
                        )}
                      </TableCell>
                      {canManage && (
                        <TableCell className="pr-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-8"
                              title={c.isActive ? "Hide" : "Show"}
                              disabled={busyId === c.id}
                              onClick={() => toggleExpActive(c)}
                            >
                              {c.isActive ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                            </Button>
                            <Button variant="ghost" size="icon" className="size-8" title="Edit" onClick={() => setEditingExp(c)}>
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-8 text-destructive hover:text-destructive"
                              title="Delete"
                              disabled={busyId === c.id}
                              onClick={() => setDeletingExp(c)}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>
        )}
      </Tabs>

      {editingProd && (
        <ProductCategoryDialog
          category={editingProd === "new" ? null : editingProd}
          onClose={() => setEditingProd(null)}
          onSaved={() => {
            setEditingProd(null);
            router.refresh();
          }}
        />
      )}

      {editingExp && (
        <ExpenseCategoryDialog
          category={editingExp === "new" ? null : editingExp}
          onClose={() => setEditingExp(null)}
          onSaved={() => {
            setEditingExp(null);
            router.refresh();
          }}
        />
      )}

      <AlertDialog open={!!deletingProd} onOpenChange={(o) => !o && setDeletingProd(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete category &ldquo;{deletingProd?.name}&rdquo;?</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingProd && deletingProd.productCount > 0
                ? `${deletingProd.productCount} product${deletingProd.productCount === 1 ? " is" : "s are"} currently assigned to this category. Deleting will unassign them (their stock and sales stay intact).`
                : "This category has no products and will be permanently removed."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => confirmDeleteProd((deletingProd?.productCount ?? 0) > 0)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletingProd && deletingProd.productCount > 0 ? "Unassign & delete" : "Delete category"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deletingExp} onOpenChange={(o) => !o && setDeletingExp(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete expense category &ldquo;{deletingExp?.name}&rdquo;?</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingExp && deletingExp.expenseCount > 0
                ? `This category has ${deletingExp.expenseCount} recorded expense(s). Hide it instead so history stays accurate.`
                : "This expense category has no expenses and will be permanently removed."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            {deletingExp && deletingExp.expenseCount === 0 ? (
              <AlertDialogAction onClick={confirmDeleteExp} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                Delete
              </AlertDialogAction>
            ) : (
              deletingExp && (
                <AlertDialogAction
                  onClick={async () => {
                    const target = deletingExp;
                    setDeletingExp(null);
                    if (target.isActive) await toggleExpActive(target);
                  }}
                >
                  Hide instead
                </AlertDialogAction>
              )
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ProductCategoryDialog({
  category,
  onClose,
  onSaved,
}: {
  category: CategoryDetail | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const form = useForm<z.input<typeof categoryInputSchema>, unknown, CategoryInput>({
    resolver: zodResolver(categoryInputSchema),
    defaultValues: category
      ? {
          id: category.id,
          name: category.name,
          slug: category.slug,
          description: category.description ?? "",
          sortOrder: category.sortOrder,
          isActive: category.isActive,
        }
      : {
          name: "",
          slug: "",
          description: "",
          sortOrder: 0,
          isActive: true,
        },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    const res = category ? await updateCategoryAction(values) : await createCategoryAction(values);
    if (!res.ok) return applyServerErrors(res, form.setError);
    toast.success(category ? `Category "${values.name}" updated` : `Category "${values.name}" added`);
    onSaved();
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{category ? "Edit category" : "Add product category"}</DialogTitle>
          <DialogDescription>Used across products, stock restocking, and the customer shop.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="cat-name">Category name</Label>
            <Input id="cat-name" placeholder="e.g. Winter Hoodies" aria-invalid={!!errors.name} {...form.register("name")} />
            {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="cat-slug">URL slug (optional)</Label>
              <Input id="cat-slug" placeholder="auto-from-name" className="font-mono text-xs" aria-invalid={!!errors.slug} {...form.register("slug")} />
              {errors.slug && <p className="text-xs text-destructive">{errors.slug.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cat-order">Sort order</Label>
              <Input id="cat-order" type="number" min={0} step={1} className="tabular" {...form.register("sortOrder", { valueAsNumber: true })} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cat-desc">Description (optional)</Label>
            <Textarea id="cat-desc" rows={2} placeholder="Short note about this clothing category" {...form.register("description")} />
          </div>

          <label className="flex items-center justify-between rounded-lg border p-3">
            <span>
              <span className="block text-sm font-medium">Active</span>
              <span className="text-xs text-muted-foreground">Shown when adding products and filtering the shop.</span>
            </span>
            <Controller control={form.control} name="isActive" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} />} />
          </label>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="animate-spin" />} {category ? "Save changes" : "Add category"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ExpenseCategoryDialog({
  category,
  onClose,
  onSaved,
}: {
  category: ExpenseCategoryDetail | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const form = useForm<z.input<typeof expenseCategoryManageSchema>, unknown, z.output<typeof expenseCategoryManageSchema>>({
    resolver: zodResolver(expenseCategoryManageSchema),
    defaultValues: category ? { id: category.id, name: category.name, isActive: category.isActive } : { name: "", isActive: true },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    const res = await saveExpenseCategoryAction(values);
    if (!res.ok) return applyServerErrors(res, form.setError);
    toast.success(category ? `Expense category "${values.name}" updated` : `Expense category "${values.name}" added`);
    onSaved();
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{category ? "Edit expense category" : "Add expense category"}</DialogTitle>
          <DialogDescription>Used when recording business expenses.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ec-name">Category name</Label>
            <Input id="ec-name" placeholder="e.g. Packaging" aria-invalid={!!errors.name} {...form.register("name")} />
            {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
          </div>
          <label className="flex items-center justify-between rounded-lg border p-3">
            <span className="text-sm font-medium">Active</span>
            <Controller control={form.control} name="isActive" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} />} />
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="animate-spin" />} {category ? "Save" : "Add"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
