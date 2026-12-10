// Grilla que pasa de la recta de largada a la pista (y al revés)
import { buildTrack, DEFAULT_PARAMS } from "../src/core/build";
import { FunctionDem } from "../src/core/dem";
const c = { lat: -32.48, lng: -58.23 };
const m = (dx: number, dz: number) => ({ lat: c.lat - dz / 111320, lng: c.lng + dx / (111320 * Math.cos((c.lat * Math.PI) / 180)) });
const ctrl = [m(0, 0), m(300, 0), m(400, 100), m(300, 200), m(0, 200), m(-100, 100)];
const dem = new FunctionDem(() => 10);
const b0 = buildTrack(ctrl, dem, DEFAULT_PARAMS, []);
const s0 = b0.dummies.find((d) => d.name === "AC_START_0")!.matrix;
const onT = (fw: number, lat: number) => b0.projection.toLatLng(s0[12] + s0[8] * fw - s0[10] * lat, s0[14] + s0[10] * fw + s0[8] * lat);
const where = (b: any) =>
  b.dummies
    .filter((d: any) => d.name.startsWith("AC_START_"))
    .map((d: any) => {
      let best = Infinity;
      for (const q of b.centerline) best = Math.min(best, Math.hypot(q.x - d.matrix[12], q.z - d.matrix[14]));
      return best < 8 ? "P" : "R"; // P = sobre la pista, R = en la recta aparte
    })
    .join("");
// A: recta que sale de la pista, rodea por adentro y vuelve (como la escapatoria de una chicana); la grilla arranca en la recta
// puntos reales de la pista: k metros antes de la largada, corridos `lat` metros hacia un costado
const cl = b0.centerline, si = b0.startIndex, N = cl.length;
const onTrack = (back: number, lat: number) => {
  const k = (((si - Math.round(back / 2)) % N) + N) % N, k2 = (k + 1) % N;
  const tx = cl[k2].x - cl[k].x, tz = cl[k2].z - cl[k].z, l = Math.hypot(tx, tz) || 1;
  return b0.projection.toLatLng(cl[k].x + (tz / l) * lat, cl[k].z - (tx / l) * lat);
};
const bypass = { id: "a", kind: "path", type: "startroad", pts: [onTrack(130, 0), onTrack(110, 25), onTrack(50, 25), onTrack(25, 0)], width: 10 } as any;
const A = buildTrack(ctrl, dem, { ...DEFAULT_PARAMS, gridSlots: 30 }, [bypass]);
console.log("A (empieza en la recta):", where(A), A.warnings.filter((w) => w.includes("cajones")));
// B: recta que viene de afuera y se une a la pista 60 m antes de la largada; la grilla arranca en la pista
const feeder = { id: "b", kind: "path", type: "startroad", pts: [onT(-260, 60), onT(-150, 60), onT(-90, 25), onT(-60, 0)], width: 10, gridFront: "track" } as any;
const B = buildTrack(ctrl, dem, { ...DEFAULT_PARAMS, gridSlots: 30 }, [feeder]);
console.log("B (empieza en la pista):", where(B), B.warnings.filter((w) => w.includes("cajones")));
