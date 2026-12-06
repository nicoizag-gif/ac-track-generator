import { buildTrack, DEFAULT_PARAMS } from "../src/core/build";
import { FunctionDem } from "../src/core/dem";
import { encode } from "fast-png";
const c = { lat: -34.69, lng: -58.46 };
const m = (dx: number, dz: number) => ({ lat: c.lat - dz / 111320, lng: c.lng + dx / (111320 * Math.cos((c.lat * Math.PI) / 180)) });
const ctrl = [m(0, 0), m(600, 0), m(800, 150), m(700, 350), m(450, 300), m(-150, 200)];
const img = "data:image/png;base64," + Buffer.from(encode({ width: 8, height: 2, data: new Uint8Array(64).fill(200), channels: 4, depth: 8 })).toString("base64");
const variants: any[] = [{}, { repeat: true }, { pos: 0 }, { pos: 1, side: "a" }, { pos: 0.3, side: "b" }, { repeat: true, side: "b" }];
for (const v of variants) {
const deco: any[] = [
  { id: "a", kind: "wall", type: "pitwall", pts: [m(50, -25), m(300, -25), m(420, 40)], ad: { mode: "text", img, ...v } },
  { id: "b", kind: "point", type: "billboard", ...m(500, -30), yaw: null, seed: 1, ad: { mode: "image", img } },
];
const b = buildTrack(ctrl, new FunctionDem(() => 10), DEFAULT_PARAMS, deco);
for (const me of b.meshes.filter((x) => x.material.startsWith("ad_"))) {
  let good = 0, bad = 0;
  const P = me.positions, U = me.uvs, I = me.indices, N = me.normals;
  for (let t = 0; t < I.length; t += 3) {
    const [i, j, k] = [I[t], I[t + 1], I[t + 2]];
    const n = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
    const right = [n[2], 0, -n[0]];
    // winding coherente con la normal
    const e1 = [0, 1, 2].map((q) => P[j * 3 + q] - P[i * 3 + q]), e2 = [0, 1, 2].map((q) => P[k * 3 + q] - P[i * 3 + q]);
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const ccw = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] > 0;
    // derivada de u a lo largo de "derecha" usando las dos aristas
    for (const [a, bb] of [[i, j], [i, k], [j, k]]) {
      const dp = [0, 1, 2].map((q) => P[bb * 3 + q] - P[a * 3 + q]);
      const along = dp[0] * right[0] + dp[2] * right[2];
      const du = U[bb * 2] - U[a * 2];
      if (Math.abs(along) > 0.1) (along * du > 0 && ccw ? good++ : bad++);
    }
  }
  let umin = Infinity, umax = -Infinity;
  for (let q = 0; q < U.length; q += 2) { umin = Math.min(umin, U[q]); umax = Math.max(umax, U[q]); }
  console.log(JSON.stringify(v), "triángulos", I.length / 3, "bien", good, "mal", bad, "u", umin.toFixed(2), umax.toFixed(2));
}
}
