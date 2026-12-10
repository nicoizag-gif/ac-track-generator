// Pincel y gomas de pianos/líneas sobre una calle dibujada
import { buildTrack, DEFAULT_PARAMS } from "../src/core/build";
import { FunctionDem } from "../src/core/dem";
const c = { lat: -32.48, lng: -58.23 };
const m = (dx: number, dz: number) => ({ lat: c.lat - dz / 111320, lng: c.lng + dx / (111320 * Math.cos((c.lat * Math.PI) / 180)) });
const ctrl = [m(0, 0), m(300, 0), m(400, 100), m(300, 200), m(0, 200), m(-100, 100)];
const dem = new FunctionDem(() => 10);
const road = { id: "r", kind: "path", type: "road", pts: [m(0, 400), m(200, 400)], width: 8, kerbs: "none", edgeLines: true } as any;
const tri = (b: any, name: string) => (b.meshes.find((x: any) => x.name === name)?.indices.length ?? 0) / 3;
const run = (label: string, extra: any[], r = road) => {
  const b = buildTrack(ctrl, dem, DEFAULT_PARAMS, [r, ...extra]);
  console.log(label.padEnd(34), "piano:", tri(b, "1KERB_PATH"), "tri · líneas:", tri(b, "PATH_LINES"), "tri · pianos de la pista:", tri(b, "1KERB_SUB0"));
};
run("calle sin nada", []);
run("pincel 25%-75% lado izq", [{ id: "a", kind: "linear", type: "addkerb", f0: 0.25, f1: 0.75, side: 1, offset: 0, pathId: "r" }]);
run("pincel 25%-75% los dos lados", [{ id: "a", kind: "linear", type: "addkerb", f0: 0.25, f1: 0.75, side: 0, offset: 0, pathId: "r" }]);
run("toda con pianos, goma 0-50% der", [{ id: "a", kind: "linear", type: "nokerb", f0: 0, f1: 0.5, side: -1, offset: 0, pathId: "r" }], { ...road, kerbs: "all" });
run("goma de líneas 0-100% izq", [{ id: "a", kind: "linear", type: "noline", f0: 0, f1: 1, side: 1, offset: 0, pathId: "r" }]);
