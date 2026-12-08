// Las herramientas (pinceles/gomas) no tienen que generar objetos ni colisiones
import { buildTrack, DEFAULT_PARAMS } from "../src/core/build";
import { FunctionDem } from "../src/core/dem";
const c = { lat: -32.48, lng: -58.23 };
const m = (dx: number, dz: number) => ({ lat: c.lat - dz / 111320, lng: c.lng + dx / (111320 * Math.cos((c.lat * Math.PI) / 180)) });
const ctrl = [m(0, 0), m(300, 0), m(400, 100), m(300, 200), m(0, 200), m(-100, 100)];
const dem = new FunctionDem(() => 10);
const base = buildTrack(ctrl, dem, DEFAULT_PARAMS, []).meshes.map((x) => x.name);
let bad = 0;
for (const type of ["nokerb", "addkerb", "noline", "centerline", "bank"]) {
  const b = buildTrack(ctrl, dem, DEFAULT_PARAMS, [{ id: "t", kind: "linear", type, f0: 0.2, f1: 0.4, side: 0, offset: 0, angle: 10 } as any]);
  const extra = b.meshes.map((x) => x.name).filter((nm) => !base.includes(nm) && !nm.startsWith("PAINT"));
  console.log(type.padEnd(11), extra.length ? "SOBRAN: " + extra.join(", ") : "ok");
  if (extra.length) bad++;
}
process.exit(bad ? 1 : 0);
