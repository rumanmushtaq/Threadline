// Shared by the product form (client) and the server, so both apply the same size rules.

export const AUDIENCES = ["kids", "youth", "adult"] as const;
export type Audience = (typeof AUDIENCES)[number];

export const SIZES = ["XS", "S", "M", "L", "XL"] as const;
export type Size = string;

export const SIZE_FORMATS = ["alpha", "numeric", "age", "custom"] as const;
export type SizeFormat = (typeof SIZE_FORMATS)[number];

export const SIZE_FORMAT_LABEL: Record<SizeFormat, string> = {
  alpha: "Letter / Alpha",
  numeric: "Numeric (Waist / Chest)",
  age: "Age / Years",
  custom: "Custom / Free",
};

export const SIZE_FORMAT_HINT: Record<SizeFormat, string> = {
  alpha: "XS, S, M, L, XL, XXL",
  numeric: "28, 30, 32, 34, 36",
  age: "2-3Y, 4-5Y, 6-7Y",
  custom: "Free Size, One Size",
};

export const SIZES_BY_AUDIENCE: Record<Audience, readonly string[]> = {
  kids: ["XS", "S", "M"],
  youth: ["XS", "S", "M", "L"],
  adult: ["M", "L", "XL"],
};

export const AUDIENCE_LABEL: Record<Audience, string> = { kids: "Kids", youth: "Youth", adult: "Adult" };

export const AUDIENCE_HINT: Record<Audience, string> = {
  kids: "Children's wear · XS–M",
  youth: "Teens & young adults · XS–L",
  adult: "Grown-up fits · M–XL",
};

export const SIZE_LABEL: Record<string, string> = {
  XS: "Extra Small",
  S: "Small",
  M: "Medium",
  L: "Large",
  XL: "Extra Large",
};

export function sizeLabel(code: string, labels?: Record<string, string>) {
  return labels?.[code] ?? SIZE_LABEL[code] ?? code;
}

export function sortSizes<T extends { size: string }>(rows: T[], order?: readonly string[]) {
  const rank = (code: string) => {
    if (order) {
      const idx = order.indexOf(code);
      if (idx !== -1) return idx;
    }
    const baseIdx = (SIZES as readonly string[]).indexOf(code);
    return baseIdx === -1 ? Number.MAX_SAFE_INTEGER : baseIdx;
  };
  return [...rows].sort((a, b) => {
    const diff = rank(a.size) - rank(b.size);
    if (diff !== 0) return diff;
    return a.size.localeCompare(b.size, undefined, { numeric: true, sensitivity: "base" });
  });
}
