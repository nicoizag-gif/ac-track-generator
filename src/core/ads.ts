// Publicidades: imágenes propias (PNG en data URL) convertidas a texturas.
import { decode } from "fast-png";
import type { Rgba } from "./textures";

const cache = new Map<string, Rgba | null>();

function b64ToBytes(b64: string): Uint8Array {
  if (typeof atob === "function") {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  // Node (tests)
  return new Uint8Array((globalThis as any).Buffer.from(b64, "base64"));
}

/** Convierte un PNG en data URL a RGBA de 8 bits. Devuelve null si no se puede leer. */
export function decodeAd(dataUrl: string): Rgba | null {
  if (cache.has(dataUrl)) return cache.get(dataUrl)!;
  let res: Rgba | null = null;
  try {
    const m = /^data:image\/png;base64,(.+)$/.exec(dataUrl);
    if (m) {
      const png = decode(b64ToBytes(m[1]));
      const n = png.width * png.height;
      const src = png.data as ArrayLike<number>;
      const ch = png.channels;
      const k = png.depth === 16 ? 257 : 1;
      const data = new Uint8Array(n * 4);
      for (let i = 0; i < n; i++) {
        const g = src[i * ch] / k;
        data[i * 4] = g;
        data[i * 4 + 1] = ch >= 3 ? src[i * ch + 1] / k : g;
        data[i * 4 + 2] = ch >= 3 ? src[i * ch + 2] / k : g;
        data[i * 4 + 3] = 255; // sin transparencia: el cartel es macizo
      }
      res = { width: png.width, height: png.height, data };
    }
  } catch {
    res = null;
  }
  cache.set(dataUrl, res);
  return res;
}

/** Nombre de material estable para una imagen (la misma imagen se reusa). */
export function adMaterialName(dataUrl: string): string {
  let h = 2166136261;
  for (let i = 0; i < dataUrl.length; i++) h = Math.imul(h ^ dataUrl.charCodeAt(i), 16777619);
  return `ad_${(h >>> 0).toString(16).padStart(8, "0")}`;
}
