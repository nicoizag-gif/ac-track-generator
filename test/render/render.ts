// Vista de prueba: arma una pista chica con decoración y la renderiza desde una cámara dada (?cam=x,y,z&at=x,y,z)
import * as THREE from "three";
import { buildTrack, DEFAULT_PARAMS } from "../../src/core/build";
import { FunctionDem } from "../../src/core/dem";
import { MATERIALS } from "../../src/core/materials";
import { renderText } from "../../src/app/AdEditor";

const c = { lat: -32.48, lng: -58.23 };
const m = (dx: number, dz: number) => ({ lat: c.lat - dz / 111320, lng: c.lng + dx / (111320 * Math.cos((c.lat * Math.PI) / 180)) });
const ctrl = [m(0, 0), m(300, 0), m(400, 100), m(300, 200), m(0, 200), m(-100, 100)];
const logo = renderText("RÍO URUGUAY SIM", "#ffffff", "#0d47a1", "arch");
// punto real sobre la pista: la posición de largada 0 (los pozos y parches se ubican desde ahí)
const b0 = buildTrack(ctrl, new FunctionDem(() => 10), { ...DEFAULT_PARAMS } as any, []);
const s0 = b0.dummies.find((d) => d.name === "AC_START_0")!.matrix;
const sx = s0[12], sz = s0[14], fx = s0[8], fz = s0[10]; // posición y adelante
const onT = (fw: number, lat: number) => b0.projection.toLatLng(sx + fx * fw - fz * lat, sz + fz * fw + fx * lat);
const deco: any[] = [
  { id: "g", kind: "point", type: "gantrylight", ...m(150, -13), yaw: null, seed: 1, size: 9 },
  { id: "a", kind: "point", type: "arch", ...m(80, 0), yaw: null, seed: 2, size: 12, color: "#1e88e5", ad: { mode: "text", ...logo } },
  { id: "t", kind: "linear", type: "tirerow", f0: 0.02, f1: 0.12, side: 1, offset: 10 },
  { id: "w", kind: "wall", type: "tirewall", pts: [m(170, 12), m(260, 12)] },
  { id: "pr", kind: "path", type: "pitroad", pts: [m(40, -8), m(90, -30), m(220, -30), m(280, -10)], width: 12, lim0: 0.2, lim1: 0.8 },
  { id: "ph", kind: "point", type: "pothole", ...onT(-30, 2), yaw: null, seed: 3, size: 1.4, depth: 12 },
  { id: "ph2", kind: "point", type: "pothole", ...onT(-33, -1), yaw: null, seed: 4, size: 0.7, depth: 8 },
  { id: "pa", kind: "zone", type: "patch", poly: [onT(-50, -3), onT(-40, -3.5), onT(-39, 2), onT(-49, 2.5)], grip: "b" },
  { id: "mk1", kind: "point", type: "marshal", ...onT(-60, 9), yaw: null, seed: 1 },
  { id: "mk2", kind: "point", type: "marshal", ...onT(-64, 9.5), yaw: null, seed: 2, color: "#facc15" },
  { id: "tw1", kind: "point", type: "tower", ...onT(-40, 22), yaw: null, seed: 3, size: 1 },
  { id: "tw2", kind: "point", type: "tower", ...onT(-10, 24), yaw: null, seed: 4, size: 2 },
  { id: "tw3", kind: "point", type: "tower", ...onT(25, 26), yaw: null, seed: 5, size: 3 },
  { id: "sh1", kind: "point", type: "shed", ...onT(-80, -22), yaw: null, seed: 1, size: 1 },
  { id: "sh2", kind: "point", type: "shed", ...onT(-55, -26), yaw: null, seed: 2, size: 2 },
  { id: "sh3", kind: "point", type: "shed", ...onT(-15, -32), yaw: null, seed: 3, size: 3 },
  { id: "amb", kind: "point", type: "ambulance", ...onT(-60, -13), yaw: null, seed: 4 },
  { id: "res", kind: "point", type: "rescue", ...onT(-68, -13), yaw: null, seed: 5 },
  { id: "sr", kind: "path", type: "startroad", pts: [onT(-150, 40), onT(-60, 40), onT(-20, 20), onT(0, 8)], width: 12, kerbs: "curves", edgeLines: true },
  { id: "fr", kind: "path", type: "road", pts: [onT(-60, -60), onT(0, -60), onT(30, -90), onT(0, -120), onT(-60, -110)], width: 9, kerbs: "curves", edgeLines: true },
  { id: "cr", kind: "wall", type: "carrow", pts: [onT(-130, -20), onT(-95, -20)] },
  { id: "pp", kind: "wall", type: "crowdrow", pts: [onT(-130, -11), onT(-100, -11)] },
  { id: "wd", kind: "linear", type: "width", f0: 0.55, f1: 0.75, side: 0, offset: 0, width: 20 },
  { id: "wd2", kind: "linear", type: "width", f0: 0.85, f1: 0.92, side: 0, offset: 0, width: 6 },
  { id: "bk", kind: "linear", type: "bank", f0: 0.15, f1: 0.4, side: 0, offset: 0, angle: 10 },
  { id: "cl", kind: "linear", type: "centerline", f0: 0.3, f1: 0.45, side: 0, offset: 0 },
  { id: "n", kind: "linear", type: "noline", f0: 0.03, f1: 0.08, side: 0, offset: 7 },
];
const params = { ...DEFAULT_PARAMS, kerbRadius: 400, kerbHeight: 0, centerLine: "none", grassRough: 2, gridType: "car", gridSlots: 30, kerbColors: ["#1565c0", "#ffffff"], tireColors: ["#1e4fd8", "#f2f2f2"] } as any;
const b = buildTrack(ctrl, new FunctionDem(() => 10), params, deco);
const q = new URLSearchParams(location.search);
const v = (k: string, d: number[]) => (q.get(k) ?? d.join(",")).split(",").map(Number);
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById("c") as HTMLCanvasElement, antialias: true, preserveDrawingBuffer: true });
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9c8ea);
scene.add(new THREE.HemisphereLight(0xffffff, 0x556644, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(80, 120, 40);
scene.add(sun);
const mk = (img: any) => { const t = new THREE.DataTexture(img.data, img.width, img.height, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; };
const tex: Record<string, THREE.Texture> = {};
for (const d of MATERIALS) tex[d.name] = mk(b.customTex[d.name] ?? d.tex());
for (const [k, img] of Object.entries(b.customTex)) if (!tex[k]) tex[k] = mk(img);
for (const me of b.meshes) {
  if (me.renderable === false) continue;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(me.positions), 3));
  g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(me.normals), 3));
  g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(me.uvs), 2));
  g.setIndex(Array.from(me.indices));
  const def = MATERIALS.find((d) => d.name === me.material);
  const mat = new THREE.MeshLambertMaterial({ map: tex[me.material], depthWrite: !def?.blend, polygonOffset: !!def?.blend, polygonOffsetFactor: -2, transparent: !!def?.alpha || !!def?.blend, alphaTest: def?.alpha ? 0.5 : 0, side: THREE.FrontSide });
  if (def?.emissive) { mat.emissive = new THREE.Color(1, 0.15, 0.1); mat.emissiveMap = tex[me.material]; }
  scene.add(new THREE.Mesh(g, mat));
}
const cam = new THREE.PerspectiveCamera(55, 1200 / 700, 0.1, 3000);
// ?focus=<material>&off=dx,dy,dz : la cámara mira al centro de esa malla desde ese desplazamiento
const fm = b.meshes.filter((x) => x.material === (q.get("focus") ?? "yellow"));
let cx = 0, cy = 0, cz = 0, k = 0;
for (const me of fm) for (let i = 0; i < me.positions.length; i += 3) { cx += me.positions[i]; cy += me.positions[i + 1]; cz += me.positions[i + 2]; k++; }
cx /= k; cy /= k; cz /= k;
if (q.get("pick")) { const pm = fm[0].positions; const i = Math.floor(pm.length / 3 * +q.get("pick")!) * 3; cx = pm[i]; cy = pm[i + 1]; cz = pm[i + 2]; }
const O = v("off", [10, 2, 10]);
cam.position.set(cx + O[0], cy + O[1], cz + O[2]);
cam.lookAt(cx, cy, cz);
renderer.render(scene, cam);
(window as any).done = true;

