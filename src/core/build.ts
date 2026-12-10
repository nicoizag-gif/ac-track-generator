// Generación de la geometría de la pista a partir de la línea central + DEM.
import Delaunator from "delaunator";
import type { HeightSampler } from "./dem";
import { LocalProjection, type LatLng } from "./geo";
import { dummyMatrix, type Kn5Dummy, type Kn5MeshData } from "./kn5";
import {
  catmullRomClosed,
  curvatureClosed,
  gaussianClosed,
  leftOf,
  loopLength,
  minSelfClearance,
  offsetClosed,
  resampleClosed,
  signedArea,
  smoothClosedPts,
  tangentsClosed,
  type V2,
} from "./path";
import { pointInPolygon, SegmentIndex } from "./spatial";
import { MeshBuilder } from "./mesh";
import { decoExtent, PIT_LIMIT_DEFAULT, PIT_WIDTH, pitLateral, type DecoItem, type LinearItem, type PathItem, type PointItem, type ZoneItem, type ZoneType } from "./deco";
import { buildDecoration } from "./objects";
import { buildAiLine } from "./ailine";
import { KERB_DEFAULT, TIRE_DEFAULT, kerbTexture, roughGrassTexture, tiresTexture, type Rgba } from "./textures";
type V3 = [number, number, number];

export interface BuildParams {
  roadWidth: number; // m
  stripWidth: number; // piano / banquina a cada lado, m
  smoothing: number; // sigma del suavizado en planta, m
  elevationSmoothing: number; // sigma del suavizado de altura, m
  reliefPercent: number; // 100 = relieve real, 0 = plano
  kerbRadius: number; // radio por debajo del cual se ponen pianos, m
  kerbHeight?: number; // altura de los pianos, cm (0 = planos)
  edgeAsphalt?: boolean; // asfalto afuera de la línea blanca (por defecto no: pasto)
  centerLine?: "none" | "solid" | "dashed"; // línea blanca del medio en toda la pista
  grassRough?: number; // pasto: 0 liso, 1 normal, 2 con pozos, 3 muy pozeado
  rubber?: boolean; // goma en la trazada y marcas de frenada (por defecto sí)
  gridType?: "car" | "kart"; // grilla de autos (intercalada, cada 8 m) o de karting (intercalada, cada 3 m)
  gridLanes?: boolean; // karting: doble línea continua a los costados de cada columna
  poleSide?: "left" | "right"; // de qué lado larga el primero (por defecto izquierda)
  terrainMargin: number; // m alrededor del circuito
  terrainSpacing: number; // m entre puntos de la grilla del terreno
  blendDistance: number; // m de transición entre la pista y el terreno real
  gridSlots: number;
  reverse: boolean;
  startNear: LatLng | null; // null = automático (mejor recta)
  kerbColors?: [string, string]; // colores del piano (#rrggbb)
  tireColors?: [string, string]; // colores de las cubiertas pintadas
  gridBoxes?: boolean; // pintar los cajones de largada (por defecto sí)
}

export const DEFAULT_PARAMS: BuildParams = {
  roadWidth: 12,
  stripWidth: 1.5,
  smoothing: 3,
  elevationSmoothing: 25,
  reliefPercent: 100,
  kerbRadius: 180,
  terrainMargin: 180,
  terrainSpacing: 6,
  blendDistance: 35,
  gridSlots: 12,
  reverse: false,
  startNear: null,
};

