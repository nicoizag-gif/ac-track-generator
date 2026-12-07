// Capa de mosaicos que no queda en blanco: si una foto no existe a ese zoom
// (zonas sin imágenes de alta resolución) usa la del nivel anterior agrandada.
import L from "leaflet";

export interface FallbackOptions extends L.TileLayerOptions {
  /** zoom máximo con fotos reales; más cerca siempre se agranda */
  nativeMax: number;
  /** cuántos niveles para atrás probar como máximo */
  maxBack?: number;
}

/** mosaicos que ya sabemos que no existen (no volver a pedirlos) */
const missing = new Set<string>();

export const FallbackTileLayer = L.TileLayer.extend({
  createTile(this: any, coords: L.Coords, done: L.DoneCallback) {
    const size = this.getTileSize();
    const canvas = document.createElement("canvas");
    canvas.width = size.x;
    canvas.height = size.y;
    const ctx = canvas.getContext("2d")!;
    const opt = this.options as FallbackOptions;
    const maxBack = opt.maxBack ?? 8;
    const start = Math.max(0, coords.z - opt.nativeMax); // más allá del máximo, arrancar agrandando

    const tryLevel = (d: number) => {
      if (d > Math.min(maxBack + start, coords.z)) return done(new Error("sin imagen"), canvas);
      const z = coords.z - d;
      const k = 1 << d;
      const x = Math.floor(coords.x / k), y = Math.floor(coords.y / k);
      const img = new Image();
      img.onload = () => {
        const part = size.x / k; // pedazo del mosaico padre que corresponde a este
        const sx = (coords.x % k) * part, sy = (coords.y % k) * part;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, sx, sy, part, part, 0, 0, size.x, size.y);
        done(undefined, canvas);
      };
      const url = this.getTileUrl({ x, y, z } as L.Coords);
      if (missing.has(url)) return tryLevel(d + 1);
      img.onerror = () => {
        missing.add(url);
        tryLevel(d + 1);
      };
      img.src = url;
    };
    tryLevel(start);
    return canvas;
  },
  // la URL usa el zoom del mosaico pedido (Leaflet normalmente usa el zoom actual del mapa)
  getTileUrl(this: any, coords: L.Coords) {
    return L.Util.template(this._url, L.Util.extend({ r: "", s: this._getSubdomain(coords), x: coords.x, y: coords.y, z: coords.z }, this.options));
  },
});

export function fallbackTiles(url: string, opts: FallbackOptions): L.TileLayer {
  return new (FallbackTileLayer as any)(url, opts);
}
