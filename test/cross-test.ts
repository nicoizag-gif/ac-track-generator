// Calle que cruza la pista: nada de la calle (capa física, pianos, líneas) puede quedar encima de la pista
import { buildTrack, DEFAULT_PARAMS } from "../src/core/build";
import { FunctionDem } from "../src/core/dem";
const c = { lat: -32.48, lng: -58.23 };
const m = (dx: number, dz: number) => ({ lat: c.lat - dz / 111320, lng: c.lng + dx / (111320 * Math.cos((c.lat * Math.PI) / 180)) });
const ctrl = [m(0, 0), m(300, 0), m(400, 100), m(300, 200), m(0, 200), m(-100, 100)];
const dem = new FunctionDem(() => 10);
const P = DEFAULT_PARAMS;
const b0 = buildTrack(ctrl, dem, P, []);
const edge = P.roadWidth / 2 + P.stripWidth;
let bad = 0;
for (const type of ["road", "startroad"]) {
  const road = { id: "x", kind: "path", type, pts: [m(150, -80), m(150, 80)], width: 8, kerbs: "all", edgeLines: true, onlyStart: true } as any;
  const b = buildTrack(ctrl, dem, P, [road]);
  for (const me of b.meshes.filter((x) => /_PATH|KERB_PATH|PATH_LINES/.test(x.name))) {
    let over = 0;
    for (let t = 0; t < me.indices.length; t += 3) {
      let cx = 0, cz = 0;
      for (let k = 0; k < 3; k++) { cx += me.positions[me.indices[t + k] * 3] / 3; cz += me.positions[me.indices[t + k] * 3 + 2] / 3; }
      let d = 1e9;
      for (const q of b0.centerline) d = Math.min(d, Math.hypot(q.x - cx, q.z - cz));
      if (d < edge - 0.3) over++;
    }
    console.log(type.padEnd(9), me.name.padEnd(16), "triángulos", me.indices.length / 3, "encima de la pista:", over);
    bad += over;
  }
}
process.exit(bad ? 1 : 0);
