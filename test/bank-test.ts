// Peralte: diferencia de altura entre bordes del asfalto a lo largo de la vuelta
import { buildTrack, DEFAULT_PARAMS } from "../src/core/build";
import { FunctionDem } from "../src/core/dem";
const c = { lat: -32.48, lng: -58.23 };
const m = (dx: number, dz: number) => ({ lat: c.lat - dz / 111320, lng: c.lng + dx / (111320 * Math.cos((c.lat * Math.PI) / 180)) });
const ctrl = [m(0, 0), m(300, 0), m(400, 100), m(300, 200), m(0, 200), m(-100, 100)];
const dem = new FunctionDem(() => 10);
for (const side of [0, 1, -1] as const) {
  const b = buildTrack(ctrl, dem, DEFAULT_PARAMS, [{ id: "b", kind: "linear", type: "bank", f0: 0.2, f1: 0.4, side, offset: 0, angle: 10 } as any]);
  const road = b.meshes.find((x) => x.name === "1ROAD_SUB0")!;
  // cada quad del asfalto tiene 4 vértices: izq i, der i, izq j, der j
  const P = road.positions;
  const out: string[] = [];
  const nq = P.length / 12;
  for (const f of [0.1, 0.19, 0.22, 0.3, 0.38, 0.41, 0.6]) {
    const q = Math.floor(f * nq) * 12;
    const yl = P[q + 1], yr = P[q + 4];
    const w = Math.hypot(P[q] - P[q + 3], P[q + 2] - P[q + 5]);
    out.push(`${(f * 100).toFixed(0)}%: ${((Math.atan2(yl - yr, w) * 180) / Math.PI).toFixed(1)}°`);
  }
  console.log(`lado ${side}:`, out.join("  "));
}
