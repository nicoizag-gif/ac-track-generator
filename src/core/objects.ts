// Modelos 3D procedurales para la decoración (formas simples: cajas, prismas, conos).
import type { AdSpec, DecoItem, LinearItem, PointItem, WallItem } from "./deco";
import { adMaterialName, decodeAd } from "./ads";
import type { Rgba } from "./textures";
import type { LocalProjection } from "./geo";
import type { Kn5MeshData } from "./kn5";
import { MeshBuilder } from "./mesh";
import { leftOf, offsetClosed, type V2 } from "./path";

type V3 = [number, number, number];

export interface DecoContext {
  pts: V2[];
  tans: V2[];
  proj: LocalProjection;
  terrainH: (x: number, z: number) => number;
  /** distancia al eje y dirección (unitaria, XZ) hacia el punto más cercano de la pista */
  nearestTrack: (x: number, z: number) => { d: number; dir: V2 };
  edge: number; // semiancho de pista + franja (el mayor, si el ancho cambia)
  edges?: ArrayLike<number>; // semiancho + franja en cada punto de la pista
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Agrupa geometría por material; la colisión va aparte (invisible). */
class Bins {
  private map = new Map<string, MeshBuilder>();
  collision = new MeshBuilder();
  textures = new Map<string, Rgba>();
  /** Material para una publicidad propia; null si no hay imagen válida. */
  ad(spec?: AdSpec): { mat: string; aspect: number } | null {
    if (!spec?.img) return null;
    const img = decodeAd(spec.img);
    if (!img) return null;
    const mat = adMaterialName(spec.img);
    this.textures.set(mat, img);
    return { mat, aspect: img.width / img.height };
  }
  /** Material de un color liso elegido por el usuario (#rrggbb). */
  color(hex: string | undefined, fallback: string): string {
    const m = /^#([0-9a-f]{6})$/i.exec(hex ?? "");
    if (!m) return fallback;
    const name = `col_${m[1].toLowerCase()}`;
    if (!this.textures.has(name)) {
      const v = parseInt(m[1], 16), c = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
      const S = 32, data = new Uint8Array(S * S * 4);
      for (let y = 0; y < S; y++)
        for (let x = 0; x < S; x++) {
          const k = 0.9 + 0.1 * Math.sin((y / S) * Math.PI); // un poco de volumen
          data.set([c[0] * k, c[1] * k, c[2] * k, 255], (y * S + x) * 4);
        }
      this.textures.set(name, { width: S, height: S, data });
    }
    return name;
  }
  get(mat: string) {
    let mb = this.map.get(mat);
    if (!mb) this.map.set(mat, (mb = new MeshBuilder()));
    return mb;
  }
  meshes(): Kn5MeshData[] {
    const out: Kn5MeshData[] = [];
    for (const [mat, mb] of this.map) if (!mb.empty) out.push(mb.toMesh(`OBJ_${mat.toUpperCase()}`, mat));
    if (!this.collision.empty) out.push(this.collision.toMesh("1WALL_SUB1", "concrete", { renderable: false, castShadows: false }));
    return out;
  }
}

/** Cuadrilátero con normal explícita. a b arriba, c d abajo. */
function quad(mb: MeshBuilder, a: V3, b: V3, c: V3, d: V3, n: V3, uv: [number, number, number, number] = [0, 0, 1, 1]) {
  const [u0, v0, u1, v1] = uv;
  const ia = mb.v(a[0], a[1], a[2], u0, v0, n);
  const ib = mb.v(b[0], b[1], b[2], u1, v0, n);
  const ic = mb.v(c[0], c[1], c[2], u0, v1, n);
  const id = mb.v(d[0], d[1], d[2], u1, v1, n);
  mb.quad(ia, ib, ic, id, n);
}

/** Marco local: X derecha, Y arriba, Z adelante (hacia la pista). */
class Frame {
  R: V3;
  F: V3;
  constructor(public o: V3, f: V2) {
    const l = Math.hypot(f[0], f[1]) || 1;
    this.F = [f[0] / l, 0, f[1] / l];
    this.R = [this.F[2], 0, -this.F[0]];
  }
  p(x: number, y: number, z: number): V3 {
    return [this.o[0] + this.R[0] * x + this.F[0] * z, this.o[1] + y, this.o[2] + this.R[2] * x + this.F[2] * z];
  }
  d(x: number, y: number, z: number): V3 {
    return [this.R[0] * x + this.F[0] * z, y, this.R[2] * x + this.F[2] * z];
  }
}

/** Caja en coordenadas locales (sin cara inferior). uvm = metros por repetición de textura. */
function box(mb: MeshBuilder, fr: Frame, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, uvm = 1) {
  const P = (x: number, y: number, z: number) => fr.p(x, y, z);
  const w = (x1 - x0) / uvm, h = (y1 - y0) / uvm, dpt = (z1 - z0) / uvm;
  quad(mb, P(x0, y1, z1), P(x1, y1, z1), P(x0, y0, z1), P(x1, y0, z1), fr.d(0, 0, 1), [0, 0, w, h]); // frente
  quad(mb, P(x1, y1, z0), P(x0, y1, z0), P(x1, y0, z0), P(x0, y0, z0), fr.d(0, 0, -1), [0, 0, w, h]); // atrás
  quad(mb, P(x0, y1, z0), P(x0, y1, z1), P(x0, y0, z0), P(x0, y0, z1), fr.d(-1, 0, 0), [0, 0, dpt, h]); // izq
  quad(mb, P(x1, y1, z1), P(x1, y1, z0), P(x1, y0, z1), P(x1, y0, z0), fr.d(1, 0, 0), [0, 0, dpt, h]); // der
  quad(mb, P(x0, y1, z0), P(x1, y1, z0), P(x0, y1, z1), P(x1, y1, z1), [0, 1, 0], [0, 0, w, dpt]); // techo
}

/** Prisma vertical (cilindro facetado) con tapa. */
function prism(mb: MeshBuilder, fr: Frame, cx: number, cz: number, y0: number, y1: number, r: number, seg = 8, uRep = 1) {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
    const A = (a: number, y: number) => fr.p(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r);
    quad(mb, A(a0, y1), A(a1, y1), A(a0, y0), A(a1, y0), fr.d(Math.cos(am), 0, Math.sin(am)), [(i / seg) * uRep, 0, ((i + 1) / seg) * uRep, 1]);
    const c = fr.p(cx, y1, cz);
    const ic = mb.v(c[0], c[1], c[2], 0.5, 0.5, [0, 1, 0]);
    const p0 = A(a0, y1), p1 = A(a1, y1);
    const i0 = mb.v(p0[0], p0[1], p0[2], 0.5 + Math.cos(a0) * 0.5, 0.5 + Math.sin(a0) * 0.5, [0, 1, 0]);
    const i1 = mb.v(p1[0], p1[1], p1[2], 0.5 + Math.cos(a1) * 0.5, 0.5 + Math.sin(a1) * 0.5, [0, 1, 0]);
    mb.tri(ic, i0, i1, [0, 1, 0]);
  }
}

/** Cono (copa de árbol). */
function cone(mb: MeshBuilder, fr: Frame, y0: number, h: number, r: number, seg = 7) {
  const apex = fr.p(0, y0 + h, 0);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
    const p0 = fr.p(Math.cos(a0) * r, y0, Math.sin(a0) * r), p1 = fr.p(Math.cos(a1) * r, y0, Math.sin(a1) * r);
    const nd = fr.d(Math.cos(am) * h, r, Math.sin(am) * h);
    const l = Math.hypot(nd[0], nd[1], nd[2]);
    const n: V3 = [nd[0] / l, nd[1] / l, nd[2] / l];
    const ia = mb.v(apex[0], apex[1], apex[2], 0.5, 0, n);
    const i0 = mb.v(p0[0], p0[1], p0[2], 0, 1, n);
    const i1 = mb.v(p1[0], p1[1], p1[2], 1, 1, n);
    mb.tri(ia, i0, i1, n);
    // base (para que no se vea hueco desde abajo)
    const c = fr.p(0, y0, 0);
    const ic = mb.v(c[0], c[1], c[2], 0.5, 0.5, [0, -1, 0]);
    const j0 = mb.v(p0[0], p0[1], p0[2], 0, 0, [0, -1, 0]);
    const j1 = mb.v(p1[0], p1[1], p1[2], 1, 0, [0, -1, 0]);
    mb.tri(ic, j0, j1, [0, -1, 0]);
  }
}

/**
 * Pared de colisión: caja delgada (0,4 m) con todas las caras hacia afuera.
 * Assetto Corsa ignora paredes de doble cara y las que miran hacia adentro.
 */
export function collisionStrip(mb: MeshBuilder, A: V3, B: V3, y0A: number, y1A: number, y0B: number, y1B: number, t = 0.2) {
  const dx = B[0] - A[0], dz = B[2] - A[2], l = Math.hypot(dx, dz) || 1;
  const nx = -dz / l, nz = dx / l;
  const P = (p: V3, s: number, y: number): V3 => [p[0] + nx * s * t, y, p[2] + nz * s * t];
  for (const s of [1, -1]) {
    quad(mb, P(A, s, y1A), P(B, s, y1B), P(A, s, y0A), P(B, s, y0B), [nx * s, 0, nz * s]);
  }
  quad(mb, P(A, 1, y1A), P(B, 1, y1B), P(A, -1, y1A), P(B, -1, y1B), [0, 1, 0]);
  // tapas en los extremos
  const ux = dx / l, uz = dz / l;
  quad(mb, P(A, -1, y1A), P(A, 1, y1A), P(A, -1, y0A), P(A, 1, y0A), [-ux, 0, -uz]);
  quad(mb, P(B, 1, y1B), P(B, -1, y1B), P(B, 1, y0B), P(B, -1, y0B), [ux, 0, uz]);
}

