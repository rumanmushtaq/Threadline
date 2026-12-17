"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Eye, EyeOff, Loader2, Pencil, Plus, Ruler, Search, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { useCan } from "@/components/app/permissions";
import { EmptyState, PageHeader } from "@/components/app/page-header";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { applyServerErrors } from "@/lib/form-errors";
import { formatNumber } from "@/lib/format";
import { AUDIENCE_LABEL, AUDIENCES, SIZE_FORMAT_HINT, SIZE_FORMAT_LABEL, SIZE_FORMATS, type Audience, type SizeFormat } from "@/lib/sizes";
import { sizeInputSchema, type SizeInput } from "@/lib/validation/size";
import { cn } from "@/lib/utils";
import type { SizeRow } from "@/server/sizes";
import { createSizeAction, deleteSizeAction, updateSizeAction } from "./actions";

export function SizesBoard({ initialSizes }: { initialSizes: SizeRow[] }) {
  const can = useCan();
  const canManage = can("size.manage");
  const router = useRouter();
  const [formatFilter, setFormatFilter] = useState<"all" | SizeFormat>("all");
  const [audienceFilter, setAudienceFilter] = useState<"all" | Audience>("all");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<SizeRow | "new" | null>(null);
  const [deleting, setDeleting] = useState<SizeRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return initialSizes.filter((s) => {
      if (formatFilter !== "all" && s.format !== formatFilter) return false;
      if (audienceFilter !== "all" && !s.audiences.includes(audienceFilter)) return false;
      if (term && !s.code.toLowerCase().includes(term) && !s.label.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [initialSizes, formatFilter, audienceFilter, q]);

  const toggleActive = async (row: SizeRow) => {
    setBusyId(row.id);
    const res = await updateSizeAction({
      id: row.id,
      code: row.code,
      label: row.label,
      format: row.format,
      audiences: row.audiences,
      sortOrder: row.sortOrder,
      isActive: !row.isActive,
    });
    setBusyId(null);
    if (!res.ok) return void toast.error(res.error);
    toast.success(row.isActive ? `Size ${row.code} hidden` : `Size ${row.code} activated`);
    router.refresh();
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusyId(deleting.id);
    const res = await deleteSizeAction({ id: deleting.id });
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`Size ${deleting.code} deleted`);
    setDeleting(null);
    router.refresh();
  };

  const nextSortOrder = useMemo(
    () => (initialSizes.length ? Math.max(...initialSizes.map((s) => s.sortOrder)) + 10 : 10),
    [initialSizes],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sizes"
        description="Manage clothing sizes across formats (Letter, Numeric, Age, Custom) and assign them to Kids, Youth, or Adult groups."
        actions={
          canManage && (
            <Button onClick={() => setEditing("new")}>
              <Plus /> Add size
            </Button>
          )
        }
      />

      {/* Three age / fit groups overview (the three built-in size sets) */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {AUDIENCES.map((a) => {
          const activeInGroup = initialSizes.filter((s) => s.isActive && s.audiences.includes(a));
          const activeFilter = audienceFilter === a;
          return (
            <button
              key={a}
              type="button"
              onClick={() => setAudienceFilter(activeFilter ? "all" : a)}
              className={cn(
                "rounded-xl border bg-card p-4 text-left transition",
                activeFilter ? "border-brand bg-brand/5 ring-1 ring-brand" : "hover:border-foreground/25",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-display text-lg">{AUDIENCE_LABEL[a]}</p>
                <span className="text-xs text-muted-foreground tabular">{activeInGroup.length} active</span>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {activeInGroup.length === 0 ? (
                  <span className="text-xs text-muted-foreground">No sizes assigned</span>
                ) : (
                  activeInGroup.map((s) => (
                    <span key={s.id} className="rounded-md border bg-background px-2 py-0.5 text-xs font-semibold">
                      {s.code}
                    </span>
                  ))
                )}
              </div>
            </button>
          );
        })}
      </section>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search code or label" className="pl-9" aria-label="Search sizes" />
        </div>
        <Tabs value={formatFilter} onValueChange={(v) => setFormatFilter(v as "all" | SizeFormat)}>
          <TabsList>
            <TabsTrigger value="all">All formats</TabsTrigger>
            {SIZE_FORMATS.map((f) => (
              <TabsTrigger key={f} value={f}>
                {f === "alpha" ? "Letter" : f === "numeric" ? "Numeric" : f === "age" ? "Age" : "Custom"}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {audienceFilter !== "all" && (
          <Button variant="ghost" size="sm" onClick={() => setAudienceFilter("all")}>
            Group: {AUDIENCE_LABEL[audienceFilter]} ×
          </Button>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Ruler}
          title="No sizes match these filters"
          description="Add sizes in Letter (XS–XXL), Numeric (28–42), Age (2-3Y), or Custom formats."
          action={
            canManage && (
              <Button onClick={() => setEditing("new")}>
                <Plus /> Add size
              </Button>
            )
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Code</TableHead>
                <TableHead>Display label</TableHead>
                <TableHead>Format</TableHead>
                <TableHead>Groups</TableHead>
                <TableHead className="text-right">Order</TableHead>
                <TableHead className="text-right">Products / Stock</TableHead>
                <TableHead>Status</TableHead>
                {canManage && <TableHead className="pr-4 text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((s) => (
                <TableRow key={s.id} className={!s.isActive ? "opacity-65" : ""}>
                  <TableCell className="pl-4">
                    <span className="inline-grid h-7 min-w-10 place-items-center rounded-md bg-primary px-2 text-xs font-semibold text-primary-foreground">
                      {s.code}
                    </span>
                  </TableCell>
                  <TableCell className="font-medium">{s.label}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{SIZE_FORMAT_LABEL[s.format]}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {s.audiences.map((a) => (
                        <Badge key={a} variant="secondary" className="text-[11px]">
                          {AUDIENCE_LABEL[a]}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular text-muted-foreground">{s.sortOrder}</TableCell>
                  <TableCell className="text-right tabular text-sm">
                    {formatNumber(s.productCount)} prod · {formatNumber(s.piecesOnHand)} pcs
                  </TableCell>
                  <TableCell>
                    {s.isActive ? (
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
                          title={s.isActive ? "Hide size" : "Activate size"}
                          disabled={busyId === s.id}
                          onClick={() => toggleActive(s)}
                        >
                          {s.isActive ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        </Button>
                        <Button variant="ghost" size="icon" className="size-8" title="Edit size" onClick={() => setEditing(s)}>
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8 text-destructive hover:text-destructive"
                          title={s.hasHistory ? "Cannot delete size with history — hide it instead" : "Delete size"}
                          disabled={busyId === s.id}
                          onClick={() => setDeleting(s)}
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

      {editing && (
        <SizeDialog
          size={editing === "new" ? null : editing}
          defaultSortOrder={nextSortOrder}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete size {deleting?.code}?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting?.hasHistory
                ? deleting.isActive
                  ? `Size ${deleting.code} is already used in existing stock, orders, or shop sales. You cannot delete it without breaking history — hide it instead.`
                  : `Size ${deleting.code} is already used in existing stock, orders, or shop sales, so it cannot be deleted. It is already hidden, so new products will not use it.`
                : `Size "${deleting?.code} (${deleting?.label})" will be permanently removed.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            {deleting && !deleting.hasHistory ? (
              <AlertDialogAction onClick={confirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                Delete size
              </AlertDialogAction>
            ) : (
              deleting?.isActive && (
                <AlertDialogAction
                  onClick={async () => {
                    const target = deleting;
                    setDeleting(null);
                    await toggleActive(target);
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

function SizeDialog({
  size,
  defaultSortOrder,
  onClose,
  onSaved,
}: {
  size: SizeRow | null;
  defaultSortOrder: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const form = useForm<z.input<typeof sizeInputSchema>, unknown, SizeInput>({
    resolver: zodResolver(sizeInputSchema),
    defaultValues: size
      ? {
          id: size.id,
          code: size.code,
          label: size.label,
          format: size.format,
          audiences: size.audiences,
          sortOrder: size.sortOrder,
          isActive: size.isActive,
        }
      : {
          code: "",
          label: "",
          format: "alpha",
          audiences: ["adult"],
          sortOrder: defaultSortOrder,
          isActive: true,
        },
  });

  const { errors, isSubmitting } = form.formState;
  const format = useWatch({ control: form.control, name: "format" });
  const selectedAudiences = useWatch({ control: form.control, name: "audiences" }) ?? [];

  const toggleAudience = (a: Audience) => {
    const next = selectedAudiences.includes(a) ? selectedAudiences.filter((x) => x !== a) : [...selectedAudiences, a];
    form.setValue("audiences", next, { shouldValidate: true });
  };

  const submit = form.handleSubmit(async (values) => {
    const res = size ? await updateSizeAction(values) : await createSizeAction(values);
    if (!res.ok) return applyServerErrors(res, form.setError);
    toast.success(size ? `Size ${values.code} updated` : `Size ${values.code} added`);
    onSaved();
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{size ? `Edit size ${size.code}` : "Add new size"}</DialogTitle>
          <DialogDescription>Configure the size code, format, and which groups can use it.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="sz-code">Size code</Label>
              <Input id="sz-code" placeholder="e.g. XXL, 32, 4-5Y" aria-invalid={!!errors.code} {...form.register("code")} />
              {errors.code && <p className="text-xs text-destructive">{errors.code.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sz-sort">Sort order</Label>
              <Input id="sz-sort" type="number" min={0} step={1} className="tabular" aria-invalid={!!errors.sortOrder} {...form.register("sortOrder", { valueAsNumber: true })} />
              {errors.sortOrder && <p className="text-xs text-destructive">{errors.sortOrder.message}</p>}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="sz-label">Display label</Label>
            <Input id="sz-label" placeholder="e.g. Double Extra Large, Waist 32, 4–5 Years" aria-invalid={!!errors.label} {...form.register("label")} />
            {errors.label && <p className="text-xs text-destructive">{errors.label.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label>Size format</Label>
            <Controller
              control={form.control}
              name="format"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SIZE_FORMATS.map((f) => (
                      <SelectItem key={f} value={f}>
                        {SIZE_FORMAT_LABEL[f]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            <p className="text-xs text-muted-foreground">Examples: {SIZE_FORMAT_HINT[format]}</p>
          </div>

          <div className="space-y-2">
            <Label>Available for groups</Label>
            <div className="grid grid-cols-3 gap-2">
              {AUDIENCES.map((a) => {
                const on = selectedAudiences.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggleAudience(a)}
                    className={cn(
                      "flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition",
                      on ? "border-brand bg-brand/10 text-foreground ring-1 ring-brand" : "text-muted-foreground hover:bg-muted/50",
                    )}
                  >
                    {on && <Check className="size-3.5 text-brand" />}
                    {AUDIENCE_LABEL[a]}
                  </button>
                );
              })}
            </div>
            {errors.audiences && <p className="text-xs text-destructive">{errors.audiences.message}</p>}
          </div>

          <label className="flex items-center justify-between rounded-lg border p-3">
            <span>
              <span className="block text-sm font-medium">Active</span>
              <span className="text-xs text-muted-foreground">Shown when creating products or adding stock.</span>
            </span>
            <Controller control={form.control} name="isActive" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} />} />
          </label>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="animate-spin" />} {size ? "Save changes" : "Add size"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
