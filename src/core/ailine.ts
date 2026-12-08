// Línea de IA de Assetto Corsa (ai/fast_lane.ai, versión 7).
// Formato verificado contra AssettoServer (FastLaneParser / FastLaneUtils) y el addon io_import_accsv:
//   int version(7), int count, int lapTime, int sampleCount
//   count × { float x, y, z, float length(acumulado), int id }
//   int extraCount (= count)
//   count × 18 floats { speed, gas, brake, obsoleteLatG, radius, sideLeft, sideRight, camber,
//                        direction, normal.xyz, length, forward.xyz, tag, grade }
import type { TrackBuild } from "./build";

export interface AiLineOptions {
  roadWidth: number;
  stripWidth: number;
  margin?: number; // distancia mínima del centro del auto al borde (m)
  grip?: number; // coeficiente de agarre para estimar velocidades
  maxSpeed?: number; // m/s
}

export interface AiLine {
  points: { x: number; y: number; z: number }[];
  speed: number[]; // m/s
  bytes: Uint8Array;
}

const G = 9.81;

export function buildAiLine(build: TrackBuild, o: AiLineOptions): AiLine {
  const cl = build.centerline;
  const n = cl.length;
  const mod = (i: number) => ((i % n) + n) % n;
  const half = o.roadWidth / 2;
  const margin = o.margin ?? 1.3;
  const hw = (i: number) => build.halfWidths?.[i] ?? half; // ancho variable por tramos
  const boundAt = (i: number) => Math.max(0.3, hw(i) - margin);
  const mu = o.grip ?? 1.1;
  const vmax = o.maxSpeed ?? 83;

  // tangentes y normales a la izquierda (X este, Z sur)
  const tan = cl.map((_, i) => {
    const a = cl[mod(i - 1)], b = cl[mod(i + 1)];
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l] as [number, number];
  });
  const left = tan.map(([tx, tz]) => [tz, -tx] as [number, number]);

  // 1) Línea de carrera: suavizado (mínima curvatura aproximada) dentro del ancho de la pista
  const off = new Float64Array(n);
  const P = () => cl.map((c, i) => [c.x + left[i][0] * off[i], c.z + left[i][1] * off[i]] as [number, number]);
  for (let it = 0; it < 600; it++) {
    const pts = P();
    for (let i = 0; i < n; i++) {
      const a = pts[mod(i - 1)], b = pts[mod(i + 1)];
      const tx = (a[0] + b[0]) / 2 - cl[i].x, tz = (a[1] + b[1]) / 2 - cl[i].z;
      const target = tx * left[i][0] + tz * left[i][1];
      off[i] += 0.6 * (target - off[i]);
      const bound = boundAt(i);
      if (off[i] > bound) off[i] = bound;
      if (off[i] < -bound) off[i] = -bound;
    }
  }
  const line = P().map(([x, z], i) => ({ x, y: cl[i].y, z }));

  // 2) Distancias, radio de curva y pendiente
  const seg = line.map((p, i) => {
    const q = line[mod(i + 1)];
    return Math.hypot(q.x - p.x, q.z - p.z) || 0.01;
  });
  const K = 3; // radio medido con puntos a ±6 m
  const radius = line.map((_, i) => {
    const a = line[mod(i - K)], b = line[i], c = line[mod(i + K)];
    const ab = Math.hypot(b.x - a.x, b.z - a.z), bc = Math.hypot(c.x - b.x, c.z - b.z), ca = Math.hypot(a.x - c.x, a.z - c.z);
    const cross = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
    return cross < 1e-6 ? 1000 : Math.min(1000, (ab * bc * ca) / (2 * cross));
  });

  // suavizar la curvatura (evita picos por quiebres chicos de la línea)
  {
    const k = radius.map((r) => 1 / r);
    const sm = k.map((_, i) => {
      let acc = 0, w = 0;
      for (let d = -4; d <= 4; d++) {
        const ww = Math.exp(-(d * d) / 8);
        acc += k[mod(i + d)] * ww;
        w += ww;
      }
      return acc / w;
    });
    sm.forEach((kk, i) => (radius[i] = Math.min(1000, 1 / Math.max(kk, 1e-3))));
  }

  // 3) Velocidades: límite por curva y después frenadas (hacia atrás) y aceleraciones (hacia adelante)
  const v = radius.map((r) => Math.min(vmax, Math.sqrt(mu * G * r)));
  const aBrake = mu * G * 0.85, aAcc = 4.5;
  for (let pass = 0; pass < 2; pass++)
    for (let k = 2 * n - 1; k >= 0; k--) {
      const i = mod(k), j = mod(k + 1);
      v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * aBrake * seg[i]));
    }
  for (let pass = 0; pass < 2; pass++)
    for (let k = 0; k < 2 * n; k++) {
      const i = mod(k), h = mod(k - 1);
      v[i] = Math.min(v[i], Math.sqrt(v[h] * v[h] + 2 * aAcc * seg[h]));
    }

  // 4) Empezar en la línea de largada
  const s0 = build.startIndex;
  const order = Array.from({ length: n }, (_, k) => mod(s0 + k));

  // 5) Escribir el archivo
  const bytes = new ArrayBuffer(16 + n * 20 + 4 + n * 72);
  const dv = new DataView(bytes);
  let p = 0;
  const i32 = (x: number) => { dv.setInt32(p, x, true); p += 4; };
  const f32 = (x: number) => { dv.setFloat32(p, x, true); p += 4; };
  i32(7);
  i32(n);
  i32(0);
  i32(0);
  const cum: number[] = [];
  let acc = 0;
  order.forEach((i, k) => {
    cum.push(acc);
    const q = line[i];
    f32(q.x); f32(q.y); f32(q.z);
    f32(acc);
    i32(k);
    acc += seg[i];
  });
  i32(n);
  const sideHalf = (i: number) => hw(i) + o.stripWidth * 0.5;
  order.forEach((i, k) => {
    const j = mod(i + 1);
    const dvv = v[j] - v[i];
    const brake = dvv < -0.05 ? Math.min(1, (v[i] * v[i] - v[j] * v[j]) / (2 * aBrake * seg[i])) : 0;
    const gas = brake > 0 ? 0 : v[i] < vmax - 0.5 && radius[i] > 0 ? (dvv > 0.01 ? 1 : 0.6) : 1;
    const q = line[i], r = line[j];
    const dx = r.x - q.x, dy = r.y - q.y, dz = r.z - q.z, l3 = Math.hypot(dx, dy, dz) || 1;
    f32(v[i]); // speed
    f32(gas);
    f32(brake);
    f32((v[i] * v[i]) / Math.max(1, radius[i]) / G); // obsoleteLatG
    f32(radius[i]);
    f32(sideHalf(i) - off[i]); // sideLeft
    f32(sideHalf(i) + off[i]); // sideRight
    f32(0); // camber
    f32(1); // direction
    f32(0); f32(1); f32(0); // normal
    f32(cum[k]); // length
    f32(dx / l3); f32(dy / l3); f32(dz / l3); // forward
    f32(0); // tag
    f32(dy / Math.max(0.01, Math.hypot(dx, dz))); // grade
  });
  return { points: line, speed: v, bytes: new Uint8Array(bytes) };
}
