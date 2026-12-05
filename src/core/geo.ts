// Proyección local (plano tangente) lat/lon <-> metros. X = este, Z = sur.
export type LatLng = { lat: number; lng: number };

const R = 6378137;
const D2R = Math.PI / 180;

export class LocalProjection {
  constructor(public origin: LatLng) {}
  private get k() {
    return Math.cos(this.origin.lat * D2R);
  }
  toXZ(p: LatLng): [number, number] {
    const x = (p.lng - this.origin.lng) * D2R * R * this.k;
    const z = -(p.lat - this.origin.lat) * D2R * R;
    return [x, z];
  }
  toLatLng(x: number, z: number): LatLng {
    return {
      lat: this.origin.lat - z / (D2R * R),
      lng: this.origin.lng + x / (D2R * R * this.k),
    };
  }
}

// Tiles web mercator
export function lngToTileX(lng: number, z: number) {
  return ((lng + 180) / 360) * 2 ** z;
}
export function latToTileY(lat: number, z: number) {
  const r = lat * D2R;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
}

export function haversine(a: LatLng, b: LatLng) {
  const dLat = (b.lat - a.lat) * D2R;
  const dLng = (b.lng - a.lng) * D2R;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
