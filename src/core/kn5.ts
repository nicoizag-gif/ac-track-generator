// Escritor de archivos .kn5 (formato v5) de Assetto Corsa.
// Layout verificado contra blender-assetto-corsa-tools (moppius) y kn5-converter (jes).
//
// Coordenadas AC: Y arriba, metros. Usamos X = este, Z = sur.
// Matrices: fila 0..2 = ejes locales X,Y,Z; fila 3 = traslación.

export interface Kn5Texture {
  name: string;
  data: Uint8Array; // PNG o DDS tal cual
}

export interface Kn5ShaderProp {
  name: string;
  a?: number;
  b?: [number, number];
  c?: [number, number, number];
  d?: [number, number, number, number];
}

export interface Kn5Material {
  name: string;
  shader: string; // ej. "ksPerPixel"
  blendMode?: number; // 0 opaco
  alphaTested?: boolean;
  depthMode?: number;
  props: Kn5ShaderProp[];
  textures: { sampler: string; texture: string }[]; // ej. txDiffuse -> asphalt.png
}

export interface Kn5MeshData {
  kind: "mesh";
  name: string;
  positions: Float32Array; // xyz
  normals: Float32Array; // xyz
  uvs: Float32Array; // uv
  indices: Uint32Array; // se parte automáticamente en bloques de <65536 vértices
  material: string;
  castShadows?: boolean;
  visible?: boolean;
  transparent?: boolean;
  renderable?: boolean;
}

export interface Kn5Dummy {
  kind: "dummy";
  name: string;
  matrix: number[]; // 16 floats, fila mayor (ver arriba)
}

export type Kn5Node = Kn5MeshData | Kn5Dummy;

class Writer {
  private buf: Uint8Array;
  private view: DataView;
  private pos = 0;
  private enc = new TextEncoder();
  constructor(initial = 1 << 20) {
    this.buf = new Uint8Array(initial);
    this.view = new DataView(this.buf.buffer);
  }
  private ensure(n: number) {
    if (this.pos + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.pos + n) size *= 2;
    const nb = new Uint8Array(size);
    nb.set(this.buf.subarray(0, this.pos));
    this.buf = nb;
    this.view = new DataView(nb.buffer);
  }
  bytes(b: Uint8Array) {
    this.ensure(b.length);
    this.buf.set(b, this.pos);
    this.pos += b.length;
  }
  u32(v: number) {
    this.ensure(4);
    this.view.setUint32(this.pos, v, true);
    this.pos += 4;
  }
  i32(v: number) {
    this.ensure(4);
    this.view.setInt32(this.pos, v, true);
    this.pos += 4;
  }
  u16(v: number) {
    this.ensure(2);
    this.view.setUint16(this.pos, v, true);
    this.pos += 2;
  }
  u8(v: number) {
    this.ensure(1);
    this.view.setUint8(this.pos, v);
    this.pos += 1;
  }
  f32(v: number) {
    this.ensure(4);
    this.view.setFloat32(this.pos, v, true);
    this.pos += 4;
  }
  str(s: string) {
    const b = this.enc.encode(s);
    this.u32(b.length);
    this.bytes(b);
  }
  result() {
    return this.buf.slice(0, this.pos);
  }
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Parte una malla indexada en sub-mallas con menos de 65536 vértices. */
export function splitMesh(m: Kn5MeshData): Kn5MeshData[] {
  const vcount = m.positions.length / 3;
  if (vcount <= 65535) return [m];
  const out: Kn5MeshData[] = [];
  let start = 0;
  const LIMIT = 65000;
  while (start < m.indices.length) {
    const map = new Map<number, number>();
    const idx: number[] = [];
    let i = start;
    for (; i < m.indices.length; i += 3) {
      if (map.size >= LIMIT) break;
      for (let k = 0; k < 3; k++) {
        const v = m.indices[i + k];
        let nv = map.get(v);
        if (nv === undefined) {
          nv = map.size;
          map.set(v, nv);
        }
        idx.push(nv);
      }
    }
    start = i;
    const n = map.size;
    const pos = new Float32Array(n * 3);
    const nor = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2);
    for (const [ov, nv] of map) {
      pos.set(m.positions.subarray(ov * 3, ov * 3 + 3), nv * 3);
      nor.set(m.normals.subarray(ov * 3, ov * 3 + 3), nv * 3);
      uv.set(m.uvs.subarray(ov * 2, ov * 2 + 2), nv * 2);
    }
    out.push({ ...m, name: `${m.name}_${out.length}`, positions: pos, normals: nor, uvs: uv, indices: Uint32Array.from(idx) });
  }
  return out;
}

