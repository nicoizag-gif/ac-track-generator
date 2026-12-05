// Servicios externos (todos llamados desde el navegador, sin backend):
//  - OSRM: trazar un tramo siguiendo calles
//  - Overpass: autódromos (highway=raceway) de OpenStreetMap
//  - Nominatim: buscar un lugar
import { haversine, type LatLng } from "../core/geo";

const ROUTERS = [
  // perfil "a pie": ignora contramanos, mejor para calcar circuitos callejeros
  "https://routing.openstreetmap.de/routed-foot/route/v1/driving",
  "https://router.project-osrm.org/route/v1/driving",
];

export async function routeBetween(a: LatLng, b: LatLng): Promise<LatLng[]> {
  let lastErr: unknown;
  for (const base of ROUTERS) {
    try {
      const url = `${base}/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      const coords: [number, number][] = j.routes?.[0]?.geometry?.coordinates;
      if (!coords?.length) throw new Error("sin ruta");
      return coords.map(([lng, lat]) => ({ lat, lng }));
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`No se pudo trazar por calles: ${String(lastErr)}`);
}

export interface OsmWay {
  id: number;
  name: string;
  coords: LatLng[];
}

export async function fetchRaceways(b: { south: number; west: number; north: number; east: number }): Promise<OsmWay[]> {
  const q = `[out:json][timeout:25];way["highway"="raceway"](${b.south},${b.west},${b.north},${b.east});out geom;`;
  const res = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  if (!res.ok) throw new Error(`Overpass respondió ${res.status}`);
  const j = await res.json();
  return (j.elements ?? [])
    .filter((e: any) => e.type === "way" && e.geometry?.length > 1)
    .map((e: any) => ({ id: e.id, name: e.tags?.name ?? e.tags?.ref ?? `raceway ${e.id}`, coords: e.geometry.map((g: any) => ({ lat: g.lat, lng: g.lon })) }));
}

export async function geocode(q: string): Promise<{ lat: number; lng: number; name: string } | null> {
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`, { headers: { "Accept-Language": "es" } });
  if (!res.ok) return null;
  const j = await res.json();
  if (!j[0]) return null;
  return { lat: +j[0].lat, lng: +j[0].lon, name: j[0].display_name };
}

/** Encadena tramos sueltos (por cercanía de extremos) en un único recorrido. */
export function chainWays(ways: LatLng[][], tolerance = 40): LatLng[] {
  if (!ways.length) return [];
  const rest = ways.map((w) => w.slice());
  let path = rest.shift()!;
  while (rest.length) {
    const end = path[path.length - 1], start = path[0];
    let best = -1, bestD = Infinity, mode = 0;
    rest.forEach((w, i) => {
      const cands = [haversine(end, w[0]), haversine(end, w[w.length - 1]), haversine(start, w[w.length - 1]), haversine(start, w[0])];
      cands.forEach((d, m) => {
        if (d < bestD) { bestD = d; best = i; mode = m; }
      });
    });
    if (best < 0 || bestD > tolerance) break;
    const w = rest.splice(best, 1)[0];
    if (mode === 0) path = path.concat(w.slice(1));
    else if (mode === 1) path = path.concat(w.reverse().slice(1));
    else if (mode === 2) path = w.concat(path.slice(1));
    else path = w.reverse().concat(path.slice(1));
  }
  // cerrar: quitar el último si coincide con el primero
  if (path.length > 2 && haversine(path[0], path[path.length - 1]) < 5) path.pop();
  return path;
}

/** Douglas-Peucker (en metros aproximados). */
export function simplify(pts: LatLng[], tolMeters: number): LatLng[] {
  if (pts.length < 3) return pts;
  const k = 111320, c = Math.cos((pts[0].lat * Math.PI) / 180);
  const P = pts.map((p) => [p.lng * k * c, p.lat * k]);
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let md = 0, mi = -1;
    const [ax, ay] = P[a], [bx, by] = P[b];
    const L = Math.hypot(bx - ax, by - ay) || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - P[i][1]) - (ax - P[i][0]) * (by - ay)) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tolMeters && mi > 0) {
      keep[mi] = 1;
      stack.push([a, mi], [mi, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}
