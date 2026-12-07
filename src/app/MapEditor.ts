import L from "leaflet";
import { fallbackTiles } from "./fallbackTiles";
import "leaflet/dist/leaflet.css";
import type { LatLng } from "../core/geo";
import type { OsmWay } from "./services";

export interface DecoShape {
  id: string;
  kind: "linear" | "point" | "zone";
  color: string;
  icon: string;
  label: string;
  line?: LatLng[];
  at?: LatLng;
  poly?: LatLng[];
  selected: boolean;
  /** publicidad de un paredón: tramo que ocupa y centro (arrastrable si `drag`) */
  ad?: { span: LatLng[]; at: LatLng; drag: boolean };
  /** tramos resaltados encima de la línea (p. ej. el limitador de boxes) */
  spans?: { line: LatLng[]; color: string; dash?: string }[];
  /** marcadores arrastrables a lo largo de la línea (sólo con el objeto seleccionado) */
  marks?: { key: string; at: LatLng; html: string; tip: string; fixed?: boolean }[];
}

export interface CtrlPoint {
  id: string;
  lat: number;
  lng: number;
  snap: boolean; // el tramo que LLEGA a este punto sigue calles
}

export interface EditorCallbacks {
  onAdd(p: LatLng, insertAt: number | null): void;
  onMove(id: string, p: LatLng): void;
  onSelect(id: string | null): void;
  onDelete(id: string): void;
  onToggleWay(id: number): void;
  onDecoClick(p: LatLng): void;
  onDecoSelect(id: string | null): void;
  onDecoMove(id: string, p: LatLng): void;
  onAdMove(id: string, p: LatLng): void;
  onMarkMove(id: string, key: string, p: LatLng): void;
  onDecoDelete(id: string): void;
}

export class MapEditor {
  map: L.Map;
  private markers = new Map<string, L.Marker>();
  private pathLine: L.Polyline;
  private ctrlLine: L.Polyline;
  private startMarker: L.CircleMarker;
  private wayLayer = L.layerGroup();
  private decoLayer = L.layerGroup();
  private pendingLayer = L.layerGroup();
  mode: "track" | "deco" = "track";
  private points: CtrlPoint[] = [];
  drawing = true;

