// Grilla: se ajusta sola a la recta disponible, y va a la recta de largada aparte si existe
import { buildTrack, DEFAULT_PARAMS } from "../src/core/build";
import { FunctionDem } from "../src/core/dem";
const c = { lat: -32.48, lng: -58.23 };
const m = (dx: number, dz: number) => ({ lat: c.lat - dz / 111320, lng: c.lng + dx / (111320 * Math.cos((c.lat * Math.PI) / 180)) });
const ctrl = [m(0, 0), m(300, 0), m(400, 100), m(300, 200), m(0, 200), m(-100, 100)];
const dem = new FunctionDem(() => 10);
const count = (b: any, pre: string) => b.dummies.filter((d: any) => d.name.startsWith(pre)).length;
for (const slots of [12, 30]) {
  const b = buildTrack(ctrl, dem, { ...DEFAULT_PARAMS, gridSlots: slots }, []);
  console.log(`pista, pedí ${slots}: largadas ${count(b, "AC_START_")}, boxes ${count(b, "AC_PIT_")}`, b.warnings.filter((w) => w.includes("cajones")));
}
// recta de largada aparte: 150 m que terminan junto a la pista
const b0 = buildTrack(ctrl, dem, DEFAULT_PARAMS, []);
const s0 = b0.dummies.find((d) => d.name === "AC_START_0")!.matrix;
const onT = (fw: number, lat: number) => b0.projection.toLatLng(s0[12] + s0[8] * fw - s0[10] * lat, s0[14] + s0[10] * fw + s0[8] * lat);
const road = { id: "sr", kind: "path", type: "startroad", pts: [onT(-150, 40), onT(-60, 40), onT(-20, 20), onT(0, 8)], width: 12, onlyStart: process.env.ONLY === "1" } as any;
const b = buildTrack(ctrl, dem, { ...DEFAULT_PARAMS, gridSlots: 30 }, [road]);
const st = b.dummies.filter((d) => d.name.startsWith("AC_START_"));
const lat = (d: any) => (d.matrix[12] - s0[12]) * s0[10] + (d.matrix[14] - s0[14]) * -s0[8];
console.log(`recta aparte, pedí 30: largadas ${st.length}, boxes ${count(b, "AC_PIT_")}; distancia lateral del 1ro y del último respecto de la pista: ${lat(st[0]).toFixed(0)} m, ${lat(st[st.length - 1]).toFixed(0)} m`, b.warnings.filter((w) => w.includes("cajones")));
console.log("mallas ROAD de la recta:", b.meshes.filter((x) => x.name.startsWith("1ROAD_GSUB")).length);
console.log("mallas STARTCUT:", buildTrack(ctrl, dem, { ...DEFAULT_PARAMS, gridSlots: 30 }, [{ ...road, onlyStart: true }]).meshes.filter((x) => x.name.startsWith("1STARTCUT_")).length);
