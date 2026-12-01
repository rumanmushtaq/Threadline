import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { cutOutWhiteBackground } from "@/server/ai/cutout";
import { layoutStreet, shopAt, STREET } from "@/app/(public)/store/street-layout";
import { cutoutsOnly, type StoreItem, type StoreSection } from "@/server/store";

describe("store cut-outs", () => {
  it("removes the white around a garment, keeps white inside it, and trims to the garment", async () => {
    // A navy "shirt" with a white logo patch, on white.
    const shirt = await sharp({ create: { width: 400, height: 500, channels: 3, background: "#ffffff" } })
      .composite([
        { input: await sharp({ create: { width: 200, height: 260, channels: 3, background: "#1d2a5c" } }).png().toBuffer(), left: 100, top: 120 },
        { input: await sharp({ create: { width: 40, height: 40, channels: 3, background: "#ffffff" } }).png().toBuffer(), left: 180, top: 200 },
      ])
      .jpeg()
      .toBuffer();
    const png = await cutOutWhiteBackground(shirt);
    expect(png).not.toBeNull();
    const { data, info } = await sharp(png!).raw().toBuffer({ resolveWithObject: true });
    expect(info.channels).toBe(4);
    expect(info.width).toBeLessThan(260); // trimmed close to the 200 px garment
    const alpha = (x: number, y: number) => data[(y * info.width + x) * 4 + 3];
    expect(alpha(0, 0)).toBe(0); // background gone
    expect(alpha(Math.floor(info.width / 2), Math.floor(info.height / 2))).toBe(255); // garment kept
    const patchX = 180 + 20 - (100 - Math.round(500 * 0.02)), patchY = 200 + 20 - (120 - Math.round(500 * 0.02));
    expect(alpha(patchX, patchY)).toBe(255); // the white logo inside the shirt stays
  });

  it("drops small specks apart from the garment, such as a stray logo badge", async () => {
    const shirt = await sharp({ create: { width: 400, height: 500, channels: 3, background: "#ffffff" } })
      .composite([
        { input: await sharp({ create: { width: 200, height: 260, channels: 3, background: "#1d2a5c" } }).png().toBuffer(), left: 100, top: 120 },
        { input: await sharp({ create: { width: 24, height: 14, channels: 3, background: "#444444" } }).png().toBuffer(), left: 20, top: 460 },
      ])
      .png()
      .toBuffer();
    const { info } = await sharp((await cutOutWhiteBackground(shirt))!).raw().toBuffer({ resolveWithObject: true });
    // Trimmed to the shirt alone: the badge in the corner would have stretched it to the edge.
    expect(info.width).toBeLessThan(230);
    expect(info.height).toBeLessThan(290);
  });

  it("also cuts an off-white or light grey backdrop with a soft gradient", async () => {
    const gradient = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ececec"/><stop offset="1" stop-color="#dcdcdc"/></linearGradient></defs><rect width="400" height="500" fill="url(#g)"/><rect x="100" y="120" width="200" height="260" fill="#8a1c2b"/></svg>`,
    );
    const png = await cutOutWhiteBackground(await sharp(gradient).png().toBuffer());
    expect(png).not.toBeNull();
    const { data, info } = await sharp(png!).raw().toBuffer({ resolveWithObject: true });
    expect(info.width).toBeLessThan(230);
    expect(data[3]).toBe(0); // corner is see-through
  });

  it("refuses pictures that are not a garment on white", async () => {
    const allWhite = await sharp({ create: { width: 300, height: 300, channels: 3, background: "#ffffff" } }).png().toBuffer();
    const noWhite = await sharp({ create: { width: 300, height: 300, channels: 3, background: "#335577" } }).png().toBuffer();
    expect(await cutOutWhiteBackground(allWhite)).toBeNull();
    expect(await cutOutWhiteBackground(noWhite)).toBeNull();
  });
});

describe("store pieces", () => {
  const piece = (slug: string, cutout: boolean): StoreItem => ({
    slug,
    name: slug,
    price: 100000,
    audience: "adult",
    cutoutUrl: cutout ? `/c/${slug}.png` : null,
    cutoutThumbUrl: null,
    photoUrl: `/p/${slug}.webp`,
    photoThumbUrl: null,
    sizes: [{ size: "M", available: 1 }],
  });

  it("shows only pieces with a clean cut-out, and drops rooms left empty", () => {
    const out = cutoutsOnly([
      { key: "shirts", title: "Shirts", items: [piece("a", true), piece("b", false)] },
      { key: "caps", title: "Caps", items: [piece("c", false)] },
    ]);
    expect(out.map((s) => s.key)).toEqual(["shirts"]);
    expect(out[0].items.map((i) => i.slug)).toEqual(["a"]);
  });

  it("falls back to photos while no piece has a cut-out yet", () => {
    const sections = [{ key: "caps", title: "Caps", items: [piece("c", false)] }];
    expect(cutoutsOnly(sections)).toBe(sections);
  });
});

describe("Threadline Street layout", () => {
  const section = (title: string, n: number): StoreSection => ({
    key: title,
    title,
    items: Array.from({ length: n }, (_, i) => ({
      slug: `${title}-${i}`,
      name: `${title} ${i}`,
      price: 100000,
      audience: "adult" as const,
      cutoutUrl: null,
      cutoutThumbUrl: null,
      photoUrl: null,
      photoThumbUrl: null,
      sizes: [{ size: "M" as const, available: 1 }],
    })),
  });

  it("puts each category in its own shop, keeping both sides of the street even", () => {
    const { shops, endZ } = layoutStreet([section("Hoodies", 9), section("Shirts", 3), section("Trousers", 3), section("Jackets", 1)]);
    expect(shops.map((s) => s.title)).toEqual(["Hoodies", "Shirts", "Trousers", "Jackets"]);
    expect(shops[0].side).toBe(1);
    expect(shops[1].side).toBe(-1);
    // The long hoodie shop on the right is balanced by the next shops going left.
    expect(shops.filter((s) => s.side === -1).length).toBeGreaterThanOrEqual(2);
    for (const s of shops) expect(endZ).toBeLessThan(s.z1);
  });

  it("hangs every piece once, inside its shop front, and never lets shops on one side overlap", () => {
    const { shops } = layoutStreet([section("A", 12), section("B", 5), section("C", 2), section("D", 7)]);
    expect(shops.flatMap((s) => s.items)).toHaveLength(26);
    // Inside the window: between the near post and the door at the far end.
    for (const s of shops) for (const { z } of s.items) expect(z <= s.z0 - STREET.pillar && z >= s.z1 + STREET.pillar + STREET.door).toBe(true);
    for (const side of [-1, 1] as const) {
      const own = shops.filter((s) => s.side === side);
      for (let i = 1; i < own.length; i++) expect(own[i].z0).toBeLessThan(own[i - 1].z1);
    }
    expect(shopAt(shops, shops[0].side, (shops[0].z0 + shops[0].z1) / 2)?.key).toBe(shops[0].key);
  });
});
