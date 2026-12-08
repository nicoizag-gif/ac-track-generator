// Texturas procedurales (RGBA) codificadas a PNG. Funciona en navegador y en Node.
import { encode } from "fast-png";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ruido de valor periódico (tileable) con octavas, 0..1. */
function tileNoise(size: number, seed: number, octaves: number[]): Float32Array {
  const out = new Float32Array(size * size);
  const r = rng(seed);
  let total = 0;
  for (const [o, freq] of octaves.entries()) {
    const amp = 1 / (o + 1);
    total += amp;
    const g = new Float32Array(freq * freq).map(() => r());
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * freq, fy = (y / size) * freq;
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const tx = fx - x0, ty = fy - y0;
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const at = (i: number, j: number) => g[((j % freq) * freq + (i % freq))];
        const v = (at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy;
        out[y * size + x] += v * amp;
      }
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

export interface Rgba {
  width: number;
  height: number;
  data: Uint8Array;
}

export function toPng(img: Rgba): Uint8Array {
  return encode({ width: img.width, height: img.height, data: img.data, channels: 4, depth: 8 });
}

function make(size: number, fn: (x: number, y: number) => [number, number, number, number?]): Rgba {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [r, g, b, a = 255] = fn(x, y);
      const i = (y * size + x) * 4;
      data[i] = Math.max(0, Math.min(255, r));
      data[i + 1] = Math.max(0, Math.min(255, g));
      data[i + 2] = Math.max(0, Math.min(255, b));
      data[i + 3] = a;
    }
  return { width: size, height: size, data };
}

let asphaltCache: Rgba | null = null;
/** Asfalto gastado (repite cada ~6 m, 1 px ≈ 6 mm): piedritas, desgaste, grietas selladas y manchas. */
export function asphaltTexture(): Rgba {
  if (!asphaltCache) asphaltCache = makeAsphalt();
  return { width: asphaltCache.width, height: asphaltCache.height, data: asphaltCache.data.slice() };
}

function makeAsphalt(): Rgba {
  const S = 1024;
  const wear = tileNoise(S, 11, [2, 4, 8]); // desgaste grande: más claro (lavado) o más oscuro
  const mid = tileNoise(S, 12, [16, 32, 64]);
  const r = rng(5);
  const img = make(S, (x, y) => {
    const k = y * S + x;
    const w = wear[k], m = mid[k];
    let v = 74 + (w - 0.5) * 34 + (m - 0.5) * 16;
    // piedritas del agregado: claras y oscuras
    const g = r();
    if (g < 0.04) v += 12 + r() * 18;
    else if (g < 0.09) v -= 12 + r() * 10;
    else v += (r() - 0.5) * 12;
    return [v + 1, v, v - 2]; // apenas cálido, como el asfalto real
  });
  const d = img.data;
  const put = (px: number, py: number, val: number, a: number) => {
    const i = ((((py % S) + S) % S) * S + (((px % S) + S) % S)) * 4;
    d[i] = d[i] * (1 - a) + val * a; d[i + 1] = d[i + 1] * (1 - a) + val * a; d[i + 2] = d[i + 2] * (1 - a) + (val + 1) * a;
  };
  // grietas finas y grietas selladas con brea (más anchas y oscuras)
  for (let c = 0; c < 16; c++) {
    let x = r() * S, y = r() * S, ang = r() * Math.PI * 2;
    const sealed = r() < 0.4, len = 60 + r() * 260;
    for (let t = 0; t < len; t++) {
      ang += (r() - 0.5) * 0.5;
      x += Math.cos(ang); y += Math.sin(ang);
      if (sealed) for (let o = -2; o <= 2; o++) put(Math.round(x - Math.sin(ang) * o), Math.round(y + Math.cos(ang) * o), 40, 0.45 - Math.abs(o) * 0.08);
      else put(Math.round(x), Math.round(y), 42, 0.4);
    }
  }
  // manchas de aceite / goma suelta
  for (let c = 0; c < 9; c++) {
    const cx = r() * S, cy = r() * S, rx = 15 + r() * 45, ry = rx * (0.4 + r() * 0.6);
    for (let yy = -ry; yy <= ry; yy++)
      for (let xx = -rx; xx <= rx; xx++) {
        const e = Math.hypot(xx / rx, yy / ry);
        if (e < 1) put(Math.round(cx + xx), Math.round(cy + yy), 35, 0.28 * (1 - e) * (0.7 + r() * 0.3));
      }
  }
  return img;
}

/** Goma depositada en la trazada: dos huellas oscuras con vetas (u: de lado a lado de la franja, v: a lo largo). */
export function rubberTexture(): Rgba {
  const S = 256;
  const streak = tileNoise(S, 41, [32, 64, 128]);
  const r = rng(43);
  return make(S, (x, y) => {
    const u = x / S;
    const track = Math.exp(-(((u - 0.27) / 0.13) ** 2)) + Math.exp(-(((u - 0.73) / 0.13) ** 2));
    const base = Math.exp(-(((u - 0.5) / 0.42) ** 2)) * 0.35;
    const sv = streak[(Math.floor(y / 16) * 16) * S + x]; // vetas a lo largo (cambian lento en v)
    const a = Math.min(1, (track * 0.55 + base) * (0.6 + sv * 0.6) * (0.85 + r() * 0.15));
    const v = 18 + r() * 8;
    return [v, v, v + 1, Math.round(a * 255)];
  });
}

/** Marcas de frenada: rayas negras finas y largas. */
export function skidTexture(): Rgba {
  const S = 256;
  const r = rng(47);
  const lines: { u: number; w: number; a: number; v0: number; v1: number }[] = [];
  for (let k = 0; k < 14; k++) lines.push({ u: (k < 7 ? 0.27 : 0.73) + (r() - 0.5) * 0.14, w: 0.012 + r() * 0.02, a: 0.35 + r() * 0.4, v0: r() * 0.4, v1: 0.6 + r() * 0.4 });
  return make(S, (x, y) => {
    const u = x / S, v = y / S;
    let a = 0;
    for (const l of lines) if (v > l.v0 && v < l.v1) a = Math.max(a, l.a * Math.max(0, 1 - Math.abs(u - l.u) / l.w));
    return [14, 14, 15, Math.round(a * 255)];
  });
}

/** Banquina pintada: u=0 junto al asfalto, línea blanca en el primer 20%. */
export function edgeTexture(): Rgba {
  const base = asphaltTexture();
  const S = base.width;
  return make(S, (x, y) => {
    const i = (y * S + x) * 4;
    const u = x / S;
    if (u < 0.22) {
      const v = 225 + (base.data[i] - 75) * 0.4;
      return [v, v, v];
    }
    return [base.data[i], base.data[i + 1], base.data[i + 2]];
  });
}

/** "#rrggbb" → [r, g, b]; si no se entiende, devuelve `def`. */
export function hexRgb(hex: string | undefined, def: [number, number, number]): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? "");
  if (!m) return def;
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export const KERB_DEFAULT: [string, string] = ["#c81e1c", "#e8e8e4"];
export const TIRE_DEFAULT: [string, string] = ["#232325", "#232325"];

