import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { layoutStore, WALLS } from "@/app/(public)/store/store-layout";
import { cutOutWhiteBackground } from "@/server/ai/cutout";
import type { StoreItem, StoreSection } from "@/server/store";

const item = (slug: string): StoreItem => ({
  slug,
  name: slug,
  price: 100000,
  audience: "adult",
  cutoutUrl: null,
  cutoutThumbUrl: null,
  photoUrl: null,
  photoThumbUrl: null,
  sizes: [{ size: "M", available: 1 }],
});
const section = (title: string, n: number): StoreSection => ({ key: title, title, items: Array.from({ length: n }, (_, i) => item(`${title}-${i}`)) });

describe("3D store layout", () => {
  it("hangs shirts on the back wall, trousers on the right and the rest on the side walls", () => {
    const { items, signs } = layoutStore([section("Trousers", 4), section("Caps", 2), section("Shirts", 5)]);
    const wallOf = (title: string) => new Set(items.filter((p) => p.item.slug.startsWith(title)).map((p) => p.wall));
    expect(wallOf("Shirts")).toEqual(new Set(["back"]));
    expect(wallOf("Trousers")).toEqual(new Set(["right"]));
    expect(wallOf("Caps")).toEqual(new Set(["left"]));
    expect(signs.map((s) => s.title).sort()).toEqual(["Caps", "Shirts", "Trousers"]);
  });

  it("places every piece once, inside its wall, and spills a big category onto the next wall", () => {
    const sections = [section("Hoodies & Sweatshirts", 40), section("Shirts", 7), section("Trousers", 4), section("Jackets", 1)];
    const { items } = layoutStore(sections);
    expect(items).toHaveLength(52);
    expect(new Set(items.map((p) => p.item.slug)).size).toBe(52);
    for (const p of items) expect(Math.abs(p.along)).toBeLessThanOrEqual(WALLS[p.wall].length / 2);
    // No two pieces share a spot on the same rail.
    const spots = items.map((p) => `${p.wall}:${p.row}:${p.along.toFixed(3)}`);
    expect(new Set(spots).size).toBe(spots.length);
    expect(new Set(items.filter((p) => p.item.slug.startsWith("Hoodies")).map((p) => p.wall)).size).toBeGreaterThan(1);
  });
});

describe("3D store cut-outs", () => {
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

  it("refuses pictures that are not a garment on white", async () => {
    const allWhite = await sharp({ create: { width: 300, height: 300, channels: 3, background: "#ffffff" } }).png().toBuffer();
    const noWhite = await sharp({ create: { width: 300, height: 300, channels: 3, background: "#335577" } }).png().toBuffer();
    expect(await cutOutWhiteBackground(allWhite)).toBeNull();
    expect(await cutOutWhiteBackground(noWhite)).toBeNull();
  });
});
