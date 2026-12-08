import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { TrackBuild } from "../core/build";
import { MATERIALS } from "../core/materials";
import rusrLogo from "../assets/rio-uruguay-sim-racing.webp";

// marca de agua para la foto de la pista en Content Manager
const watermark = new Image();
watermark.src = rusrLogo;
import type { Rgba } from "../core/textures";

export interface PreviewHandle {
  screenshot(): Promise<Uint8Array | undefined>;
}

let texCache: Record<string, THREE.Texture> | null = null;
function mk(img: Rgba) {
  const t = new THREE.DataTexture(img.data, img.width, img.height, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.flipY = false;
  t.needsUpdate = true;
  return t;
}
function textures() {
  if (!texCache) texCache = Object.fromEntries(MATERIALS.map((m) => [m.name, mk(m.tex())]));
  return texCache;
}
const ALPHA = new Set(MATERIALS.filter((m) => m.alpha).map((m) => m.name));
const BLEND = new Set(MATERIALS.filter((m) => m.blend).map((m) => m.name));
const EMISSIVE = new Set(MATERIALS.filter((m) => m.emissive).map((m) => m.name));

export function Preview3D({ build, handleRef }: { build: TrackBuild; handleRef: React.MutableRefObject<PreviewHandle | null> }) {
  const el = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = el.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9cc3e6);
    scene.fog = new THREE.Fog(0x9cc3e6, 800, 4000);
    scene.add(new THREE.HemisphereLight(0xdfefff, 0x445533, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(300, 500, 200);
    scene.add(sun);

    const tex: Record<string, THREE.Texture> = { ...textures() };
    const own = Object.entries(build.customTex ?? {}).map(([k, img]) => (tex[k] = mk(img)));
    for (const m of build.meshes) {
      if (m.renderable === false) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(m.positions, 3));
      g.setAttribute("normal", new THREE.BufferAttribute(m.normals, 3));
      g.setAttribute("uv", new THREE.BufferAttribute(m.uvs, 2));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      const alpha = ALPHA.has(m.material);
      const blend = BLEND.has(m.material);
      const mat = new THREE.MeshLambertMaterial({ map: tex[m.material], transparent: blend, depthWrite: !blend, polygonOffset: m.material === "startline" || blend, polygonOffsetFactor: -2, alphaTest: alpha ? 0.5 : 0, side: alpha ? THREE.DoubleSide : THREE.FrontSide, emissive: EMISSIVE.has(m.material) ? 0xff2010 : 0x000000 });
      scene.add(new THREE.Mesh(g, mat));
    }
    // Marcadores de grilla
    const boxGeo = new THREE.BoxGeometry(1.9, 1.2, 4.3);
    for (const d of build.dummies) {
      if (!d.name.startsWith("AC_START_") && !d.name.startsWith("AC_PIT_") && d.name !== "AC_HOTLAP_START_0") continue;
      const color = d.name.startsWith("AC_HOTLAP") ? 0x2196f3 : d.name.startsWith("AC_PIT") ? 0xffc400 : 0xff3d00;
      const mesh = new THREE.Mesh(boxGeo, new THREE.MeshLambertMaterial({ color }));
      const mm = d.matrix;
      const m4 = new THREE.Matrix4().set(mm[0], mm[4], mm[8], mm[12], mm[1], mm[5], mm[9], mm[13], mm[2], mm[6], mm[10], mm[14], 0, 0, 0, 1);
      mesh.applyMatrix4(m4);
      scene.add(mesh);
    }

    const cl = build.centerline;
    const cx = cl.reduce((s, p) => s + p.x, 0) / cl.length;
    const cz = cl.reduce((s, p) => s + p.z, 0) / cl.length;
    const cy = cl.reduce((s, p) => s + p.y, 0) / cl.length;
    const span = Math.max(build.bounds.maxX - build.bounds.minX, build.bounds.maxZ - build.bounds.minZ);
    const camera = new THREE.PerspectiveCamera(50, host.clientWidth / host.clientHeight, 1, 20000);
    camera.position.set(cx + span * 0.35, cy + span * 0.45, cz + span * 0.55);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(cx, cy, cz);
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.update();

    // Render bajo demanda (no ocupa la CPU/GPU mientras no se mueve la cámara)
    const render = () => renderer.render(scene, camera);
    controls.addEventListener("change", render);
    render();

    const ro = new ResizeObserver(() => {
      renderer.setSize(host.clientWidth, host.clientHeight);
      camera.aspect = host.clientWidth / host.clientHeight;
      camera.updateProjectionMatrix();
      render();
    });
    ro.observe(host);

    handleRef.current = {
      screenshot: async () => {
        try {
          renderer.render(scene, camera);
          const src = renderer.domElement;
          const c = document.createElement("canvas");
          c.width = src.width;
          c.height = src.height;
          const ctx = c.getContext("2d")!;
          ctx.drawImage(src, 0, 0);
          if (watermark.complete && watermark.naturalWidth) {
            const w = c.width * 0.2, h = (w * watermark.naturalHeight) / watermark.naturalWidth;
            ctx.globalAlpha = 0.9;
            ctx.drawImage(watermark, c.width - w - c.width * 0.02, c.height - h - c.height * 0.03, w, h);
            ctx.globalAlpha = 1;
          }
          const url = c.toDataURL("image/png");
          const bin = atob(url.slice(url.indexOf(",") + 1));
          const out = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
          return out;
        } catch {
          return undefined;
        }
      },
    };

    return () => {
      ro.disconnect();
      controls.dispose();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      renderer.dispose();
      own.forEach((t) => t.dispose());
      host.removeChild(renderer.domElement);
      handleRef.current = null;
    };
  }, [build]);

  return <div ref={el} className="preview3d" />;
}
