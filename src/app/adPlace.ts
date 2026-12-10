// Dónde cae la publicidad de un paredón (para mostrarla en el mapa y moverla).
import type { AdSpec } from "../core/deco";
import type { LatLng, LocalProjection } from "../core/geo";

type V2 = [number, number];

/** Alto de la franja pintada en cada tipo de muro (igual que en objects.ts). */
const PANEL_H: Record<string, number> = { concrete: 0.82, pitwall: 1.0, tirewall: 0.72 };

function geom(pts: LatLng[], proj: LocalProjection) {
  const P = pts.map((p) => proj.toXZ(p));
  const cum = [0];
  for (let i = 0; i < P.length - 1; i++) cum.push(cum[i] + Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]));
  const at = (d: number): { p: V2; dir: V2 } => {
    let i = 0;
    while (i < P.length - 2 && cum[i + 1] < d) i++;
    const L = cum[i + 1] - cum[i] || 1;
    const t = Math.max(0, Math.min(1, (d - cum[i]) / L));
    const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][1] - P[i][1];
    return { p: [P[i][0] + dx * t, P[i][1] + dz * t], dir: [dx / L, dz / L] };
  };
  return { P, cum, total: cum[cum.length - 1], at };
}

export interface AdPlacement {
  span: LatLng[]; // tramo del muro que ocupa
  at: LatLng; // centro (para arrastrar)
  trackSide: "a" | "b" | null; // qué cara mira a la pista
}

export function adPlacement(pts: LatLng[], wallType: string, ad: AdSpec, proj: LocalProjection, track?: V2[]): AdPlacement {
  const g = geom(pts, proj);
  const len = (PANEL_H[wallType] ?? 0.8) * (ad.aspect ?? 4);
  let s0 = 0, s1 = g.total;
  if (!ad.repeat) {
    const L = Math.min(len, g.total);
    const c = Math.max(L / 2, Math.min(g.total - L / 2, (ad.pos ?? 0.5) * g.total));
    s0 = c - L / 2;
    s1 = c + L / 2;
  }
  const ds = [s0, ...g.cum.filter((d) => d > s0 && d < s1), s1];
  const span = ds.map((d) => proj.toLatLng(...g.at(d).p));
  const mid = g.at((s0 + s1) / 2);
  let trackSide: "a" | "b" | null = null;
  if (track?.length) {
    let best = Infinity, q: V2 = track[0];
    for (const t of track) {
      const d = (t[0] - mid.p[0]) ** 2 + (t[1] - mid.p[1]) ** 2;
      if (d < best) { best = d; q = t; }
    }
    // cara "a" = lado +perp, perp = (-dz, dx) (igual que en objects.ts)
    const perp: V2 = [-mid.dir[1], mid.dir[0]];
    trackSide = (q[0] - mid.p[0]) * perp[0] + (q[1] - mid.p[1]) * perp[1] >= 0 ? "a" : "b";
  }
  return { span, at: proj.toLatLng(...mid.p), trackSide };
}

/** Fracción 0..1 del largo del muro más cercana a un punto (al arrastrar la publicidad). */
export function fractionOnWall(pts: LatLng[], ll: LatLng, proj: LocalProjection): number {
  const g = geom(pts, proj);
  const [x, z] = proj.toXZ(ll);
  let best = Infinity, bestD = 0;
  for (let i = 0; i < g.P.length - 1; i++) {
    const a = g.P[i], b = g.P[i + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2));
    const d = (a[0] + dx * t - x) ** 2 + (a[1] + dz * t - z) ** 2;
    if (d < best) { best = d; bestD = g.cum[i] + t * Math.sqrt(L2); }
  }
  return g.total > 0 ? bestD / g.total : 0.5;
}

/** Tramo de una línea entre dos fracciones del largo (0..1). */
export function spanOnLine(pts: LatLng[], f0: number, f1: number, proj: LocalProjection): LatLng[] {
  const g = geom(pts, proj);
  const s0 = Math.min(f0, f1) * g.total, s1 = Math.max(f0, f1) * g.total;
  const ds = [s0, ...g.cum.filter((d) => d > s0 && d < s1), s1];
  return ds.map((d) => proj.toLatLng(...g.at(d).p));
}

/** Punto de una línea a una fracción del largo (0..1). */
export function pointOnLine(pts: LatLng[], f: number, proj: LocalProjection): LatLng {
  const g = geom(pts, proj);
  return proj.toLatLng(...g.at(Math.max(0, Math.min(1, f)) * g.total).p);
}

/** Dónde cae un punto respecto de una línea: fracción del largo, distancia y lado (+ izquierda, en el sentido en que se dibujó). */
export function locateOnLine(pts: LatLng[], ll: LatLng, proj: LocalProjection): { f: number; d: number; lat: number } {
  const g = geom(pts, proj);
  const [x, z] = proj.toXZ(ll);
  let best = Infinity, bestD = 0, lat = 0;
  for (let i = 0; i < g.P.length - 1; i++) {
    const a = g.P[i], b = g.P[i + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2));
    const px = a[0] + dx * t, pz = a[1] + dz * t;
    const d = Math.hypot(px - x, pz - z);
    if (d < best) {
      best = d;
      bestD = g.cum[i] + t * Math.sqrt(L2);
      const l = Math.sqrt(L2);
      lat = (x - px) * (dz / l) + (z - pz) * (-dx / l); // izquierda = (tz, -tx)
    }
  }
  return { f: g.total > 0 ? bestD / g.total : 0, d: best, lat };
}