/** Pared vertical de dos caras entre dos puntos (para colisión o paneles finos). */
function wall2(mb: MeshBuilder, A: V3, B: V3, yA0: number, yA1: number, yB0: number, yB1: number, uv: [number, number, number, number], both = true) {
  const dx = B[0] - A[0], dz = B[2] - A[2], l = Math.hypot(dx, dz) || 1;
  const n: V3 = [-dz / l, 0, dx / l];
  quad(mb, [A[0], yA1, A[2]], [B[0], yB1, B[2]], [A[0], yA0, A[2]], [B[0], yB0, B[2]], n, uv);
  if (both) quad(mb, [B[0], yB1, B[2]], [A[0], yA1, A[2]], [B[0], yB0, B[2]], [A[0], yA0, A[2]], [-n[0], 0, -n[2]], [uv[2], uv[1], uv[0], uv[3]]);
}

/** Banda maciza (muro) a lo largo de una polilínea: dos caras laterales + tapa + extremos. */
function solidStrip(mb: MeshBuilder, P: V3[], width: number, height: number, uvm: number) {
  const n = P.length;
  const perp: V2[] = P.map((_, i) => {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1;
    return [-dz / l, dx / l];
  });
  const L = (i: number, s: number, y: number): V3 => [P[i][0] + perp[i][0] * s * width / 2, P[i][1] + y, P[i][2] + perp[i][1] * s * width / 2];
  let cum = 0;
  for (let i = 0; i < n - 1; i++) {
    const seg = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][2] - P[i][2]);
    const u0 = cum / uvm, u1 = (cum + seg) / uvm;
    cum += seg;
    for (const s of [1, -1]) {
      const nn: V3 = [perp[i][0] * s, 0, perp[i][1] * s];
      const a = L(i, s, height), b = L(i + 1, s, height), c = L(i, s, -0.6), d = L(i + 1, s, -0.6);
      quad(mb, a, b, c, d, nn, [u0, 0, u1, (height + 0.6) / height]);
    }
    quad(mb, L(i, 1, height), L(i + 1, 1, height), L(i, -1, height), L(i + 1, -1, height), [0, 1, 0], [u0, 0, u1, width / uvm]);
  }
  for (const [i, j] of [[0, 1], [n - 1, n - 2]]) {
    const dx = P[i][0] - P[j][0], dz = P[i][2] - P[j][2], l = Math.hypot(dx, dz) || 1;
    quad(mb, L(i, -1, height), L(i, 1, height), L(i, -1, -0.6), L(i, 1, -0.6), [dx / l, 0, dz / l], [0, 0, width / uvm, 1]);
  }
}

/**
 * Publicidad pintada sobre las caras de un muro (apenas separada para que no parpadee).
 * Una sola vez centrada en `pos` (0..1 del largo), o repetida a lo largo de todo el muro.
 * Del lado -perp se recorre al revés para que se lea bien.
 */
function adStrip(mb: MeshBuilder, P: V3[], width: number, y0: number, y1: number, panelLen: number, spec: AdSpec) {
  const n = P.length;
  const perp: V2[] = P.map((_, i) => {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1;
    return [-dz / l, dx / l];
  });
  const cum = [0];
  for (let i = 0; i < n - 1; i++) cum.push(cum[i] + Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][2] - P[i][2]));
  const total = cum[n - 1];
  if (total < 0.5) return;
  const off = width / 2 + 0.012;
  /** punto sobre la cara `s` a la distancia `d` del inicio */
  const at = (d: number, s: number, y: number): V3 => {
    let i = 0;
    while (i < n - 2 && cum[i + 1] < d) i++;
    const t = Math.max(0, Math.min(1, (d - cum[i]) / (cum[i + 1] - cum[i] || 1)));
    const px = P[i][0] + (P[i + 1][0] - P[i][0]) * t, pz = P[i][2] + (P[i + 1][2] - P[i][2]) * t, py = P[i][1] + (P[i + 1][1] - P[i][1]) * t;
    let qx = perp[i][0] + (perp[i + 1][0] - perp[i][0]) * t, qz = perp[i][1] + (perp[i + 1][1] - perp[i][1]) * t;
    const l = Math.hypot(qx, qz) || 1;
    qx /= l; qz /= l;
    return [px + qx * s * off, py + y, pz + qz * s * off];
  };
  const nrm = (d: number, s: number): V3 => {
    let i = 0;
    while (i < n - 2 && cum[i + 1] < d) i++;
    return [perp[i][0] * s, 0, perp[i][1] * s];
  };
  // tramo que ocupa la publicidad [s0, s1] y cómo se mapea u
  let s0: number, s1: number, uOf: (d: number) => number;
  if (spec.repeat) {
    s0 = 0; s1 = total;
    const k = Math.max(1, Math.round(total / panelLen)) / total; // paneles enteros
    uOf = (d) => d * k;
  } else {
    const L = Math.min(panelLen, total);
    const c = Math.max(L / 2, Math.min(total - L / 2, (spec.pos ?? 0.5) * total));
    s0 = c - L / 2; s1 = c + L / 2;
    uOf = (d) => (d - s0) / L;
  }
  // cortes: bordes del tramo + vértices del muro que caen adentro
  const cuts = [s0, ...cum.filter((d) => d > s0 + 1e-3 && d < s1 - 1e-3), s1];
  const side = spec.side ?? "both";
  for (let j = 0; j < cuts.length - 1; j++) {
    const da = cuts[j], db = cuts[j + 1];
    const mid = (da + db) / 2;
    // lado +perp ("a"): de izquierda a derecha para el que mira, u crece con la distancia
    if (side !== "b") quad(mb, at(da, 1, y1), at(db, 1, y1), at(da, 1, y0), at(db, 1, y0), nrm(mid, 1), [uOf(da), 0, uOf(db), 1]);
    // lado -perp ("b"): se recorre al revés
    if (side !== "a") {
      const ua = spec.repeat ? uOf(total - da) : 1 - uOf(da), ub = spec.repeat ? uOf(total - db) : 1 - uOf(db);
      quad(mb, at(db, -1, y1), at(da, -1, y1), at(db, -1, y0), at(da, -1, y0), nrm(mid, -1), [ub, 0, ua, 1]);
    }
  }
}

function linearPolyline(ctx: DecoContext, it: LinearItem): V3[] {
  const n = ctx.pts.length;
  const E = ctx.edges;
  const off = offsetClosed(ctx.pts, ctx.tans, E ? Array.from(E, (e) => it.side * Math.max(e + 0.5, it.offset)) : it.side * Math.max(ctx.edge + 0.5, it.offset));
  const i0 = Math.round(it.f0 * n) % n;
  const i1 = Math.round(it.f1 * n) % n;
  const count = (i1 - i0 + n) % n;
  const out: V3[] = [];
  for (let k = 0; k <= count; k++) {
    const p = off[(i0 + k) % n];
    out.push([p[0], ctx.terrainH(p[0], p[1]), p[1]]);
  }
  return out;
}

function buildLinear(b: Bins, ctx: DecoContext, it: LinearItem) {
  // herramientas y superficies: se resuelven en build.ts, acá no se construye nada
  if (["pitlane", "nokerb", "addkerb", "noline", "centerline", "bank", "width"].includes(it.type)) return;
  buildAlong(b, ctx, it.type, linearPolyline(ctx, it));
}

/** Polilínea a partir de los puntos del usuario (tramos rectos, remuestreados cada 2 m, apoyados en el terreno). */
function wallPolyline(ctx: DecoContext, it: WallItem): V3[] {
  const P = it.pts.map((q) => ctx.proj.toXZ(q));
  const out: V3[] = [];
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i], b = P[i + 1];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const k = Math.max(1, Math.ceil(L / 2));
    for (let j = i === 0 ? 0 : 1; j <= k; j++) {
      const x = a[0] + ((b[0] - a[0]) * j) / k, z = a[1] + ((b[1] - a[1]) * j) / k;
      out.push([x, ctx.terrainH(x, z), z]);
    }
  }
  return out;
}

