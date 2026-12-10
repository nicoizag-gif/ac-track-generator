// Terreno: cubre calles lejanas y aguanta márgenes grandes sin explotar de puntos
import { buildTrack, DEFAULT_PARAMS } from "../src/core/build";
import { FunctionDem } from "../src/core/dem";
const c = { lat: -32.48, lng: -58.23 };
const m = (dx: number, dz: number) => ({ lat: c.lat - dz / 111320, lng: c.lng + dx / (111320 * Math.cos((c.lat * Math.PI) / 180)) });
const ctrl = [m(0, 0), m(300, 0), m(400, 100), m(300, 200), m(0, 200), m(-100, 100)];
const dem = new FunctionDem((lat, lng) => 10 + Math.sin(lat * 3000) * 3);
const tri = (b: any) => b.meshes.filter((x: any) => /^1(GRASS|APRON|GRAVEL|DIRT)_GSUB/.test(x.name)).reduce((a: number, x: any) => a + x.indices.length / 3, 0);
for (const margin of [180, 600, 1500]) {
  const t = Date.now();
  const b = buildTrack(ctrl, dem, { ...DEFAULT_PARAMS, terrainMargin: margin }, []);
  const w = b.bounds.maxX - b.bounds.minX, h = b.bounds.maxZ - b.bounds.minZ;
  console.log(`margen ${margin} m: terreno ${w.toFixed(0)}×${h.toFixed(0)} m, ${tri(b)} triángulos, ${Date.now() - t} ms`);
}
const road = { id: "r", kind: "path", type: "road", pts: [m(300, 600), m(900, 650)], width: 8 } as any;
const b = buildTrack(ctrl, dem, DEFAULT_PARAMS, [road]);
console.log(`con calle lejana (hasta x=900, z=650): terreno x ${b.bounds.minX.toFixed(0)}…${b.bounds.maxX.toFixed(0)}, z ${b.bounds.minZ.toFixed(0)}…${b.bounds.maxZ.toFixed(0)}, ${tri(b)} triángulos`);
