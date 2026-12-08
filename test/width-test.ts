// Pincel de ancho: el asfalto mide lo pedido en el tramo y vuelve al ancho normal afuera
import { buildTrack, DEFAULT_PARAMS } from "../src/core/build";
import { FunctionDem } from "../src/core/dem";
import { buildAiLine } from "../src/core/ailine";
const c = { lat: -32.48, lng: -58.23 };
const m = (dx: number, dz: number) => ({ lat: c.lat - dz / 111320, lng: c.lng + dx / (111320 * Math.cos((c.lat * Math.PI) / 180)) });
const ctrl = [m(0, 0), m(300, 0), m(400, 100), m(300, 200), m(0, 200), m(-100, 100)];
const dem = new FunctionDem(() => 10);
const p = { ...DEFAULT_PARAMS, roadWidth: 10 };
const b = buildTrack(ctrl, dem, p, [
  { id: "w1", kind: "linear", type: "width", f0: 0.2, f1: 0.4, side: 0, offset: 0, width: 16 } as any,
  { id: "w2", kind: "linear", type: "width", f0: 0.6, f1: 0.7, side: 0, offset: 0, width: 6 } as any,
]);
const road = b.meshes.find((x) => x.name === "1ROAD_SUB0")!;
const P = road.positions, nq = P.length / 12;
const out: string[] = [];
for (const f of [0.1, 0.19, 0.25, 0.3, 0.38, 0.5, 0.62, 0.65, 0.68, 0.8]) {
  const q = Math.floor(f * nq) * 12;
  out.push(`${(f * 100).toFixed(0)}%: ${Math.hypot(P[q] - P[q + 3], P[q + 2] - P[q + 5]).toFixed(1)} m`);
}
console.log(out.join("  "));
const ai = buildAiLine(b, { roadWidth: 10, stripWidth: p.stripWidth });
console.log("IA:", ai.points.length, "puntos; avisos:", b.warnings.length ? b.warnings : "ninguno");
