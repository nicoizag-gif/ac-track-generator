// Arma la carpeta de pista de Assetto Corsa y la empaqueta en ZIP (para arrastrar a Content Manager).
import JSZip from "jszip";
import type { TrackBuild } from "./build";
import { writeKn5, type Kn5Material, type Kn5Texture } from "./kn5";
import { buildAiLine } from "./ailine";
import { MATERIALS } from "./materials";
import { drawLoop, toPng } from "./textures";

export interface TrackMeta {
  name: string;
  folder: string; // nombre de carpeta (sin espacios)
  author: string;
  country: string;
  city: string;
  description: string;
}

export function slugify(s: string) {
  return (
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || "pista_generada"
  );
}

const SURFACES_INI = `[SURFACE_0]
KEY=ROAD
FRICTION=0.99
DAMPING=0
WAV=
WAV_PITCH=0
FF_EFFECT=NULL
DIRT_ADDITIVE=0
IS_VALID_TRACK=1
BLACK_FLAG_TIME=0
SIN_HEIGHT=0
SIN_LENGTH=0
IS_PITLANE=0
VIBRATION_GAIN=0
VIBRATION_LENGTH=0

[SURFACE_1]
KEY=GRASS
FRICTION=0.60
DAMPING=0.05
WAV=
WAV_PITCH=0
FF_EFFECT=NULL
DIRT_ADDITIVE=1
IS_VALID_TRACK=0
BLACK_FLAG_TIME=0
SIN_HEIGHT={GRASS_SH}
SIN_LENGTH={GRASS_SL}
IS_PITLANE=0
VIBRATION_GAIN={GRASS_VG}
VIBRATION_LENGTH=0.5

[SURFACE_2]
KEY=KERB
FRICTION=0.92
DAMPING=0
WAV=
WAV_PITCH=0
FF_EFFECT=NULL
DIRT_ADDITIVE=0
IS_VALID_TRACK=1
BLACK_FLAG_TIME=0
SIN_HEIGHT=0
SIN_LENGTH=0
IS_PITLANE=0
VIBRATION_GAIN=1.0
VIBRATION_LENGTH=1.5

[SURFACE_3]
KEY=GRAVEL
FRICTION=0.55
DAMPING=0.25
WAV=
WAV_PITCH=0
FF_EFFECT=NULL
DIRT_ADDITIVE=1
IS_VALID_TRACK=0
BLACK_FLAG_TIME=0
SIN_HEIGHT=0.03
SIN_LENGTH=0.3
IS_PITLANE=0
VIBRATION_GAIN=0.4
VIBRATION_LENGTH=0.3

[SURFACE_4]
KEY=DIRT
FRICTION=0.5
DAMPING=0.12
WAV=
WAV_PITCH=0
FF_EFFECT=NULL
DIRT_ADDITIVE=1
IS_VALID_TRACK=0
BLACK_FLAG_TIME=0
SIN_HEIGHT=0.04
SIN_LENGTH=0.8
IS_PITLANE=0
VIBRATION_GAIN=0.3
VIBRATION_LENGTH=0.8

[SURFACE_5]
KEY=PITLANE
FRICTION=0.99
DAMPING=0
WAV=
WAV_PITCH=0
FF_EFFECT=NULL
DIRT_ADDITIVE=0
IS_VALID_TRACK=1
BLACK_FLAG_TIME=0
SIN_HEIGHT=0
SIN_LENGTH=0
IS_PITLANE=1
VIBRATION_GAIN=0
VIBRATION_LENGTH=0


[SURFACE_6]
KEY=APRON
FRICTION=0.97
DAMPING=0
WAV=
WAV_PITCH=0
FF_EFFECT=NULL
DIRT_ADDITIVE=0
IS_VALID_TRACK=0
BLACK_FLAG_TIME=0
SIN_HEIGHT=0
SIN_LENGTH=0
IS_PITLANE=0
VIBRATION_GAIN=0
VIBRATION_LENGTH=0

[SURFACE_7]
KEY=PATCHA
FRICTION=0.95
DAMPING=0
WAV=
WAV_PITCH=0
FF_EFFECT=NULL
DIRT_ADDITIVE=0
IS_VALID_TRACK=1
BLACK_FLAG_TIME=0
SIN_HEIGHT=0
SIN_LENGTH=0
IS_PITLANE=0
VIBRATION_GAIN=0.05
VIBRATION_LENGTH=0.6

[SURFACE_8]
KEY=PATCHB
FRICTION=0.90
DAMPING=0
WAV=
WAV_PITCH=0
FF_EFFECT=NULL
DIRT_ADDITIVE=0
IS_VALID_TRACK=1
BLACK_FLAG_TIME=0
SIN_HEIGHT=0
SIN_LENGTH=0
IS_PITLANE=0
VIBRATION_GAIN=0.05
VIBRATION_LENGTH=0.6

[SURFACE_9]
KEY=PATCHC
FRICTION=0.83
DAMPING=0
WAV=
WAV_PITCH=0
FF_EFFECT=NULL
DIRT_ADDITIVE=0
IS_VALID_TRACK=1
BLACK_FLAG_TIME=0
SIN_HEIGHT=0
SIN_LENGTH=0
IS_PITLANE=0
VIBRATION_GAIN=0.05
VIBRATION_LENGTH=0.6

[SURFACE_10]
KEY=STARTCUT
FRICTION=0.99
DAMPING=0
WAV=
WAV_PITCH=0
FF_EFFECT=NULL
DIRT_ADDITIVE=0
IS_VALID_TRACK=0
BLACK_FLAG_TIME=0
SIN_HEIGHT=0
SIN_LENGTH=0
IS_PITLANE=0
VIBRATION_GAIN=0
VIBRATION_LENGTH=0
`;

