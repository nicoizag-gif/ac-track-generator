// Pozos y parches: se ubican sobre la pista real (desde la largada) y se revisa la malla
import { buildTrack, DEFAULT_PARAMS } from "../src/core/build";
import { FunctionDem } from "../src/core/dem";
const c = { lat: -32.48, lng: -58.23 };
const m = (dx: number, dz: number) => ({ lat: c.lat - dz / 111320, lng: c.lng + dx / (111320 * Math.cos((c.lat * Math.PI) / 180)) });
const ctrl = [m(0, 0), m(300, 0), m(400, 100), m(300, 200), m(0, 200), m(-100, 100)];
const dem = new FunctionDem(() => 10);
const b0 = buildTrack(ctrl, dem, DEFAULT_PARAMS, []);
const s0 = b0.dummies.find((d) => d.name === "AC_START_0")!.matrix;
const onT = (fw: number, lat: number) => b0.projection.toLatLng(s0[12] + s0[8] * fw - s0[10] * lat, s0[14] + s0[10] * fw + s0[8] * lat);
const deco: any[] = [
  { id: "h", kind: "point", type: "pothole", ...onT(-30, 0), yaw: null, seed: 1, size: 1.2, depth: 10 },
  { id: "p", kind: "zone", type: "patch", poly: [onT(-50, -3), onT(-40, -3), onT(-40, 30), onT(-50, 30)], grip: "c" }, // se pasa al pasto: se recorta
  { id: "q", kind: "zone", type: "patch", poly: [onT(-50, 60), onT(-40, 60), onT(-40, 70)], grip: "a" }, // afuera: aviso
];
const b = buildTrack(ctrl, dem, DEFAULT_PARAMS, deco);
const hole = b.meshes.find((x) => x.name === "1ROAD_SUB3")!;
let ymin = Infinity;
for (let i = 1; i < hole.positions.length; i += 3) ymin = Math.min(ymin, hole.positions[i]);
const road = b.meshes.find((x) => x.name === "1ROAD_SUB0")!;
let ymax = -Infinity;
for (let i = 1; i < road.positions.length; i += 3) ymax = Math.max(ymax, road.positions[i]);
console.log("pozo: triángulos", hole.indices.length / 3, "fondo", ymin.toFixed(3), "asfalto", ymax.toFixed(3), "→ profundidad", ((ymax - ymin) * 100).toFixed(1), "cm");
console.log("parches:", b.meshes.filter((x) => x.name.startsWith("1PATCH")).map((x) => `${x.name} ${x.indices.length / 3} tri`));
console.log("avisos:", b.warnings.filter((w) => w.includes("parche")));
