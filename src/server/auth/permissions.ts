// The only place permissions are defined. The client receives the computed list.
export const PERMISSIONS = [
  "dashboard.view",
  "product.view",
  "product.create",
  "product.edit",
  "product.archive",
  "product.delete",
  "product.publish",
  "inventory.view",
  "inventory.stock_in",
  "inventory.adjust",
  "inventory.stock_out",
  "stock.view",
  "size.view",
  "size.manage",
  "category.view",
  "category.manage",
  "capital.view",
  "capital.manage",
  "photo.upload",
  "photo.review",
  "ai.view",
  "ai.regenerate",
  "link.view",
  "sale.view",
  "sale.record",
  "sale.cancel",
  "expense.view",
  "expense.record",
  "expense.cancel",
  "order.view",
  "order.manage",
  "customer.view",
  "activity.view",
  "user.manage",
  "settings.manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];
export type Role = "admin" | "staff";

const STAFF: readonly Permission[] = [
  "dashboard.view",
  "product.view",
  "product.create",
  "inventory.view",
  "inventory.stock_in",
  "stock.view",
  "size.view",
  "category.view",
  // Staff can add photos; an admin checks them before customers see them.
  "photo.upload",
  "ai.view",
  "link.view",
];

const MATRIX: Record<Role, ReadonlySet<Permission>> = {
  admin: new Set(PERMISSIONS),
  staff: new Set(STAFF),
};

export function can(role: Role, permission: Permission) {
  return MATRIX[role].has(permission);
}

export function permissionsFor(role: Role): Permission[] {
  return [...MATRIX[role]];
}