function buildAlong(b: Bins, ctx: DecoContext, type: string, P: V3[], flip = false, adSpec?: AdSpec) {
  if (P.length < 2) return;
  const decorative = ["pitrow", "standrow", "tentrow", "bleacherrow", "motorhomerow", "mhrow", "busrow", "truckrow", "carrow", "crowdrow", "nokerb", "addkerb"].includes(type);
  if (type === "nokerb" || type === "addkerb") return;
  let cum = 0;
  const col = b.collision;
  for (let i = 0; i < P.length - 1; i++) {
    const A = P[i], B = P[i + 1];
    const seg = Math.hypot(B[0] - A[0], B[2] - A[2]);
    if (seg < 1e-3) continue;
    const u0 = cum, u1 = cum + seg;
    cum += seg;
    if (decorative) continue; // decorativos: sin colisión
    const top = type === "fence" ? 3.2 : type === "pitwall" ? 4.1 : type === "guardrail" ? 1.2 : type === "tirerow" ? 0.9 : 1.3;
    collisionStrip(col, A, B, A[1] - 0.6, A[1] + top, B[1] - 0.6, B[1] + top);
    if (type === "guardrail") {
      wall2(b.get("metal"), A, B, A[1] + 0.45, A[1] + 0.8, B[1] + 0.45, B[1] + 0.8, [u0 / 4, 0, u1 / 4, 1]);
      if (i % 2 === 0) box(b.get("metal"), new Frame(A, [B[0] - A[0], B[2] - A[2]]), -0.06, -0.4, -0.06, 0.06, 0.78, 0.06);
    } else if (type === "fence") {
      wall2(b.get("fence"), A, B, A[1], A[1] + 3, B[1], B[1] + 3, [u0 / 1.5, 0, u1 / 1.5, 2]);
      if (i % 3 === 0) box(b.get("metal"), new Frame(A, [B[0] - A[0], B[2] - A[2]]), -0.05, -0.4, -0.05, 0.05, 3.1, 0.05);
    } else if (type === "pitwall") {
      wall2(b.get("fence"), A, B, A[1] + 1.2, A[1] + 4, B[1] + 1.2, B[1] + 4, [u0 / 1.5, 0, u1 / 1.5, 2 * 2.8 / 3]);
      if (i % 3 === 0) box(b.get("metal"), new Frame([A[0], A[1] + 1.2, A[2]], [B[0] - A[0], B[2] - A[2]]), -0.05, 0, -0.05, 0.05, 2.9, 0.05);
    } else if (type === "farmfence") {
      for (const y of [0.35, 0.72, 1.08]) wall2(b.get("wood"), A, B, A[1] + y - 0.06, A[1] + y + 0.06, B[1] + y - 0.06, B[1] + y + 0.06, [u0 / 2, 0, u1 / 2, 0.1]);
    }
  }
  if (type === "farmfence") {
    // postes cada ~2,5 m (y en cada esquina)
    let acc = 2.5;
    for (let i = 0; i < P.length; i++) {
      if (i > 0) acc += Math.hypot(P[i][0] - P[i - 1][0], P[i][2] - P[i - 1][2]);
      if (acc < 2.4 && i !== P.length - 1) continue;
      acc = 0;
      const d = P[Math.min(i + 1, P.length - 1)], c = P[Math.max(i - 1, 0)];
      box(b.get("wood"), new Frame(P[i], [d[0] - c[0], d[2] - c[2]]), -0.07, -0.4, -0.07, 0.07, 1.25, 0.07);
    }
  }
  if (type === "concrete") solidStrip(b.get("concrete"), P, 0.6, 1.0, 2);
  if (type === "pitwall") {
    solidStrip(b.get("concrete"), P, 0.5, 1.2, 2);
    // caño arriba del muro
    for (let i = 0; i < P.length - 1; i++) wall2(b.get("metal"), P[i], P[i + 1], P[i][1] + 3.95, P[i][1] + 4.05, P[i + 1][1] + 3.95, P[i + 1][1] + 4.05, [0, 0, 1, 0.1]);
  }
  if (type === "tirewall") solidStrip(b.get("tires"), P, 1.1, 0.9, 1.2);
  const ad = (type === "concrete" || type === "pitwall" || type === "tirewall") ? b.ad(adSpec) : null;
  if (ad) {
    const [w, y0, y1] = type === "concrete" ? [0.6, 0.1, 0.92] : type === "pitwall" ? [0.5, 0.12, 1.12] : [1.1, 0.12, 0.84];
    adStrip(b.get(ad.mat), P, w, y0, y1, (y1 - y0) * ad.aspect, adSpec!);
  }
  if (type === "mhrow") parkedRow(ctx, P, 3.6, flip, (fr) => motorhome(b, fr));
  if (type === "busrow") parkedRow(ctx, P, 3.8, flip, (fr, k) => bus(b, fr, k));
  if (type === "truckrow") parkedRow(ctx, P, 4.0, flip, (fr, k) => truck(b, fr, k));
  if (type === "carrow") carRow(b, ctx, P, flip);
  if (type === "crowdrow") crowdRow(b, ctx, P, flip);
  if (type === "motorhomerow") moduleRow(b, ctx, P, 10, (fr) => motorhome(b, fr));
  if (type === "bleacherrow") moduleRow(b, ctx, P, 8.4, (fr) => bleacher(b, fr, 4));
  if (type === "tirerow") moduleRow(b, ctx, P, 0.62, (fr, k) => tireStack(b, fr, k));
  if (type === "tentrow") moduleRow(b, ctx, P, 4.3, (fr, k) => tent(b, fr, k));
  if (type === "pitrow") moduleRow(b, ctx, P, 8, (fr) => garage(b, fr, 8));
  if (type === "standrow") moduleRow(b, ctx, P, 15.5, (fr) => grandstand(b, fr, 7.5));
}

function facing(ctx: DecoContext, it: PointItem, x: number, z: number): V2 {
  if (it.yaw != null) {
    const a = (it.yaw * Math.PI) / 180;
    return [Math.sin(a), -Math.cos(a)]; // 0° = norte, 90° = este
  }
  return ctx.nearestTrack(x, z).dir;
}

function tree(b: Bins, ctx: DecoContext, x: number, z: number, r: () => number) {
  const s = 0.75 + r() * 0.6;
  const fr = new Frame([x, ctx.terrainH(x, z), z], [r() - 0.5, r() - 0.5]);
  box(b.get("bark"), fr, -0.2 * s, -0.5, -0.2 * s, 0.2 * s, 2.6 * s, 0.2 * s);
  cone(b.get("foliage"), fr, 1.8 * s, 4.6 * s, 2.5 * s);
  cone(b.get("foliage"), fr, 4.3 * s, 3.6 * s, 1.8 * s);
}

function grandstand(b: Bins, fr: Frame, W: number) {
  const R = 10, D = 0.9, H = 0.55;
  for (let k = 0; k < R; k++) {
    const zf = -k * D, zb = -(k + 1) * D, y0 = k === 0 ? -1.5 : k * H, y1 = (k + 1) * H;
    quad(b.get("seats"), fr.p(-W, y1, zf), fr.p(W, y1, zf), fr.p(-W, y0, zf), fr.p(W, y0, zf), fr.d(0, 0, 1), [0, 0, 2 * W, 1]);
    quad(b.get("concrete"), fr.p(-W, y1, zb), fr.p(W, y1, zb), fr.p(-W, y1, zf), fr.p(W, y1, zf), [0, 1, 0], [0, 0, (2 * W) / 3, D / 3]);
    quad(b.get("concrete"), fr.p(-W, y1, zb), fr.p(-W, y1, zf), fr.p(-W, -1.5, zb), fr.p(-W, -1.5, zf), fr.d(-1, 0, 0), [0, 0, D / 3, (y1 + 1.5) / 3]);
    quad(b.get("concrete"), fr.p(W, y1, zf), fr.p(W, y1, zb), fr.p(W, -1.5, zf), fr.p(W, -1.5, zb), fr.d(1, 0, 0), [0, 0, D / 3, (y1 + 1.5) / 3]);
  }
  const back = -R * D, top = R * H;
  quad(b.get("concrete"), fr.p(W, top, back), fr.p(-W, top, back), fr.p(W, -1.5, back), fr.p(-W, -1.5, back), fr.d(0, 0, -1), [0, 0, (2 * W) / 3, (top + 1.5) / 3]);
  box(b.get("metal"), fr, -W - 0.3, top + 3, back - 0.4, W + 0.3, top + 3.3, 1.2, 4);
  for (const px of [-W + 0.3, 0, W - 0.3]) box(b.get("metal"), fr, px - 0.15, top, back - 0.3, px + 0.15, top + 3, back);
}

/** Tribuna de tablones (ancho 2W): 5 escalones de madera sobre caños, sin techo, abierta por abajo. */
function bleacher(b: Bins, fr: Frame, W: number) {
  const R = 5, rise = 0.45, depth = 0.75;
  const wood = b.get("wood"), metal = b.get("metal");
  for (let k = 0; k < R; k++) {
    const y = (k + 1) * rise, zf = -k * depth;
    box(wood, fr, -W, y - 0.05, zf - 0.38, W, y, zf - 0.05, 2); // asiento
    if (k > 0) box(wood, fr, -W, k * rise - 0.04, zf - 0.02, W, k * rise, zf + 0.33, 2); // tablón para los pies
  }
  const back = -R * depth, top = R * rise;
  for (let x = -W; x <= W + 1e-6; x += 2) {
    for (let k = 0; k < R; k++) {
      const zf = -k * depth;
      box(metal, fr, x - 0.04, -0.3, zf - 0.25, x + 0.04, (k + 1) * rise - 0.05, zf - 0.17); // patas
    }
    box(metal, fr, x - 0.03, top, back + 0.05, x + 0.03, top + 0.9, back + 0.11); // baranda: parante
  }
  box(metal, fr, -W, top + 0.85, back + 0.04, W, top + 0.92, back + 0.12); // baranda: caño
}

/** Motorhome de ~8 m, de costado a la pista (el lado de la puerta mira a la pista). */
function motorhome(b: Bins, fr: Frame) {
  const W = b.get("white"), D = b.get("dark");
  box(W, fr, -4, 0.55, -2.45, 3.1, 3.3, 0); // casa
  box(W, fr, 3.1, 0.55, -2.45, 4, 2.4, 0); // cabina
  box(W, fr, 2.4, 2.4, -2.45, 3.4, 3.3, 0); // capuchino
  quad(D, fr.p(4.01, 2.25, -0.2), fr.p(4.01, 2.25, -2.25), fr.p(4.01, 1.5, -0.2), fr.p(4.01, 1.5, -2.25), fr.d(1, 0, 0)); // parabrisas
  quad(D, fr.p(-3.6, 2.6, 0.01), fr.p(2.6, 2.6, 0.01), fr.p(-3.6, 1.9, 0.01), fr.p(2.6, 1.9, 0.01), fr.d(0, 0, 1)); // ventanas
  quad(D, fr.p(0.6, 2.4, 0.015), fr.p(1.4, 2.4, 0.015), fr.p(0.6, 0.65, 0.015), fr.p(1.4, 0.65, 0.015), fr.d(0, 0, 1)); // puerta
  quad(b.get("red"), fr.p(-4, 1.45, 0.012), fr.p(4, 1.45, 0.012), fr.p(-4, 1.25, 0.012), fr.p(4, 1.25, 0.012), fr.d(0, 0, 1)); // franja
  for (const x of [-2.6, 2.7]) for (const z of [-2.5, 0.05]) box(D, fr, x - 0.42, -0.2, z - 0.12, x + 0.42, 0.85, z + 0.12); // ruedas
}