/** Pasto: cuán pozeado (0 liso … 3 muy pozeado) → ondulación de la superficie en el juego. */
export const GRASS_ROUGH: { sh: number; sl: number; vg: number }[] = [
  { sh: 0, sl: 0.4, vg: 0.05 },
  { sh: 0.02, sl: 0.4, vg: 0.15 },
  { sh: 0.045, sl: 0.3, vg: 0.3 },
  { sh: 0.08, sl: 0.25, vg: 0.5 },
];
export function surfacesIni(grassRough = 2): string {
  const g = GRASS_ROUGH[Math.max(0, Math.min(3, Math.round(grassRough)))];
  return SURFACES_INI.replace("{GRASS_SH}", String(g.sh)).replace("{GRASS_SL}", String(g.sl)).replace("{GRASS_VG}", String(g.vg));
}

function material(name: string, texture: string, specular: number, alpha = false, emissive: [number, number, number] = [0, 0, 0], blend = false): Kn5Material {
  return {
    name,
    shader: "ksPerPixel",
    alphaTested: alpha,
    blendMode: blend ? 1 : 0, // 1 = mezcla por alpha (calcos)
    depthMode: blend ? 1 : 0, // 1 = no escribe profundidad
    props: [
      { name: "ksAmbient", a: 0.4 },
      { name: "ksDiffuse", a: 0.4 },
      { name: "ksSpecular", a: specular },
      { name: "ksSpecularEXP", a: 20 },
      { name: "ksEmissive", c: emissive },
      { name: "ksAlphaRef", a: alpha ? 0.5 : 0 },
    ],
    textures: [{ sampler: "txDiffuse", texture }],
  };
}

export function buildKn5(build: TrackBuild): Uint8Array {
  // sólo los materiales que se usan
  const used = new Set(build.meshes.map((m) => m.material));
  const defs = MATERIALS.filter((m) => used.has(m.name));
  const own = build.customTex ?? {};
  // piano / cubiertas con los colores elegidos reemplazan la textura de fábrica
  const textures: Kn5Texture[] = defs.map((m) => ({ name: `${m.name}.png`, data: toPng(own[m.name] ?? m.tex()) }));
  const materials = defs.map((m) => material(m.name, `${m.name}.png`, m.specular, m.alpha, m.emissive, m.blend));
  // publicidades propias
  for (const [name, img] of Object.entries(own)) {
    if (!used.has(name) || defs.some((d) => d.name === name)) continue;
    textures.push({ name: `${name}.png`, data: toPng(img) });
    materials.push(material(name, `${name}.png`, 0.1));
  }
  return writeKn5(textures, materials, [...build.meshes, ...build.dummies]);
}

/** Mapa (map.png + map.ini) en coordenadas de mundo. */
function makeMap(build: TrackBuild, roadWidth: number) {
  const xs = build.centerline.map((p) => p.x), zs = build.centerline.map((p) => p.z);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const margin = 20;
  const span = Math.max(maxX - minX, maxZ - minZ);
  const scale = Math.max(1, span / 1600); // metros por píxel
  const width = Math.ceil((maxX - minX) / scale) + margin * 2;
  const height = Math.ceil((maxZ - minZ) / scale) + margin * 2;
  const xOff = -minX + margin * scale;
  const zOff = -minZ + margin * scale;
  const pts = build.centerline.map((p) => [(p.x + xOff) / scale, (p.z + zOff) / scale] as [number, number]);
  const img = drawLoop(width, height, pts, Math.max(4, roadWidth / scale), [255, 255, 255, 230]);
  const ini = `[PARAMETERS]
WIDTH=${width}
HEIGHT=${height}
MARGIN=${margin}
SCALE_FACTOR=${scale.toFixed(4)}
X_OFFSET=${xOff.toFixed(4)}
Z_OFFSET=${zOff.toFixed(4)}
DRAWING_SIZE=10
`;
  return { png: toPng(img), ini };
}

