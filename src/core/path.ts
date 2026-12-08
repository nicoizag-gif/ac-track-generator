// Operaciones sobre polilíneas cerradas en el plano XZ.
export type V2 = [number, number];

const mod = (i: number, n: number) => ((i % n) + n) % n;

/** Catmull-Rom centrípeta cerrada a través de los puntos. */
export function catmullRomClosed(pts: V2[], step = 1.0): V2[] {
  const n = pts.length;
  if (n < 3) return pts.slice();
  const out: V2[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[mod(i - 1, n)], p1 = pts[i], p2 = pts[mod(i + 1, n)], p3 = pts[mod(i + 2, n)];
    const d = (a: V2, b: V2) => Math.max(1e-6, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
    const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
    const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const steps = Math.max(1, Math.ceil(segLen / step));
    for (let s = 0; s < steps; s++) {
      const t = t1 + ((t2 - t1) * s) / steps;
      const lerp = (a: V2, b: V2, ta: number, tb: number): V2 => {
        const k = (t - ta) / (tb - ta);
        return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
      };
      const A1 = lerp(p0, p1, t0, t1), A2 = lerp(p1, p2, t1, t2), A3 = lerp(p2, p3, t2, t3);
      const B1 = lerp(A1, A2, t0, t2), B2 = lerp(A2, A3, t1, t3);
      out.push(lerp(B1, B2, t1, t2));
    }
  }
  return out;
}

export function loopLength(pts: V2[]): number {
  let L = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    L += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return L;
}

/** Re-muestrea un lazo cerrado a espaciado uniforme. */
export function resampleClosed(pts: V2[], spacing: number): V2[] {
  const L = loopLength(pts);
  const n = Math.max(8, Math.round(L / spacing));
  const ds = L / n;
  const out: V2[] = [];
  let seg = 0, segStart = 0;
  const segLen = (i: number) => {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  };
  let cur = segLen(0);
  for (let k = 0; k < n; k++) {
    const s = k * ds;
    while (s > segStart + cur && seg < pts.length - 1) {
      segStart += cur;
      seg++;
      cur = segLen(seg);
    }
    const a = pts[seg], b = pts[(seg + 1) % pts.length];
    const t = cur > 0 ? (s - segStart) / cur : 0;
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

/** Suavizado gaussiano circular de valores escalares (sigma en muestras). */
export function gaussianClosed(values: number[], sigma: number): number[] {
  if (sigma <= 0.01) return values.slice();
  const n = values.length;
  const r = Math.ceil(sigma * 3);
  const kernel: number[] = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const w = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel.push(w);
    sum += w;
  }
  const out = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += values[mod(i + k, n)] * kernel[k + r];
    out[i] = acc / sum;
  }
  return out;
}

export function smoothClosedPts(pts: V2[], sigma: number): V2[] {
  const xs = gaussianClosed(pts.map((p) => p[0]), sigma);
  const zs = gaussianClosed(pts.map((p) => p[1]), sigma);
  return xs.map((x, i) => [x, zs[i]]);
}

/** Tangentes unitarias (diferencias centrales). */
export function tangentsClosed(pts: V2[]): V2[] {
  const n = pts.length;
  return pts.map((_, i) => {
    const a = pts[mod(i - 1, n)], b = pts[mod(i + 1, n)];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  });
}

/** Curvatura con signo (1/m). Positiva = gira a la izquierda. */
export function curvatureClosed(pts: V2[]): number[] {
  const n = pts.length;
  return pts.map((p, i) => {
    const a = pts[mod(i - 1, n)], b = pts[mod(i + 1, n)];
    const v1x = p[0] - a[0], v1z = p[1] - a[1], v2x = b[0] - p[0], v2z = b[1] - p[1];
    const cross = v1x * v2z - v1z * v2x;
    const l1 = Math.hypot(v1x, v1z), l2 = Math.hypot(v2x, v2z), l3 = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l1 * l2 * l3 < 1e-9) return 0;
    // En X-este/Z-sur visto desde arriba, cross<0 = giro a la izquierda
    return (-2 * cross) / (l1 * l2 * l3);
  });
}

/** Área con signo (en XZ). <0 => sentido horario visto desde arriba (con Z al sur). */
export function signedArea(pts: V2[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/** Izquierda respecto de la dirección de avance (X este, Z sur). */
export const leftOf = (t: V2): V2 => [t[1], -t[0]];

/**
 * Desplaza el lazo lateralmente y corrige pliegues en el lado interno de curvas cerradas
 * (donde el offset es mayor que el radio).
 */
export function offsetClosed(pts: V2[], tans: V2[], dist: number | ArrayLike<number>): V2[] {
  const n = pts.length;
  const D = (i: number) => (typeof dist === "number" ? dist : dist[i]);
  const out: V2[] = pts.map((p, i) => {
    const l = leftOf(tans[i]);
    return [p[0] + l[0] * D(i), p[1] + l[1] * D(i)];
  });
  // Detectar pliegues: segmento que va "hacia atrás" respecto de la tangente
  for (let iter = 0; iter < 60; iter++) {
    let bad = 0;
    const flags = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const a = out[i], b = out[(i + 1) % n];
      const dot = (b[0] - a[0]) * tans[i][0] + (b[1] - a[1]) * tans[i][1];
      if (dot <= 0.05) {
        flags[i] = 1;
        flags[(i + 1) % n] = 1;
        bad++;
      }
    }
    if (!bad) break;
    const copy = out.map((p) => [p[0], p[1]] as V2);
    for (let i = 0; i < n; i++) {
      if (!flags[i]) continue;
      for (let k = -2; k <= 2; k++) flags[mod(i + k, n)] |= 2;
    }
    for (let i = 0; i < n; i++) {
      if (!(flags[i] & 2)) continue;
      const a = copy[mod(i - 1, n)], b = copy[mod(i + 1, n)];
      out[i] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    }
  }
  return out;
}

/** Distancia mínima entre partes no vecinas del trazado (para detectar cruces). */
export function minSelfClearance(pts: V2[], spacing: number, ignoreArc = 60): number {
  const n = pts.length;
  const skip = Math.ceil(ignoreArc / spacing);
  const cell = 20;
  const grid = new Map<string, number[]>();
  pts.forEach((p, i) => {
    const k = `${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
  });
  let best = Infinity;
  pts.forEach((p, i) => {
    const cx = Math.floor(p[0] / cell), cz = Math.floor(p[1] / cell);
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        for (const j of grid.get(`${cx + dx},${cz + dz}`) ?? []) {
          const d = Math.min(mod(i - j, n), mod(j - i, n));
          if (d <= skip) continue;
          best = Math.min(best, Math.hypot(pts[j][0] - p[0], pts[j][1] - p[1]));
        }
      }
  });
  return best;
}