/** Colectivo de 12 m (largo sobre X, puerta del lado +Z). */
function bus(b: Bins, fr: Frame, seed: number) {
  const body = b.get(["white", "seats", "red", "yellow"][seed % 4]), D = b.get("dark");
  box(body, fr, -6, 0.45, -2.55, 6, 3.2, 0);
  quad(D, fr.p(-5.6, 2.8, 0.01), fr.p(4.6, 2.8, 0.01), fr.p(-5.6, 1.6, 0.01), fr.p(4.6, 1.6, 0.01), fr.d(0, 0, 1)); // ventanillas
  quad(D, fr.p(6.01, 2.9, -0.15), fr.p(6.01, 2.9, -2.4), fr.p(6.01, 1.2, -0.15), fr.p(6.01, 1.2, -2.4), fr.d(1, 0, 0)); // parabrisas
  quad(D, fr.p(4.8, 2.8, 0.015), fr.p(5.8, 2.8, 0.015), fr.p(4.8, 0.5, 0.015), fr.p(5.8, 0.5, 0.015), fr.d(0, 0, 1)); // puerta
  for (const x of [-3.8, 3.9]) for (const z of [-2.6, 0.05]) box(D, fr, x - 0.5, -0.2, z - 0.12, x + 0.5, 1.0, z + 0.12);
}

/** Camión de equipo: tractor + semirremolque (~16 m), color según el equipo. */
function truck(b: Bins, fr: Frame, seed: number) {
  const team = b.get(["red", "seats", "white", "yellow"][seed % 4]), D = b.get("dark"), W = b.get("white");
  box(team, fr, -8.2, 1.1, -2.55, 5.4, 4.0, 0); // semirremolque
  quad(W, fr.p(-7.8, 3.4, 0.01), fr.p(5.0, 3.4, 0.01), fr.p(-7.8, 3.1, 0.01), fr.p(5.0, 3.1, 0.01), fr.d(0, 0, 1)); // franja
  box(team, fr, 5.8, 0.6, -2.5, 8.2, 3.6, -0.05); // cabina
  quad(D, fr.p(8.21, 3.3, -0.25), fr.p(8.21, 3.3, -2.3), fr.p(8.21, 2.2, -0.25), fr.p(8.21, 2.2, -2.3), fr.d(1, 0, 0)); // parabrisas
  box(D, fr, 5.4, 0.9, -2.3, 5.8, 1.4, -0.25); // enganche
  for (const x of [-6.8, -5.5, -4.2, 6.9, 4.2]) for (const z of [-2.6, 0.05]) box(D, fr, x - 0.5, -0.2, z - 0.12, x + 0.5, 1.0, z + 0.12);
}

/** Baño químico (1,2 x 1,2 m), puerta hacia +Z. */
function toilet(b: Bins, fr: Frame, x: number) {
  box(b.get("seats"), fr, x - 0.6, -0.2, -0.6, x + 0.6, 2.25, 0.6);
  box(b.get("white"), fr, x - 0.65, 2.25, -0.65, x + 0.65, 2.4, 0.65);
  quad(b.get("white"), fr.p(x - 0.15, 1.95, 0.61), fr.p(x + 0.15, 1.95, 0.61), fr.p(x - 0.15, 1.75, 0.61), fr.p(x + 0.15, 1.75, 0.61), fr.d(0, 0, 1)); // cartel
  quad(b.get("dark"), fr.p(x + 0.32, 1.1, 0.61), fr.p(x + 0.42, 1.1, 0.61), fr.p(x + 0.32, 0.95, 0.61), fr.p(x + 0.42, 0.95, 0.61), fr.d(0, 0, 1)); // manija
}

function toiletBlock(b: Bins, fr: Frame) {
  box(b.get("white"), fr, -6, -1, -5, 6, 3.2, 0, 4);
  box(b.get("concrete"), fr, -6.4, 3.2, -5.4, 6.4, 3.45, 1.2, 4);
  quad(b.get("seats"), fr.p(-6, 2.95, 0.01), fr.p(6, 2.95, 0.01), fr.p(-6, 2.65, 0.01), fr.p(6, 2.65, 0.01), fr.d(0, 0, 1)); // franja
  for (const x of [-4.5, -1.5, 1.5, 4.5]) quad(b.get("dark"), fr.p(x - 0.5, 2.1, 0.02), fr.p(x + 0.5, 2.1, 0.02), fr.p(x - 0.5, 0, 0.02), fr.p(x + 0.5, 0, 0.02), fr.d(0, 0, 1));
}

/** Cono de tránsito. */
function trafficCone(b: Bins, fr: Frame) {
  box(b.get("orange"), fr, -0.2, -0.05, -0.2, 0.2, 0.03, 0.2);
  cone(b.get("orange"), fr, 0.03, 0.68, 0.16, 8);
}

/** Vehículos estacionados costado con costado a lo largo de una línea (largo perpendicular a la fila). */
function parkedRow(ctx: DecoContext, P: V3[], spacing: number, flip: boolean, build: (fr: Frame, k: number) => void) {
  const cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][2] - P[i - 1][2]));
  const total = cum[cum.length - 1];
  const count = Math.max(1, Math.floor(total / spacing) + 1);
  const start = (total - (count - 1) * spacing) / 2;
  let j = 0;
  for (let k = 0; k < count; k++) {
    const s = start + k * spacing;
    while (j < P.length - 2 && cum[j + 1] < s) j++;
    const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
    const x = P[j][0] + (P[j + 1][0] - P[j][0]) * t, z = P[j][2] + (P[j + 1][2] - P[j][2]) * t;
    const dx = P[j + 1][0] - P[j][0], dz = P[j + 1][2] - P[j][2];
    const f: V2 = flip ? [-dx, -dz] : [dx, dz];
    build(new Frame([x, ctx.terrainH(x, z), z], f), k);
  }
}

// ---------- Autos estacionados ----------
const CAR_COLORS = ["#e8e8e8", "#1b1b1b", "#9ea3a8", "#5c6166", "#b71c1c", "#0d47a1", "#f2f2ee", "#2e3a46", "#7b1f1f", "#c9b79c", "#1f5f3a", "#e0e0e0"];

/** Sedán (largo sobre X, ancho centrado en Z). */
function sedan(b: Bins, fr: Frame, hex: string) {
  const body = b.get(b.color(hex, "white")), D = b.get("dark"), hw = 0.88;
  box(body, fr, -2.3, 0.32, -hw, 2.3, 0.92, hw); // carrocería
  box(body, fr, -1.25, 0.92, -hw + 0.08, 0.85, 1.42, hw - 0.08); // habitáculo
  quad(D, fr.p(0.86, 1.38, hw - 0.12), fr.p(0.86, 1.38, -hw + 0.12), fr.p(0.86, 0.95, hw - 0.12), fr.p(0.86, 0.95, -hw + 0.12), fr.d(1, 0, 0)); // parabrisas
  quad(D, fr.p(-1.26, 1.38, -hw + 0.12), fr.p(-1.26, 1.38, hw - 0.12), fr.p(-1.26, 0.95, -hw + 0.12), fr.p(-1.26, 0.95, hw - 0.12), fr.d(-1, 0, 0)); // luneta
  for (const sg of [-1, 1]) {
    const z = sg * (hw - 0.07);
    const q = (x0: number, x1: number) => (sg > 0 ? quad(D, fr.p(x0, 1.36, z), fr.p(x1, 1.36, z), fr.p(x0, 0.97, z), fr.p(x1, 0.97, z), fr.d(0, 0, 1)) : quad(D, fr.p(x1, 1.36, z), fr.p(x0, 1.36, z), fr.p(x1, 0.97, z), fr.p(x0, 0.97, z), fr.d(0, 0, -1)));
    q(-1.15, -0.2);
    q(-0.12, 0.78);
  }
  box(b.get(b.color("#fff3c4", "white")), fr, 2.3, 0.62, -hw + 0.1, 2.32, 0.78, -hw + 0.4); // faros
  box(b.get(b.color("#fff3c4", "white")), fr, 2.3, 0.62, hw - 0.4, 2.32, 0.78, hw - 0.1);
  box(b.get("red"), fr, -2.32, 0.7, -hw + 0.1, -2.3, 0.85, -hw + 0.4); // luces traseras
  box(b.get("red"), fr, -2.32, 0.7, hw - 0.4, -2.3, 0.85, hw - 0.1);
  wheels4(b, fr, [-1.45, 1.45], hw, 0.32);
  box(b.collision, fr, -2.3, 0, -hw, 2.3, 1.42, hw);
}

/** Pickup doble cabina (sin equipo). */
function pickup(b: Bins, fr: Frame, hex: string) {
  const body = b.get(b.color(hex, "white")), D = b.get("dark"), hw = 0.93;
  box(body, fr, 1.2, 0.5, -hw, 2.65, 1.12, hw);
  box(body, fr, -0.6, 0.5, -hw, 1.2, 1.8, hw);
  box(body, fr, -2.65, 0.5, -hw, -0.6, 1.05, hw);
  box(D, fr, -2.55, 1.0, -hw + 0.08, -0.65, 1.06, hw - 0.08);
  quad(D, fr.p(1.21, 1.7, hw - 0.08), fr.p(1.21, 1.7, -hw + 0.08), fr.p(1.21, 1.18, hw - 0.08), fr.p(1.21, 1.18, -hw + 0.08), fr.d(1, 0, 0));
  for (const sg of [-1, 1]) {
    const z = sg * (hw + 0.01);
    const q = (x0: number, x1: number) => (sg > 0 ? quad(D, fr.p(x0, 1.72, z), fr.p(x1, 1.72, z), fr.p(x0, 1.25, z), fr.p(x1, 1.25, z), fr.d(0, 0, 1)) : quad(D, fr.p(x1, 1.72, z), fr.p(x0, 1.72, z), fr.p(x1, 1.25, z), fr.p(x0, 1.25, z), fr.d(0, 0, -1)));
    q(-0.5, 0.3);
    q(0.38, 1.12);
  }
  box(b.get("metal"), fr, 2.65, 0.45, -hw + 0.05, 2.75, 0.7, hw - 0.05); // paragolpes
  wheels4(b, fr, [-1.7, 1.75], hw, 0.38);
  box(b.collision, fr, -2.65, 0, -hw, 2.65, 1.8, hw);
}

