import type { Kn5MeshData } from "./kn5";

export class MeshBuilder {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  idx: number[] = [];
  v(x: number, y: number, z: number, u: number, w: number, n: [number, number, number] = [0, 1, 0]) {
    this.pos.push(x, y, z);
    this.nor.push(...n);
    this.uv.push(u, w);
    return this.pos.length / 3 - 1;
  }
  /** Triángulo con la cara frontal mirando hacia +Y (o hacia `facing` si se pasa). */
  tri(a: number, b: number, c: number, facing?: [number, number, number]) {
    const P = this.pos;
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
    const ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az;
    const vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const f = facing ?? [0, 1, 0];
    if (nx * f[0] + ny * f[1] + nz * f[2] >= 0) this.idx.push(a, b, c);
    else this.idx.push(a, c, b);
  }
  quad(a: number, b: number, c: number, d: number, facing?: [number, number, number]) {
    // a-b arriba, c-d abajo:  a b / c d
    this.tri(a, b, c, facing);
    this.tri(b, d, c, facing);
  }
  get empty() {
    return this.idx.length === 0;
  }
  recomputeNormals() {
    const n = new Float32Array(this.pos.length);
    const P = this.pos;
    for (let i = 0; i < this.idx.length; i += 3) {
      const a = this.idx[i], b = this.idx[i + 1], c = this.idx[i + 2];
      const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
      const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const k of [a, b, c]) {
        n[k * 3] += nx;
        n[k * 3 + 1] += ny;
        n[k * 3 + 2] += nz;
      }
    }
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      n[i] /= l;
      n[i + 1] /= l;
      n[i + 2] /= l;
    }
    this.nor = Array.from(n);
  }
  toMesh(name: string, material: string, extra: Partial<Kn5MeshData> = {}): Kn5MeshData {
    return {
      kind: "mesh",
      name,
      material,
      positions: Float32Array.from(this.pos),
      normals: Float32Array.from(this.nor),
      uvs: Float32Array.from(this.uv),
      indices: Uint32Array.from(this.idx),
      ...extra,
    };
  }
}
