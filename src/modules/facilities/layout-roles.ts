/**
 * Derives each resource's role in the dome purely from its physical-unit mapping (facility layouts are data, D-034):
 * a resource "contains" another when its units are a strict superset. Among indoor resources:
 *   - depth 2 (inside a pitch that is itself inside the dome) → "mini" (a third of a pitch, e.g. 1A);
 *   - depth 0 containing ≥ 2 others → "fullDome";
 *   - otherwise → "pitch".
 * Works for the 3-pitch layout (no minis) and the 9-pitch layout alike. Non-indoor resources are "other".
 */
export type LayoutRole = "pitch" | "fullDome" | "mini" | "other";

export interface LayoutRoleInput {
  id: string;
  units: readonly string[];
  facilityCategory: string;
}

export interface LayoutRoleInfo {
  role: LayoutRole;
  /** For a mini: the pitch it belongs to. */
  parentId: string | null;
}

const strictSuperset = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size > b.size && [...b].every((u) => a.has(u));

export function layoutRoles(resources: readonly LayoutRoleInput[]): Map<string, LayoutRoleInfo> {
  const indoor = resources.filter((r) => r.facilityCategory.toLowerCase().includes("indoor"));
  const sets = new Map(indoor.map((r) => [r.id, new Set(r.units)]));
  const containers = (id: string) => indoor.filter((o) => o.id !== id && strictSuperset(sets.get(o.id)!, sets.get(id)!));
  const out = new Map<string, LayoutRoleInfo>();
  for (const r of resources) out.set(r.id, { role: "other", parentId: null });
  for (const r of indoor) {
    const up = containers(r.id);
    const children = indoor.filter((o) => o.id !== r.id && strictSuperset(sets.get(r.id)!, sets.get(o.id)!));
    if (up.length >= 2) {
      // Inside a pitch and the dome: the pitch is the smallest container.
      const parent = [...up].sort((a, b) => sets.get(a.id)!.size - sets.get(b.id)!.size)[0]!;
      out.set(r.id, { role: "mini", parentId: parent.id });
    } else if (up.length === 0 && children.length >= 2) {
      out.set(r.id, { role: "fullDome", parentId: null });
    } else {
      out.set(r.id, { role: "pitch", parentId: null });
    }
  }
  return out;
}