function makeOutline(build: TrackBuild, size = 512) {
  const xs = build.centerline.map((p) => p.x), zs = build.centerline.map((p) => p.z);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const span = Math.max(maxX - minX, maxZ - minZ) || 1;
  const pad = 30;
  const s = (size - pad * 2) / span;
  const ox = (size - (maxX - minX) * s) / 2, oz = (size - (maxZ - minZ) * s) / 2;
  const pts = build.centerline.map((p) => [(p.x - minX) * s + ox, (p.z - minZ) * s + oz] as [number, number]);
  return toPng(drawLoop(size, size, pts, 10, [255, 255, 255, 255]));
}

function uiJson(build: TrackBuild, meta: TrackMeta, roadWidth: number) {
  const center = build.projection.origin;
  return {
    name: meta.name,
    description: meta.description,
    tags: ["circuit", "generated"],
    geotags: [center.lat.toFixed(5), center.lng.toFixed(5)],
    country: meta.country,
    city: meta.city,
    length: String(Math.round(build.stats.length)),
    width: String(roadWidth),
    pitboxes: String(build.dummies.filter((d) => d.name.startsWith("AC_PIT_")).length),
    run: build.stats.clockwise ? "clockwise" : "anti-clockwise",
    author: meta.author,
    version: "1.0",
    url: "",
    year: new Date().getFullYear(),
  };
}

async function finish(zip: JSZip) {
  const blob = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
  const files: string[] = [];
  zip.forEach((path, entry) => {
    if (!entry.dir) files.push(path);
  });
  return { blob, files };
}

export async function buildTrackZip(build: TrackBuild, meta: TrackMeta, roadWidth: number, previewPng?: Uint8Array, stripWidth = 1.5): Promise<{ blob: Uint8Array; files: string[] }> {
  const f = meta.folder;
  const zip = new JSZip();
  const root = zip.folder(f)!;
  root.file(`${f}.kn5`, buildKn5(build));
  const map = makeMap(build, roadWidth);
  root.file("map.png", map.png);
  root.folder("data")!.file("map.ini", map.ini);
  root.folder("data")!.file("surfaces.ini", surfacesIni(build.grassRough));
  root.folder("ai")!.file("fast_lane.ai", buildAiLine(build, { roadWidth, stripWidth }).bytes);
  const uiDir = root.folder("ui")!;
  uiDir.file("ui_track.json", JSON.stringify(uiJson(build, meta, roadWidth), null, 2));
  const outline = makeOutline(build);
  uiDir.file("outline.png", outline);
  uiDir.file("preview.png", previewPng ?? outline);
  return finish(zip);
}

export interface LayoutEntry {
  build: TrackBuild;
  meta: TrackMeta; // meta.folder = id de la variante
  roadWidth: number;
  stripWidth?: number;
}

/** Varias variantes (layouts) en una sola pista: cada una con su kn5, datos, mapa e imágenes. */
export async function buildMultiLayoutZip(folder: string, layouts: LayoutEntry[]): Promise<{ blob: Uint8Array; files: string[] }> {
  const zip = new JSZip();
  const root = zip.folder(folder)!;
  for (const { build, meta, roadWidth, stripWidth } of layouts) {
    const id = meta.folder;
    root.file(`${id}.kn5`, buildKn5(build));
    root.file(`models_${id}.ini`, `[MODEL_0]\nFILE=${id}.kn5\nPOSITION=0,0,0\nROTATION=0,0,0\n`);
    const lay = root.folder(id)!;
    const map = makeMap(build, roadWidth);
    lay.file("map.png", map.png);
    lay.folder("data")!.file("map.ini", map.ini);
    lay.folder("data")!.file("surfaces.ini", surfacesIni(build.grassRough));
    lay.folder("ai")!.file("fast_lane.ai", buildAiLine(build, { roadWidth, stripWidth: stripWidth ?? 1.5 }).bytes);
    const ui = root.folder("ui")!.folder(id)!;
    ui.file("ui_track.json", JSON.stringify(uiJson(build, meta, roadWidth), null, 2));
    ui.file("outline.png", makeOutline(build));
    ui.file("preview.png", makePreview(build));
  }
  return finish(zip);
}

/** Imagen de vista previa sin render 3D: trazado sobre fondo verde. */
function makePreview(build: TrackBuild, w = 1024, h = 640) {
  const xs = build.centerline.map((p) => p.x), zs = build.centerline.map((p) => p.z);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const s = Math.min((w - 120) / (maxX - minX || 1), (h - 120) / (maxZ - minZ || 1));
  const ox = (w - (maxX - minX) * s) / 2, oz = (h - (maxZ - minZ) * s) / 2;
  const pts = build.centerline.map((p) => [(p.x - minX) * s + ox, (p.z - minZ) * s + oz] as [number, number]);
  return toPng(drawLoop(w, h, pts, 12, [70, 70, 75, 255], [58, 96, 44, 255]));
}