  constructor(el: HTMLElement, private cb: EditorCallbacks) {
    this.map = L.map(el, { zoomControl: true, doubleClickZoom: false, maxZoom: 22 }).setView([-34.69, -58.46], 15);
    // Si en una zona no hay foto a ese zoom, se agranda la del nivel anterior (no queda en blanco).
    // blankTile=false: Esri devuelve error en vez de un cuadro "sin datos", así sabemos cuándo bajar de nivel.
    const sat = fallbackTiles("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false", {
      maxZoom: 22,
      nativeMax: 19,
      attribution: "Imágenes © Esri, Maxar, Earthstar Geographics",
    });
    const osm = fallbackTiles("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 22, nativeMax: 19, attribution: "© OpenStreetMap" });
    const topo = fallbackTiles("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { maxZoom: 22, nativeMax: 17, attribution: "© OpenTopoMap (CC-BY-SA)" });
    sat.addTo(this.map);
    L.control.layers({ Satélite: sat, Mapa: osm, Topográfico: topo }, {}, { position: "topright" }).addTo(this.map);
    L.control.scale({ imperial: false }).addTo(this.map);
    this.wayLayer.addTo(this.map);
    this.decoLayer.addTo(this.map);
    this.pendingLayer.addTo(this.map);
    this.ctrlLine = L.polyline([], { color: "#ffffff", weight: 1, opacity: 0.5, dashArray: "4 6", interactive: false }).addTo(this.map);
    this.pathLine = L.polyline([], { color: "#ffcc00", weight: 4, opacity: 0.95, interactive: false }).addTo(this.map);
    this.startMarker = L.circleMarker([0, 0], { radius: 7, color: "#000", weight: 2, fillColor: "#fff", fillOpacity: 1, interactive: false });

    this.map.on("click", (e: L.LeafletMouseEvent) => {
      if (this.mode === "deco") {
        this.cb.onDecoClick({ lat: e.latlng.lat, lng: e.latlng.lng });
        return;
      }
      if (!this.drawing) {
        this.cb.onSelect(null);
        return;
      }
      this.cb.onAdd({ lat: e.latlng.lat, lng: e.latlng.lng }, this.findInsertIndex(e.containerPoint));
    });
  }

  /** Si el clic cae cerca de un tramo existente, devuelve dónde insertar el punto. */
  private findInsertIndex(cp: L.Point): number | null {
    const n = this.points.length;
    if (n < 2) return null;
    let best = Infinity, bi = -1;
    for (let i = 0; i < n; i++) {
      const a = this.map.latLngToContainerPoint(this.points[i]);
      const b = this.map.latLngToContainerPoint(this.points[(i + 1) % n]);
      if (i === n - 1 && n < 3) break;
      const d = L.LineUtil.pointToSegmentDistance(cp, a, b);
      if (d < best) { best = d; bi = i; }
    }
    return best < 14 ? bi + 1 : null;
  }

  setPoints(points: CtrlPoint[], selected: string | null) {
    this.points = points;
    const ids = new Set(points.map((p) => p.id));
    for (const [id, m] of this.markers) if (!ids.has(id)) { m.remove(); this.markers.delete(id); }
    points.forEach((p, i) => {
      const cls = `pt ${p.snap ? "snap" : ""} ${selected === p.id ? "sel" : ""} ${i === 0 ? "first" : ""}`;
      const icon = L.divIcon({ className: "", html: `<div class="${cls}">${i + 1}</div>`, iconSize: [22, 22], iconAnchor: [11, 11] });
      let m = this.markers.get(p.id);
      if (!m) {
        m = L.marker([p.lat, p.lng], { draggable: true, icon, keyboard: false });
        m.on("dragend", () => {
          const ll = m!.getLatLng();
          this.cb.onMove(p.id, { lat: ll.lat, lng: ll.lng });
        });
        m.on("click", (e) => {
          L.DomEvent.stopPropagation(e);
          this.cb.onSelect(p.id);
        });
        m.on("contextmenu", (e) => {
          L.DomEvent.stopPropagation(e);
          this.cb.onDelete(p.id);
        });
        m.addTo(this.map);
        this.markers.set(p.id, m);
      } else {
        m.setLatLng([p.lat, p.lng]);
        m.setIcon(icon);
      }
    });
    this.ctrlLine.setLatLngs(points.length > 2 ? [...points, points[0]] : points);
    if (this.mode === "deco") this.setMode("deco");
  }

  setPath(path: LatLng[], start: LatLng | null) {
    this.pathLine.setLatLngs(path.length > 2 ? [...path, path[0]] : path);
    if (start) this.startMarker.setLatLng(start).addTo(this.map);
    else this.startMarker.remove();
  }

  setWays(ways: OsmWay[], selected: Set<number>) {
    this.wayLayer.clearLayers();
    for (const w of ways) {
      const on = selected.has(w.id);
      const line = L.polyline(w.coords, { color: on ? "#00e5ff" : "#ff5722", weight: on ? 6 : 4, opacity: 0.9 });
      line.bindTooltip(w.name, { sticky: true });
      line.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        this.cb.onToggleWay(w.id);
      });
      line.addTo(this.wayLayer);
    }
  }

  setMode(mode: "track" | "deco") {
    this.mode = mode;
    for (const m of this.markers.values()) {
      const el = m.getElement();
      if (el) {
        el.style.pointerEvents = mode === "deco" ? "none" : "";
        el.style.opacity = mode === "deco" ? "0.35" : "1";
      }
      if (mode === "deco") m.dragging?.disable();
      else m.dragging?.enable();
    }
  }

