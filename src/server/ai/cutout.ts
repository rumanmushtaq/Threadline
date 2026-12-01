import sharp from "sharp";
import type { Audience } from "@/lib/sizes";
import { providerConfigured, providerOverride, type GeneratedImage, type ImageProvider } from "./provider";

/**
 * Prompt for the store: the garment alone, with real volume (an invisible "ghost" mannequin),
 * on flat white so the background can be cut away and the piece can float in its arch.
 */
export function buildCutoutPrompt(p: { name: string; description: string; audience: Audience; category?: string | null }) {
  return [
    "Create a photorealistic 3D product render of the exact clothing item shown in the reference image, displayed alone on an invisible ghost mannequin.",
    `The item: ${p.name}${p.category ? ` (${p.category})` : ""}. ${p.description}`,
    "The reference may show the garment worn by people, from several angles, or with price tags and logos around it: use it only to learn the garment, and show exactly ONE garment, seen from the front.",
    "Reproduce the garment faithfully: the exact colours, fabric texture, cut, stitching, prints, logos and any text on it. Do not redesign or recolour it.",
    "Front view, the whole garment visible with natural volume, soft folds and realistic fabric depth, centred with empty space around it.",
    "Background: plain pure white (#FFFFFF), completely flat and empty. Soft even studio lighting from the front.",
    "No person, no body, no head, no hands, no hanger, no mannequin visible, no shadow on the background, no text, no price, no label, no watermark, no border.",
  ].join("\n");
}

/**
 * Cuts the white (or plain light) background away: every backdrop-coloured pixel connected to the
 * edge of the picture becomes transparent (white parts inside the garment stay), the border gets
 * a soft one-pixel fade, and the result is trimmed to the garment. Returns null when the picture does not look
 * like a garment on white (almost nothing or almost everything removed).
 */
export async function cutOutWhiteBackground(input: Buffer): Promise<Buffer | null> {
  const { data, info } = await sharp(input).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const px = new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);

  // The backdrop colour: the middle value of the picture's edge. The AI is asked for pure white
  // but often gives off-white or light grey, sometimes with a soft gradient.
  const edge: number[] = [];
  for (let x = 0; x < w; x += 4) edge.push(x * 4, ((h - 1) * w + x) * 4);
  for (let y = 0; y < h; y += 4) edge.push(y * w * 4, (y * w + w - 1) * 4);
  const mid = (c: number) => {
    const v = edge.map((i) => px[i + c]).sort((p, q) => p - q);
    return v[v.length >> 1];
  };
  const backdrop = [mid(0), mid(1), mid(2)];
  const lightBackdrop = Math.min(...backdrop) >= 175 && Math.max(...backdrop) - Math.min(...backdrop) <= 20;

  // "Backdrop": near white, or (on a light plain backdrop) close to its colour. Almost colourless
  // either way, with a little room for JPEG noise and soft light.
  const whiteish = (i: number) => {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    if (Math.max(r, g, b) - Math.min(r, g, b) > 18) return false;
    if (Math.min(r, g, b) >= 228) return true;
    return lightBackdrop && Math.abs(r - backdrop[0]) + Math.abs(g - backdrop[1]) + Math.abs(b - backdrop[2]) <= 36;
  };

  const bg = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0, tail = 0;
  const seed = (x: number, y: number) => {
    const n = y * w + x;
    if (!bg[n] && whiteish(n * 4)) {
      bg[n] = 1;
      queue[tail++] = n;
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x, 0);
    seed(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    seed(0, y);
    seed(w - 1, y);
  }
  while (head < tail) {
    const n = queue[head++];
    const x = n % w, y = (n - x) / w;
    if (x > 0) seed(x - 1, y);
    if (x < w - 1) seed(x + 1, y);
    if (y > 0) seed(x, y - 1);
    if (y < h - 1) seed(x, y + 1);
  }

  const removed = tail / (w * h);
  if (removed < 0.15 || removed > 0.97) return null;

  // Keep the garment only: small islands apart from it (a stray logo badge, a speck of dust the
  // AI added) go too. Islands at least a fifth the size of the biggest stay (a pair of socks).
  const island = new Int32Array(w * h).fill(-1);
  const sizes: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (bg[start] || island[start] >= 0) continue;
    const id = sizes.length;
    let count = 0;
    head = tail = 0;
    island[start] = id;
    queue[tail++] = start;
    while (head < tail) {
      const n = queue[head++];
      count++;
      const x = n % w, y = (n - x) / w;
      for (const m of [x > 0 ? n - 1 : -1, x < w - 1 ? n + 1 : -1, y > 0 ? n - w : -1, y < h - 1 ? n + w : -1]) {
        if (m >= 0 && !bg[m] && island[m] < 0) {
          island[m] = id;
          queue[tail++] = m;
        }
      }
    }
    sizes.push(count);
  }
  const biggest = sizes.reduce((a, b) => Math.max(a, b), 0);
  for (let n = 0; n < w * h; n++) if (!bg[n] && sizes[island[n]] < biggest / 5) bg[n] = 1;

  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = y * w + x;
      if (bg[n]) {
        px[n * 4 + 3] = 0;
        continue;
      }
      // Garment pixels touching the background get half opacity: a soft edge instead of a jagged one.
      const edge = (x > 0 && bg[n - 1]) || (x < w - 1 && bg[n + 1]) || (y > 0 && bg[n - w]) || (y < h - 1 && bg[n + w]);
      if (edge && whiteish(n * 4)) px[n * 4 + 3] = 110;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;

  const pad = Math.round(Math.max(w, h) * 0.02);
  const left = Math.max(0, minX - pad), top = Math.max(0, minY - pad);
  const right = Math.min(w - 1, maxX + pad), bottom = Math.min(h - 1, maxY + pad);
  return sharp(Buffer.from(px.buffer, px.byteOffset, px.length), { raw: { width: w, height: h, channels: 4 } })
    .extract({ left, top, width: right - left + 1, height: bottom - top + 1 })
    .png()
    .toBuffer();
}

/**
 * The AI service for cut-outs: Cloudflare, with the same small FLUX.2 [klein] model as the photos
 * (about 160 of the 10,000 free daily units per picture). CLOUDFLARE_CUTOUT_MODEL can pick a bigger
 * one, e.g. @cf/black-forest-labs/flux-2-dev for sharper fabric, but that uses the free units far faster.
 */
export async function cutoutProvider(): Promise<ImageProvider | null> {
  const stub = providerOverride();
  if (stub) return stub;
  if (!providerConfigured("cloudflare")) return null;
  const { CloudflareProvider } = await import("./providers/cloudflare");
  return new CloudflareProvider({ model: process.env.CLOUDFLARE_CUTOUT_MODEL || undefined });
}

/**
 * One AI render of the garment, cut out. Null when the AI picture could not be cut cleanly.
 * Cloudflare's safety filter sometimes flags a harmless render (photos with people in them);
 * a new random seed usually passes, so a flagged render is tried up to three times.
 */
export async function makeCutout(
  provider: ImageProvider,
  source: { image: Buffer; contentType: string },
  product: Parameters<typeof buildCutoutPrompt>[0],
): Promise<{ png: Buffer; render: GeneratedImage } | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      const [render] = await provider.generate({ sourceImage: source.image, sourceContentType: source.contentType, prompt: buildCutoutPrompt(product), count: 1 });
      if (!render) return null;
      const png = await cutOutWhiteBackground(render.data);
      return png ? { png, render } : null;
    } catch (err) {
      if (attempt >= 3 || !/flagged/i.test((err as Error).message)) throw err;
    }
  }
}