/** Moto parada (largo sobre X), con un poquito de inclinación sobre el pie. */
function moto(b: Bins, fr0: Frame, hex: string, z: number) {
  const fr = new Frame(fr0.p(0, 0, z), [fr0.F[0], fr0.F[2]]);
  const body = b.get(b.color(hex, "red")), D = b.get("dark"), M = b.get("metal");
  for (const x of [-0.72, 0.72]) box(D, fr, x - 0.32, 0, -0.06, x + 0.32, 0.64, 0.06); // ruedas
  box(M, fr, 0.55, 0.3, -0.03, 0.85, 1.0, 0.03); // horquilla
  box(body, fr, -0.35, 0.55, -0.16, 0.6, 0.95, 0.16); // tanque y motor
  box(D, fr, -0.85, 0.85, -0.14, 0.0, 0.98, 0.14); // asiento
  box(body, fr, -0.95, 0.7, -0.1, -0.6, 0.88, 0.1); // cola
  box(M, fr, 0.75, 1.0, -0.38, 0.82, 1.05, 0.38); // manubrio
  box(D, fr, -0.2, 0.25, -0.12, 0.35, 0.55, 0.12); // motor
}

/** Fila de autos estacionados de trompa, mezclados: sedanes, pickups y grupos de motos. */
function carRow(b: Bins, ctx: DecoContext, P: V3[], flip: boolean) {
  const cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][2] - P[i - 1][2]));
  const total = cum[cum.length - 1];
  const r = rng(Math.round(P[0][0] * 7 + P[0][2] * 13) & 0xffff);
  let s = 1.4, j = 0;
  while (s < total - 1.2) {
    const kind = r() < 0.48 ? "sedan" : r() < 0.7 ? "pickup" : "motos";
    const slot = kind === "pickup" ? 2.9 : 2.7; // ancho del lugar
    const at = s + slot / 2 - 1.35;
    if (at > total - 1.2) break;
    while (j < P.length - 2 && cum[j + 1] < at) j++;
    const t = (at - cum[j]) / (cum[j + 1] - cum[j] || 1);
    const x = P[j][0] + (P[j + 1][0] - P[j][0]) * t, z = P[j][2] + (P[j + 1][2] - P[j][2]) * t;
    const dx = P[j + 1][0] - P[j][0], dz = P[j + 1][2] - P[j][2];
    const fr = new Frame([x, ctx.terrainH(x, z), z], flip ? [-dx, -dz] : [dx, dz]);
    const col = CAR_COLORS[Math.floor(r() * CAR_COLORS.length)];
    if (r() > 0.12) {
      // a veces queda un lugar vacío
      if (kind === "sedan") sedan(b, fr, col);
      else if (kind === "pickup") pickup(b, fr, col);
      else {
        const nm = 2 + Math.floor(r() * 2);
        for (let q = 0; q < nm; q++) moto(b, fr, ["#c62828", "#1565c0", "#212121", "#f57f17", "#2e7d32"][Math.floor(r() * 5)], (q - (nm - 1) / 2) * 0.85);
      }
    }
    s += slot;
  }
}

// ---------- Espectadores ----------
const SHIRTS = ["#c62828", "#1565c0", "#f5f5f5", "#212121", "#2e7d32", "#f9a825", "#6a1b9a", "#ef6c00", "#00838f", "#9e9e9e", "#ad1457", "#4e342e"];
const PANTS = ["#1a237e", "#212121", "#3e2723", "#455a64", "#283593", "#5d4037", "#cfd8dc"];
const SKINS = ["#f1c7a6", "#d9a47e", "#b27b55", "#8a5a3c", "#e8b994"];

/** Persona parada mirando hacia +Z, con variaciones de altura, ropa y brazos. */
function person(b: Bins, fr: Frame, r: () => number) {
  const k = 0.9 + r() * 0.2; // altura
  const shirt = b.get(b.color(SHIRTS[Math.floor(r() * SHIRTS.length)], "white"));
  const pants = b.get(b.color(PANTS[Math.floor(r() * PANTS.length)], "dark"));
  const skin = b.get(b.color(SKINS[Math.floor(r() * SKINS.length)], "orange"));
  for (const x of [-0.1, 0.1]) box(pants, fr, x - 0.07, 0, -0.08, x + 0.07, 0.82 * k, 0.08);
  box(shirt, fr, -0.19, 0.82 * k, -0.11, 0.19, 1.4 * k, 0.11);
  box(skin, fr, -0.1, 1.42 * k, -0.1, 0.1, 1.64 * k, 0.1);
  if (r() < 0.25) box(b.get(b.color(SHIRTS[Math.floor(r() * SHIRTS.length)], "white")), fr, -0.11, 1.6 * k, -0.11, 0.11, 1.68 * k, 0.11); // gorra
  else box(b.get(b.color(["#2b1d14", "#4a3020", "#111111", "#7a5a32"][Math.floor(r() * 4)], "dark")), fr, -0.105, 1.58 * k, -0.105, 0.105, 1.66 * k, 0.105); // pelo
  const up = r();
  for (const sx of [-1, 1]) {
    const x0 = sx > 0 ? 0.19 : -0.28, x1 = sx > 0 ? 0.28 : -0.19;
    if (up < 0.22 || (up < 0.35 && sx > 0)) box(shirt, fr, x0, 1.32 * k, -0.05, x1, 1.95 * k, 0.05); // brazo arriba (festejando)
    else box(shirt, fr, x0, 0.9 * k, -0.05, x1, 1.38 * k, 0.05);
  }
}

/** Fila de espectadores: dos filas de gente, irregular, mirando para el mismo lado. */
function crowdRow(b: Bins, ctx: DecoContext, P: V3[], flip: boolean) {
  const r = rng(Math.round(P[0][0] * 11 + P[0][2] * 17) & 0xffff);
  const cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][2] - P[i - 1][2]));
  const total = cum[cum.length - 1];
  let j = 0;
  for (let s = 0.3; s < total - 0.2; s += 0.55 + r() * 0.35) {
    while (j < P.length - 2 && cum[j + 1] < s) j++;
    const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
    const dx = P[j + 1][0] - P[j][0], dz = P[j + 1][2] - P[j][2], l = Math.hypot(dx, dz) || 1;
    // miran perpendicular a la fila (a la izquierda del sentido en que se dibujó, o al revés con ⇄)
    const sg = flip ? -1 : 1;
    const look: V2 = [(dz / l) * sg, (-dx / l) * sg];
    for (let row = 0; row < 2; row++) {
      if (r() < 0.15) continue; // huecos
      const back = row * 0.7 + r() * 0.2, side = (r() - 0.5) * 0.2;
      const x = P[j][0] + dx * t - look[0] * back + (dx / l) * side, z = P[j][2] + dz * t - look[1] * back + (dz / l) * side;
      const turn = (r() - 0.5) * 0.5; // no todos miran derecho
      const f: V2 = [look[0] * Math.cos(turn) - look[1] * Math.sin(turn), look[0] * Math.sin(turn) + look[1] * Math.cos(turn)];
      person(b, new Frame([x, ctx.terrainH(x, z), z], f), r);
    }
  }
}

/** Arboleda: árboles repartidos dentro del polígono (grilla con desorden), lejos de la pista. */
function forest(b: Bins, ctx: DecoContext, poly: V2[], spacing: number, seed: number) {
  const r = rng(seed);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of poly) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
  let sp = Math.max(4, spacing);
  while (((maxX - minX) / sp) * ((maxZ - minZ) / sp) > 2500) sp *= 1.2; // tope de ~1500 árboles
  const inside = (x: number, z: number) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i], [xj, zj] = poly[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
  };
  for (let z = minZ + sp / 2; z < maxZ; z += sp)
    for (let x = minX + sp / 2; x < maxX; x += sp) {
      const tx = x + (r() - 0.5) * sp * 0.8, tz = z + (r() - 0.5) * sp * 0.8;
      if (!inside(tx, tz)) continue;
      if (ctx.nearestTrack(tx, tz).d < ctx.edge + 4) continue;
      tree(b, ctx, tx, tz, r);
    }
}

/** Garaje de boxes de ancho w: puerta oscura hacia la pista, techo con alero y franja roja. */
function garage(b: Bins, fr: Frame, w: number) {
  const h = w / 2;
  box(b.get("white"), fr, -h, -1.5, -14, h, 5, 0, 4);
  quad(b.get("dark"), fr.p(-h + 0.6, 4, 0.03), fr.p(h - 0.6, 4, 0.03), fr.p(-h + 0.6, 0, 0.03), fr.p(h - 0.6, 0, 0.03), fr.d(0, 0, 1));
  box(b.get("concrete"), fr, -h, 5, -14.3, h, 5.35, 2.5, 4);
  box(b.get("red"), fr, -h, 5.35, 2.1, h, 6, 2.5, 4);
}