  /** toolActive: con una herramienta en la mano, los objetos no capturan el clic (se puede poner algo encima). */
  setDeco(shapes: DecoShape[], pending: { line?: LatLng[]; dots?: LatLng[] }, toolActive = false) {
    this.decoLayer.clearLayers();
    const interactive = this.mode === "deco" && !toolActive;
    for (const s of shapes) {
      const sel = (e: L.LeafletEvent) => {
        L.DomEvent.stopPropagation(e as L.LeafletMouseEvent);
        this.cb.onDecoSelect(s.id);
      };
      const del = (e: L.LeafletEvent) => {
        L.DomEvent.stopPropagation(e as L.LeafletMouseEvent);
        this.cb.onDecoDelete(s.id);
      };
      if (s.kind === "linear" && s.line) {
        if (s.selected) L.polyline(s.line, { color: "#ffcc00", weight: 11, opacity: 0.7, interactive: false }).addTo(this.decoLayer);
        const pl = L.polyline(s.line, { color: s.color, weight: s.icon === "🅿" || s.icon === "🛣" || s.icon === "🛤" ? 10 : 6, opacity: 0.95, interactive });
        pl.bindTooltip(s.label, { sticky: true });
        pl.on("click", sel).on("contextmenu", del);
        pl.addTo(this.decoLayer);
        for (const sp of s.spans ?? [])
          if (sp.line.length > 1) L.polyline(sp.line, { color: sp.color, weight: 5, dashArray: sp.dash, opacity: 1, interactive: false }).addTo(this.decoLayer);
        if (s.selected)
          for (const mkd of s.marks ?? []) {
            const icon = L.divIcon({ className: "", html: `<div class="dk sel mk">${mkd.html}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] });
            const mk = L.marker([mkd.at.lat, mkd.at.lng], { icon, draggable: this.mode === "deco" && !mkd.fixed, keyboard: false, zIndexOffset: 1000 });
            mk.bindTooltip(mkd.tip);
            mk.on("dragend", () => this.cb.onMarkMove(s.id, mkd.key, mk.getLatLng()));
            mk.addTo(this.decoLayer);
          }
        if (s.ad && s.ad.span.length > 1) {
          L.polyline(s.ad.span, { color: "#ffffff", weight: 9, opacity: 1, interactive: false }).addTo(this.decoLayer);
          L.polyline(s.ad.span, { color: "#e53935", weight: 9, dashArray: "4 6", opacity: 1, interactive: false }).addTo(this.decoLayer);
        }
        if (s.ad && s.selected) {
          const icon = L.divIcon({ className: "", html: `<div class="dk sel adk" title="Arrastrá para moverla">🪧</div>`, iconSize: [28, 28], iconAnchor: [14, 14] });
          const mk = L.marker([s.ad.at.lat, s.ad.at.lng], { icon, draggable: s.ad.drag && this.mode === "deco", keyboard: false, zIndexOffset: 1000 });
          mk.bindTooltip(s.ad.drag ? "Publicidad: arrastrala por el muro" : "Publicidad (repetida en todo el muro)");
          mk.on("dragend", () => this.cb.onAdMove(s.id, mk.getLatLng()));
          mk.addTo(this.decoLayer);
        }
      } else if (s.kind === "zone" && s.poly) {
        const pg = L.polygon(s.poly, { color: s.selected ? "#ffcc00" : s.color, weight: s.selected ? 3 : 2, fillColor: s.color, fillOpacity: 0.55, interactive });
        pg.bindTooltip(s.label, { sticky: true });
        pg.on("click", sel).on("contextmenu", del);
        pg.addTo(this.decoLayer);
      } else if (s.kind === "point" && s.at) {
        const icon = L.divIcon({ className: "", html: `<div class="dk ${s.selected ? "sel" : ""}" style="border-color:${s.color}">${s.icon}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] });
        const mk = L.marker([s.at.lat, s.at.lng], { icon, draggable: interactive, interactive, keyboard: false });
        mk.bindTooltip(s.label);
        mk.on("click", sel).on("contextmenu", del);
        mk.on("dragend", () => {
          const ll = mk.getLatLng();
          this.cb.onDecoMove(s.id, { lat: ll.lat, lng: ll.lng });
        });
        mk.addTo(this.decoLayer);
      }
    }
    this.pendingLayer.clearLayers();
    if (pending.line && pending.line.length > 1) L.polyline(pending.line, { color: "#ffcc00", weight: 3, dashArray: "6 6", interactive: false }).addTo(this.pendingLayer);
    for (const d of pending.dots ?? []) L.circleMarker([d.lat, d.lng], { radius: 5, color: "#000", weight: 2, fillColor: "#ffcc00", fillOpacity: 1, interactive: false }).addTo(this.pendingLayer);
  }

  fitTo(points: LatLng[]) {
    if (points.length) this.map.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lng])), { padding: [40, 40] });
  }

  bbox() {
    const b = this.map.getBounds();
    return { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() };
  }

  destroy() {
    this.map.remove();
  }
}
