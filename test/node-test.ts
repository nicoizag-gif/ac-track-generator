import { writeFileSync } from "node:fs";
import type { DecoItem } from "../src/core/deco";
import { buildTrack, DEFAULT_PARAMS } from "../src/core/build";
import { FunctionDem } from "../src/core/dem";
import type { DecoItem } from "../src/core/deco";
import { buildTrackZip } from "../src/core/export";
import { encode } from "fast-png";
// imagen de prueba: franjas de colores, 64×16
const mkPng = (w: number, h: number) => {
  const d = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { const x = i % w; d.set(x < w / 3 ? [220, 30, 30, 255] : x < (2 * w) / 3 ? [250, 250, 250, 255] : [20, 60, 180, 255], i * 4); }
  return "data:image/png;base64," + Buffer.from(encode({ width: w, height: h, data: d, channels: 4, depth: 8 })).toString("base64");
};
const adA = mkPng(64, 19), adB = mkPng(128, 16);

// Circuito de prueba (~3 km) con horquilla, cerca de Buenos Aires
const c = { lat: -34.69, lng: -58.46 };
const m = (dx: number, dz: number) => ({ lat: c.lat - dz / 111320, lng: c.lng + dx / (111320 * Math.cos((c.lat * Math.PI) / 180)) });
const ctrl = [m(0, 0), m(600, 0), m(800, 150), m(700, 350), m(450, 300), m(350, 420), m(420, 600), m(150, 650), m(-100, 500), m(-150, 200)];
const dem = new FunctionDem((p) => 20 + 12 * Math.sin((p.lat - c.lat) * 600) + 6 * Math.cos((p.lng - c.lng) * 500));
const t0 = Date.now();
const deco: DecoItem[] = [
  { id: "g1", kind: "linear", type: "guardrail", f0: 0.05, f1: 0.25, side: -1, offset: 14 },
  { id: "t1", kind: "linear", type: "tirewall", f0: 0.3, f1: 0.38, side: 1, offset: 16 },
  { id: "c1", kind: "linear", type: "concrete", f0: 0.5, f1: 0.6, side: -1, offset: 12 },
  { id: "f1", kind: "linear", type: "fence", f0: 0.9, f1: 0.02, side: 1, offset: 20 },
  { id: "p1", kind: "point", type: "grandstand", ...m(300, -50), yaw: null, seed: 1 },
  { id: "p2", kind: "point", type: "pitbuilding", ...m(300, 40), yaw: null, seed: 2 },
  { id: "p3", kind: "point", type: "trees", ...m(200, 300), yaw: null, seed: 3 },
  { id: "p4", kind: "point", type: "lighttower", ...m(100, -40), yaw: null, seed: 4 },
  { id: "p5", kind: "point", type: "billboard", ...m(500, -30), yaw: null, seed: 5, ad: { mode: "image", img: adA } },
  { id: "pr", kind: "path", type: "pitroad", pts: [m(20, -14), m(120, -30), m(380, -30), m(480, -14)], width: 12, lim0: 0.15, lim1: 0.85, kerbs: "curves", edgeLines: true },
  { id: "pw", kind: "wall", type: "pitwall", pts: [m(50, -25), m(450, -25)], ad: { mode: "text", img: adB } },
  { id: "p6", kind: "point", type: "tirestack", ...m(820, 120), yaw: null, seed: 6 },
  { id: "p7", kind: "point", type: "tree", ...m(0, 300), yaw: null, seed: 7 },
  { id: "r1", kind: "linear", type: "pitrow", f0: 0.02, f1: 0.06, side: 1, offset: 22 },
  { id: "r2", kind: "linear", type: "standrow", f0: 0.07, f1: 0.14, side: -1, offset: 30 },
  { id: "pl", kind: "linear", type: "pitlane", f0: 0.86, f1: 0.99, side: -1, offset: 20 },
  { id: "k1", kind: "linear", type: "tirerow", f0: 0.15, f1: 0.2, side: 1, offset: 12 },
  { id: "k2", kind: "linear", type: "tentrow", f0: 0.03, f1: 0.06, side: -1, offset: 25 },
  { id: "k3", kind: "point", type: "kartlight", ...m(320, 10), yaw: null, seed: 9 },
  { id: "k4", kind: "point", type: "tent", ...m(250, 60), yaw: null, seed: 2 },
  { id: "rd", kind: "path", type: "road", pts: [m(150, 30), m(200, 120), m(300, 160), m(380, 240)], width: 8 },
  { id: "ap", kind: "zone", type: "asphalt", poly: [m(-60, -120), m(80, -120), m(80, -60), m(-60, -60)] },
  { id: "mh", kind: "point", type: "motorhome", ...m(0, -90), yaw: null, seed: 3 },
  { id: "mr", kind: "linear", type: "motorhomerow", f0: 0.45, f1: 0.5, side: 1, offset: 30 },
  { id: "w1", kind: "wall", type: "farmfence", pts: [m(-300, -200), m(-200, -260), m(-100, -250)] },
  { id: "w2", kind: "wall", type: "tirerow", pts: [m(-300, -150), m(-250, -150)] },
  { id: "w3", kind: "wall", type: "concrete", pts: [m(-300, -100), m(-240, -60)], ad: { mode: "image", img: adA } },
  { id: "gr", kind: "path", type: "gravelroad", pts: [m(-50, 300), m(50, 380)], width: 5 },
  { id: "z1", kind: "zone", type: "gravel", poly: [m(790, 100), m(860, 140), m(850, 220), m(780, 200)] },
  { id: "z2", kind: "zone", type: "dirt", poly: [m(100, 250), m(250, 250), m(250, 400), m(100, 400)] },
];
const b = buildTrack(ctrl, dem, DEFAULT_PARAMS, deco);
console.log("build ms", Date.now() - t0, b.stats, b.warnings);
console.log(b.meshes.map((x) => `${x.name}:${x.positions.length / 3}v/${x.indices.length / 3}t`).join(" "));
const z = await buildTrackZip(b, { name: "Test GBA", folder: "test_gba", author: "Nico", country: "Argentina", city: "Buenos Aires", description: "prueba" }, 12);
writeFileSync("out/test_gba.zip", z.blob);
console.log(z.files, z.blob.length);
