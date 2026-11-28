import type { Permission } from "@/modules/permissions/catalogue";

export type NavIcon = "overview" | "staff" | "audit" | "facilities";

export interface NavItem {
  key: "overview" | "staff" | "audit" | "facilities";
  path: string;
  icon: NavIcon;
  permission: Permission;
  /** Second key of the "g <key>" navigation shortcut. */
  shortcut: string;
}

/** Single source for sidebar, command palette and shortcuts. */
export const NAV_ITEMS: readonly NavItem[] = [
  { key: "overview", path: "/app", icon: "overview", permission: "dashboard.access", shortcut: "o" },
  { key: "facilities", path: "/app/facilities", icon: "facilities", permission: "bookings.read", shortcut: "f" },
  { key: "staff", path: "/app/staff", icon: "staff", permission: "staff.read", shortcut: "s" },
  { key: "audit", path: "/app/audit", icon: "audit", permission: "audit.read", shortcut: "a" },
];

/** Navigation is permission-aware; hiding is cosmetic — pages authorize again. */
export function visibleNav(permissions: ReadonlySet<string>): NavItem[] {
  return NAV_ITEMS.filter((i) => permissions.has(i.permission));
}