/** Repite un módulo a lo largo del tramo, mirando a la pista. */
function moduleRow(b: Bins, ctx: DecoContext, P: V3[], len: number, build: (fr: Frame, k: number) => void) {
  const cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][2] - P[i - 1][2]));
  const total = cum[cum.length - 1];
  const count = Math.max(1, Math.floor(total / len));
  const start = (total - count * len) / 2;
  let j = 0;
  for (let k = 0; k < count; k++) {
    const s = start + (k + 0.5) * len;
    while (j < P.length - 2 && cum[j + 1] < s) j++;
    const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
    const x = P[j][0] + (P[j + 1][0] - P[j][0]) * t, z = P[j][2] + (P[j + 1][2] - P[j][2]) * t;
    build(new Frame([x, ctx.terrainH(x, z), z], ctx.nearestTrack(x, z).dir), k);
  }
}

const TENT_COLORS = ["red", "seats", "white", "yellow"];

/** Carpa plegable de 3,5 x 3,5 m: patas, faldón y techo piramidal. */
function tent(b: Bins, fr: Frame, k: number) {
  const fab = b.get(TENT_COLORS[k % TENT_COLORS.length]);
  const h = 1.75, legTop = 2.3, apex = 3.3;
  for (const [x, z] of [[-h, -h], [h, -h], [h, h], [-h, h]]) box(b.get("metal"), fr, x - 0.04, -0.3, z - 0.04, x + 0.04, legTop, z + 0.04);
  const XZ: [number, number][] = [[-h, h], [h, h], [h, -h], [-h, -h]];
  const dirs: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  const A = fr.p(0, apex, 0);
  for (let i = 0; i < 4; i++) {
    const [x0, z0] = XZ[i], [x1, z1] = XZ[(i + 1) % 4];
    const p0 = fr.p(x0, legTop, z0), p1 = fr.p(x1, legTop, z1);
    const [dx, dz] = dirs[i];
    const nd = fr.d(dx * (apex - legTop), h, dz * (apex - legTop));
    const l = Math.hypot(nd[0], nd[1], nd[2]);
    const n: V3 = [nd[0] / l, nd[1] / l, nd[2] / l];
    const ia = fab.v(A[0], A[1], A[2], 0.5, 0, n), i0 = fab.v(p0[0], p0[1], p0[2], 0, 1, n), i1 = fab.v(p1[0], p1[1], p1[2], 1, 1, n);
    fab.tri(ia, i0, i1, n);
    // faldón de 25 cm alrededor del techo
    quad(fab, p0, p1, fr.p(x0, legTop - 0.25, z0), fr.p(x1, legTop - 0.25, z1), fr.d(dx, 0, dz));
  }
}

/** Pila de 2 cubiertas; las pilas alternan color 1 / color 2. */
function tireStack(b: Bins, fr: Frame, k: number) {
  const m = b.get(k % 2 ? "tirepaint2" : "tirepaint1");
  prism(m, fr, 0, 0, -0.3, 0.25, 0.3, 10, 2);
  prism(m, fr, 0, 0, 0.25, 0.5, 0.3, 10, 2);
}

/** Cilindro horizontal a lo largo del eje X local (tubos del arco inflable). */
function tubeX(mb: MeshBuilder, fr: Frame, x0: number, x1: number, y: number, z: number, r: number, seg = 12) {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
    const A = (x: number, a: number) => fr.p(x, y + Math.sin(a) * r, z + Math.cos(a) * r);
    quad(mb, A(x0, a1), A(x1, a1), A(x0, a0), A(x1, a0), fr.d(0, Math.sin(am), Math.cos(am)), [x0 / 4, i / seg, x1 / 4, (i + 1) / seg]);
  }
}

/** Galpón abierto: columnas, vigas y techo de chapa a dos aguas (largo sobre X, a lo largo de la pista). */
function shed(b: Bins, fr: Frame, size: number) {
  const s = Math.max(1, Math.min(3, Math.round(size)));
  const L = [10, 18, 30][s - 1], D = [6, 10, 15][s - 1], H = [3.6, 4.6, 6][s - 1];
  const ridge = H + D * 0.16, ov = 0.5; // cumbrera y alero
  const M = b.get("metal"), Dk = b.get("dark"), C = b.get("concrete");
  box(C, fr, -L / 2 - 0.3, -0.3, -D / 2 - 0.3, L / 2 + 0.3, 0.08, D / 2 + 0.3); // platea
  const bays = Math.max(2, Math.round(L / 5));
  for (let k = 0; k <= bays; k++) {
    const x = -L / 2 + (L * k) / bays;
    for (const z of [-D / 2, D / 2]) {
      box(Dk, fr, x - 0.12, 0, z - 0.12, x + 0.12, H, z + 0.12); // columna
      box(b.collision, fr, x - 0.15, -0.5, z - 0.15, x + 0.15, H, z + 0.15);
    }
    // cabriada: tensor y dos pares
    box(M, fr, x - 0.06, H - 0.12, -D / 2, x + 0.06, H, D / 2);
    for (const sg of [-1, 1]) {
      const segs = 6;
      for (let q = 0; q < segs; q++) {
        const za = (sg * D) / 2 * (1 - q / segs), zb = (sg * D) / 2 * (1 - (q + 1) / segs);
        const ya = H + (ridge - H) * (q / segs), yb = H + (ridge - H) * ((q + 1) / segs);
        box(M, fr, x - 0.05, Math.min(ya, yb) - 0.08, Math.min(za, zb), x + 0.05, Math.max(ya, yb), Math.max(za, zb));
      }
    }
  }
  // vigas de borde
  for (const z of [-D / 2, D / 2]) box(M, fr, -L / 2, H - 0.25, z - 0.08, L / 2, H, z + 0.08);
  // techo de chapa: arriba y abajo (se ve desde adentro), con alero
  for (const sg of [-1, 1]) {
    const ze = sg * (D / 2 + ov), ye = H - ov * ((ridge - H) / (D / 2));
    const x0 = -L / 2 - ov, x1 = L / 2 + ov;
    const A = fr.p(x0, ridge + 0.05, 0), B = fr.p(x1, ridge + 0.05, 0), Cc = fr.p(x0, ye + 0.05, ze), Dd = fr.p(x1, ye + 0.05, ze);
    const up = fr.d(0, 1, sg * ((ridge - H) / (D / 2)));
    const uvs: [number, number, number, number] = [0, 0, L / 1.2, D / 2 / 1.2];
    if (sg > 0) {
      quad(M, A, B, Cc, Dd, up, uvs);
      quad(M, B, A, Dd, Cc, fr.d(0, -1, -((ridge - H) / (D / 2))), uvs);
    } else {
      quad(M, B, A, Dd, Cc, up, uvs);
      quad(M, A, B, Cc, Dd, fr.d(0, -1, (ridge - H) / (D / 2)), uvs);
    }
  }
}

/** Ruedas tipo caja de un vehículo (largo sobre X, ancho centrado en Z). */
function wheels4(b: Bins, fr: Frame, xs: number[], halfW: number, r: number) {
  for (const x of xs) for (const z of [-halfW, halfW]) box(b.get("dark"), fr, x - r, 0, z - 0.13, x + r, 2 * r, z + 0.13);
}

/** Ambulancia tipo furgón: cabina, caja alta, franjas rojas, cruces y barra de luces. */
function ambulance(b: Bins, fr: Frame) {
  const W = b.get("white"), D = b.get("dark"), R = b.get("red");
  const hw = 1.0;
  box(W, fr, -3.0, 0.42, -hw, 1.7, 2.75, hw); // caja sanitaria
  box(W, fr, 1.7, 0.42, -hw, 2.5, 2.25, hw); // cabina
  box(W, fr, 2.5, 0.42, -hw, 3.1, 1.2, hw); // trompa
  quad(D, fr.p(2.51, 2.1, hw - 0.1), fr.p(2.51, 2.1, -hw + 0.1), fr.p(2.51, 1.25, hw - 0.1), fr.p(2.51, 1.25, -hw + 0.1), fr.d(1, 0, 0)); // parabrisas
  box(D, fr, 3.1, 0.55, -0.7, 3.14, 0.95, 0.7); // parrilla
  for (const sg of [-1, 1]) {
    const z = sg * (hw + 0.01);
    const q = (x0: number, y0: number, x1: number, y1: number, m: ReturnType<Bins["get"]>) =>
      sg > 0 ? quad(m, fr.p(x0, y1, z), fr.p(x1, y1, z), fr.p(x0, y0, z), fr.p(x1, y0, z), fr.d(0, 0, 1)) : quad(m, fr.p(x1, y1, z), fr.p(x0, y1, z), fr.p(x1, y0, z), fr.p(x0, y0, z), fr.d(0, 0, -1));
    q(1.8, 1.35, 2.4, 2.1, D); // ventanilla de cabina
    q(-3.0, 1.15, 3.1, 1.42, R); // franja roja
    q(-1.4, 1.93, -0.3, 2.22, R); // cruz
    q(-1.0, 1.55, -0.7, 2.6, R);
    q(0.4, 1.8, 1.3, 2.4, D); // ventana corrediza
  }
  // atrás: puertas y cruz
  quad(D, fr.p(-3.01, 2.6, -0.02), fr.p(-3.01, 2.6, 0.02), fr.p(-3.01, 0.6, -0.02), fr.p(-3.01, 0.6, 0.02), fr.d(-1, 0, 0));
  quad(R, fr.p(-3.015, 2.3, 0.4), fr.p(-3.015, 2.3, -0.4), fr.p(-3.015, 2.05, 0.4), fr.p(-3.015, 2.05, -0.4), fr.d(-1, 0, 0));
  // barra de luces: azul y roja, adelante y atrás
  const blue = b.get(b.color("#1e5bff", "dark"));
  box(blue, fr, 1.5, 2.75, -0.8, 1.75, 2.92, -0.05);
  box(b.get("light"), fr, 1.5, 2.75, 0.05, 1.75, 2.92, 0.8);
  box(blue, fr, -2.95, 2.75, 0.05, -2.75, 2.9, 0.8);
  box(b.get("light"), fr, -2.95, 2.75, -0.8, -2.75, 2.9, -0.05);
  wheels4(b, fr, [-2.1, 2.2], hw, 0.38);
  box(b.collision, fr, -3.0, 0, -hw, 3.1, 2.75, hw);
}

