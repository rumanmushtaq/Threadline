import type { StoreItem, StoreSection } from "@/server/store";

/**
 * Threadline Street, in metres. The street runs away from the shopper along -z; shops line both
 * sides with their fronts at x = ±FRONT_X. The gateway stands at GATE_Z and the walk starts behind it.
 */
export const STREET = {
  /** Shop fronts, either side of the street centre. */
  frontX: 4.2,
  /** Pavement edge (kerb). */
  kerbX: 2.6,
  /** The first shop starts here and the street goes on towards -z. */
  startZ: 1.5,
  gateZ: 4,
  /** Where the walk begins: in front of the gateway. */
  walkStartZ: 13,
  /** Space for one hanging piece in a shop window. */
  slot: 1.0,
  /** Pillars at each end of a shop front. */
  pillar: 0.5,
  /** Gap between neighbouring shops. */
  alley: 0.5,
  minShop: 4.4,
  /** The shop door, beside the window, at the far end of each shop front. */
  door: 1.3,
} as const;

/** -1 = left side of the street, 1 = right side. */
export type Side = -1 | 1;

export type StreetShop = {
  key: string;
  title: string;
  side: Side;
  /** Shop front from z0 (nearer the gateway) to z1 (further along); z1 < z0. */
  z0: number;
  z1: number;
  /** Which colour scheme the shop front takes. */
  look: number;
  /** Each piece and where it hangs along the street (world z). */
  items: { item: StoreItem; z: number }[];
};

/**
 * Lays the categories out as shops: each category is one shop, as long as its pieces need, and
 * goes on whichever side of the street is shorter so far, so both sides stay even.
 */
export function layoutStreet(sections: StoreSection[]) {
  const end = { [-1]: STREET.startZ, [1]: STREET.startZ } as Record<Side, number>;
  const shops: StreetShop[] = sections.map((section, i) => {
    const side: Side = end[1] >= end[-1] ? 1 : -1;
    const length = Math.max(STREET.minShop, section.items.length * STREET.slot + 2 * STREET.pillar + STREET.door + 0.6);
    const z0 = end[side];
    const z1 = z0 - length;
    end[side] = z1 - STREET.alley;
    // The window runs from the near post to the door; the pieces hang centred in it.
    const mid = (z0 - STREET.pillar + z1 + STREET.pillar + STREET.door) / 2;
    const span = (section.items.length - 1) * STREET.slot;
    return {
      key: section.key,
      title: section.title,
      side,
      z0,
      z1,
      look: i,
      items: section.items.map((item, j) => ({ item, z: mid + span / 2 - j * STREET.slot })),
    };
  });
  // The street ends a little past the longest side, at a plaza wall.
  const endZ = Math.min(end[-1], end[1], STREET.startZ - STREET.minShop) - 2;
  return { shops, endZ };
}

/** The shop on `side` whose front covers street position z, if any. */
export function shopAt(shops: StreetShop[], side: Side, z: number) {
  return shops.find((s) => s.side === side && z <= s.z0 + 0.5 && z >= s.z1 - 0.5) ?? null;
}