/** Piano de dos colores (rojo/blanco por defecto): v recorre 2 bloques a lo largo. */
export function kerbTexture(c1 = KERB_DEFAULT[0], c2 = KERB_DEFAULT[1]): Rgba {
  const S = 256;
  const r = rng(7);
  const A = hexRgb(c1, [200, 30, 28]), B = hexRgb(c2, [232, 232, 228]);
  return make(S, (x, y) => {
    const C = y < S / 2 ? A : B;
    const n = (r() - 0.5) * 18;
    const shade = x > S * 0.85 ? -25 : 0; // borde exterior más oscuro
    return [C[0] + n + shade, C[1] + n + shade, C[2] + n + shade];
  });
}

/**
 * Pasto realista (repite cada 8 m, 1 px ≈ 8 mm): verde apagado de campo, matas más oscuras,
 * manchones secos amarillentos, hojitas sueltas y alguna mancha de tierra. Sin saturar.
 */
let grassCache: Rgba | null = null;
export function grassTexture(): Rgba {
  if (!grassCache) grassCache = makeGrass();
  return { width: grassCache.width, height: grassCache.height, data: grassCache.data.slice() }; // copia: hay quien la modifica
}

function makeGrass(): Rgba {
  const S = 1024;
  const macro = tileNoise(S, 21, [2, 4]); // manchones grandes (seco / verde)
  const mid = tileNoise(S, 22, [8, 16, 32]); // matas
  const fine = tileNoise(S, 23, [64, 128]); // textura cercana
  const r = rng(9);
  // paleta de campo (sRGB): verde vivo, verde oscuro de mata, oliva y pajizo seco
  const lush: [number, number, number] = [74, 98, 44];
  const dark: [number, number, number] = [46, 66, 30];
  const olive: [number, number, number] = [104, 106, 58];
  const straw: [number, number, number] = [138, 128, 80];
  const mix = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const sm = (e0: number, e1: number, x: number) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  const img = make(S, (x, y) => {
    const k = y * S + x;
    const dry = sm(0.52, 0.72, macro[k]); // zonas más secas
    let c = mix(lush, olive, dry * 0.8);
    c = mix(c, dark, sm(0.45, 0.7, mid[k]) * 0.55); // matas oscuras
    c = mix(c, straw, sm(0.62, 0.8, macro[k] * 0.6 + mid[k] * 0.4) * 0.35); // pasto seco suelto
    const f = (fine[k] - 0.5) * 0.35 + (r() - 0.5) * 0.12;
    return [c[0] * (1 + f), c[1] * (1 + f), c[2] * (1 + f * 0.8)];
  });
  // hojitas: trazos cortos y finos, más claros o más oscuros, con vuelta en los bordes (repite sin costura)
  const d = img.data;
  const put = (px: number, py: number, rgb: number[], a: number) => {
    const i = ((((py % S) + S) % S) * S + (((px % S) + S) % S)) * 4;
    d[i] = d[i] * (1 - a) + rgb[0] * a; d[i + 1] = d[i + 1] * (1 - a) + rgb[1] * a; d[i + 2] = d[i + 2] * (1 - a) + rgb[2] * a;
  };
  for (let k = 0; k < 90000; k++) {
    const x0 = r() * S, y0 = r() * S;
    const ang = r() * Math.PI * 2, len = 4 + r() * 12;
    const light = r() < 0.55;
    const tone = light ? (r() < 0.12 ? straw : mix(lush, olive, r() * 0.6).map((v) => v * 1.25)) : dark.map((v) => v * 0.8);
    const a = 0.25 + r() * 0.35;
    for (let t = 0; t < len; t++) put(Math.round(x0 + Math.cos(ang) * t), Math.round(y0 + Math.sin(ang) * t), tone, a * (1 - t / len * 0.5));
  }
  // tierra que asoma, muy poca
  for (let k = 0; k < 140; k++) {
    const cx = r() * S, cy = r() * S, rad = 2 + r() * 5;
    for (let yy = -rad; yy <= rad; yy++)
      for (let xx = -rad; xx <= rad; xx++) {
        const e = Math.hypot(xx, yy) / rad;
        if (e < 1) put(Math.round(cx + xx), Math.round(cy + yy), [92, 78, 56], 0.45 * (1 - e));
      }
  }
  return img;
}