/** Camioneta de rescate doble cabina: barra antivuelco con luces ámbar y equipo en la caja. */
function rescueTruck(b: Bins, fr: Frame, hex: string | undefined) {
  const body = b.get(b.color(hex ?? "#c62828", "red")), D = b.get("dark"), W = b.get("white");
  const hw = 0.93;
  box(body, fr, 1.2, 0.5, -hw, 2.65, 1.12, hw); // capot
  box(body, fr, -0.6, 0.5, -hw, 1.2, 1.8, hw); // cabina
  box(body, fr, -2.65, 0.5, -hw, -0.6, 1.05, hw); // caja (piso y laterales)
  box(D, fr, -2.55, 1.0, -hw + 0.08, -0.65, 1.06, hw - 0.08); // interior de la caja
  quad(D, fr.p(1.21, 1.7, hw - 0.08), fr.p(1.21, 1.7, -hw + 0.08), fr.p(1.21, 1.18, hw - 0.08), fr.p(1.21, 1.18, -hw + 0.08), fr.d(1, 0, 0)); // parabrisas
  for (const sg of [-1, 1]) {
    const z = sg * (hw + 0.01);
    const q = (x0: number, y0: number, x1: number, y1: number, m: ReturnType<Bins["get"]>) =>
      sg > 0 ? quad(m, fr.p(x0, y1, z), fr.p(x1, y1, z), fr.p(x0, y0, z), fr.p(x1, y0, z), fr.d(0, 0, 1)) : quad(m, fr.p(x1, y1, z), fr.p(x0, y1, z), fr.p(x1, y0, z), fr.p(x0, y0, z), fr.d(0, 0, -1));
    q(-0.5, 1.25, 0.3, 1.72, D); // ventanillas
    q(0.38, 1.25, 1.12, 1.72, D);
    q(-2.65, 0.78, 2.65, 0.92, W); // franja reflectiva
  }
  // barra antivuelco con luces ámbar
  for (const z of [-hw + 0.1, hw - 0.1]) box(b.get("metal"), fr, -0.95, 1.05, z - 0.04, -0.85, 1.95, z + 0.04);
  box(b.get("metal"), fr, -0.95, 1.9, -hw + 0.1, -0.85, 1.98, hw - 0.1);
  box(b.get("orange"), fr, -0.98, 1.98, -0.7, -0.82, 2.12, 0.7);
  box(b.get(b.color("#ffb300", "orange")), fr, 0.5, 1.8, -0.6, 0.75, 1.92, 0.6); // luces sobre el techo
  // equipo en la caja: matafuegos, cajón y camilla
  box(b.get("red"), fr, -1.0, 1.05, -0.75, -0.8, 1.6, -0.55);
  box(b.get("yellow"), fr, -2.4, 1.05, -0.8, -1.3, 1.45, -0.1);
  box(b.get("orange"), fr, -2.5, 1.05, 0.1, -0.9, 1.2, 0.75);
  wheels4(b, fr, [-1.7, 1.75], hw, 0.38);
  box(b.collision, fr, -2.65, 0, -hw, 2.65, 1.9, hw);
}

/** Banderillero: persona con chaleco reflectante, brazo derecho en alto con la bandera, mirando a la pista. */
function marshal(b: Bins, fr: Frame, flagHex: string | undefined, k: number) {
  const pants = b.get("dark"), skin = b.get(b.color("#c69a74", "orange"));
  const shirt = b.get(b.color(k % 2 ? "#37474f" : "#1e3a5f", "dark"));
  const vest = b.get(b.color("#c6f21c", "yellow")); // amarillo flúor
  const refl = b.get(b.color("#d9dde0", "white")); // bandas reflectantes
  const flag = b.get(b.color(flagHex ?? "#17a34a", "white"));
  // piernas y zapatillas
  for (const x of [-0.11, 0.11]) {
    box(pants, fr, x - 0.075, 0, -0.08, x + 0.075, 0.86, 0.08);
    box(b.get("dark"), fr, x - 0.08, 0, -0.06, x + 0.08, 0.07, 0.16);
  }
  // torso con chaleco (un poco más grande que la remera) y bandas reflectantes
  box(shirt, fr, -0.2, 0.86, -0.11, 0.2, 1.46, 0.11);
  box(vest, fr, -0.215, 0.9, -0.125, 0.215, 1.44, 0.125);
  for (const y of [1.02, 1.2]) box(refl, fr, -0.218, y, -0.128, 0.218, y + 0.05, 0.128);
  // cuello y cabeza con gorra
  box(skin, fr, -0.05, 1.46, -0.05, 0.05, 1.53, 0.05);
  box(skin, fr, -0.1, 1.53, -0.1, 0.1, 1.76, 0.11);
  box(b.get(b.color("#f2f2f2", "white")), fr, -0.11, 1.74, -0.11, 0.11, 1.8, 0.12);
  box(b.get(b.color("#f2f2f2", "white")), fr, -0.1, 1.74, 0.1, 0.1, 1.76, 0.22); // visera
  // brazo izquierdo abajo
  box(shirt, fr, -0.29, 0.95, -0.06, -0.2, 1.44, 0.06);
  box(skin, fr, -0.285, 0.85, -0.05, -0.205, 0.95, 0.05);
  // brazo derecho arriba, sosteniendo el mástil
  box(shirt, fr, 0.2, 1.38, -0.06, 0.29, 1.98, 0.06);
  box(skin, fr, 0.205, 1.98, -0.05, 0.285, 2.08, 0.05);
  box(b.get("wood"), fr, 0.23, 1.85, -0.015, 0.26, 2.75, 0.015); // mástil
  // bandera (de los dos lados), con una leve ondulación
  const W = 0.75, H = 0.5, top = 2.72, segs = 4;
  for (let q = 0; q < segs; q++) {
    const x0 = 0.26 + (W * q) / segs, x1 = 0.26 + (W * (q + 1)) / segs;
    const z0 = Math.sin(q * 1.3) * 0.05, z1 = Math.sin((q + 1) * 1.3) * 0.05;
    quad(flag, fr.p(x0, top, z0 + 0.003), fr.p(x1, top, z1 + 0.003), fr.p(x0, top - H, z0 + 0.003), fr.p(x1, top - H, z1 + 0.003), fr.d(0, 0, 1));
    quad(flag, fr.p(x1, top, z1 - 0.003), fr.p(x0, top, z0 - 0.003), fr.p(x1, top - H, z1 - 0.003), fr.p(x0, top - H, z0 - 0.003), fr.d(0, 0, -1));
  }
}

/** Torre de control: cuerpo de hormigón con ventanas, cabina vidriada que mira a la pista y techo con alero. */
function tower(b: Bins, fr: Frame, size: number) {
  const s = Math.max(1, Math.min(3, Math.round(size)));
  const w = [3, 4, 5.5][s - 1], H = [5, 9, 14][s - 1]; // ancho y altura del cuerpo
  const hw = w / 2;
  const C = b.get("white"), G = b.get("glass"), D = b.get("dark"), M = b.get("metal");
  box(C, fr, -hw, -1, -hw, hw, H, hw, 3);
  // ventanas por piso en las cuatro caras
  for (let y = 2.4; y < H - 0.8; y += 3) {
    quad(G, fr.p(-hw + 0.5, y + 1.1, hw + 0.02), fr.p(hw - 0.5, y + 1.1, hw + 0.02), fr.p(-hw + 0.5, y, hw + 0.02), fr.p(hw - 0.5, y, hw + 0.02), fr.d(0, 0, 1));
    quad(G, fr.p(hw - 0.5, y + 1.1, -hw - 0.02), fr.p(-hw + 0.5, y + 1.1, -hw - 0.02), fr.p(hw - 0.5, y, -hw - 0.02), fr.p(-hw + 0.5, y, -hw - 0.02), fr.d(0, 0, -1));
    quad(G, fr.p(hw + 0.02, y + 1.1, hw - 0.5), fr.p(hw + 0.02, y + 1.1, -hw + 0.5), fr.p(hw + 0.02, y, hw - 0.5), fr.p(hw + 0.02, y, -hw + 0.5), fr.d(1, 0, 0));
    quad(G, fr.p(-hw - 0.02, y + 1.1, -hw + 0.5), fr.p(-hw - 0.02, y + 1.1, hw - 0.5), fr.p(-hw - 0.02, y, -hw + 0.5), fr.p(-hw - 0.02, y, hw - 0.5), fr.d(-1, 0, 0));
  }
  // puerta del lado de atrás
  quad(D, fr.p(0.5, 2.2, -hw - 0.02), fr.p(-0.5, 2.2, -hw - 0.02), fr.p(0.5, 0, -hw - 0.02), fr.p(-0.5, 0, -hw - 0.02), fr.d(0, 0, -1));
  // cabina: más ancha que el cuerpo, vidriada, con parantes
  const cw = hw + 0.8, ch = 2.8;
  box(C, fr, -cw, H, -cw, cw, H + 0.35, cw); // losa
  box(G, fr, -cw + 0.05, H + 0.35, -cw + 0.05, cw - 0.05, H + 0.35 + ch, cw - 0.05);
  box(C, fr, -cw, H + 0.35, -cw, cw, H + 1.15, cw); // antepecho
  for (const x of [-cw, cw]) for (const z of [-cw, cw]) box(M, fr, x - 0.08, H + 1.15, z - 0.08, x + 0.08, H + 0.35 + ch, z + 0.08);
  for (const x of [-cw / 3, cw / 3]) box(M, fr, x - 0.05, H + 1.15, cw - 0.08, x + 0.05, H + 0.35 + ch, cw + 0.02);
  // techo con alero y antena
  box(C, fr, -cw - 0.6, H + 0.35 + ch, -cw - 0.6, cw + 0.6, H + 0.7 + ch, cw + 0.6);
  box(M, fr, cw - 0.4, H + 0.7 + ch, -0.04, cw - 0.32, H + 3.2 + ch, 0.04);
  // cartel arriba de la cabina mirando a la pista
  box(b.get("red"), fr, -cw + 0.4, H + 0.7 + ch, cw - 0.3, cw - 0.4, H + 1.5 + ch, cw - 0.15);
  box(b.collision, fr, -hw, -1, -hw, hw, H + 1.2, hw);
}

