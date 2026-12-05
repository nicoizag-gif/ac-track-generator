// Modelo de elevación a partir de tiles "terrarium" (AWS Open Data / Mapzen).
// altura = R*256 + G + B/256 - 32768 (metros)
import { latToTileY, lngToTileX, type LatLng } from "./geo";

export interface HeightSampler {
  /** Altura en metros sobre el nivel del mar para lat/lng. */
  height(p: LatLng): number;
  source: string;
}

export const TERRARIUM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

type Tile = { x: number; y: number; data: Float32Array };

export class TerrariumDem implements HeightSampler {
  source = "Terrarium (AWS Terrain Tiles: SRTM, 3DEP, EU-DEM, etc.)";
  constructor(private zoom: number, private tiles: Map<string, Tile>) {}

  height(p: LatLng): number {
    const z = this.zoom;
    const fx = lngToTileX(p.lng, z) * 256 - 0.5;
    const fy = latToTileY(p.lat, z) * 256 - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const h00 = this.px(x0, y0), h10 = this.px(x0 + 1, y0), h01 = this.px(x0, y0 + 1), h11 = this.px(x0 + 1, y0 + 1);
    return (h00 * (1 - tx) + h10 * tx) * (1 - ty) + (h01 * (1 - tx) + h11 * tx) * ty;
  }

  private px(gx: number, gy: number): number {
    const tx = Math.floor(gx / 256), ty = Math.floor(gy / 256);
    const t = this.tiles.get(`${tx}/${ty}`);
    if (!t) return 0;
    const lx = gx - tx * 256, ly = gy - ty * 256;
    return t.data[ly * 256 + lx];
  }

  /** Descarga (en el navegador) los tiles que cubren el bbox. */
  static async load(bbox: { south: number; west: number; north: number; east: number }, zoom = 14, onProgress?: (done: number, total: number) => void): Promise<TerrariumDem> {
    const x0 = Math.floor(lngToTileX(bbox.west, zoom)), x1 = Math.floor(lngToTileX(bbox.east, zoom));
    const y0 = Math.floor(latToTileY(bbox.north, zoom)), y1 = Math.floor(latToTileY(bbox.south, zoom));
    const jobs: Promise<void>[] = [];
    const tiles = new Map<string, Tile>();
    const total = (x1 - x0 + 3) * (y1 - y0 + 3);
    if (total > 64) throw new Error("Área demasiado grande para descargar elevación (achicá el margen o el circuito).");
    let done = 0;
    for (let x = x0 - 1; x <= x1 + 1; x++) {
      for (let y = y0 - 1; y <= y1 + 1; y++) {
        jobs.push(
          fetchTile(zoom, x, y).then((data) => {
            tiles.set(`${x}/${y}`, { x, y, data });
            onProgress?.(++done, total);
          })
        );
      }
    }
    await Promise.all(jobs);
    return new TerrariumDem(zoom, tiles);
  }
}

async function fetchTile(z: number, x: number, y: number): Promise<Float32Array> {
  const url = TERRARIUM_URL.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo bajar elevación ${z}/${x}/${y} (${res.status})`);
  const blob = await res.blob();
  const bmp = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(256, 256);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0);
  const img = ctx.getImageData(0, 0, 256, 256).data;
  const out = new Float32Array(256 * 256);
  for (let i = 0; i < out.length; i++) {
    out[i] = img[i * 4] * 256 + img[i * 4 + 1] + img[i * 4 + 2] / 256 - 32768;
  }
  return out;
}

/** Terreno plano o sintético (para pruebas). */
export class FunctionDem implements HeightSampler {
  constructor(public fn: (p: LatLng) => number, public source = "sintético") {}
  height(p: LatLng) {
    return this.fn(p);
  }
}