export function startLineTexture(): Rgba {
  const S = 256;
  return make(S, (x, y) => {
    const cx = Math.floor((x / S) * 16), cy = Math.floor((y / S) * 2);
    const white = (cx + cy) % 2 === 0;
    return white ? [240, 240, 240] : [20, 20, 20];
  });
}

/** Dibuja una polilínea cerrada gruesa en RGBA transparente. */
export function drawLoop(width: number, height: number, pts: [number, number][], thickness: number, color: [number, number, number, number], bg: [number, number, number, number] = [0, 0, 0, 0]): Rgba {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set(bg, i * 4);
  const r = thickness / 2;
  const r2 = r * r;
  for (let k = 0; k < pts.length; k++) {
    const a = pts[k], b = pts[(k + 1) % pts.length];
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0]) - r - 1)), maxX = Math.min(width - 1, Math.ceil(Math.max(a[0], b[0]) + r + 1));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1]) - r - 1)), maxY = Math.min(height - 1, Math.ceil(Math.max(a[1], b[1]) + r + 1));
    const ex = b[0] - a[0], ey = b[1] - a[1];
    const l2 = ex * ex + ey * ey || 1;
    for (let y = minY; y <= maxY; y++)
      for (let x = minX; x <= maxX; x++) {
        let t = ((x - a[0]) * ex + (y - a[1]) * ey) / l2;
        t = Math.max(0, Math.min(1, t));
        const dx = x - (a[0] + ex * t), dy = y - (a[1] + ey * t);
        if (dx * dx + dy * dy <= r2) data.set(color, (y * width + x) * 4);
      }
  }
  return { width, height, data };
}

