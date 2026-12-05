// Pista de diagnóstico: 4 variantes de pared con colisión, para ver cuál respeta Assetto Corsa.
import { writeFileSync } from "node:fs";
import { buildTrack, DEFAULT_PARAMS } from "../src/core/build";
import type { DecoItem } from "../src/core/deco";
import { FunctionDem } from "../src/core/dem";
import { buildTrackZip } from "../src/core/export";
import { MeshBuilder } from "../src/core/mesh";
import { collisionStrip } from "../src/core/objects";
import { leftOf } from "../src/core/path";

const c = { lat: -34.69, lng: -58.46 };
const m = (dx: number, dz: number) => ({ lat: c.lat - dz / 111320, lng: c.lng + dx / (111320 * Math.cos((c.lat * Math.PI) / 180)) });
// óvalo con una recta de 1400 m
const ctrl = [m(0, 0), m(700, 0), m(1400, 0), m(1550, -100), m(1400, -220), m(700, -220), m(0, -220), m(-150, -110)];
const deco: DecoItem[] = [{ id: "pl", kind: "linear", type: "pitlane", f0: 0.0, f1: 0.0, side: -1, offset: 22 }];
const dem = new FunctionDem(() => 20);
const b0 = buildTrack(ctrl, dem, DEFAULT_PARAMS);
// calle de boxes: desde 250 m antes de la largada hasta 150 m después
const n0 = b0.centerline.length;
deco[0] = { ...(deco[0] as any), f0: ((b0.startIndex - 125 + n0) % n0) / n0, f1: ((b0.startIndex + 75) % n0) / n0 };
const b = buildTrack(ctrl, dem, DEFAULT_PARAMS, deco);
const cl = b.centerline, n = cl.length, si = b.startIndex;
const tan = (i: number): [number, number] => {
  const a = cl[(i - 1 + n) % n], c2 = cl[(i + 1) % n];
  const l = Math.hypot(c2.x - a.x, c2.z - a.z);
  return [(c2.x - a.x) / l, (c2.z - a.z) / l];
};
const at = (i: number, off: number) => {
  const k = ((i % n) + n) % n, l = leftOf(tan(k));
  return { x: cl[k].x + l[0] * off, y: cl[k].y, z: cl[k].z + l[1] * off };
};
const variants = [
  { id: "A", name: "1WALL_TESTA", color: "red", visible: false, kind: "box" },
  { id: "B", name: "1WALL_TESTB", color: "seats", visible: true, kind: "box" },
  { id: "C", name: "1WALL_TESTC", color: "white", visible: false, kind: "plane" },
  { id: "D", name: "2WALL_TESTD", color: "foliage", visible: false, kind: "box" },
];
const OFF = 10; // m desde el eje, lado izquierdo
variants.forEach((v, vi) => {
  const i0 = si + 30 + vi * 55;
  const i1 = i0 + 40;
  const mb = new MeshBuilder();
  for (let i = i0; i < i1; i++) {
    const A = at(i, OFF), B = at(i + 1, OFF);
    if (v.kind === "box") collisionStrip(mb, [A.x, A.y, A.z], [B.x, B.y, B.z], A.y - 0.5, A.y + 1.5, B.y - 0.5, B.y + 1.5);
    else {
      // plano de una sola cara mirando hacia la pista
      const l = leftOf(tan(i));
      const nn: [number, number, number] = [-l[0], 0, -l[1]];
      const a = mb.v(A.x, A.y + 1.5, A.z, 0, 0, nn), bb = mb.v(B.x, B.y + 1.5, B.z, 1, 0, nn);
      const cc = mb.v(A.x, A.y - 0.5, A.z, 0, 1, nn), d = mb.v(B.x, B.y - 0.5, B.z, 1, 1, nn);
      mb.quad(a, bb, cc, d, nn);
    }
  }
  b.meshes.push(mb.toMesh(v.name, "concrete", { renderable: v.visible, castShadows: v.visible }));
  const post = new MeshBuilder();
  const P = at(i0, OFF + 2.5);
  const s = 0.5, h = 5;
  const corners = [[-s, -s], [s, -s], [s, s], [-s, s]];
  for (let k = 0; k < 4; k++) {
    const [x0, z0] = corners[k], [x1, z1] = corners[(k + 1) % 4];
    const nn: [number, number, number] = [(x0 + x1) / (2 * s), 0, (z0 + z1) / (2 * s)];
    const a = post.v(P.x + x0, P.y + h, P.z + z0, 0, 0, nn), bb = post.v(P.x + x1, P.y + h, P.z + z1, 1, 0, nn);
    const cc = post.v(P.x + x0, P.y - 0.5, P.z + z0, 0, 1, nn), d = post.v(P.x + x1, P.y - 0.5, P.z + z1, 1, 1, nn);
    post.quad(a, bb, cc, d, nn);
  }
  b.meshes.push(post.toMesh(`POSTE_${v.id}`, v.color));
});
const z = await buildTrackZip(b, { name: "Prueba paredes 2", folder: "prueba_paredes2", author: "Nico", country: "Argentina", city: "", description: "Diagnóstico de colisiones" }, 12);
writeFileSync("out/prueba_paredes2.zip", z.blob);
console.log("ok", b.stats.length.toFixed(0), "m; boxes:", b.dummies.filter((d) => d.name.startsWith("AC_PIT")).length, b.warnings);
