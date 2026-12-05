import type { V2 } from "./path";

/** Índice espacial de los segmentos de la línea central (lazo cerrado) para consultas de cercanía. */
export class SegmentIndex {
  private grid = new Map<number, number[]>();
  private n: number;
  constructor(private pts: V2[], private heights: number[], private cell = 25) {
    this.n = pts.length;
    for (let i = 0; i < this.n; i++) {
      const a = pts[i], b = pts[(i + 1) % this.n];
      const x0 = Math.floor(Math.min(a[0], b[0]) / cell), x1 = Math.floor(Math.max(a[0], b[0]) / cell);
      const z0 = Math.floor(Math.min(a[1], b[1]) / cell), z1 = Math.floor(Math.max(a[1], b[1]) / cell);
      for (let x = x0; x <= x1; x++)
        for (let z = z0; z <= z1; z++) {
          const k = this.key(x, z);
          let arr = this.grid.get(k);
          if (!arr) this.grid.set(k, (arr = []));
          arr.push(i);
        }
    }
  }
  private key(x: number, z: number) {
    return (x + 32768) * 65536 + (z + 32768);
  }
  /** Punto más cercano dentro de maxR. d = Infinity si no hay ninguno. */
  nearest(x: number, z: number, maxR: number): { d: number; h: number; i: number; t: number } {
    const c = this.cell;
    const r = Math.ceil(maxR / c);
    const cx = Math.floor(x / c), cz = Math.floor(z / c);
    let best = Infinity, bh = 0, bi = -1, bt = 0;
    for (let dx = -r; dx <= r; dx++)
      for (let dz = -r; dz <= r; dz++) {
        const arr = this.grid.get(this.key(cx + dx, cz + dz));
        if (!arr) continue;
        for (const i of arr) {
          const a = this.pts[i], b = this.pts[(i + 1) % this.n];
          const ex = b[0] - a[0], ez = b[1] - a[1];
          const l2 = ex * ex + ez * ez;
          let t = l2 > 0 ? ((x - a[0]) * ex + (z - a[1]) * ez) / l2 : 0;
          t = Math.max(0, Math.min(1, t));
          const px = a[0] + ex * t, pz = a[1] + ez * t;
          const d = Math.hypot(x - px, z - pz);
          if (d < best) {
            best = d;
            bi = i;
            bt = t;
            bh = this.heights[i] * (1 - t) + this.heights[(i + 1) % this.n] * t;
          }
        }
      }
    if (best > maxR) return { d: Infinity, h: 0, i: -1, t: 0 };
    return { d: best, h: bh, i: bi, t: bt };
  }
}

/** Punto dentro de polígono (par/impar). */
export function pointInPolygon(x: number, z: number, poly: V2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