export function writeKn5(textures: Kn5Texture[], materials: Kn5Material[], nodes: Kn5Node[], rootName = "TRACK_ROOT"): Uint8Array {
  const w = new Writer();
  w.bytes(new TextEncoder().encode("sc6969"));
  w.u32(5);

  // Texturas
  w.i32(textures.length);
  for (const t of textures) {
    w.i32(1); // activa
    w.str(t.name);
    w.u32(t.data.length);
    w.bytes(t.data);
  }

  // Materiales
  const matIndex = new Map<string, number>();
  w.i32(materials.length);
  materials.forEach((m, i) => {
    matIndex.set(m.name, i);
    w.str(m.name);
    w.str(m.shader);
    w.u8(m.blendMode ?? 0);
    w.u8(m.alphaTested ? 1 : 0);
    w.i32(m.depthMode ?? 0);
    w.u32(m.props.length);
    for (const p of m.props) {
      w.str(p.name);
      w.f32(p.a ?? 0);
      for (const v of p.b ?? [0, 0]) w.f32(v);
      for (const v of p.c ?? [0, 0, 0]) w.f32(v);
      for (const v of p.d ?? [0, 0, 0, 0]) w.f32(v);
    }
    w.u32(m.textures.length);
    m.textures.forEach((t, slot) => {
      w.str(t.sampler);
      w.u32(slot);
      w.str(t.texture);
    });
  });

  // Nodos: raíz + hijos planos
  const flat: Kn5Node[] = [];
  for (const n of nodes) {
    if (n.kind === "mesh") flat.push(...splitMesh(n));
    else flat.push(n);
  }

  w.u32(1);
  w.str(rootName);
  w.u32(flat.length);
  w.u8(1);
  for (const v of IDENTITY) w.f32(v);

  for (const n of flat) {
    if (n.kind === "dummy") {
      w.u32(1);
      w.str(n.name);
      w.u32(0);
      w.u8(1);
      for (const v of n.matrix) w.f32(v);
      continue;
    }
    const mi = matIndex.get(n.material);
    if (mi === undefined) throw new Error(`Material inexistente: ${n.material}`);
    const vcount = n.positions.length / 3;
    w.u32(2);
    w.str(n.name);
    w.u32(0);
    w.u8(1); // activo
    w.u8(n.castShadows === false ? 0 : 1);
    w.u8(n.visible === false ? 0 : 1);
    w.u8(n.transparent ? 1 : 0);
    w.u32(vcount);
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < vcount; i++) {
      const x = n.positions[i * 3], y = n.positions[i * 3 + 1], z = n.positions[i * 3 + 2];
      w.f32(x); w.f32(y); w.f32(z);
      const nx = n.normals[i * 3], ny = n.normals[i * 3 + 1], nz = n.normals[i * 3 + 2];
      w.f32(nx); w.f32(ny); w.f32(nz);
      w.f32(n.uvs[i * 2]); w.f32(n.uvs[i * 2 + 1]);
      // tangente: perpendicular a la normal, aproximadamente en dirección X
      let tx = 1 - nx * nx, ty = -nx * ny, tz = -nx * nz;
      const tl = Math.hypot(tx, ty, tz);
      if (tl < 1e-4) { tx = 0; ty = 0; tz = 1; } else { tx /= tl; ty /= tl; tz /= tl; }
      w.f32(tx); w.f32(ty); w.f32(tz);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    w.u32(n.indices.length);
    for (let i = 0; i < n.indices.length; i++) w.u16(n.indices[i]);
    w.u32(mi);
    w.u32(0); // layer
    w.f32(0); // lodIn
    w.f32(0); // lodOut
    w.f32((minX + maxX) / 2); w.f32((minY + maxY) / 2); w.f32((minZ + maxZ) / 2);
    w.f32(Math.max(maxX - minX, maxY - minY, maxZ - minZ)); // radio (generoso, como el exportador de referencia)
    w.u8(n.renderable === false ? 0 : 1);
  }
  return w.result();
}

/** Matriz para un dummy: posición + dirección de avance (Z local), Y arriba. */
export function dummyMatrix(pos: [number, number, number], forwardXZ: [number, number]): number[] {
  let [fx, fz] = forwardXZ;
  const l = Math.hypot(fx, fz) || 1;
  fx /= l; fz /= l;
  // X = Y × Z  (rotación propia, det = +1)
  const xx = fz, xz = -fx;
  return [xx, 0, xz, 0, 0, 1, 0, 0, fx, 0, fz, 0, pos[0], pos[1], pos[2], 1];
}