// ---- Texturas de superficies y objetos ----

function noiseTex(size: number, seed: number, base: [number, number, number], amp: [number, number, number], grain: number, oct = [4, 16, 64]): Rgba {
  const n = tileNoise(size, seed, oct);
  const r = rng(seed + 1);
  return make(size, (x, y) => {
    const v = n[y * size + x] - 0.5;
    const g = (r() - 0.5) * grain;
    return [base[0] + v * amp[0] + g, base[1] + v * amp[1] + g, base[2] + v * amp[2] + g];
  });
}

export const gravelTexture = () => {
  const S = 512;
  const r = rng(31);
  const base = noiseTex(S, 30, [178, 162, 132], [40, 36, 30], 10, [8, 32]);
  // piedritas
  for (let k = 0; k < 9000; k++) {
    const cx = Math.floor(r() * S), cy = Math.floor(r() * S), rad = 1 + Math.floor(r() * 3);
    const shade = 120 + r() * 120;
    for (let dy = -rad; dy <= rad; dy++)
      for (let dx = -rad; dx <= rad; dx++) {
        if (dx * dx + dy * dy > rad * rad) continue;
        const x = (cx + dx + S) % S, y = (cy + dy + S) % S, i = (y * S + x) * 4;
        base.data[i] = shade; base.data[i + 1] = shade * 0.93; base.data[i + 2] = shade * 0.82;
      }
  }
  return base;
};
export const dirtTexture = () => noiseTex(512, 40, [112, 84, 58], [60, 44, 30], 16, [4, 12, 48, 128]);
export const concreteTexture = () => noiseTex(256, 50, [176, 176, 170], [30, 30, 30], 14);
export const metalTexture = () => make(64, (_x, y) => { const v = 190 + Math.sin((y / 64) * Math.PI) * 30; return [v, v, v + 4]; });
export const solidTexture = (c: [number, number, number]) => () => noiseTex(64, 60 + c[0], c, [16, 16, 16], 6, [4]);
export const foliageTexture = () => noiseTex(256, 70, [52, 86, 40], [40, 60, 30], 30, [8, 32, 64]);
export const barkTexture = () => noiseTex(64, 80, [92, 70, 50], [30, 24, 18], 20, [4, 16]);

/** Muro de cubiertas: 2 cubiertas por tile (u horizontal), una de cada color, una fila de alto. */
export const tiresTexture = (c1 = TIRE_DEFAULT[0], c2 = TIRE_DEFAULT[1]) => {
  const S = 128;
  const A = hexRgb(c1, [34, 34, 36]), B = hexRgb(c2, [34, 34, 36]);
  const r = rng(13);
  return make(S, (x, y) => {
    const C = x < 64 ? A : B;
    const cx = (x % 64) - 32, cy = y - 64;
    const d = Math.hypot(cx, cy * 0.5);
    if (y < 6 || y > S - 6 || x % 64 < 2) return [C[0] * 0.55, C[1] * 0.55, C[2] * 0.55]; // junta entre cubiertas
    if (d < 10) return [12, 12, 12];
    const k = (Math.sin(y * 0.9) > 0.6 ? 0.85 : 1) * (0.92 + r() * 0.1); // dibujo y pintura gastada
    return [C[0] * k, C[1] * k, C[2] * k];
  });
};

/** Alambrado: rombos con transparencia (alpha). */
export const fenceTexture = (): Rgba => {
  const S = 128;
  const img = make(S, () => [150, 155, 160, 0]);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const a = (x + y) % 16, b = (x - y + 1024) % 16;
      if (a < 2 || b < 2) img.data[(y * S + x) * 4 + 3] = 255;
    }
  return img;
};