export interface TrackBuild {
  projection: LocalProjection;
  centerline: { x: number; y: number; z: number }[];
  meshes: Kn5MeshData[];
  /** texturas de publicidades propias (material → imagen) */
  customTex: Record<string, Rgba>;
  dummies: Kn5Dummy[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  stats: {
    length: number;
    elevationMin: number;
    elevationMax: number;
    minRadius: number;
    clockwise: boolean;
    clearance: number;
    triangles: number;
  };
  warnings: string[];
  /** semiancho del asfalto en cada punto de la línea central (pincel de ancho) */
  halfWidths?: number[];
  /** cuán pozeado es el pasto (0..3), va a surfaces.ini */
  grassRough?: number;
  startIndex: number;
}

const SPACING = 2; // m entre secciones de la pista

function smoothstep(t: number) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

/** Busca la recta más larga (mínima curvatura acumulada) y devuelve el índice para la línea de largada. */
function autoStartIndex(curv: number[]): number {
  const n = curv.length;
  const win = Math.min(Math.floor(n * 0.35), Math.round(300 / SPACING));
  let best = Infinity, bestI = 0;
  let acc = 0;
  for (let k = 0; k < win; k++) acc += Math.abs(curv[k]);
  for (let i = 0; i < n; i++) {
    if (acc < best) {
      best = acc;
      bestI = i;
    }
    acc += Math.abs(curv[(i + win) % n]) - Math.abs(curv[i]);
  }
  // línea al 70% de la recta (la grilla queda detrás)
  return (bestI + Math.round(win * 0.7)) % n;
}

export function buildTrack(controlLatLng: LatLng[], dem: HeightSampler, p: BuildParams = DEFAULT_PARAMS, deco: DecoItem[] = []): TrackBuild {
  const warnings: string[] = [];
  if (controlLatLng.length < 3) throw new Error("Hacen falta al menos 3 puntos para cerrar un circuito.");

  // 1) Proyección y línea central
  const lat0 = controlLatLng.reduce((s, q) => s + q.lat, 0) / controlLatLng.length;
  const lng0 = controlLatLng.reduce((s, q) => s + q.lng, 0) / controlLatLng.length;
  const proj = new LocalProjection({ lat: lat0, lng: lng0 });
  let ctrl: V2[] = controlLatLng.map((q) => proj.toXZ(q));
  // eliminar duplicados consecutivos
  ctrl = ctrl.filter((q, i) => {
    const prev = ctrl[(i - 1 + ctrl.length) % ctrl.length];
    return Math.hypot(q[0] - prev[0], q[1] - prev[1]) > 0.5;
  });
  if (p.reverse) ctrl.reverse();
  let pts = catmullRomClosed(ctrl, 1);
  pts = resampleClosed(pts, SPACING);
  pts = smoothClosedPts(pts, p.smoothing / SPACING);
  pts = resampleClosed(pts, SPACING);
  const n = pts.length;
  const tans = tangentsClosed(pts);
  const curv = curvatureClosed(pts);
  const curvS = gaussianClosed(curv, 2);
  const length = loopLength(pts);
  const minRadius = 1 / Math.max(1e-6, Math.max(...curvS.map(Math.abs)));
  const clockwise = signedArea(pts) > 0; // con Z al sur, área>0 = horario visto en el mapa

  const half = p.roadWidth / 2;
  const edge = half + p.stripWidth;
  if (minRadius < edge + 1) warnings.push(`Hay una curva de radio ~${minRadius.toFixed(0)} m, más cerrada que el ancho de la pista: puede quedar deformada. Subí el suavizado o abrí la curva.`);
  const clearance = minSelfClearance(pts, SPACING, 4 * edge + 20);
  if (clearance < 2 * edge + 2) warnings.push(`Dos tramos del circuito quedan a ${clearance.toFixed(0)} m: se van a superponer. Los cruces/puentes todavía no están soportados.`);

  // 2) Alturas a lo largo de la línea central
  const toLL = (x: number, z: number) => proj.toLatLng(x, z);
  const demAt = (x: number, z: number) => {
    // pequeño promedio para reducir ruido del DEM
    const o = 4;
    return (dem.height(toLL(x, z)) * 2 + dem.height(toLL(x + o, z)) + dem.height(toLL(x - o, z)) + dem.height(toLL(x, z + o)) + dem.height(toLL(x, z - o))) / 6;
  };
  const rawH = pts.map((q) => demAt(q[0], q[1]));
  let hs = gaussianClosed(rawH, p.elevationSmoothing / SPACING);
  // Escala del relieve alrededor de la altura media de la pista
  const k = Math.max(0, Math.min(1, (p.reliefPercent ?? 100) / 100));
  const mean = hs.reduce((a, b) => a + b, 0) / hs.length;
  hs = hs.map((h) => mean + (h - mean) * k);
  const base = Math.min(...hs);
  hs = hs.map((h) => h - base);
  const demRel = (x: number, z: number) => mean + (demAt(x, z) - mean) * k - base;

  // 2b) Ancho por tramos (pincel de ancho): semiancho en cada punto, con transición suave de ~15 m
  const halfA = new Float64Array(n).fill(half);
  for (const it of deco.filter((d): d is LinearItem => d.kind === "linear" && d.type === "width")) {
    const i0 = Math.round(it.f0 * n) % n, i1 = Math.round(it.f1 * n) % n;
    const count = (i1 - i0 + n) % n;
    if (count < 2) continue;
    const target = Math.max(2, Math.min(40, it.width ?? p.roadWidth)) / 2;
    // transición: 15 m como mínimo, y más larga cuanto más cambia (unos 4 m por cada metro de cada lado)
    const rampM = Math.max(15, Math.abs(target - half) * 4);
    const ramp = Math.max(1, Math.min(Math.round(rampM / SPACING), Math.floor(count / 3)));
    for (let k = 0; k <= count; k++) {
      const e = Math.min(k, count - k) / ramp;
      const f = e >= 1 ? 1 : e * e * (3 - 2 * e);
      const i = (i0 + k) % n;
      halfA[i] = halfA[i] + (target - halfA[i]) * f;
    }
  }
  const edgeA = halfA.map((h) => h + p.stripWidth);
  const maxEdge = Math.max(...edgeA);
  /** semiancho / borde en el tramo más cercano (q de index.nearest) */
  const halfOf = (q: { i?: number }) => (q.i !== undefined && q.i >= 0 ? halfA[q.i] : half);
  const edgeOf = (q: { i?: number }) => (q.i !== undefined && q.i >= 0 ? edgeA[q.i] : edge);

  // 3) Offsets laterales
  const lRoad = offsetClosed(pts, tans, halfA);
  const rRoad = offsetClosed(pts, tans, halfA.map((h) => -h));
  const lEdge = offsetClosed(pts, tans, edgeA);
  const rEdge = offsetClosed(pts, tans, edgeA.map((e) => -e));

  // Pianos: donde el radio es chico (con dilatación de ±8 m)
  const kerb = new Uint8Array(n);
  const dil = Math.round(8 / SPACING);
  for (let i = 0; i < n; i++)
    if (Math.abs(curvS[i]) > 1 / p.kerbRadius) for (let k = -dil; k <= dil; k++) kerb[(i + k + n) % n] = 1;
  // por lado (izquierda / derecha), con los tramos borrados por la "goma de pianos"
  const kerbSide = [kerb.slice(), kerb.slice()];
  // goma (borra) y pincel (pinta), en el orden en que se pusieron: lo último manda
  for (const it of deco.filter((d): d is LinearItem => d.kind === "linear" && !d.pathId && (d.type === "nokerb" || d.type === "addkerb"))) {
    const i0 = Math.round(it.f0 * n) % n, i1 = Math.round(it.f1 * n) % n;
    const count = (i1 - i0 + n) % n;
    const v = it.type === "addkerb" ? 1 : 0;
    for (let k = 0; k <= count; k++) {
      const i = (i0 + k) % n;
      if (it.side >= 0) kerbSide[0][i] = v;
      if (it.side <= 0) kerbSide[1][i] = v;
    }
  }

  // línea blanca de borde: la "goma de líneas" la saca por tramos y por lado
  const lineSide = [new Uint8Array(n).fill(1), new Uint8Array(n).fill(1)];
  for (const it of deco.filter((d): d is LinearItem => d.kind === "linear" && !d.pathId && d.type === "noline")) {
    const i0 = Math.round(it.f0 * n) % n, i1 = Math.round(it.f1 * n) % n;
    const count = (i1 - i0 + n) % n;
    for (let k = 0; k <= count; k++) {
      const i = (i0 + k) % n;
      if (it.side >= 0) lineSide[0][i] = 0;
      if (it.side <= 0) lineSide[1][i] = 0;
    }
  }

  // Peralte: inclinación de la pista por tramos (tangente del ángulo; + = lado izquierdo más alto)
  const bk = new Float64Array(n);
  const Lv = tans.map((t) => leftOf(t));
  for (const it of deco.filter((d): d is LinearItem => d.kind === "linear" && d.type === "bank")) {
    const i0 = Math.round(it.f0 * n) % n, i1 = Math.round(it.f1 * n) % n;
    const count = (i1 - i0 + n) % n;
    if (count < 2) continue;
    let sign = it.side;
    if (sign === 0) {
      // automático: hacia dónde dobla el tramo → se levanta el lado de afuera
      let turn = 0;
      for (let k = 0; k < count; k++) {
        const a = (i0 + k) % n, b = (a + 3) % n;
        turn += (pts[b][0] - pts[a][0]) * Lv[a][0] + (pts[b][1] - pts[a][1]) * Lv[a][1];
      }
      sign = turn > 0 ? -1 : 1; // dobla a la izquierda → sube la derecha
    }
    const tanA = Math.tan((Math.max(0, Math.min(45, it.angle ?? 8)) * Math.PI) / 180) * sign;
    const ramp = Math.max(1, Math.min(Math.round(20 / SPACING), Math.floor(count / 3))); // entra y sale en ~20 m
    for (let k = 0; k <= count; k++) {
      const e = Math.min(k, count - k) / ramp;
      const f = e >= 1 ? 1 : e * e * (3 - 2 * e);
      bk[(i0 + k) % n] = tanA * f;
    }
  }
  /** altura de la pista en (x, z) cerca del punto i, con el peralte (lateral limitado al borde) */
  const bankOff = (i: number, x: number, z: number) => {
    if (!bk[i]) return 0;
    const lat = (x - pts[i][0]) * Lv[i][0] + (z - pts[i][1]) * Lv[i][1];
    return Math.max(-edgeA[i], Math.min(edgeA[i], lat)) * bk[i];
  };
  const bh = (i: number, x: number, z: number) => hs[i] + bankOff(i, x, z);

  // Pozos: hundimientos reales en el asfalto
  const holes = deco
    .filter((d): d is PointItem => d.kind === "point" && d.type === "pothole")
    .map((d) => {
      const [x, z] = proj.toXZ(d);
      return { x, z, r: Math.max(0.15, (d.size ?? 1) / 2), depth: Math.max(0.01, (d.depth ?? 8) / 100) };
    });
  /** cuánto baja el asfalto en (x, z) por los pozos (m, negativo) */
  const holeDy = (x: number, z: number) => {
    let dy = 0;
    for (const h of holes) {
      const r = Math.hypot(x - h.x, z - h.z);
      if (r >= h.r) continue;
      // fondo plano y bordes cortados (no un plato)
      const t = Math.min(1, (h.r - r) / (h.r * 0.35));
      dy = Math.min(dy, -h.depth * t * t * (3 - 2 * t));
    }
    return dy;
  };
  const inHole = (x: number, z: number) => holes.some((h) => Math.hypot(x - h.x, z - h.z) < h.r);

  // 4) Mallas de la pista
  const road = new MeshBuilder();
  const holeMesh = new MeshBuilder(); // fondo de los pozos (también es pista para la física)
  const kerbs = new MeshBuilder();
  const edges = new MeshBuilder();
  const edgesPlain = new MeshBuilder(); // banquina sin línea blanca
  const LINE_W = 0.25; // ancho de la línea blanca de borde, m
  const outsideQuads: [V3, V3, V3, V3][] = []; // franja de afuera de la línea: pasto / superficie de la zona
  const cum: number[] = [0];
  for (let i = 1; i <= n; i++) cum.push(cum[i - 1] + Math.hypot(pts[i % n][0] - pts[i - 1][0], pts[i % n][1] - pts[i - 1][1]));
  const vRoad = (i: number) => cum[i] / 6; // textura de asfalto: 6 m x 6 m
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ii = i, jj = i + 1; // índices de longitud acumulada (para que la UV no salte al cerrar)
    const segHoles = holes.some((h) => Math.hypot((pts[i][0] + pts[j][0]) / 2 - h.x, (pts[i][1] + pts[j][1]) / 2 - h.z) < h.r + Math.max(halfA[i], halfA[j]) + SPACING);
    if (segHoles) {
      // tramo con pozo: se subdivide en una grilla de ~12 cm y se hunde
      const segLen = Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]);
      const NS = Math.ceil((2 * Math.max(halfA[i], halfA[j])) / 0.12), NT = Math.max(1, Math.ceil(segLen / 0.12));
      const cache = new Map<string, number>();
      const P = (si: number, ti: number) => {
        const s0 = si / NS, t0 = ti / NT;
        const L = [lRoad[i][0] + (lRoad[j][0] - lRoad[i][0]) * t0, lRoad[i][1] + (lRoad[j][1] - lRoad[i][1]) * t0];
        const Rr = [rRoad[i][0] + (rRoad[j][0] - rRoad[i][0]) * t0, rRoad[i][1] + (rRoad[j][1] - rRoad[i][1]) * t0];
        const x = L[0] + (Rr[0] - L[0]) * s0, z = L[1] + (Rr[1] - L[1]) * s0;
        return { x, z, y: bh(i, x, z) * (1 - t0) + bh(j, x, z) * t0 + holeDy(x, z), u: 2 * s0, v: vRoad(ii) + (vRoad(jj) - vRoad(ii)) * t0 };
      };
      const vert = (mb: MeshBuilder, tag: string, si: number, ti: number) => {
        const k = `${tag}${si},${ti}`;
        let id = cache.get(k);
        if (id === undefined) {
          const q = P(si, ti);
          cache.set(k, (id = mb.v(q.x, q.y, q.z, q.u, q.v)));
        }
        return id;
      };
      for (let ti = 0; ti < NT; ti++)
        for (let si = 0; si < NS; si++) {
          const c0 = P(si + 0.5, ti + 0.5);
          const hole = inHole(c0.x, c0.z);
          const mb = hole ? holeMesh : road, tag = hole ? "h" : "r";
          mb.quad(vert(mb, tag, si, ti), vert(mb, tag, si + 1, ti), vert(mb, tag, si, ti + 1), vert(mb, tag, si + 1, ti + 1));
        }
    } else {
      const a = road.v(lRoad[i][0], bh(i, ...lRoad[i]), lRoad[i][1], 0, vRoad(ii));
      const b = road.v(rRoad[i][0], bh(i, ...rRoad[i]), rRoad[i][1], 2, vRoad(ii));
      const c = road.v(lRoad[j][0], bh(j, ...lRoad[j]), lRoad[j][1], 0, vRoad(jj));
      const d = road.v(rRoad[j][0], bh(j, ...rRoad[j]), rRoad[j][1], 2, vRoad(jj));
      road.quad(a, b, c, d);
    }
    // franjas laterales
    for (const side of [0, 1]) {
      const inner = side === 0 ? lRoad : rRoad;
      const outer = side === 0 ? lEdge : rEdge;
      const isKerb = kerbSide[side][i] && kerbSide[side][j];
      const plain = !isKerb && !(lineSide[side][i] && lineSide[side][j]);
      const mb = isKerb ? kerbs : plain ? edgesPlain : edges;
      const vv = (k: number) => (isKerb ? cum[k] / 3 : plain ? cum[k] / 6 : cum[k] / 12);
      const u1 = plain ? p.stripWidth / 6 : 1; // asfalto liso: misma escala que la pista
      const kh = (p.kerbHeight ?? 0) / 100;
      if (isKerb) {
        // piano: 1 cm más alto que el asfalto (escaloncito en el borde) + la altura elegida en el medio,
        // y baja al pasto del lado de afuera; en las puntas sube de a poco
        const LIP = 0.01;
        const ks = kerbSide[side];
        const full = (k: number) => (ks[(k - 1 + n) % n] && ks[k] && ks[(k + 1) % n] ? 1 : 0);
        const prof: [number, number][] = kh > 0
          ? [[0, 0], [0, LIP], [0.22, LIP + kh], [0.78, LIP + kh], [1, 0]]
          : [[0, 0], [0, LIP], [0.85, LIP], [1, 0]]; // [fracción del ancho, altura en m]
        for (let q = 0; q < prof.length - 1; q++) {
          const [f0, y0] = prof[q], [f1, y1] = prof[q + 1];
          const P = (k: number, kk: number, f: number, y: number) =>
            {
              const X = inner[k][0] + (outer[k][0] - inner[k][0]) * f, Z = inner[k][1] + (outer[k][1] - inner[k][1]) * f;
              return kerbs.v(X, bh(k, X, Z) + y * full(k), Z, f, vv(kk));
            };
          if (f0 === f1) {
            // escalón vertical: mira hacia el asfalto
            const A = P(i, ii, f0, y0), B = P(i, ii, f1, y1), C = P(j, jj, f0, y0), D = P(j, jj, f1, y1);
            const nx = (inner[i][0] - outer[i][0]), nz = (inner[i][1] - outer[i][1]), nl = Math.hypot(nx, nz) || 1;
            kerbs.quad(B, A, D, C, [nx / nl, 0, nz / nl]);
            continue;
          }
          kerbs.quad(P(i, ii, f0, y0), P(i, ii, f1, y1), P(j, jj, f0, y0), P(j, jj, f1, y1));
        }
        continue;
      }
      if (!isKerb && !p.edgeAsphalt) {
        // sólo la línea blanca (si hay) y de ahí para afuera pasto (o la superficie de la zona)
        const fl = plain ? 0 : Math.min(1, LINE_W / p.stripWidth);
        const mid = (k: number): V2 => [inner[k][0] + (outer[k][0] - inner[k][0]) * fl, inner[k][1] + (outer[k][1] - inner[k][1]) * fl];
        const mi = mid(i), mj = mid(j);
        if (fl > 0) {
          const ul = 0.2; // sólo la parte blanca de la textura de borde
          edges.quad(
            edges.v(inner[i][0], bh(i, ...inner[i]), inner[i][1], 0, vv(ii)),
            edges.v(mi[0], bh(i, ...mi), mi[1], ul, vv(ii)),
            edges.v(inner[j][0], bh(j, ...inner[j]), inner[j][1], 0, vv(jj)),
            edges.v(mj[0], bh(j, ...mj), mj[1], ul, vv(jj))
          );
        }
        if (fl < 1) outsideQuads.push([[mi[0], bh(i, ...mi), mi[1]], [outer[i][0], bh(i, ...outer[i]), outer[i][1]], [mj[0], bh(j, ...mj), mj[1]], [outer[j][0], bh(j, ...outer[j]), outer[j][1]]]);
        continue;
      }
      const a2 = mb.v(inner[i][0], bh(i, ...inner[i]), inner[i][1], 0, vv(ii));
      const b2 = mb.v(outer[i][0], bh(i, ...outer[i]), outer[i][1], u1, vv(ii));
      const c2 = mb.v(inner[j][0], bh(j, ...inner[j]), inner[j][1], 0, vv(jj));
      const d2 = mb.v(outer[j][0], bh(j, ...outer[j]), outer[j][1], u1, vv(jj));
      mb.quad(a2, b2, c2, d2);
    }
  }

  // 5) Terreno: triangulación de Delaunay con los bordes de la pista
  const index = new SegmentIndex(pts, hs);
  const QR = maxEdge + 3 + p.blendDistance + 10;
  // Calle de boxes: polígono + puntos de borde, a la altura de la pista
  type Pit = { poly: V2[]; pts: { x: number; z: number; h: number }[]; center: { x: number; z: number; h: number; t: V2 }[]; total: number };
  const pits: Pit[] = [];
  for (const it of deco.filter((d): d is LinearItem => d.kind === "linear" && d.type === "pitlane")) {
    const i0 = Math.round(it.f0 * n) % n, i1 = Math.round(it.f1 * n) % n;
    const count = (i1 - i0 + n) % n;
    if (count < 10) continue;
    const idx = Array.from({ length: count + 1 }, (_, k) => (i0 + k) % n);
    const cumP = [0];
    for (let k = 1; k < idx.length; k++) cumP.push(cumP[k - 1] + Math.hypot(pts[idx[k]][0] - pts[idx[k - 1]][0], pts[idx[k]][1] - pts[idx[k - 1]][1]));
    const total = cumP[cumP.length - 1];
    const inner: V2[] = [], outer: V2[] = [];
    const pit: Pit = { poly: [], pts: [], center: [], total };
    idx.forEach((i, k) => {
      const lat = pitLateral(cumP[k], total, it.offset, edge);
      const l = leftOf(tans[i]);
      const at = (d: number): V2 => [pts[i][0] + l[0] * it.side * d, pts[i][1] + l[1] * it.side * d];
      const hAt = (d: number) => hs[i] - 0.01 * Math.max(0, d - edge - 3); // casi plana, a nivel de pista
      const a = at(lat - PIT_WIDTH / 2), b = at(lat + PIT_WIDTH / 2), c = at(lat);
      inner.push(a); outer.push(b);
      pit.center.push({ x: c[0], z: c[1], h: hAt(lat), t: tans[i] });
      for (const d of [lat - PIT_WIDTH / 2, lat - PIT_WIDTH / 4, lat, lat + PIT_WIDTH / 4, lat + PIT_WIDTH / 2]) {
        const q = at(d);
        pit.pts.push({ x: q[0], z: q[1], h: hAt(d) });
      }
    });
    pit.poly = [...inner, ...outer.reverse()];
    pits.push(pit);
  }
  const pitAt = (x: number, z: number) => pits.findIndex((pp) => pointInPolygon(x, z, pp.poly));

  // Calles libres (se completan más abajo, después de definir terrainH)
  type Path = { poly: V2[]; surf: "apron" | "gravel" | "pitlane" | "startroad" | "startcut"; center: { x: number; z: number; h: number; t: V2 }[]; pts: { x: number; z: number; h: number }[] };
  const paths: Path[] = [];
  const pitLines: { c: Path["center"][number]; half: number }[] = [];
  const startRoads: { center: Path["center"]; half: number }[] = []; // rectas de largada aparte
  const PATH_KW = 1.2; // ancho de los pianos de las calles dibujadas
  const pathDecos: { it: PathItem; center: Path["center"]; left: V2[]; right: V2[]; half: number; ranges: [number, number, Path["surf"]][] }[] = [];
  const pathH = (x: number, z: number): number | null => {
    for (const pa of paths) {
      if (!pointInPolygon(x, z, pa.poly)) continue;
      let best = Infinity, h = 0;
      for (const c of pa.center) {
        const d = (c.x - x) ** 2 + (c.z - z) ** 2;
        if (d < best) { best = d; h = c.h; }
      }
      return h;
    }
    return null;
  };

  const terrainH = (x: number, z: number, near?: { d: number; h: number; i?: number }) => {
    const q0 = near ?? index.nearest(x, z, QR);
    // con peralte, la banquina arranca a la altura del borde inclinado
    const q = isFinite(q0.d) && q0.i !== undefined && q0.i >= 0 ? { ...q0, h: q0.h + bankOff(q0.i, x, z) } : q0;
    if (pits.length && isFinite(q.d) && pitAt(x, z) >= 0) return q.h - 0.01 * Math.max(0, q.d - edge - 3);
    if (paths.length) {
      const ph = pathH(x, z);
      if (ph !== null) return ph;
    }
    const dem = demRel(x, z);
    if (!isFinite(q.d)) return dem;
    const u = q.d - edgeOf(q);
    if (u <= 0) return q.h;
    const shoulder = q.h - 0.03 * Math.min(u, 3);
    const t = smoothstep((u - 3) / p.blendDistance);
    return shoulder * (1 - t) + dem * t;
  };

  // el terreno cubre la pista y también todo lo que pusiste (calles, muros, zonas, objetos), más el margen elegido
  const extentXZ = decoExtent(deco).map((q) => proj.toXZ(q));
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const q of [...pts, ...extentXZ]) {
    minX = Math.min(minX, q[0]); maxX = Math.max(maxX, q[0]);
    minZ = Math.min(minZ, q[1]); maxZ = Math.max(maxZ, q[1]);
  }
  minX -= p.terrainMargin; maxX += p.terrainMargin; minZ -= p.terrainMargin; maxZ += p.terrainMargin;
  // celdas de 50 m "importantes" (cerca de calles/objetos): ahí el terreno va con detalle aunque estén lejos de la pista
  const busy = new Set<string>();
  {
    const mark = (x: number, z: number) => {
      const cx = Math.floor(x / 50), cz = Math.floor(z / 50);
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) busy.add(`${cx + a},${cz + b}`);
    };
    for (const d of deco) {
      if (d.kind !== "path" && d.kind !== "wall") continue;
      const P = d.pts.map((q) => proj.toXZ(q));
      for (let i = 0; i < P.length - 1; i++) {
        const L = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]), m = Math.max(1, Math.ceil(L / 25));
        for (let k = 0; k <= m; k++) mark(P[i][0] + ((P[i + 1][0] - P[i][0]) * k) / m, P[i][1] + ((P[i + 1][1] - P[i][1]) * k) / m);
      }
    }
    for (const q of extentXZ) mark(q[0], q[1]);
  }

  const tx: number[] = [], tz: number[] = [], th: number[] = [];
  const isEdge: boolean[] = [];
  const occupied = new Set<string>();
  const occKey = (x: number, z: number) => `${Math.round(x / 1.5)},${Math.round(z / 1.5)}`;
  const addPt = (x: number, z: number, h: number, edgePt: boolean) => {
    tx.push(x); tz.push(z); th.push(h); isEdge.push(edgePt);
    occupied.add(occKey(x, z));
  };
  for (let i = 0; i < n; i++) {
    addPt(lEdge[i][0], lEdge[i][1], bh(i, ...lEdge[i]), true);
    addPt(rEdge[i][0], rEdge[i][1], bh(i, ...rEdge[i]), true);
  }
  for (const it of deco.filter((d): d is PathItem => d.kind === "path" && d.pts.length >= 2)) {
    // suavizado de esquinas (Chaikin) y remuestreo cada 2 m
    let P: V2[] = it.pts.map((q) => proj.toXZ(q));
    for (let r = 0; r < 3; r++) {
      const Q: V2[] = [P[0]];
      for (let i = 0; i < P.length - 1; i++) {
        const a = P[i], b = P[i + 1];
        Q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
      }
      Q.push(P[P.length - 1]);
      P = Q;
    }
    const R: V2[] = [P[0]];
    for (let i = 1; i < P.length; i++) {
      const a = R[R.length - 1], b = P[i];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const k = Math.floor(L / 2);
      for (let j = 1; j <= k; j++) R.push([a[0] + ((b[0] - a[0]) * j * 2) / L, a[1] + ((b[1] - a[1]) * j * 2) / L]);
      if (L - k * 2 > 0.3 || i === P.length - 1) R.push(b);
    }
    if (R.length < 2) continue;
    const raw = R.map((q) => terrainH(q[0], q[1]));
    // altura suavizada a lo largo (sigma ~10 m), sin cerrar el lazo
    const sm = raw.map((_, i) => {
      let acc = 0, w = 0;
      for (let k = -15; k <= 15; k++) {
        const j = Math.max(0, Math.min(raw.length - 1, i + k));
        const ww = Math.exp(-(k * k) / 50);
        acc += raw[j] * ww;
        w += ww;
      }
      return acc / w;
    });
    const half2 = Math.max(1.5, it.width / 2);
    const left: V2[] = [], right: V2[] = [];
    const center: Path["center"] = [], bpts: Path["pts"] = [];
    R.forEach((q, i) => {
      const a = R[Math.max(0, i - 1)], b = R[Math.min(R.length - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const lx = (b[1] - a[1]) / l, lz = -(b[0] - a[0]) / l;
      const h = sm[i];
      center.push({ x: q[0], z: q[1], h, t: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] });
      for (const f of [-1, -0.5, 0, 0.5, 1]) bpts.push({ x: q[0] + lx * half2 * f, z: q[1] + lz * half2 * f, h });
      // con pianos: el terreno también queda a nivel debajo de ellos
      if (it.kerbs && it.kerbs !== "none") for (const f of [-1, 1]) for (const e of [PATH_KW * 0.5, PATH_KW + 0.3]) bpts.push({ x: q[0] + lx * (half2 + e) * f, z: q[1] + lz * (half2 + e) * f, h });
      left.push([q[0] + lx * half2, q[1] + lz * half2]);
      right.push([q[0] - lx * half2, q[1] - lz * half2]);
    });
    // tramos: en la calle de boxes, el del medio (con limitador) es superficie PITLANE
    const cumR = [0];
    for (let i = 1; i < R.length; i++) cumR.push(cumR[i - 1] + Math.hypot(R[i][0] - R[i - 1][0], R[i][1] - R[i - 1][1]));
    const totalR = cumR[cumR.length - 1];
    const idxAt = (f: number) => {
      const d = Math.max(0, Math.min(1, f)) * totalR;
      let i = 0;
      while (i < R.length - 1 && cumR[i] < d) i++;
      return i;
    };
    const ranges: [number, number, Path["surf"]][] = [];
    if (it.type === "pitroad") {
      const [l0, l1] = [Math.min(it.lim0 ?? PIT_LIMIT_DEFAULT[0], it.lim1 ?? PIT_LIMIT_DEFAULT[1]), Math.max(it.lim0 ?? PIT_LIMIT_DEFAULT[0], it.lim1 ?? PIT_LIMIT_DEFAULT[1])];
      const i0 = idxAt(l0), i1 = Math.max(i0 + 1, idxAt(l1));
      if (i0 > 0) ranges.push([0, i0, "apron"]);
      ranges.push([i0, Math.min(R.length - 1, i1), "pitlane"]);
      if (i1 < R.length - 1) ranges.push([i1, R.length - 1, "apron"]);
      // líneas pintadas de inicio y fin del limitador
      for (const k of [i0, Math.min(R.length - 1, i1)]) pitLines.push({ c: center[k], half: half2 });
    } else if (it.type === "startroad") {
      ranges.push([0, R.length - 1, it.onlyStart ? "startcut" : "startroad"]);
      startRoads.push({ center, half: half2 });
    } else ranges.push([0, R.length - 1, it.type === "gravelroad" ? "gravel" : "apron"]);
    pathDecos.push({ it, center, left, right, half: half2, ranges });
    ranges.forEach(([a, b, surf], ri) => {
      const pa: Path = {
        poly: [...left.slice(a, b + 1), ...right.slice(a, b + 1).reverse()],
        surf,
        center: center.slice(a, b + 1),
        pts: ri === 0 ? bpts : [], // los puntos de borde se cargan una sola vez
      };
      paths.push(pa);
    });
  }

  // Anillos paralelos a la pista (transición suave)
  const rings = [2.5, 6, 11, 18, 27, 38];
  for (const rd of rings) {
    const step = rd < 10 ? 1 : 2;
    for (let i = 0; i < n; i += step) {
      for (const sgn of [1, -1]) {
        const l = leftOf(tans[i]);
        const x = pts[i][0] + l[0] * sgn * (edgeA[i] + rd), z = pts[i][1] + l[1] * sgn * (edgeA[i] + rd);
        const q = index.nearest(x, z, QR);
        if (!isFinite(q.d) || Math.abs(q.d - (edgeOf(q) + rd)) > 1.0) continue;
        if (occupied.has(occKey(x, z))) continue;
        addPt(x, z, terrainH(x, z, q), false);
      }
    }
  }
  for (const pp of [...pits, ...paths])
    for (const q of pp.pts) {
      if (q.x < minX || q.x > maxX || q.z < minZ || q.z > maxZ) continue;
      const nq = index.nearest(q.x, q.z, QR);
      if (nq.d < edgeOf(nq) + 1.2) continue;
      if (occupied.has(occKey(q.x, q.z))) continue;
      addPt(q.x, q.z, q.h, false);
    }

  // Zonas de grava / tierra: polígonos en XZ y puntos sobre su contorno (bordes más prolijos)
  const zones = deco.filter((d) => d.kind === "zone" && d.type !== "forest" && d.type !== "patch" && d.poly.length >= 3).map((d) => ({ type: (d as { type: ZoneType }).type, poly: (d as { poly: LatLng[] }).poly.map((q) => proj.toXZ(q)) }));
  for (const z of zones) {
    for (let i = 0; i < z.poly.length; i++) {
      const A = z.poly[i], B = z.poly[(i + 1) % z.poly.length];
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      const steps = Math.max(1, Math.ceil(L / 2));
      for (let k = 0; k < steps; k++) {
        const x = A[0] + ((B[0] - A[0]) * k) / steps, zz = A[1] + ((B[1] - A[1]) * k) / steps;
        if (x < minX || x > maxX || zz < minZ || zz > maxZ) continue;
        const q = index.nearest(x, zz, QR);
        if (q.d < edgeOf(q) + 1.2) continue;
        const key = occKey(x, zz);
        if (occupied.has(key)) continue;
        addPt(x, zz, terrainH(x, zz, q), false);
      }
    }
  }
  const zoneAt = (x: number, z: number): ZoneType | "grass" | "pitlane" | "apron" | "startroad" | "startcut" => {
    for (const pa of paths) if (pa.surf === "pitlane" && pointInPolygon(x, z, pa.poly)) return "pitlane";
    if (pits.length && pitAt(x, z) >= 0) return "pitlane";
    for (const pa of paths) if (pointInPolygon(x, z, pa.poly)) return pa.surf;
    for (let i = zones.length - 1; i >= 0; i--) if (pointInPolygon(x, z, zones[i].poly)) return zones[i].type === "asphalt" ? "apron" : zones[i].type;
    return "grass";
  };

  // Grilla regular (más espaciada lejos de la pista y de lo que pusiste, para que no pese de más)
  const G = p.terrainSpacing;
  let iz = 0;
  for (let z = minZ; z <= maxZ + 1e-6; z += G, iz++) {
    let ix = 0;
    for (let x = minX; x <= maxX + 1e-6; x += G, ix++) {
      const q = index.nearest(x, z, QR);
      const far = !isFinite(q.d) || q.d > 250;
      if (far && !busy.has(`${Math.floor(x / 50)},${Math.floor(z / 50)}`)) {
        const dTrack = isFinite(q.d) ? q.d : 1e9;
        const step = dTrack > 600 ? 6 : 3; // cada 3 (o 6) puntos de la grilla
        const border = ix === 0 || iz === 0 || x + G > maxX + 1e-6 || z + G > maxZ + 1e-6; // el borde del terreno queda completo
        if (!border && (ix % step || iz % step)) continue;
      }
      if (q.d < edgeOf(q) + 3) continue; // demasiado cerca del borde de pista
      const k = occKey(x, z);
      let near = false;
      const [kx, kz] = k.split(",").map(Number);
      for (let dx = -1; dx <= 1 && !near; dx++) for (let dz = -1; dz <= 1 && !near; dz++) if (occupied.has(`${kx + dx},${kz + dz}`)) near = true;
      if (near) continue;
      addPt(x, z, terrainH(x, z, q), false);
    }
  }

  const coords = new Float64Array(tx.length * 2);
  for (let i = 0; i < tx.length; i++) {
    coords[i * 2] = tx[i];
    coords[i * 2 + 1] = tz[i];
  }
  const del = new Delaunator(coords);
  const tris = del.triangles;

  // Polígonos de borde para descartar triángulos sobre la pista
  const inRoad = (x: number, z: number) => pointInPolygon(x, z, lEdge) !== pointInPolygon(x, z, rEdge);

  // Partir el terreno en bloques de 250 m (mejor para culling de AC)
  const CHUNK = 250;
  const chunks = new Map<string, { mb: MeshBuilder; map: Map<number, number>; surf: string }>();
  let terrainTris = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    const cx = (tx[a] + tx[b] + tx[c]) / 3, cz = (tz[a] + tz[b] + tz[c]) / 3;
    if (isEdge[a] || isEdge[b] || isEdge[c]) {
      const q = index.nearest(cx, cz, maxEdge + 5);
      if (q.d < edgeOf(q) + 2 && inRoad(cx, cz)) continue;
    }
    const surf = zones.length || pits.length || paths.length ? zoneAt(cx, cz) : "grass";
    const key = `${surf}|${Math.floor(cx / CHUNK)},${Math.floor(cz / CHUNK)}`;
    let ch = chunks.get(key);
    if (!ch) chunks.set(key, (ch = { mb: new MeshBuilder(), map: new Map(), surf }));
    const loc = [a, b, c].map((g) => {
      let v = ch!.map.get(g);
      if (v === undefined) {
        v = ch!.mb.v(tx[g], th[g], tz[g], tx[g] / 8, tz[g] / 8);
        ch!.map.set(g, v);
      }
      return v;
    });
    ch.mb.tri(loc[0], loc[1], loc[2]);
    terrainTris++;
  }

  const meshes: Kn5MeshData[] = [];
  meshes.push(road.toMesh("1ROAD_SUB0", "asphalt"));
  if (!edges.empty) meshes.push(edges.toMesh("1ROAD_SUB1", "edge"));
  if (!edgesPlain.empty) meshes.push(edgesPlain.toMesh("1ROAD_SUB2", "asphalt"));
  if (!holeMesh.empty) {
    holeMesh.recomputeNormals();
    meshes.push(holeMesh.toMesh("1ROAD_SUB3", "pothole"));
  }
  const offHoles = holes.filter((h) => { const q = index.nearest(h.x, h.z, maxEdge + 30); return q.d > halfOf(q); }).length;
  if (offHoles) warnings.push(`${offHoles === 1 ? "Un pozo quedó" : `${offHoles} pozos quedaron`} afuera del asfalto y no se hizo: ponelo sobre la pista.`);
  // Parches de asfalto: capa apenas arriba de la pista, con superficie propia (menos agarre) y junta de brea
  const patchMbs = { a: new MeshBuilder(), b: new MeshBuilder(), c: new MeshBuilder() };
  const tarMb = new MeshBuilder();
  for (const it of deco.filter((d): d is ZoneItem => d.kind === "zone" && d.type === "patch" && d.poly.length >= 3)) {
    const patchMb = patchMbs[it.grip ?? "b"];
    {
      // ¿alguna parte cae sobre el asfalto? (vértices y una grilla de 1 m adentro)
      const pc = it.poly.map((q) => proj.toXZ(q));
      const xs0 = pc.map((q) => q[0]), zs0 = pc.map((q) => q[1]);
      const onR = (x: number, z: number) => { const q = index.nearest(x, z, maxEdge + 30); return q.d < halfOf(q); };
      let onRoad = pc.some((q) => onR(q[0], q[1]));
      for (let x = Math.min(...xs0); x <= Math.max(...xs0) && !onRoad; x += 1)
        for (let z = Math.min(...zs0); z <= Math.max(...zs0) && !onRoad; z += 1)
          if (pointInPolygon(x, z, pc) && onR(x, z)) onRoad = true;
      if (!onRoad) {
        warnings.push("Un parche de asfalto quedó afuera de la pista y no se dibujó: ponelo sobre el asfalto.");
        continue;
      }
    }
    const poly = it.poly.map((q) => proj.toXZ(q));
    const roadY = (x: number, z: number) => {
      const q = index.nearest(x, z, maxEdge + 10);
      return q.d < halfOf(q) + 0.02 ? q.h + (q.i >= 0 ? bankOff(q.i, x, z) : 0) + holeDy(x, z) : null;
    };
    /** el parche no sale del asfalto: lo que queda afuera se corre hasta el borde */
    const clampToRoad = (x: number, z: number): V2 => {
      const q = index.nearest(x, z, maxEdge + 30);
      const half = halfOf(q);
      if (q.i < 0 || q.d <= half - 0.03) return [x, z];
      const a = pts[q.i], b = pts[(q.i + 1) % n];
      const cx = a[0] + (b[0] - a[0]) * q.t, cz = a[1] + (b[1] - a[1]) * q.t;
      const k = (half - 0.03) / q.d;
      return [cx + (x - cx) * k, cz + (z - cz) * k];
    };
    // puntos: borde cada 0,6 m + grilla interior de 0,6 m
    const P: V2[] = [];
    for (let k = 0; k < poly.length; k++) {
      const A = poly[k], B = poly[(k + 1) % poly.length];
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]), m = Math.max(1, Math.ceil(L / 0.6));
      for (let q = 0; q < m; q++) P.push(clampToRoad(A[0] + ((B[0] - A[0]) * q) / m, A[1] + ((B[1] - A[1]) * q) / m));
    }
    const xs = poly.map((q) => q[0]), zs = poly.map((q) => q[1]);
    for (let x = Math.min(...xs) + 0.3; x < Math.max(...xs); x += 0.6)
      for (let z = Math.min(...zs) + 0.3; z < Math.max(...zs); z += 0.6) if (pointInPolygon(x, z, poly)) { const q = index.nearest(x, z, maxEdge + 10); if (q.d < halfOf(q) - 0.3) P.push([x, z]); }
    const dl = new Delaunator(P.flat());
    const ids = new Map<number, number>();
    const vid = (g: number) => {
      let id = ids.get(g);
      if (id === undefined) {
        const [x, z] = P[g];
        ids.set(g, (id = patchMb.v(x, (roadY(x, z) ?? 0) + 0.006, z, x / 6, z / 6)));
      }
      return id;
    };
    for (let t = 0; t < dl.triangles.length; t += 3) {
      const [a, b, c] = [dl.triangles[t], dl.triangles[t + 1], dl.triangles[t + 2]];
      const cx = (P[a][0] + P[b][0] + P[c][0]) / 3, cz = (P[a][1] + P[b][1] + P[c][1]) / 3;
      const qc = index.nearest(cx, cz, maxEdge + 10);
      if (!pointInPolygon(cx, cz, poly) || qc.d > halfOf(qc) || [a, b, c].some((g) => roadY(P[g][0], P[g][1]) === null)) continue;
      patchMb.tri(vid(a), vid(b), vid(c), [0, 1, 0]);
    }
    // junta de brea en el contorno
    const border: V2[] = [];
    const moved: boolean[] = [];
    for (let k = 0; k < poly.length; k++) {
      const A = poly[k], B = poly[(k + 1) % poly.length];
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]), m = Math.max(1, Math.ceil(L / 0.6));
      for (let q = 0; q < m; q++) {
        const x = A[0] + ((B[0] - A[0]) * q) / m, z = A[1] + ((B[1] - A[1]) * q) / m;
        const c = clampToRoad(x, z);
        border.push(c);
        moved.push(c[0] !== x || c[1] !== z);
      }
    }
    for (let k = 0; k < border.length; k++) {
      const A = border[k], B = border[(k + 1) % border.length];
      if (moved[k] && moved[(k + 1) % border.length]) continue; // sobre el borde de la pista no va junta
      const ya = roadY(A[0], A[1]), yb = roadY(B[0], B[1]);
      if (ya === null || yb === null) continue;
      const dx = B[0] - A[0], dz = B[1] - A[1], l = Math.hypot(dx, dz) || 1;
      const nx = (-dz / l) * 0.05, nz = (dx / l) * 0.05;
      const q = [
        tarMb.v(A[0] - nx, ya + 0.01, A[1] - nz, 0, 0), tarMb.v(A[0] + nx, ya + 0.01, A[1] + nz, 1, 0),
        tarMb.v(B[0] - nx, yb + 0.01, B[1] - nz, 0, 1), tarMb.v(B[0] + nx, yb + 0.01, B[1] + nz, 1, 1),
      ];
      tarMb.quad(q[0], q[1], q[2], q[3], [0, 1, 0]);
    }
  }
  for (const [g, mb] of Object.entries(patchMbs)) if (!mb.empty) meshes.push(mb.toMesh(`1PATCH${g.toUpperCase()}_SUB0`, "patch", { castShadows: false }));
  if (!tarMb.empty) meshes.push(tarMb.toMesh("PATCH_TAR", "tar", { castShadows: false }));
  if (!kerbs.empty) meshes.push(kerbs.toMesh("1KERB_SUB0", "kerb"));
  // franja afuera de la línea blanca: misma superficie y textura que el terreno de al lado
  const outside = new Map<string, MeshBuilder>();
  for (const q of outsideQuads) {
    const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cz = (q[0][2] + q[1][2] + q[2][2] + q[3][2]) / 4;
    const surf = zones.length || pits.length || paths.length ? zoneAt(cx, cz) : "grass";
    let mb = outside.get(surf);
    if (!mb) outside.set(surf, (mb = new MeshBuilder()));
    const [a, b, c, d] = q.map((v) => mb!.v(v[0], v[1], v[2], v[0] / 8, v[2] / 8));
    mb.quad(a, b, c, d);
  }
  const physName = (surf: string) => (surf === "startroad" ? "ROAD" : surf === "startcut" ? "STARTCUT" : surf.toUpperCase());
  const matName = (surf: string) => (surf === "startroad" || surf === "startcut" ? "asphalt" : surf);
  for (const [surf, mb] of outside) meshes.push(mb.toMesh(`1${physName(surf)}_EDGE`, matName(surf)));

  // Calles dibujadas: capa de asfalto con borde prolijo, pianos y líneas blancas
  {
    const overlay = new Map<string, { mb: MeshBuilder; name: string; mat: string }>();
    const pkerb = new MeshBuilder(), pline = new MeshBuilder();
    const khP = (p.kerbHeight ?? 0) / 100, LIP = 0.01;
    /** ¿el punto está sobre la pista principal (asfalto, pianos o banquina)? */
    const onTrack = (x: number, z: number) => {
      const q = index.nearest(x, z, maxEdge + 5);
      return q.i >= 0 && q.d < edgeOf(q) + 0.1;
    };
    pathDecos.forEach((pd, pi) => {
      const C = pd.center, nC = C.length;
      // asfalto (o la superficie de cada tramo) apenas arriba del terreno, con el borde recto
      for (const [a, b, surf] of pd.ranges) {
        const key = `${physName(surf)}|${matName(surf)}`;
        let o = overlay.get(key);
        if (!o) overlay.set(key, (o = { mb: new MeshBuilder(), name: `1${physName(surf)}_PATH${overlay.size}`, mat: matName(surf) }));
        for (let i = a; i < b; i++) {
          const j = i + 1;
          // en celdas a lo ancho: donde la calle cruza la pista, la pista manda y la calle no se pone encima
          const COLS = 6;
          const at = (k: number, f: number): V2 => [pd.left[k][0] + (pd.right[k][0] - pd.left[k][0]) * f, pd.left[k][1] + (pd.right[k][1] - pd.left[k][1]) * f];
          const v = (q: V2, h: number) => o!.mb.v(q[0], h + 0.006, q[1], q[0] / 8, q[1] / 8);
          for (let cI = 0; cI < COLS; cI++) {
            const f0 = cI / COLS, f1 = (cI + 1) / COLS;
            const A = at(i, f0), B = at(i, f1), Cq = at(j, f0), Dq = at(j, f1);
            if (onTrack((A[0] + B[0] + Cq[0] + Dq[0]) / 4, (A[1] + B[1] + Cq[1] + Dq[1]) / 4)) continue;
            o.mb.quad(v(A, C[i].h), v(B, C[i].h), v(Cq, C[j].h), v(Dq, C[j].h), [0, 1, 0]);
          }
        }
      }
      // dónde van pianos: en toda la calle o sólo en las curvas (y después pinceles/gomas de esta calle)
      const mode = pd.it.kerbs ?? "none";
      const kerbAt = new Uint8Array(nC);
      const cumP = [0];
      for (let i = 1; i < nC; i++) cumP.push(cumP[i - 1] + Math.hypot(C[i].x - C[i - 1].x, C[i].z - C[i - 1].z));
      const idxAtF = (f: number) => {
        const d = Math.max(0, Math.min(1, f)) * cumP[nC - 1];
        let i = 0;
        while (i < nC - 1 && cumP[i] < d) i++;
        return i;
      };
      if (mode === "all") kerbAt.fill(1);
      else if (mode === "curves") {
        for (let i = 1; i < nC - 1; i++) {
          const t0 = C[i - 1].t, t1 = C[i + 1].t;
          const ang = Math.acos(Math.max(-1, Math.min(1, t0[0] * t1[0] + t0[1] * t1[1])));
          const seg = Math.hypot(C[i + 1].x - C[i - 1].x, C[i + 1].z - C[i - 1].z);
          if (ang > 1e-4 && seg / ang < p.kerbRadius) for (let k = -3; k <= 3; k++) kerbAt[Math.max(0, Math.min(nC - 1, i + k))] = 1;
        }
      }
      const cum = cumP;
      // por lado: [izquierda, derecha]
      const kSide = [kerbAt.slice(), kerbAt.slice()];
      const lSide = [new Uint8Array(nC).fill(pd.it.edgeLines ? 1 : 0), new Uint8Array(nC).fill(pd.it.edgeLines ? 1 : 0)];
      for (const t of deco.filter((d): d is LinearItem => d.kind === "linear" && d.pathId === pd.it.id)) {
        const i0 = idxAtF(Math.min(t.f0, t.f1)), i1 = idxAtF(Math.max(t.f0, t.f1));
        for (let i = i0; i <= i1; i++)
          for (const sd of [0, 1]) {
            if (t.side === 1 && sd !== 0) continue;
            if (t.side === -1 && sd !== 1) continue;
            if (t.type === "addkerb") kSide[sd][i] = 1;
            else if (t.type === "nokerb") kSide[sd][i] = 0;
            else if (t.type === "noline") lSide[sd][i] = 0;
          }
      }
      for (const sg of [1, -1]) {
        const ks = kSide[sg > 0 ? 0 : 1], ls = lSide[sg > 0 ? 0 : 1];
        const E = (i: number, e: number): V2 => {
          const l = leftOf(C[i].t);
          return [C[i].x + l[0] * sg * (pd.half + e), C[i].z + l[1] * sg * (pd.half + e)];
        };
        for (let i = 0; i < nC - 1; i++) {
          const j = i + 1;
          const mid = E(i, PATH_KW / 2), midj = E(j, PATH_KW / 2);
          if (onTrack((mid[0] + midj[0]) / 2, (mid[1] + midj[1]) / 2) || onTrack(...E(i, 0)) || onTrack(...E(j, 0))) continue;
          if (ks[i] && ks[j]) {
            // piano: escaloncito de 1 cm del lado del asfalto + la altura elegida, y baja al pasto
            const full = (k: number) => (ks[Math.max(0, k - 1)] && ks[Math.min(nC - 1, k + 1)] ? 1 : 0);
            const prof: [number, number][] = [[0, 0], [0, LIP], [0.25, LIP + khP], [0.8, LIP + khP], [1, 0]];
            for (let q = 0; q < prof.length - 1; q++) {
              const [f0, y0] = prof[q], [f1, y1] = prof[q + 1];
              const P = (k: number, f: number, y: number) => {
                const X = E(k, f * PATH_KW);
                return pkerb.v(X[0], C[k].h + 0.006 + y * full(k), X[1], f, cum[k] / 3);
              };
              const A = P(i, f0, y0), B = P(i, f1, y1), Cc = P(j, f0, y0), D = P(j, f1, y1);
              if (f0 === f1) {
                const l = leftOf(C[i].t);
                pkerb.quad(B, A, D, Cc, [-l[0] * sg, 0, -l[1] * sg]);
              } else pkerb.quad(A, B, Cc, D, [0, 1, 0]);
            }
          } else if (ls[i] && ls[j]) {
            // línea blanca pegada al borde, del lado de adentro
            const A = E(i, -0.32), B = E(i, -0.2), Cc = E(j, -0.32), D = E(j, -0.2);
            pline.quad(
              pline.v(A[0], C[i].h + 0.02, A[1], 0, 0), pline.v(B[0], C[i].h + 0.02, B[1], 1, 0),
              pline.v(Cc[0], C[j].h + 0.02, Cc[1], 0, 1), pline.v(D[0], C[j].h + 0.02, D[1], 1, 1),
              [0, 1, 0]
            );
          }
        }
      }
      void pi;
    });
    for (const o of overlay.values()) if (!o.mb.empty) meshes.push(o.mb.toMesh(o.name, o.mat));
    if (!pkerb.empty) meshes.push(pkerb.toMesh("1KERB_PATH", "kerb"));
    if (!pline.empty) meshes.push(pline.toMesh("PATH_LINES", "white", { castShadows: false }));
  }
  let ci = 0;
  for (const { mb, surf } of chunks.values()) {
    mb.recomputeNormals();
    meshes.push(mb.toMesh(`1${physName(surf)}_GSUB${ci++}`, matName(surf)));
  }

  // 6) Paredes invisibles en el perímetro
  const walls = new MeshBuilder();
  const perimeter: V2[] = [];
  const W = 10;
  for (let x = minX; x < maxX; x += W) perimeter.push([x, minZ]);
  for (let z = minZ; z < maxZ; z += W) perimeter.push([maxX, z]);
  for (let x = maxX; x > minX; x -= W) perimeter.push([x, maxZ]);
  for (let z = maxZ; z > minZ; z -= W) perimeter.push([minX, z]);
  const cxm = (minX + maxX) / 2, czm = (minZ + maxZ) / 2;
  for (let i = 0; i < perimeter.length; i++) {
    const A = perimeter[i], B = perimeter[(i + 1) % perimeter.length];
    const ha = terrainH(A[0], A[1]), hb = terrainH(B[0], B[1]);
    const inward: [number, number, number] = [cxm - (A[0] + B[0]) / 2, 0, czm - (A[1] + B[1]) / 2];
    for (const face of [inward]) {
      const a = walls.v(A[0], ha + 6, A[1], 0, 0, [face[0], 0, face[2]]);
      const b = walls.v(B[0], hb + 6, B[1], 1, 0, [face[0], 0, face[2]]);
      const c = walls.v(A[0], ha - 3, A[1], 0, 1, [face[0], 0, face[2]]);
      const d = walls.v(B[0], hb - 3, B[1], 1, 1, [face[0], 0, face[2]]);
      walls.quad(a, b, c, d, face);
    }
  }
  walls.recomputeNormals();
  meshes.push(walls.toMesh("1WALL_SUB0", "grass", { renderable: false, castShadows: false }));

  // 6b) Decoración (objetos con y sin colisión)
  // colores elegidos por el usuario: reemplazan las texturas de piano y cubiertas
  const kc = p.kerbColors ?? KERB_DEFAULT, tc = p.tireColors ?? TIRE_DEFAULT;
  const customTex: Record<string, Rgba> = {
    kerb: kerbTexture(kc[0], kc[1]),
    tires: tiresTexture(tc[0], tc[1]),
    tirepaint1: tiresTexture(tc[0], tc[0]),
    tirepaint2: tiresTexture(tc[1], tc[1]),
  };
  if ((p.grassRough ?? 2) >= 2) customTex.grass = roughGrassTexture(p.grassRough ?? 2);
  if (deco.length) {
    const dres = buildDecoration(
        {
          pts,
          tans,
          proj,
          edge: maxEdge,
          edges: edgeA,
          terrainH: (x, z) => terrainH(x, z),
          nearestTrack: (x, z) => {
            const q = index.nearest(x, z, 5000);
            if (q.i < 0) return { d: Infinity, dir: [0, -1] };
            const a = pts[q.i], b = pts[(q.i + 1) % n];
            const px = a[0] + (b[0] - a[0]) * q.t, pz = a[1] + (b[1] - a[1]) * q.t;
            const dx = px - x, dz = pz - z, l = Math.hypot(dx, dz) || 1;
            return { d: q.d, dir: [dx / l, dz / l] };
          },
        },
        deco
      );
    meshes.push(...dres.meshes);
    for (const [k, v] of dres.textures) customTex[k] = v;
  }

  // 7) Línea de largada y objetos lógicos
  let si = autoStartIndex(curvS);
  if (p.startNear) {
    const [sx, sz] = proj.toXZ(p.startNear);
    let bd = Infinity;
    pts.forEach((q, i) => {
      const d = Math.hypot(q[0] - sx, q[1] - sz);
      if (d < bd) { bd = d; si = i; }
    });
  }
  const startLine = new MeshBuilder();
  {
    const i = si;
    const j = (si + 1) % n; // ~2 m de largo
    const a = startLine.v(lRoad[i][0], bh(i, ...lRoad[i]) + 0.02, lRoad[i][1], 0, 0);
    const b = startLine.v(rRoad[i][0], bh(i, ...rRoad[i]) + 0.02, rRoad[i][1], 1, 0);
    const c = startLine.v(lRoad[j][0], bh(j, ...lRoad[j]) + 0.02, lRoad[j][1], 0, 1);
    const d = startLine.v(rRoad[j][0], bh(j, ...rRoad[j]) + 0.02, rRoad[j][1], 1, 1);
    startLine.quad(a, b, c, d);
  }
  meshes.push(startLine.toMesh("START_LINE", "startline", { castShadows: false }));

  const dummies: Kn5Dummy[] = [];
  const paint = new MeshBuilder(); // pintura sobre el asfalto (cajones, limitador)
  const at = (i: number, lateral: number, lift: number): [number, number, number] => {
    const k = ((i % n) + n) % n;
    const l = leftOf(tans[k]);
    return [pts[k][0] + l[0] * lateral, hs[k] + lateral * bk[k] + lift, pts[k][1] + l[1] * lateral];
  };
  const back = (m: number) => si - Math.round(m / SPACING);
  const kart = p.gridType === "kart";
  const pole = p.poleSide === "right" ? -1 : 1; // + = izquierda en sentido de carrera
  // Dónde va la grilla: una cadena de tramos recorrida hacia atrás desde el frente de la grilla.
  // Puede ser sólo la pista, sólo la recta de largada aparte, o pasar de una a la otra en la unión.
  type GridFrame = { pos: V2; t: V2; half: number; y: (x: number, z: number) => number };
  const Rmin = kart ? 40 : 150; // en la pista, la grilla no entra en curvas más cerradas que esto
  const trackFrame = (k: number): GridFrame => {
    const kk = ((k % n) + n) % n;
    return { pos: pts[kk], t: tans[kk], half: halfA[kk], y: (x, z) => bh(kk, x, z) };
  };
  /** cuadros cada 1 m de la pista hacia atrás desde el índice i0, hasta la primera curva cerrada o hasta `stopAt` */
  const trackChain = (i0: number, stopAt?: number): GridFrame[] => {
    const out: GridFrame[] = [];
    for (let m = 0; m < n * SPACING * 0.45; m += 1) {
      const k = i0 - Math.round(m / SPACING);
      const kk = ((k % n) + n) % n;
      if (stopAt !== undefined && kk === stopAt && m > 2) break;
      if (Math.abs(curvS[kk]) > 1 / Rmin) break;
      out.push(trackFrame(k));
    }
    return out;
  };
  /** cuadros cada 1 m de la recta de largada, del final hacia el principio */
  const roadChain = (r: { center: Path["center"]; half: number }): GridFrame[] => {
    const C = r.center;
    const cumC = [0];
    for (let k = 1; k < C.length; k++) cumC.push(cumC[k - 1] + Math.hypot(C[k].x - C[k - 1].x, C[k].z - C[k - 1].z));
    const L = cumC[cumC.length - 1];
    const out: GridFrame[] = [];
    let k = C.length - 2;
    for (let d = 0; d <= L; d += 1) {
      const s0 = L - d;
      while (k > 0 && cumC[k] > s0) k--;
      const t = Math.max(0, Math.min(1, (s0 - cumC[k]) / (cumC[k + 1] - cumC[k] || 1)));
      const x = C[k].x + (C[k + 1].x - C[k].x) * t, z = C[k].z + (C[k + 1].z - C[k].z) * t, h = C[k].h + (C[k + 1].h - C[k].h) * t;
      out.push({ pos: [x, z], t: C[k].t, half: r.half, y: () => h });
    }
    return out;
  };
  /** índice de la pista donde se une un punto de la recta (o -1 si no toca la pista) */
  const joinIndex = (c: { x: number; z: number }) => {
    const q = index.nearest(c.x, c.z, maxEdge + 10);
    return q.i >= 0 && q.d < edgeOf(q) + 6 ? q.i : -1;
  };
  let sr = startRoads[0];
  const srItem = deco.find((d): d is PathItem => d.kind === "path" && d.type === "startroad");
  // si la recta se dibujó al revés (empieza pegada a la pista y se aleja), se da vuelta:
  // la grilla siempre mira hacia donde la recta se une a la pista
  if (sr && sr.center.length > 2 && joinIndex(sr.center[0]) >= 0 && joinIndex(sr.center[sr.center.length - 1]) < 0) {
    sr = { half: sr.half, center: [...sr.center].reverse().map((c) => ({ ...c, t: [-c.t[0], -c.t[1]] as V2 })) };
  }
  let chain: GridFrame[];
  let front: number; // del frente de la cadena al primer auto
  let place = "la recta antes de la largada";
  if (sr && sr.center.length > 2) {
    const ks = joinIndex(sr.center[0]); // la recta arranca pegada a la pista
    const ke = joinIndex(sr.center[sr.center.length - 1]); // y termina pegada a la pista
    if (srItem?.gridFront === "track") {
      // arranca en la pista detrás de la largada y, al llegar a la unión, sigue por la recta aparte
      chain = ke >= 0 ? [...trackChain(si, ke), ...roadChain(sr)] : trackChain(si);
      front = kart ? 6 : 10;
      place = "la pista y la recta de largada";
      if (ke < 0) warnings.push("La recta de largada no termina pegada a la pista: la grilla quedó sólo en la pista.");
    } else {
      // arranca en la recta aparte y, si la recta sale de la pista, sigue para atrás por la pista
      chain = [...roadChain(sr), ...(ks >= 0 ? trackChain(ks) : [])];
      front = kart ? 8 : 10; // margen antes de donde se une a la pista
      place = ks >= 0 ? "la recta de largada y la pista" : "la recta de largada";
    }
    if (startRoads.length > 1) warnings.push("Hay más de una recta de largada aparte: la grilla va en la primera.");
  } else {
    chain = trackChain(si);
    front = kart ? 6 : 10;
  }
  if (!chain.length) chain = [trackFrame(si)];
  const gridAt = (d: number): GridFrame => chain[Math.max(0, Math.min(chain.length - 1, Math.round(d)))];
  const avail = chain.length - 1;
  const step = kart ? 3 : 8; // autos: uno cada 8 m (como F1; la FIA pide mínimo 6 m) · karting: cada 3 m (6 m en la misma columna, CIK-FIA)
  const fit = Math.max(0, Math.floor((avail - front - 3) / step) + 1);
  const slots = Math.max(2, Math.min(p.gridSlots, fit));
  if (slots < p.gridSlots)
    warnings.push(`Entran ${slots} cajones de largada en ${place} (pediste ${p.gridSlots}). Puse ${slots}, y los boxes quedan en la misma cantidad.${sr ? " Alargá la recta de largada para tener más." : " Mové la largada a una recta más larga o dibujá una recta de largada aparte."}`);
  const colOff = Math.min(2.0, gridAt(front).half * 0.45); // karting: centro de cada columna
  for (let g = 0; g < slots; g++) {
    const dist = front + g * step;
    const G = gridAt(dist);
    const lat = (g % 2 === 0 ? pole : -pole) * (kart ? colOff : G.half * 0.45);
    const l = leftOf(G.t);
    const px = G.pos[0] + l[0] * lat, pz = G.pos[1] + l[1] * lat;
    dummies.push({ kind: "dummy", name: `AC_START_${g}`, matrix: dummyMatrix([px, G.y(px, pz) + 0.5, pz], G.t) });
    if (p.gridBoxes !== false) {
      // cajón: línea de adelante y dos rayitas hacia atrás (como en los autódromos)
      const t = G.t;
      const P = (fw: number, lt: number): V3 => {
        const X = G.pos[0] + t[0] * fw + l[0] * (lat + lt), Z = G.pos[1] + t[1] * fw + l[1] * (lat + lt);
        return [X, G.y(X, Z) + 0.025, Z];
      };
      const rect = (f0: number, f1: number, l0: number, l1: number) => {
        const ia = paint.v(...P(f1, l1), 0, 0, [0, 1, 0]), ib = paint.v(...P(f1, l0), 1, 0, [0, 1, 0]);
        const ic = paint.v(...P(f0, l1), 0, 1, [0, 1, 0]), id = paint.v(...P(f0, l0), 1, 1, [0, 1, 0]);
        paint.quad(ia, ib, ic, id, [0, 1, 0]);
      };
      if (kart) rect(1.0, 1.12, -0.8, 0.8); // karting: rayita blanca adelante del kart
      else {
        rect(2.45, 2.7, -1.45, 1.45);
        rect(1.5, 2.45, 1.25, 1.45);
        rect(1.5, 2.45, -1.45, -1.25);
      }
    }
  }
  // karting: doble línea continua a los costados de cada columna, a lo largo de toda la grilla
  if (kart && p.gridBoxes !== false && p.gridLanes !== false && slots > 0) {
    const d0 = front - 1.5, d1 = front + (slots - 1) * step + 1.8;
    const LW = 0.08, GAP = 0.1; // ancho de cada línea y separación entre las dos
    const lineAt = (latC: number) => {
      for (let d = d0; d < d1 - 1e-6; d += 1) {
        const A = gridAt(d), B = gridAt(Math.min(d1, d + 1));
        const Pq = (G: GridFrame, lt: number): V3 => {
          const l = leftOf(G.t);
          const X = G.pos[0] + l[0] * lt, Z = G.pos[1] + l[1] * lt;
          return [X, G.y(X, Z) + holeDy(X, Z) + 0.025, Z];
        };
        paint.quad(
          paint.v(...Pq(B, latC - LW / 2), 0, 0, [0, 1, 0]), paint.v(...Pq(B, latC + LW / 2), 1, 0, [0, 1, 0]),
          paint.v(...Pq(A, latC - LW / 2), 0, 1, [0, 1, 0]), paint.v(...Pq(A, latC + LW / 2), 1, 1, [0, 1, 0]),
          [0, 1, 0]
        );
      }
    };
    for (const col of [colOff, -colOff])
      for (const sgn of [1, -1]) {
        const edge0 = col + sgn * 0.95; // costado de la columna
        lineAt(edge0);
        lineAt(edge0 + sgn * (LW + GAP));
      }
  }
  // líneas de inicio y fin del limitador en las calles de boxes
  for (const { c, half } of pitLines) {
    const l = leftOf(c.t);
    const P = (fw: number, lt: number): V3 => [c.x + c.t[0] * fw + l[0] * lt, c.h + 0.03, c.z + c.t[1] * fw + l[1] * lt];
    const ia = paint.v(...P(0.3, half), 0, 0, [0, 1, 0]), ib = paint.v(...P(0.3, -half), 1, 0, [0, 1, 0]);
    const ic = paint.v(...P(-0.3, half), 0, 1, [0, 1, 0]), id = paint.v(...P(-0.3, -half), 1, 1, [0, 1, 0]);
    paint.quad(ia, ib, ic, id, [0, 1, 0]);
  }
  // línea blanca del medio: en toda la pista (parámetro) y/o por tramos (pincel)
  {
    const CW = 0.12, DASH = 3, GAP = 3; // ancho y largo de los trazos (m)
    const runs: { i0: number; count: number; dashed: boolean }[] = [];
    if (p.centerLine && p.centerLine !== "none") runs.push({ i0: 0, count: n, dashed: p.centerLine === "dashed" });
    for (const it of deco.filter((d): d is LinearItem => d.kind === "linear" && d.type === "centerline")) {
      const i0 = Math.round(it.f0 * n) % n, i1 = Math.round(it.f1 * n) % n;
      runs.push({ i0, count: (i1 - i0 + n) % n, dashed: !!it.dashed });
    }
    const pt = (k: number, t: number, lat: number): V3 => {
      const j = (k + 1) % n;
      const x = pts[k][0] + (pts[j][0] - pts[k][0]) * t, z = pts[k][1] + (pts[j][1] - pts[k][1]) * t;
      const tx = tans[k][0] + (tans[j][0] - tans[k][0]) * t, tz = tans[k][1] + (tans[j][1] - tans[k][1]) * t;
      const l = Math.hypot(tx, tz) || 1;
      const X = x - (tz / l) * lat, Z = z + (tx / l) * lat;
      return [X, bh(k, X, Z) * (1 - t) + bh(j, X, Z) * t + holeDy(X, Z) + 0.02, Z];
    };
    for (const r of runs)
      for (let q = 0; q < r.count; q++) {
        const k = (r.i0 + q) % n, j = (k + 1) % n;
        const d0 = cum[k], d1 = cum[k + 1];
        // trozos de 0,5 m para que la línea siga la pista (y respete los cortes de la punteada)
        const steps = Math.max(1, Math.ceil((d1 - d0) / 0.5));
        for (let st = 0; st < steps; st++) {
          const ta = st / steps, tb = (st + 1) / steps;
          if (r.dashed && (d0 + (d1 - d0) * ((ta + tb) / 2)) % (DASH + GAP) > DASH) continue;
          const A = pt(k, ta, CW / 2), B = pt(k, ta, -CW / 2), C = pt(k, tb, CW / 2), D = pt(k, tb, -CW / 2);
          paint.quad(paint.v(...A, 0, 0, [0, 1, 0]), paint.v(...B, 1, 0, [0, 1, 0]), paint.v(...C, 0, 1, [0, 1, 0]), paint.v(...D, 1, 1, [0, 1, 0]), [0, 1, 0]);
        }
      }
  }
  if (!paint.empty) meshes.push(paint.toMesh("PAINT_LINES", "white", { castShadows: false }));

  // Goma: franja oscura sobre la trazada de carrera, y frenadas antes de las curvas
  if (p.rubber !== false) {
    const ai = buildAiLine({ centerline: pts.map((q, i) => ({ x: q[0], y: hs[i], z: q[1] })), startIndex: si, halfWidths: Array.from(halfA) } as TrackBuild, { roadWidth: p.roadWidth, stripWidth: p.stripWidth });
    const L = ai.points, V = ai.speed, nl = L.length;
    const rub = new MeshBuilder(), skid = new MeshBuilder();
    const W = 1.1; // media franja (las dos huellas de un auto)
    const side = L.map((q, i) => {
      const a = L[(i - 1 + nl) % nl], b = L[(i + 1) % nl];
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
      return [dz / l, -dx / l] as V2;
    });
    const y = (i: number, x: number, z: number) => bh(i, x, z) + holeDy(x, z) + 0.009;
    let vv = 0;
    for (let i = 0; i < nl; i++) {
      const j = (i + 1) % nl;
      const seg = Math.hypot(L[j].x - L[i].x, L[j].z - L[i].z);
      const v0 = vv, v1 = vv + seg / 8; // la textura repite cada 8 m
      vv = v1;
      const corner = (k: number, sgn: number, mb: MeshBuilder, vtex: number) => {
        const x = L[k].x + side[k][0] * W * sgn, z = L[k].z + side[k][1] * W * sgn;
        return mb.v(x, y(k, x, z), z, sgn < 0 ? 0 : 1, vtex);
      };
      rub.quad(corner(i, -1, rub, v0), corner(i, 1, rub, v0), corner(j, -1, rub, v1), corner(j, 1, rub, v1), [0, 1, 0]);
      // frenando fuerte (pierde velocidad rápido) → marcas
      const dec = (V[i] * V[i] - V[j] * V[j]) / (2 * Math.max(0.1, seg));
      if (dec > 4 && V[i] > 14) {
        const sv0 = (v0 * 8) / 14, sv1 = (v1 * 8) / 14; // rayas de ~14 m
        skid.quad(corner(i, -1, skid, sv0), corner(i, 1, skid, sv0), corner(j, -1, skid, sv1), corner(j, 1, skid, sv1), [0, 1, 0]);
      }
    }
    meshes.push(rub.toMesh("RUBBER_LINE", "rubber", { castShadows: false, transparent: true }));
    if (!skid.empty) meshes.push(skid.toMesh("SKID_MARKS", "skid", { castShadows: false, transparent: true }));
  }
  // Boxes: en las calles de boxes (dibujadas o automáticas); si no hay, fila detrás de la grilla
  const lanes: { x: number; z: number; h: number; t: V2 }[][] = [];
  for (const pp of pits) {
    const ramp = Math.min(90, pp.total / 3);
    lanes.push(pp.center.filter((_, k) => k * SPACING > ramp + 10 && k * SPACING < pp.total - ramp - 10));
  }
  for (const pa of paths) if (pa.surf === "pitlane") lanes.push(pa.center.slice(6, -6)); // ~12 m de margen en cada punta
  const hasPits = lanes.some((l) => l.length > 0);
  if (hasPits) {
    let g = 0;
    for (const lane of lanes) {
      let last: V2 | null = null;
      for (const c of lane) {
        if (g >= slots) break;
        if (last && Math.hypot(c.x - last[0], c.z - last[1]) < 10) continue;
        dummies.push({ kind: "dummy", name: `AC_PIT_${g++}`, matrix: dummyMatrix([c.x, c.h + 0.5, c.z], c.t) });
        last = [c.x, c.z];
      }
    }
    if (g < slots) warnings.push(`En la calle de boxes entran ${g} boxes (hacen falta ${slots}). Alargala o corré el limitador para tener más.`);
  }
  for (let g = 0; g < slots && !hasPits; g++) {
    const dist = 10 + slots * 8 + 10 + g * 8;
    const k = ((back(dist) % n) + n) % n;
    const lat = (g % 2 === 0 ? 1 : -1) * halfA[k] * 0.45;
    dummies.push({ kind: "dummy", name: `AC_PIT_${g}`, matrix: dummyMatrix(at(k, lat, 0.5), tans[k]) });
  }
  {
    const k = ((back(Math.min(250, length * 0.2)) % n) + n) % n;
    dummies.push({ kind: "dummy", name: "AC_HOTLAP_START_0", matrix: dummyMatrix(at(k, 0, 0.5), tans[k]) });
  }
  dummies.push({ kind: "dummy", name: "AC_TIME_0_L", matrix: dummyMatrix(at(si, edgeA[si] + 1, 1), tans[si]) });
  dummies.push({ kind: "dummy", name: "AC_TIME_0_R", matrix: dummyMatrix(at(si, -(edgeA[si] + 1), 1), tans[si]) });

  const elevationMax = Math.max(...hs);
  return {
    projection: proj,
    centerline: pts.map((q, i) => ({ x: q[0], y: hs[i], z: q[1] })),
    meshes,
    customTex,
    dummies,
    bounds: { minX, maxX, minZ, maxZ },
    stats: {
      length,
      elevationMin: base,
      elevationMax: base + elevationMax,
      minRadius,
      clockwise,
      clearance,
      triangles: meshes.reduce((s, m) => s + m.indices.length / 3, 0),
    },
    warnings,
    grassRough: p.grassRough ?? 2,
    halfWidths: Array.from(halfA),
    startIndex: si,
  };
}
