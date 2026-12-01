import type { StoreItem, StoreSection } from "@/server/store";

/**
 * Where everything stands in the 3D store. Units are metres; the door is at z = 0 and the
 * store runs back to z = -DEPTH. Every wall has two rails (lower and upper).
 */
export const ROOM = { width: 8, depth: 9, height: 4 } as const;
export const DOOR = { width: 2.4, height: 2.7 } as const;

export type WallKey = "back" | "right" | "left" | "frontLeft" | "frontRight";

/** Wall centre, which way it faces (rotation about Y) and how much rail it can hold. */
export const WALLS: Record<WallKey, { x: number; z: number; rotY: number; length: number; label: string }> = {
  back: { x: 0, z: -ROOM.depth + 0.06, rotY: 0, length: 7.2, label: "Back wall" },
  right: { x: ROOM.width / 2 - 0.06, z: -ROOM.depth / 2 - 0.1, rotY: -Math.PI / 2, length: 7.6, label: "Right wall" },
  left: { x: -ROOM.width / 2 + 0.06, z: -ROOM.depth / 2 - 0.1, rotY: Math.PI / 2, length: 7.6, label: "Left wall" },
  frontLeft: { x: -(DOOR.width / 2 + (ROOM.width / 2 - DOOR.width / 2) / 2), z: -0.06, rotY: Math.PI, length: 2.4, label: "By the door" },
  frontRight: { x: DOOR.width / 2 + (ROOM.width / 2 - DOOR.width / 2) / 2, z: -0.06, rotY: Math.PI, length: 2.4, label: "By the door" },
};

export const RAIL_Y = [2.05, 3.35] as const;
export const SLOT = 0.62;

/** The owner's brief: shirts face you as you walk in, trousers on the right, everything else on the side walls. */
const TOPS = /shirt|polo|hood|sweat|jacket|tee|top|kurta|coat|jersey/i;
const BOTTOMS = /trouser|pant|short|jean|jogger|track|denim|bottom/i;
const PREFERENCE: Record<"tops" | "bottoms" | "other", WallKey[]> = {
  tops: ["back", "left", "frontLeft", "frontRight", "right"],
  bottoms: ["right", "frontRight", "frontLeft", "left", "back"],
  other: ["left", "frontLeft", "frontRight", "back", "right"],
};

export type PlacedItem = { item: StoreItem; wall: WallKey; row: 0 | 1; /** position along the wall, centre = 0 */ along: number };
export type PlacedSign = { title: string; wall: WallKey; row: 0 | 1; along: number; width: number };

/**
 * Packs every section onto the rails: each category keeps its pieces together under its own sign,
 * on its preferred wall first, spilling onto the next wall when one is full. A new category simply
 * takes the next free stretch of rail, so the store grows without any manual layout.
 */
export function layoutStore(sections: StoreSection[]) {
  const rows = new Map<string, number>(); // `${wall}:${row}` → slots used
  const capacity = (w: WallKey) => Math.floor(WALLS[w].length / SLOT);
  const items: PlacedItem[] = [];
  const signs: PlacedSign[] = [];

  // A category name decides the wall; pieces without a category go by what most of their names say.
  const kind = (s: StoreSection): "tops" | "bottoms" | "other" => {
    if (TOPS.test(s.title)) return "tops";
    if (BOTTOMS.test(s.title)) return "bottoms";
    const tops = s.items.filter((i) => TOPS.test(i.name)).length;
    const bottoms = s.items.filter((i) => BOTTOMS.test(i.name)).length;
    return tops > s.items.length / 2 ? "tops" : bottoms > s.items.length / 2 ? "bottoms" : "other";
  };
  // Tops first (they own the back wall), then bottoms, then the rest, biggest first within each.
  const order = [...sections].sort((a, b) => {
    const rank = { tops: 0, bottoms: 1, other: 2 };
    return rank[kind(a)] - rank[kind(b)] || b.items.length - a.items.length;
  });

  for (const section of order) {
    let left = [...section.items];
    for (const wall of PREFERENCE[kind(section)]) {
      for (const row of [0, 1] as const) {
        if (!left.length) break;
        const key = `${wall}:${row}`;
        const used = rows.get(key) ?? 0;
        const free = capacity(wall) - used;
        // Leave half a slot between categories so the signs do not touch.
        const gap = used > 0 ? 1 : 0;
        const take = Math.min(left.length, free - gap);
        if (take <= 0) continue;
        const start = used + gap;
        const origin = -((capacity(wall) - 1) * SLOT) / 2;
        left.slice(0, take).forEach((item, i) => items.push({ item, wall, row, along: origin + (start + i) * SLOT }));
        signs.push({
          title: section.title,
          wall,
          row,
          along: origin + (start + (take - 1) / 2) * SLOT,
          width: Math.max(1, take) * SLOT,
        });
        rows.set(key, start + take);
        left = left.slice(take);
      }
      if (!left.length) break;
    }
  }
  return { items, signs };
}

/** Where the camera stands to look at each wall (position, then the point it looks at). */
export const VIEWS: Record<"enter" | "back" | "right" | "left" | "door", { pos: [number, number, number]; look: [number, number, number]; label: string }> = {
  enter: { pos: [0, 1.7, -2.6], look: [0, 2.1, -ROOM.depth], label: "Overview" },
  back: { pos: [0, 1.7, -5.4], look: [0, 2.15, -ROOM.depth], label: "Back wall" },
  right: { pos: [0.6, 1.7, -4.6], look: [ROOM.width / 2, 2.15, -4.6], label: "Right wall" },
  left: { pos: [-0.6, 1.7, -4.6], look: [-ROOM.width / 2, 2.15, -4.6], label: "Left wall" },
  door: { pos: [0, 1.7, -4], look: [0, 2.15, 0], label: "By the door" },
};