/** Cartel publicitario: franjas de colores. */
export const billboardTexture = () => {
  const S = 256;
  const cols: [number, number, number][] = [[230, 40, 40], [250, 250, 250], [20, 60, 160], [250, 200, 0]];
  return make(S, (x, y) => {
    const band = Math.floor((x / S) * 4);
    const stripe = y > S * 0.4 && y < S * 0.6;
    const c = cols[band];
    return stripe ? [255 - c[0] * 0.6, 255 - c[1] * 0.6, 255 - c[2] * 0.6] : c;
  });
};

/** Tablones de madera: vetas a lo largo (u), con juntas cada tanto. */
export const woodTexture = () => {
  const S = 256;
  const n = tileNoise(S, 90, [2, 8, 32]);
  const r = rng(91);
  return make(S, (x, y) => {
    const grain = Math.sin(y * 0.55 + n[y * S + x] * 9) * 10;
    const joint = x % 128 < 2 ? -40 : 0;
    const g = (r() - 0.5) * 10;
    return [150 + grain + joint + g, 108 + grain * 0.8 + joint + g, 70 + grain * 0.5 + joint + g];
  });
};

/** Parche de asfalto: más nuevo y oscuro que la pista. */
export function patchTexture(): Rgba {
  const base = asphaltTexture();
  const S = base.width;
  return make(S, (x, y) => {
    const i = (y * S + x) * 4;
    const k = 0.62;
    return [base.data[i] * k + 4, base.data[i + 1] * k + 4, base.data[i + 2] * k + 5];
  });
}

/** Junta de brea alrededor del parche. */
export const tarTexture = () => {
  const r = rng(21);
  return make(64, () => { const v = 14 + r() * 10; return [v, v, v + 1]; });
};

/** Fondo del pozo: asfalto roto, más oscuro y con piedritas. */
export function potholeTexture(): Rgba {
  const base = asphaltTexture();
  const r = rng(33);
  const S = base.width;
  return make(S, (x, y) => {
    const i = (y * S + x) * 4;
    const stone = r() < 0.06 ? 55 : 0;
    const k = 0.55;
    return [base.data[i] * k + stone, base.data[i + 1] * k + stone * 0.95, base.data[i + 2] * k + stone * 0.9];
  });
}

/** Pasto con pozitos: manchas de tierra oscura con borde (la textura repite cada 8 m). */
export function roughGrassTexture(level: number): Rgba {
  const img = grassTexture();
  if (level < 2) return img;
  const S = img.width;
  const r = rng(77 + level);
  const count = level >= 3 ? 70 : 30;
  const d = img.data;
  for (let k = 0; k < count; k++) {
    const cx = r() * S, cy = r() * S;
    const sc = S / 512;
    const rad = (4 + r() * (level >= 3 ? 8 : 6)) * sc; // pozos de ~12 a 40 cm
    const ry = rad * (0.6 + r() * 0.5);
    for (let y = -Math.ceil(rad) - 2; y <= Math.ceil(rad) + 2; y++)
      for (let x = -Math.ceil(rad) - 2; x <= Math.ceil(rad) + 2; x++) {
        const e = Math.hypot(x / rad, y / ry);
        if (e > 1.15) continue;
        const px = (((Math.round(cx + x) % S) + S) % S), py = (((Math.round(cy + y) % S) + S) % S);
        const i = (py * S + px) * 4;
        if (e < 1) {
          // tierra en el fondo del pozo, más oscura al centro
          // mezcla con el pasto: centro más tierra, bordes más pasto
          const w = 0.75 * (1 - e * e);
          const n = r() * 12;
          d[i] = d[i] * (1 - w) + (62 + n) * w; d[i + 1] = d[i + 1] * (1 - w) + (54 + n) * w; d[i + 2] = d[i + 2] * (1 - w) + (36 + n) * w;
        } else {
          // borde: pasto un poco más claro (tierra levantada)
          d[i] = Math.min(255, d[i] * 1.12); d[i + 1] = Math.min(255, d[i + 1] * 1.08); d[i + 2] = Math.min(255, d[i + 2] * 1.05);
        }
      }
  }
  return img;
}
