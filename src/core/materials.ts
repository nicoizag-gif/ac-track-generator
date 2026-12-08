// Registro único de materiales: lo usan el exportador kn5 y la vista 3D.
import {
  asphaltTexture, barkTexture, billboardTexture, concreteTexture, dirtTexture, edgeTexture, fenceTexture, foliageTexture,
  grassTexture, gravelTexture, patchTexture, potholeTexture, rubberTexture, skidTexture, tarTexture, woodTexture, kerbTexture, metalTexture, solidTexture, startLineTexture, tiresTexture, type Rgba,
} from "./textures";

export interface MaterialDef {
  name: string;
  tex: () => Rgba;
  specular: number;
  alpha?: boolean; // transparencia por alpha-test (alambrado)
  blend?: boolean; // transparencia suave (calcos sobre el asfalto: goma, frenadas)
  emissive?: [number, number, number]; // brillo propio (luces)
}

export const MATERIALS: MaterialDef[] = [
  { name: "asphalt", tex: asphaltTexture, specular: 0.08 },
  { name: "edge", tex: edgeTexture, specular: 0.08 },
  { name: "patch", tex: patchTexture, specular: 0.1 },
  { name: "rubber", tex: rubberTexture, specular: 0.15, blend: true },
  { name: "skid", tex: skidTexture, specular: 0.15, blend: true },
  { name: "tar", tex: tarTexture, specular: 0.25 },
  { name: "pothole", tex: potholeTexture, specular: 0.05 },
  { name: "kerb", tex: kerbTexture, specular: 0.1 },
  { name: "grass", tex: grassTexture, specular: 0.02 },
  { name: "pitlane", tex: asphaltTexture, specular: 0.08 },
  { name: "apron", tex: asphaltTexture, specular: 0.08 },
  { name: "startline", tex: startLineTexture, specular: 0.05 },
  { name: "gravel", tex: gravelTexture, specular: 0.02 },
  { name: "dirt", tex: dirtTexture, specular: 0.02 },
  { name: "concrete", tex: concreteTexture, specular: 0.05 },
  { name: "metal", tex: metalTexture, specular: 0.4 },
  { name: "tires", tex: tiresTexture, specular: 0.05 },
  { name: "fence", tex: fenceTexture, specular: 0.2, alpha: true },
  { name: "seats", tex: solidTexture([30, 70, 170]), specular: 0.1 },
  { name: "white", tex: solidTexture([225, 225, 220]), specular: 0.1 },
  { name: "glass", tex: solidTexture([40, 60, 90]), specular: 0.6 },
  { name: "red", tex: solidTexture([190, 30, 30]), specular: 0.1 },
  { name: "dark", tex: solidTexture([38, 38, 42]), specular: 0.05 },
  { name: "orange", tex: solidTexture([255, 110, 20]), specular: 0.2 },
  { name: "wood", tex: woodTexture, specular: 0.05 },
  { name: "yellow", tex: solidTexture([238, 192, 24]), specular: 0.15 },
  { name: "light", tex: solidTexture([255, 50, 35]), specular: 0.3, emissive: [2.5, 0.2, 0.1] },
  { name: "foliage", tex: foliageTexture, specular: 0.02 },
  { name: "bark", tex: barkTexture, specular: 0.02 },
  { name: "billboard", tex: billboardTexture, specular: 0.1 },
];