/** Semáforo de pórtico (como el de los kartódromos): dos postes, brazo reticulado y caja con 6 luces. */
function gantryLight(b: Bins, fr: Frame, arm: number) {
  const Y = b.get("yellow");
  const H = 4.6; // altura del brazo
  for (const z of [-0.5, 0.5]) prism(Y, fr, 0, z, -0.5, H + 0.2, 0.07, 8);
  // brazo: dos caños paralelos con travesaños
  for (const y of [H - 0.35, H]) box(Y, fr, -0.05, y - 0.05, -1.2, 0.05, y + 0.05, arm);
  for (let z = -1.2; z <= arm; z += 0.9) box(Y, fr, -0.03, H - 0.35, z - 0.03, 0.03, H, z + 0.03);
  // caja de luces colgada en la punta, mirando a lo largo de la pista
  const zc = arm - 0.5;
  box(Y, fr, -0.03, H - 0.75, zc - 0.03, 0.03, H - 0.35, zc + 0.03);
  box(b.get("dark"), fr, -0.18, H - 1.45, zc - 0.5, 0.18, H - 0.75, zc + 0.5);
  for (const sx of [-1, 1])
    for (const ly of [H - 1.28, H - 0.95])
      for (const lz of [-0.3, 0, 0.3]) box(b.get("light"), fr, sx > 0 ? 0.18 : -0.2, ly - 0.1, zc + lz - 0.1, sx > 0 ? 0.2 : -0.18, ly + 0.1, zc + lz + 0.1);
  box(b.collision, fr, -0.25, -0.5, -0.75, 0.25, 3, 0.75);
}

/** Arco inflable: dos patas y un tubo arriba, con el logo de los dos lados. */
function inflatableArch(b: Bins, fr: Frame, w: number, mat: string, ad: { mat: string; aspect: number } | null) {
  const M = b.get(mat);
  const R = 0.75, H = 5.2;
  const xl = -w / 2 - R, xr = w / 2 + R;
  for (const x of [xl, xr]) {
    prism(M, fr, x, 0, -0.4, H, R, 14, 3);
    box(b.get("dark"), fr, x - R - 0.1, -0.4, -R - 0.1, x + R + 0.1, 0.12, R + 0.1); // base con lastre
    box(b.collision, fr, x - R, -0.5, -R, x + R, 3, R);
  }
  tubeX(M, fr, xl - R * 0.6, xr + R * 0.6, H, 0, R * 1.05, 16);
  // logo: panel sobre el tubo, de los dos lados
  if (ad) {
    const ph = 1.25, pl = Math.min(w + R, ph * ad.aspect);
    const y0 = H - ph / 2, y1 = H + ph / 2, d = R * 1.05 + 0.03;
    const m = b.get(ad.mat);
    quad(m, fr.p(-pl / 2, y1, d), fr.p(pl / 2, y1, d), fr.p(-pl / 2, y0, d), fr.p(pl / 2, y0, d), fr.d(0, 0, 1));
    quad(m, fr.p(pl / 2, y1, -d), fr.p(-pl / 2, y1, -d), fr.p(pl / 2, y0, -d), fr.p(-pl / 2, y0, -d), fr.d(0, 0, -1));
  }
}

/** Semáforo de largada de karting: poste y caja amarillos con 5 luces rojas. */
function kartLight(b: Bins, fr: Frame) {
  prism(b.get("yellow"), fr, 0, -0.2, -0.5, 3.0, 0.08, 8);
  box(b.get("yellow"), fr, -0.85, 3.0, -0.35, 0.85, 3.55, 0.05);
  box(b.get("dark"), fr, -0.85, 3.55, -0.35, 0.85, 3.6, 0.25); // visera
  for (let i = 0; i < 5; i++) {
    const x = -0.6 + i * 0.3;
    box(b.get("light"), fr, x - 0.09, 3.18, 0.05, x + 0.09, 3.36, 0.1);
  }
}

function buildPoint(b: Bins, ctx: DecoContext, it: PointItem) {
  const [x, z] = ctx.proj.toXZ(it);
  const fr = new Frame([x, ctx.terrainH(x, z), z], facing(ctx, it, x, z));
  const r = rng(it.seed);
  switch (it.type) {
    case "grandstand":
      grandstand(b, fr, 15);
      break;
    case "pitbuilding": {
      box(b.get("white"), fr, -25, -1.5, -12, 25, 5, 0, 4);
      quad(b.get("glass"), fr.p(-24, 3.6, 0.03), fr.p(24, 3.6, 0.03), fr.p(-24, 1.4, 0.03), fr.p(24, 1.4, 0.03), fr.d(0, 0, 1));
      box(b.get("concrete"), fr, -25.5, 5, -12.5, 25.5, 5.4, 3, 4);
      box(b.get("red"), fr, -25.6, 5.4, 2.6, 25.6, 6.2, 3.1, 4);
      break;
    }
    case "tree":
      tree(b, ctx, x, z, r);
      break;
    case "motorhome":
      motorhome(b, fr);
      break;
    case "bus":
      bus(b, fr, it.seed);
      break;
    case "truck":
      truck(b, fr, it.seed);
      break;
    case "toiletS":
      toilet(b, fr, 0);
      break;
    case "toiletM":
      for (const x of [-1.95, -0.65, 0.65, 1.95]) toilet(b, fr, x);
      break;
    case "toiletL":
      toiletBlock(b, fr);
      break;
    case "cone":
      trafficCone(b, fr);
      break;
    case "bleacher":
      bleacher(b, fr, 4);
      break;
    case "kartlight":
      kartLight(b, fr);
      break;
    case "gantrylight":
      gantryLight(b, fr, Math.max(2, Math.min(20, it.size ?? 7)));
      break;
    case "marshal":
      marshal(b, fr, it.color, it.seed);
      break;
    case "shed":
      shed(b, fr, it.size ?? 2);
      break;
    case "ambulance":
      ambulance(b, fr);
      break;
    case "rescue":
      rescueTruck(b, fr, it.color);
      break;
    case "tower":
      tower(b, fr, it.size ?? 2);
      break;
    case "arch": {
      // por defecto queda cruzado sobre el camino: se pasa por abajo en el sentido de la pista
      const t = ctx.nearestTrack(x, z).dir;
      const afr = it.yaw == null ? new Frame(fr.o, [-t[1], t[0]]) : fr;
      inflatableArch(b, afr, Math.max(3, Math.min(30, it.size ?? 10)), b.color(it.color ?? "#1e88e5", "white"), b.ad(it.ad));
      break;
    }
    case "tent":
      tent(b, fr, it.seed);
      break;
    case "trees": {
      for (let k = 0; k < 8; k++) {
        const a = r() * Math.PI * 2, d = 3 + r() * 14;
        const tx = x + Math.cos(a) * d, tz = z + Math.sin(a) * d;
        if (ctx.nearestTrack(tx, tz).d < ctx.edge + 3) continue;
        tree(b, ctx, tx, tz, r);
      }
      break;
    }
    case "lighttower": {
      prism(b.get("metal"), fr, 0, 0, -0.5, 18, 0.25, 8);
      box(b.get("white"), fr, -1.6, 17, -0.3, 1.6, 18.6, 0.3);
      break;
    }
    case "billboard": {
      for (const px of [-3.5, 3.5]) box(b.get("metal"), fr, px - 0.08, -0.5, -0.08, px + 0.08, 2, 0.08);
      box(b.get("white"), fr, -4, 2, -0.15, 4, 4.5, 0.14, 8);
      const ad = b.ad(it.ad);
      quad(b.get(ad ? ad.mat : "billboard"), fr.p(-3.9, 4.4, 0.16), fr.p(3.9, 4.4, 0.16), fr.p(-3.9, 2.1, 0.16), fr.p(3.9, 2.1, 0.16), fr.d(0, 0, 1));
      break;
    }
    case "tirestack": {
      [-1.15, 0, 1.15].forEach((px, k) => prism(b.get(k % 2 ? "tirepaint2" : "tirepaint1"), fr, px, 0, -0.3, 1.0, 0.55, 10, 2));
      box(b.collision, fr, -1.75, -0.6, -0.6, 1.75, 1.4, 0.6);
      break;
    }
  }
}

export function buildDecoration(ctx: DecoContext, items: DecoItem[]): { meshes: Kn5MeshData[]; textures: Map<string, Rgba> } {
  const b = new Bins();
  for (const it of items) {
    if (it.kind === "linear") buildLinear(b, ctx, it);
    else if (it.kind === "wall") buildAlong(b, ctx, it.type, wallPolyline(ctx, it), !!it.flip, it.ad);
    else if (it.kind === "zone" && it.type === "forest" && it.poly.length >= 3)
      forest(b, ctx, it.poly.map((q) => ctx.proj.toXZ(q)), it.spacing ?? 8, it.id.split("").reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0);
    else if (it.kind === "point") buildPoint(b, ctx, it);
  }
  return { meshes: b.meshes(), textures: b.textures };
}

export { leftOf };
