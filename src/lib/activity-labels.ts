// Human-readable text for activity log actions.
const LABELS: Record<string, string> = {
  "user.login": "signed in",
  "user.logout": "signed out",
  "user.created": "created an account",
  "user.updated": "updated an account",
  "user.activated": "activated an account",
  "user.deactivated": "deactivated an account",
  "user.password_reset": "reset a password",
  "user.password_changed": "changed their password",
  "user.password_recovered": "set a new password from an email link",
  "product.created": "created a product",
  "product.updated": "updated a product",
  "product.archived": "archived a product",
  "product.restored": "restored a product",
  "product.published": "published a product",
  "product.unpublished": "unpublished a product",
  "stock.added": "added stock",
  "stock.adjusted": "adjusted stock",
  "stock.removed": "recorded stock out",
  "ai.regenerate_requested": "requested new AI images",

  "ai.failed": "failed to generate AI images",
  "product.deleted": "deleted a product",
  "photo.added": "added a product photo",
  "photo.approved": "approved a product photo",
  "photo.hidden": "hid a product photo",
  "photo.deleted": "deleted a product photo",
  "photo.logo_updated": "updated the logo on product photos",
  "expense.added": "added an expense",
  "expense.cancelled": "cancelled an expense",
  "expense.category_added": "added an expense category",
  "sale.recorded": "recorded a shop sale",
  "sale.cancelled": "cancelled a shop sale",
  "order.received": "placed an order",
  "order.confirmed": "confirmed an order",
  "order.processing": "moved an order to processing",
  "order.dispatched": "dispatched an order",
  "order.delivered": "marked an order delivered",
  "order.cancelled": "cancelled an order",
  "ai.generated": "generated AI images",
  "settings.updated": "updated settings",
  "storage.swept": "removed unused image files",
  "category.created": "added a category",
  "category.updated": "updated a category",
  "category.deleted": "deleted a category",
  "expense.category_updated": "updated an expense category",
  "expense.category_deleted": "deleted an expense category",
  "size.created": "added a size",
  "size.updated": "updated a size",
  "size.deleted": "deleted a size",
  "capital.base_set": "updated the business base amount",
  "capital.added": "added business capital",
  "capital.withdrawn": "withdrew business capital",
  "capital.past_purchase": "recorded a past stock purchase",
  "capital.past_sale": "recorded past sales income",
  "stock.purchased": "purchased and added stock",
};

export function activityLabel(action: string) {
  return LABELS[action] ?? action.replace(/[._]/g, " ");
}

export function activitySubject(metadata: Record<string, unknown> | null | undefined) {
  if (!metadata) return null;
  const m = metadata as Record<string, string | undefined>;
  return m.orderNumber ?? m.saleNumber ?? m.expenseNumber ?? m.batchNumber ?? m.sku ?? m.code ?? m.name ?? m.email ?? null;
}
