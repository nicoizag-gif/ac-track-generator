import { useEffect, useMemo, useRef, useState } from "react";
import acLogo from "./assets/ac-track-generator.webp";
import rusrLogo from "./assets/rio-uruguay-sim-racing.webp";
import AdminPanel from "./app/AdminPanel";
import { AdEditor } from "./app/AdEditor";
import { KERB_DEFAULT, TIRE_DEFAULT } from "./core/textures";
import { adPlacement, fractionOnWall, locateOnLine, pointOnLine, spanOnLine } from "./app/adPlace";
import { MapEditor, type CtrlPoint, type DecoShape } from "./app/MapEditor";
import { AD_WALLS, CATALOG, catalog, decoExtent, type ZoneItem, PIT_LIMIT_DEFAULT, PIT_WIDTH, pitLateral, type DecoItem, type LinearItem, type PathItem, type PointItem, type WallItem } from "./core/deco";
import { Preview3D, type PreviewHandle } from "./app/Preview3D";
import { chainWays, fetchRaceways, geocode, routeBetween, simplify, type OsmWay } from "./app/services";
import { buildTrack, DEFAULT_PARAMS, type BuildParams, type TrackBuild } from "./core/build";
import { TerrariumDem } from "./core/dem";
import { fetchAll, getClient, loadConfig, saveConfig, traducir, upsertRows, type CloudConfig } from "./app/cloud";
import { buildMultiLayoutZip, buildTrackZip, slugify, type LayoutEntry } from "./core/export";
import { latToTileY, lngToTileX, LocalProjection, type LatLng } from "./core/geo";
import { catmullRomClosed, leftOf, loopLength, resampleClosed, smoothClosedPts, tangentsClosed } from "./core/path";

const uid = () => Math.random().toString(36).slice(2, 9);
const STORE = "ac-trackgen-v1";

interface Saved {
  points: CtrlPoint[];
  params: BuildParams;
  name: string;
  author: string;
  city: string;
  country: string;
  startId: string | null;
  deco?: DecoItem[];
}

// Biblioteca de circuitos (guardada en el navegador)
const LIB = "ac-trackgen-library-v1";
export const TEAM = "Río Uruguay Sim Racing";
type Project = Partial<Saved> & { id: string; updated: number; km?: number };
interface Library {
  current: string;
  projects: Record<string, Project>;
}

// Cada cuenta tiene su propia biblioteca en este navegador
let libKey = LIB;

function loadLibrary(userId: string): Library {
  libKey = `${LIB}:${userId}`;
  try {
    const raw = localStorage.getItem(libKey);
    if (raw) {
      const lib = JSON.parse(raw) as Library;
      if (lib.projects?.[lib.current]) return lib;
    }
    // la biblioteca de antes del login obligatorio se la queda la primera cuenta que entra
    const owner = localStorage.getItem(`${LIB}:owner`);
    const legacy = localStorage.getItem(LIB);
    if (legacy && !owner) {
      localStorage.setItem(`${LIB}:owner`, userId);
      const lib = JSON.parse(legacy) as Library;
      if (lib.projects?.[lib.current]) return lib;
    }
    if (!owner) {
      localStorage.setItem(`${LIB}:owner`, userId);
      const old = JSON.parse(localStorage.getItem(STORE) ?? "null") as Partial<Saved> | null;
      if (old?.points?.length) {
        const id = uid();
        return { current: id, projects: { [id]: { ...old, id, updated: Date.now() } } };
      }
    }
  } catch {
    /* sin almacenamiento */
  }
  const id = uid();
  return { current: id, projects: { [id]: { id, name: "Mi circuito", points: [], deco: [], updated: Date.now() } } };
}

function saveLibrary(lib: Library) {
  try {
    localStorage.setItem(libKey, JSON.stringify(lib));
  } catch {
    /* sin almacenamiento */
  }
}

function timeAgo(t: number) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "recién";
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} días`;
}

const segKey = (a: CtrlPoint, b: CtrlPoint) => `${a.lat.toFixed(6)},${a.lng.toFixed(6)}>${b.lat.toFixed(6)},${b.lng.toFixed(6)}`;

export default function App({ userId, isAdmin = false, accessUntil = null }: { userId: string; isAdmin?: boolean; accessUntil?: string | null }) {
  const [showAdmin, setShowAdmin] = useState(false);
  const initialLib = useMemo(() => loadLibrary(userId), [userId]);
  const saved = initialLib.projects[initialLib.current];
  const [projId, setProjId] = useState(initialLib.current);
  const [projects, setProjects] = useState<Record<string, Project>>(initialLib.projects);
  const [showLib, setShowLib] = useState(false);
  const [points, setPoints] = useState<CtrlPoint[]>(saved.points ?? []);
  const [params, setParams] = useState<BuildParams>({ ...DEFAULT_PARAMS, ...saved.params, startNear: null });
  const [name, setName] = useState(saved.name ?? "Mi circuito");
  const [author, setAuthor] = useState(saved.author ?? TEAM);
  const [city, setCity] = useState(saved.city ?? "");
  const [country, setCountry] = useState(saved.country ?? "Argentina");
  const [startId, setStartId] = useState<string | null>(saved.startId ?? null);
  const [selected, setSelected] = useState<string | null>(null);
  const [snapNew, setSnapNew] = useState(false);
  const [drawing, setDrawing] = useState(true);
  const [routes, setRoutes] = useState<Record<string, LatLng[] | "error">>({});
  const [ways, setWays] = useState<OsmWay[]>([]);
  const [selWays, setSelWays] = useState<Set<number>>(new Set());
  const [build, setBuild] = useState<TrackBuild | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [show3D, setShow3D] = useState(false);
  const [tab, setTab] = useState<"trazado" | "decorar">("trazado");
  const [deco, setDeco] = useState<DecoItem[]>(saved.deco ?? []);
  const [tool, setTool] = useState<string | null>(null);
  const [pending, setPending] = useState<{ f: number; lat: number; ll: LatLng; pathId?: string } | null>(null);
  const [zoneDraft, setZoneDraft] = useState<LatLng[]>([]);
  const [selDeco, setSelDeco] = useState<string | null>(null);
  // al elegir/poner un objeto, mostrar su panel de edición (queda abajo de la lista)
  useEffect(() => {
    if (!selDeco) return;
    const t = setTimeout(() => document.querySelector(".selbox")?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 50);
    return () => clearTimeout(t);
  }, [selDeco]);
  const mapEl = useRef<HTMLDivElement>(null);
  const editor = useRef<MapEditor | null>(null);
  const preview = useRef<PreviewHandle | null>(null);


  // Mapa
  const cbRef = useRef({ snapNew, drawing, decoClick: (_p: LatLng) => {}, adMove: (_id: string, _p: LatLng) => {}, markMove: (_id: string, _k: string, _p: LatLng) => {} });
  cbRef.current.snapNew = snapNew;
  cbRef.current.drawing = drawing;
  useEffect(() => {
    const ed = new MapEditor(mapEl.current!, {
      onAdd: (p, at) =>
        setPoints((ps) => {
          const np = { id: uid(), ...p, snap: cbRef.current.snapNew };
          if (at == null) return [...ps, np];
          const c = ps.slice();
          c.splice(at, 0, np);
          return c;
        }),
      onMove: (id, p) => setPoints((ps) => ps.map((q) => (q.id === id ? { ...q, ...p } : q))),
      onSelect: (id) => setSelected(id),
      onDelete: (id) => setPoints((ps) => ps.filter((q) => q.id !== id)),
      onToggleWay: (id) =>
        setSelWays((s) => {
          const n = new Set(s);
          n.has(id) ? n.delete(id) : n.add(id);
          return n;
        }),
      onDecoClick: (p) => cbRef.current.decoClick(p),
      onDecoSelect: (id) => setSelDeco(id),
      onAdMove: (id, p) => cbRef.current.adMove?.(id, p),
      onMarkMove: (id, key, p) => cbRef.current.markMove?.(id, key, p),
      onDecoMove: (id, p) => setDeco((ds) => ds.map((d) => (d.id === id && d.kind === "point" ? { ...d, lat: p.lat, lng: p.lng } : d))),
      onDecoDelete: (id) => setDeco((ds) => ds.filter((d) => d.id !== id)),
    });
    editor.current = ed;
    if (saved.points?.length) ed.fitTo(saved.points);
    return () => ed.destroy();
  }, []);
  useEffect(() => {
    if (editor.current) editor.current.drawing = drawing;
  }, [drawing]);
  useEffect(() => editor.current?.setPoints(points, selected), [points, selected]);
  useEffect(() => editor.current?.setWays(ways, selWays), [ways, selWays]);

  // Tramos por calle: pedir rutas que falten
  useEffect(() => {
    const n = points.length;
    if (n < 2) return;
    points.forEach((p, i) => {
      if (!p.snap) return;
      const prev = points[(i - 1 + n) % n];
      if (i === 0 && n < 3) return;
      const k = segKey(prev, p);
      if (routes[k]) return;
      setRoutes((r) => ({ ...r, [k]: [] }));
      routeBetween(prev, p)
        .then((geo) => setRoutes((r) => ({ ...r, [k]: geo })))
        .catch(() => setRoutes((r) => ({ ...r, [k]: "error" })));
    });
  }, [points]);

  // Recorrido expandido (puntos + geometría de calles)
  const expanded = useMemo(() => {
    const n = points.length;
    const out: LatLng[] = [];
    points.forEach((p, i) => {
      if (p.snap && n >= 3) {
        const r = routes[segKey(points[(i - 1 + n) % n], p)];
        if (Array.isArray(r) && r.length > 2) out.push(...r.slice(1, -1));
      }
      out.push({ lat: p.lat, lng: p.lng });
    });
    return out;
  }, [points, routes]);

  // Vista previa suavizada en el mapa (y geometría para ubicar la decoración)
  const preview2D = useMemo(() => {
    if (expanded.length < 3) return { path: expanded, length: 0, geo: null };
    const proj = new LocalProjection(expanded[0]);
    let pts = catmullRomClosed(expanded.map((p) => proj.toXZ(p)), 2);
    pts = resampleClosed(pts, 3);
    pts = smoothClosedPts(pts, params.smoothing / 3);
    const tans = tangentsClosed(pts);
    return { path: pts.map(([x, z]) => proj.toLatLng(x, z)), length: loopLength(pts), geo: { proj, pts, tans } };
  }, [expanded, params.smoothing]);

  // Guardado automático del circuito actual en la biblioteca
  useEffect(() => {
    setProjects((ps) => {
      const prev = ps[projId];
      const next: Project = { id: projId, points, params: { ...params, startNear: null }, name, author, city, country, startId, deco, km: preview2D.length, updated: Date.now() };
      if (prev && JSON.stringify({ ...prev, updated: 0, km: 0 }) === JSON.stringify({ ...next, updated: 0, km: 0 })) return ps;
      return { ...ps, [projId]: next };
    });
  }, [projId, points, params, name, author, city, country, startId, deco, preview2D.length]);
  useEffect(() => saveLibrary({ current: projId, projects }), [projId, projects]);

  function applyProject(id: string, pr: Partial<Saved>) {
    setProjId(id);
    setPoints(pr.points ?? []);
    setParams({ ...DEFAULT_PARAMS, ...pr.params, startNear: null });
    setName(pr.name ?? "Mi circuito");
    setAuthor(pr.author ?? TEAM);
    setCity(pr.city ?? "");
    if (pr.country) setCountry(pr.country);
    setStartId(pr.startId ?? null);
    setDeco(pr.deco ?? []);
    setBuild(null);
    setShow3D(false);
    setSelected(null);
    setSelDeco(null);
    setTool(null);
    setPending(null);
    setZoneDraft([]);
    setTab("trazado");
    setWays([]);
    if (pr.points?.length) editor.current?.fitTo(pr.points);
  }

  function newProject() {
    const n = Object.keys(projects).length + 1;
    applyProject(uid(), { name: `Circuito ${n}`, points: [], deco: [] });
    setShowLib(false);
    setStatus("Circuito nuevo. Buscá un lugar y empezá a poner puntos. El anterior quedó guardado en 📁 Mis circuitos.");
  }

  function openFromLib(id: string) {
    applyProject(id, projects[id]);
    setShowLib(false);
    setStatus(`Abriste "${projects[id].name ?? "circuito"}".`);
  }

  function duplicateProject(id: string) {
    const nid = uid();
    const src = projects[id];
    applyProject(nid, { ...src, name: `${src.name ?? "Circuito"} (copia)` });
    setShowLib(false);
  }

  function deleteProject(id: string) {
    const pr = projects[id];
    if (!confirm(`¿Borrar "${pr.name ?? "circuito"}"? No se puede deshacer.`)) return;
    const rest = { ...projects };
    delete rest[id];
    markDeleted(id);
    if (id === projId) {
      const other = Object.values(rest).sort((a, b) => b.updated - a.updated)[0];
      setProjects(rest);
      if (other) applyProject(other.id, other);
      else applyProject(uid(), { name: "Circuito 1", points: [], deco: [] });
    } else {
      setProjects(rest);
    }
  }

  // ---------------- Cuenta y sincronización (Supabase) ----------------
  const [cloudCfg, setCloudCfg] = useState<CloudConfig | null>(loadConfig());
  const [user, setUser] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<"off" | "sync" | "ok" | "error">("off");
  const [cloudMsg, setCloudMsg] = useState("");
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [cfgDraft, setCfgDraft] = useState({ url: "", anonKey: "" });
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const projIdRef = useRef(projId);
  projIdRef.current = projId;
  const synced = useRef<Record<string, number>>({});
  const syncing = useRef(false);

  const TOMBS = `ac-trackgen-tombstones:${userId}`;
  const loadTombs = (): Record<string, number> => {
    try {
      return JSON.parse(localStorage.getItem(TOMBS) ?? "{}");
    } catch {
      return {};
    }
  };
  const saveTombs = (t: Record<string, number>) => {
    try {
      localStorage.setItem(TOMBS, JSON.stringify(t));
    } catch {
      /* nada */
    }
  };
  function markDeleted(id: string) {
    const t = loadTombs();
    t[id] = Date.now();
    saveTombs(t);
    if (user) upsertRows([{ id, name: null, data: {}, updated: t[id], deleted: true }]).catch(() => {});
  }

  /** Trae los circuitos de la cuenta y los mezcla con los de este dispositivo (gana el más nuevo). */
  async function syncAll() {
    if (syncing.current || !getClient()) return;
    syncing.current = true;
    setSyncState("sync");
    try {
      const rows = await fetchAll();
      const local = projectsRef.current;
      const tombs = loadTombs();
      const merged: Record<string, Project> = { ...local };
      const up: Parameters<typeof upsertRows>[0] = [];
      const remote = new Map(rows.map((r) => [r.id, r]));
      for (const r of rows) {
        const l = merged[r.id];
        if (r.deleted) {
          if (l && r.updated >= l.updated) delete merged[r.id];
          continue;
        }
        if (tombs[r.id] && tombs[r.id] >= r.updated) {
          delete merged[r.id];
          up.push({ id: r.id, name: null, data: {}, updated: tombs[r.id], deleted: true });
          continue;
        }
        if (!l || r.updated > l.updated) merged[r.id] = { ...(r.data as Project), id: r.id, updated: r.updated };
      }
      // circuitos vacíos de este dispositivo que no están en la cuenta: no se suben (y se descartan si hay otros)
      const isEmpty = (p: Project) => !p.points?.length && !p.deco?.length;
      const hasReal = Object.values(merged).some((p) => !isEmpty(p));
      for (const l of Object.values(merged)) if (isEmpty(l) && !remote.has(l.id) && hasReal) delete merged[l.id];
      for (const l of Object.values(merged)) {
        const r = remote.get(l.id);
        if (isEmpty(l)) continue;
        if (!r || (!r.deleted && l.updated > r.updated)) up.push({ id: l.id, name: l.name ?? null, data: l, updated: l.updated, deleted: false });
      }
      for (const [id, t] of Object.entries(tombs)) if (!remote.has(id)) up.push({ id, name: null, data: {}, updated: t, deleted: true });
      await upsertRows(up);
      saveTombs({});
      for (const p of Object.values(merged)) synced.current[p.id] = p.updated;
      setProjects(merged);
      const cur = projIdRef.current;
      if (!merged[cur]) {
        const other = Object.values(merged).sort((a, b) => b.updated - a.updated)[0];
        if (other) applyProject(other.id, other);
        else applyProject(uid(), { name: "Circuito 1", points: [], deco: [] });
      } else if (local[cur]?.updated !== merged[cur].updated) applyProject(cur, merged[cur]);
      setSyncState("ok");
      setLastSync(Date.now());
      setCloudMsg("");
    } catch (e) {
      setSyncState("error");
      setCloudMsg(traducir((e as Error).message));
    } finally {
      syncing.current = false;
    }
  }

  // Sesión: recuperar al abrir y escuchar cambios
  useEffect(() => {
    const sb = getClient();
    if (!sb) {
      setUser(null);
      setSyncState("off");
      return;
    }
    sb.auth.getSession().then(({ data }) => setUser(data.session?.user.email ?? null));
    const { data: sub } = sb.auth.onAuthStateChange((_ev, session) => setUser(session?.user.email ?? null));
    return () => sub.subscription.unsubscribe();
  }, [cloudCfg]);

  // Al entrar: sincronizar todo. Al volver a la pestaña: traer cambios de otros dispositivos.
  useEffect(() => {
    if (!user) {
      setSyncState("off");
      return;
    }
    syncAll();
    let last = Date.now();
    const onFocus = () => {
      if (Date.now() - last > 15000) {
        last = Date.now();
        syncAll();
      }
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [user]);

  // Subir cambios (1,5 s después de dejar de editar)
  useEffect(() => {
    if (!user) return;
    const t = setTimeout(async () => {
      if (syncing.current) return;
      const changed = Object.values(projects).filter((p) => (synced.current[p.id] ?? 0) < p.updated && (p.points?.length || p.deco?.length));
      if (!changed.length) return;
      setSyncState("sync");
      try {
        await upsertRows(changed.map((p) => ({ id: p.id, name: p.name ?? null, data: p, updated: p.updated, deleted: false })));
        for (const p of changed) synced.current[p.id] = p.updated;
        setSyncState("ok");
        setLastSync(Date.now());
        setCloudMsg("");
      } catch (e) {
        setSyncState("error");
        setCloudMsg(traducir((e as Error).message));
      }
    }, 1500);
    return () => clearTimeout(t);
  }, [projects, user]);

  async function login(mode: "in" | "up") {
    const sb = getClient();
    if (!sb) return;
    setCloudMsg(mode === "in" ? "Entrando…" : "Creando cuenta…");
    const res = mode === "in" ? await sb.auth.signInWithPassword({ email, password }) : await sb.auth.signUp({ email, password });
    if (res.error) return setCloudMsg(traducir(res.error.message));
    setPassword("");
    if (mode === "up" && !res.data.session) setCloudMsg("Cuenta creada. Te mandamos un mail: tocá el link para confirmarla y después entrá.");
    else setCloudMsg("");
  }

  async function logout() {
    await getClient()?.auth.signOut();
    synced.current = {};
    setCloudMsg("Saliste. Tus circuitos siguen en este dispositivo.");
  }

  function saveServer() {
    const c = { url: cfgDraft.url.trim().replace(/\/+$/, ""), anonKey: cfgDraft.anonKey.trim() };
    if (!/^https:\/\/.+/.test(c.url) || c.anonKey.length < 20) return setCloudMsg("Revisá la URL (empieza con https://) y la clave anon.");
    saveConfig(c);
    setCloudCfg(c);
    setCloudMsg("Servidor guardado. Ahora creá tu cuenta o entrá.");
  }

  const edgeDist = params.roadWidth / 2 + params.stripWidth;

  /** Fracción de vuelta y distancia lateral (con signo, + = izquierda) de un punto del mapa. */
  function locate(p: LatLng) {
    const g = preview2D.geo!;
    const [x, z] = g.proj.toXZ(p);
    let bi = 0, bd = Infinity;
    g.pts.forEach((q, i) => {
      const d = (q[0] - x) ** 2 + (q[1] - z) ** 2;
      if (d < bd) { bd = d; bi = i; }
    });
    const l = leftOf(g.tans[bi]);
    return { f: bi / g.pts.length, lat: (x - g.pts[bi][0]) * l[0] + (z - g.pts[bi][1]) * l[1] };
  }

  function linearLine(it: LinearItem): LatLng[] {
    const g = preview2D.geo;
    if (!g) return [];
    const n = g.pts.length;
    const i0 = Math.round(it.f0 * n) % n, i1 = Math.round(it.f1 * n) % n;
    const count = (i1 - i0 + n) % n;
    const out: LatLng[] = [];
    const total = count * 3; // la vista previa está muestreada cada 3 m
    for (let k = 0; k <= count; k++) {
      const i = (i0 + k) % n, l = leftOf(g.tans[i]);
      const d = it.type === "pitlane" ? pitLateral(k * 3, total, it.offset, edgeDist) : it.offset;
      out.push(g.proj.toLatLng(g.pts[i][0] + l[0] * it.side * d, g.pts[i][1] + l[1] * it.side * d));
    }
    return out;
  }

  cbRef.current.adMove = (id: string, p: LatLng) => {
    const geo = preview2D.geo;
    if (!geo) return;
    setDeco((ds) => ds.map((d) => (d.id === id && d.kind === "wall" && d.ad ? { ...d, ad: { ...d.ad, pos: Math.round(fractionOnWall(d.pts, p, geo.proj) * 1000) / 1000 } } : d)));
  };

  cbRef.current.markMove = (id: string, key: string, p: LatLng) => {
    const geo = preview2D.geo;
    if (!geo) return;
    setDeco((ds) => ds.map((d) => (d.id === id && d.kind === "path" ? { ...d, [key]: Math.round(fractionOnWall(d.pts, p, geo.proj) * 1000) / 1000 } : d)));
  };

  cbRef.current.decoClick = (p: LatLng) => {
    if (!tool) { setSelDeco(null); setStatus("Primero elegí en la lista de la izquierda qué querés poner (por ejemplo Guardarraíl) y después hacé clic en el mapa."); return; }
    const c = catalog(tool);
    if (c.kind === "point") {
      const manual = ["motorhome", "bus", "truck"].includes(c.type); // los vehículos no se giran solos hacia la pista
      const it: PointItem = { id: uid(), kind: "point", type: c.type as PointItem["type"], lat: p.lat, lng: p.lng, yaw: manual ? 0 : null, seed: Math.floor(Math.random() * 1e9) };
      setDeco((d) => [...d, it]);
      setSelDeco(it.id);
      setStatus(`✔ Agregado: ${c.label}`);
      return;
    }
    if (c.kind === "path" || c.kind === "wall") {
      setZoneDraft((z) => [...z, p]);
      setStatus(`Punto agregado. Seguí marcando y tocá ✅ ${c.kind === "path" ? "Terminar calle" : "Terminar"}.`);
      return;
    }
    if (c.kind === "zone") {
      if (zoneDraft.length >= 3) {
        const a = editor.current!.map.latLngToContainerPoint(zoneDraft[0]), b = editor.current!.map.latLngToContainerPoint(p);
        if (a.distanceTo(b) < 14) return finishZone();
      }
      setZoneDraft((z) => [...z, p]);
      return;
    }
    if (!preview2D.geo) return;
    // pinceles y gomas de pianos/líneas: si el clic cae sobre una calle dibujada (y no sobre la pista), van a esa calle
    if (c.type === "nokerb" || c.type === "addkerb" || c.type === "noline") {
      const geo = preview2D.geo;
      const tr = locate(p);
      // tolerancia: unos 14 px en pantalla (o el ancho de la calle si es más), así se engancha a cualquier zoom
      const map = editor.current?.map;
      const mpp = map ? map.distance(map.containerPointToLatLng([0, 0]), map.containerPointToLatLng([0, 14])) : 20;
      let best: { id: string; f: number; lat: number; d: number; half: number } | null = null;
      for (const d of deco)
        if (d.kind === "path" && d.pts.length >= 2) {
          const q = locateOnLine(d.pts, p, geo.proj);
          if (q.d < Math.max(d.width / 2 + 3, mpp) && (!best || q.d < best.d)) best = { id: d.id, f: q.f, lat: q.lat, d: q.d, half: d.width / 2 };
        }
      const onPath = !!best && best.d < Math.abs(tr.lat);
      const what = c.type === "addkerb" ? "con piano" : c.type === "noline" ? "sin línea blanca" : "sin piano";
      const sideOf = (lat: number, half: number): 1 | -1 | 0 => (Math.abs(lat) < half / 2 ? 0 : lat >= 0 ? 1 : -1);
      const sideTxt = (sd: number) => (sd === 0 ? "los dos lados" : sd > 0 ? "lado izquierdo" : "lado derecho");
      if (!pending) {
        if (onPath) { setPending({ f: best!.f, lat: best!.lat, ll: p, pathId: best!.id }); setStatus("Inicio marcado sobre la calle ✔. Ahora hacé clic donde termina (en la misma calle o en la pista)."); return; }
        // inicio en la pista: lo maneja el código de abajo
      } else if (pending.pathId && onPath && pending.pathId === best!.id) {
        // los dos clics en la misma calle
        const lat2 = (pending.lat + best!.lat) / 2;
        const sd = sideOf(lat2, best!.half);
        const it: LinearItem = { id: uid(), kind: "linear", type: c.type, f0: Math.min(pending.f, best!.f), f1: Math.max(pending.f, best!.f), side: sd, offset: 0, pathId: best!.id };
        setDeco((d) => [...d, it]);
        setSelDeco(it.id);
        setPending(null);
        setStatus(`✔ Tramo de la calle ${what} (${sideTxt(sd)}). Generá de nuevo para verlo.`);
        return;
      } else if (!!pending.pathId !== onPath) {
        // un clic en la pista y el otro en una calle: dos tramos que se juntan donde la calle toca la pista
        const roadClick = onPath ? { id: best!.id, f: best!.f, lat: best!.lat, half: best!.half } : (() => {
          const d = deco.find((x) => x.id === pending.pathId) as PathItem;
          return { id: d.id, f: pending.f, lat: pending.lat, half: d.width / 2 };
        })();
        const trackClick = onPath ? { f: pending.f, lat: pending.lat } : { f: tr.f, lat: tr.lat };
        const road = deco.find((x) => x.id === roadClick.id) as PathItem;
        const joinTol = params.roadWidth / 2 + params.stripWidth + 6;
        const ends = [0, 1]
          .map((e) => ({ e, q: locate(e === 0 ? road.pts[0] : road.pts[road.pts.length - 1]) }))
          .filter((x) => Math.abs(x.q.lat) < joinTol);
        if (!ends.length) {
          setPending(null);
          setStatus("Esa calle no toca la pista: para que el piano siga de una a la otra, la calle tiene que empezar o terminar pegada a la pista.");
          return;
        }
        const circ = (a: number, b: number) => Math.min((a - b + 1) % 1, (b - a + 1) % 1);
        const J = ends.sort((x, y) => circ(x.q.f, trackClick.f) - circ(y.q.f, trackClick.f))[0];
        let t0 = trackClick.f, t1 = J.q.f;
        if ((t1 - t0 + 1) % 1 > 0.5) [t0, t1] = [t1, t0];
        const sdT = sideOf(trackClick.lat, params.roadWidth / 2), sdR = sideOf(roadClick.lat, roadClick.half);
        const a1: LinearItem = { id: uid(), kind: "linear", type: c.type, f0: t0, f1: t1, side: sdT, offset: params.stripWidth / 2 };
        const a2: LinearItem = { id: uid(), kind: "linear", type: c.type, f0: Math.min(roadClick.f, J.e), f1: Math.max(roadClick.f, J.e), side: sdR, offset: 0, pathId: road.id };
        setDeco((d) => [...d, a1, a2]);
        setSelDeco(a2.id);
        setPending(null);
        setStatus(`✔ Tramo ${what} en la pista (${sideTxt(sdT)}) y en la calle (${sideTxt(sdR)}), unidos donde la calle toca la pista. Generá de nuevo para verlo.`);
        return;
      } else if (pending.pathId && onPath) {
        setPending(null);
        setStatus("Los dos clics tienen que ser en la misma calle (o uno en la calle y el otro en la pista). Probá de nuevo.");
        return;
      }
    }
    const loc = locate(p);
    if (!pending) { setPending({ f: loc.f, lat: loc.lat, ll: p }); setStatus("Inicio marcado ✔. Ahora hacé clic donde termina."); return; }
    let f0 = pending.f, f1 = loc.f;
    if ((f1 - f0 + 1) % 1 > 0.5) [f0, f1] = [f1, f0]; // siempre el tramo corto
    const lat = (pending.lat + loc.lat) / 2;
    if (c.type === "width") {
      const it: LinearItem = { id: uid(), kind: "linear", type: "width", f0, f1, side: 0, offset: 0, width: Math.round(params.roadWidth * 1.5) };
      setDeco((d) => [...d, it]);
      setSelDeco(it.id);
      setPending(null);
      setStatus(`✔ Tramo con otro ancho (${it.width} m). Ajustalo a la izquierda y generá de nuevo para verlo.`);
      return;
    }
    if (c.type === "bank") {
      const it: LinearItem = { id: uid(), kind: "linear", type: "bank", f0, f1, side: 0, offset: 0, angle: 8 };
      setDeco((d) => [...d, it]);
      setSelDeco(it.id);
      setPending(null);
      setStatus("✔ Tramo con peralte (8°, automático). Ajustalo a la izquierda y generá de nuevo para verlo.");
      return;
    }
    if (c.type === "nokerb" || c.type === "addkerb" || c.type === "noline" || c.type === "centerline") {
      const both = Math.abs(lat) < params.roadWidth / 4;
      const it: LinearItem = { id: uid(), kind: "linear", type: c.type, f0, f1, side: both ? 0 : lat >= 0 ? 1 : -1, offset: edgeDist - params.stripWidth / 2 };
      setDeco((d) => [...d, it]);
      setSelDeco(it.id);
      setPending(null);
      setStatus(`✔ Tramo ${c.type === "addkerb" ? "con piano" : c.type === "noline" ? "sin línea blanca" : c.type === "centerline" ? "con línea del medio" : "sin piano"}${c.type === "centerline" ? "" : ` (${both ? "los dos lados" : lat >= 0 ? "lado izquierdo" : "lado derecho"})`}. Generá de nuevo para verlo.`);
      return;
    }
    const it: LinearItem = { id: uid(), kind: "linear", type: c.type as LinearItem["type"], f0, f1, side: lat >= 0 ? 1 : -1, offset: Math.min(120, Math.max(c.type === "pitlane" ? edgeDist + PIT_WIDTH / 2 + 3 : edgeDist + 1, Math.round(Math.abs(lat)))) };
    setDeco((d) => [...d, it]);
    setSelDeco(it.id);
    setPending(null);
    setStatus(`✔ Agregado: ${c.label}`);
  };

  function finishZone() {
    if (!tool) return;
    const c = catalog(tool);
    const id = uid();
    if (c.kind === "path") {
      if (zoneDraft.length < 2) return;
      setDeco((d) => [...d, { id, kind: "path", type: c.type as PathItem["type"], pts: zoneDraft, width: c.type === "gravelroad" ? 5 : c.type === "pitroad" ? 12 : c.type === "startroad" ? params.roadWidth : 8, ...(c.type === "pitroad" ? { lim0: PIT_LIMIT_DEFAULT[0], lim1: PIT_LIMIT_DEFAULT[1] } : {}) }]);
      setZoneDraft([]);
      setSelDeco(id);
      setStatus(`✔ Agregado: ${c.label}`);
      return;
    }
    if (c.kind === "wall") {
      if (zoneDraft.length < 2) return;
      setDeco((d) => [...d, { id, kind: "wall", type: c.type as WallItem["type"], pts: zoneDraft }]);
      setZoneDraft([]);
      setSelDeco(id);
      setStatus(`✔ Agregado: ${c.label}. Si querés otro tramo, seguí haciendo clics.`);
      return;
    }
    if (zoneDraft.length < 3) return;
    setDeco((d) => [...d, { id, kind: "zone", type: c.type as ZoneItem["type"], poly: zoneDraft, ...(c.type === "forest" ? { spacing: 8 } : {}) }]);
    setZoneDraft([]);
    setSelDeco(id);
  }

  function pickTool(t: string | null) {
    setTool(t);
    setPending(null);
    setZoneDraft([]);
  }

  useEffect(() => editor.current?.setMode(tab === "decorar" ? "deco" : "track"), [tab]);
  useEffect(() => {
    const shapes: DecoShape[] = deco.map((d) => {
      const c = catalog(d.type);
      const base = { id: d.id, kind: d.kind === "path" || d.kind === "wall" ? ("linear" as const) : d.kind, color: c.color, icon: c.icon, label: c.label, selected: d.id === selDeco };
      if (d.kind === "linear" && d.pathId && preview2D.geo) {
        const road = deco.find((x) => x.id === d.pathId);
        return { ...base, line: road && road.kind === "path" ? spanOnLine(road.pts, d.f0, d.f1, preview2D.geo.proj) : [] };
      }
      if (d.kind === "linear") return { ...base, line: linearLine(d) };
      if (d.kind === "wall" && d.ad?.img && preview2D.geo) {
        const pl = adPlacement(d.pts, d.type, d.ad, preview2D.geo.proj);
        return { ...base, line: d.pts, ad: { span: pl.span, at: pl.at, drag: !d.ad.repeat } };
      }
      if (d.kind === "path" && d.type === "pitroad" && preview2D.geo) {
        const pr = preview2D.geo.proj;
        const l0 = d.lim0 ?? PIT_LIMIT_DEFAULT[0], l1 = d.lim1 ?? PIT_LIMIT_DEFAULT[1];
        return {
          ...base,
          line: d.pts,
          spans: [{ line: spanOnLine(d.pts, l0, l1, pr), color: "#ffd600", dash: "8 6" }],
          marks: [
            { key: "lim0", at: pointOnLine(d.pts, l0, pr), html: "🟢", tip: "Arranca el limitador (arrastrá por la calle)" },
            { key: "lim1", at: pointOnLine(d.pts, l1, pr), html: "🏁", tip: "Termina el limitador (arrastrá por la calle)" },
            { key: "_in", at: d.pts[0], html: "▶", tip: "Entrada (donde empezaste a dibujar)", fixed: true },
          ],
        };
      }
      if (d.kind === "path" || d.kind === "wall") return { ...base, line: d.pts };
      if (d.kind === "zone") return { ...base, poly: d.poly };
      return { ...base, at: { lat: (d as PointItem).lat, lng: (d as PointItem).lng } };
    });
    editor.current?.setDeco(shapes, { line: zoneDraft.length ? zoneDraft : undefined, dots: pending ? [pending.ll] : zoneDraft }, !!tool);
  }, [deco, selDeco, preview2D, zoneDraft, pending, tab, tool]);

  const startPoint = points.find((p) => p.id === startId) ?? null;
  useEffect(() => editor.current?.setPath(preview2D.path, startPoint), [preview2D, startPoint]);

  const pendingRoutes = points.some((p, i) => {
    if (!p.snap || points.length < 3) return false;
    const r = routes[segKey(points[(i - 1 + points.length) % points.length], p)];
    return !r || (Array.isArray(r) && r.length === 0);
  });
  const failedRoutes = points.filter((p, i) => p.snap && points.length >= 3 && routes[segKey(points[(i - 1 + points.length) % points.length], p)] === "error").length;

  /** Baja la elevación de la zona de un recorrido. */
  async function loadDemFor(path: LatLng[], margin: number) {
    const lats = path.map((p) => p.lat), lngs = path.map((p) => p.lng);
    const pad = (margin + 80) / 111320;
    const padLng = pad / Math.cos((lats[0] * Math.PI) / 180);
    const bbox = { south: Math.min(...lats) - pad, north: Math.max(...lats) + pad, west: Math.min(...lngs) - padLng, east: Math.max(...lngs) + padLng };
    let z = 15;
    const count = (z: number) => (Math.floor(lngToTileX(bbox.east, z)) - Math.floor(lngToTileX(bbox.west, z)) + 3) * (Math.floor(latToTileY(bbox.south, z)) - Math.floor(latToTileY(bbox.north, z)) + 3);
    while (z > 10 && count(z) > 40) z--;
    return TerrariumDem.load(bbox, z);
  }

  /** Recorrido completo de un circuito guardado (con tramos por calle). */
  async function expandProject(ps: CtrlPoint[]): Promise<LatLng[]> {
    const n = ps.length;
    const out: LatLng[] = [];
    for (let i = 0; i < n; i++) {
      const p = ps[i];
      if (p.snap && n >= 3) {
        const prev = ps[(i - 1 + n) % n];
        let r = routes[segKey(prev, p)];
        if (!Array.isArray(r) || !r.length) {
          try {
            r = await routeBetween(prev, p);
          } catch {
            r = [];
          }
        }
        if (Array.isArray(r) && r.length > 2) out.push(...r.slice(1, -1));
      }
      out.push({ lat: p.lat, lng: p.lng });
    }
    return out;
  }

  const [variantMode, setVariantMode] = useState(false);
  const [variantSel, setVariantSel] = useState<Set<string>>(new Set());
  const [variantName, setVariantName] = useState("Mi circuito con variantes");

  async function exportVariants() {
    const chosen = Object.values(projects).filter((p) => variantSel.has(p.id) && (p.points?.length ?? 0) >= 3);
    if (chosen.length < 2) return setStatus("Elegí al menos 2 circuitos (con 3 puntos o más) para armar las variantes.");
    setBusy(true);
    try {
      const layouts: LayoutEntry[] = [];
      const used = new Set<string>();
      for (const [k, pr] of chosen.entries()) {
        setStatus(`Variante ${k + 1}/${chosen.length}: ${pr.name}… (bajando elevación y armando geometría)`);
        const pathLL = await expandProject(pr.points!);
        const prm = { ...DEFAULT_PARAMS, ...pr.params };
        const dem = await loadDemFor([...pathLL, ...decoExtent(pr.deco ?? [])], prm.terrainMargin);
        const st = pr.points!.find((q) => q.id === pr.startId);
        const b = buildTrack(pathLL, dem, { ...prm, startNear: st ? { lat: st.lat, lng: st.lng } : null }, pr.deco ?? []);
        let id = slugify(pr.name ?? `variante_${k + 1}`);
        while (used.has(id)) id += "_b";
        used.add(id);
        layouts.push({ build: b, roadWidth: prm.roadWidth, stripWidth: prm.stripWidth, meta: { name: `${variantName} - ${pr.name}`, folder: id, author: pr.author ?? author, city: pr.city ?? "", country: pr.country ?? country, description: `Variante "${pr.name}". ${(b.stats.length / 1000).toFixed(2)} km.` } });
        await new Promise((r) => setTimeout(r, 30));
      }
      setStatus("Armando ZIP…");
      const folder = slugify(variantName);
      const { blob } = await buildMultiLayoutZip(folder, layouts);
      const url = URL.createObjectURL(new Blob([blob as BlobPart], { type: "application/zip" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${folder}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setStatus(`Descargado ${folder}.zip con ${layouts.length} variantes. Arrastralo a Content Manager: al elegir la pista vas a ver las variantes abajo.`);
    } catch (e) {
      setStatus(`Error: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function generate() {
    if (expanded.length < 3) return setStatus("Poné al menos 3 puntos.");
    setBusy(true);
    try {
      // la elevación cubre la pista y todo lo que pusiste (calles, muros, zonas, objetos)
      const all = [...expanded, ...decoExtent(deco)];
      const lats = all.map((p) => p.lat), lngs = all.map((p) => p.lng);
      const pad = (params.terrainMargin + 80) / 111320;
      const padLng = pad / Math.cos((lats[0] * Math.PI) / 180);
      const bbox = { south: Math.min(...lats) - pad, north: Math.max(...lats) + pad, west: Math.min(...lngs) - padLng, east: Math.max(...lngs) + padLng };
      // zoom más alto que entre en ~40 tiles
      let z = 15;
      const count = (z: number) => (Math.floor(lngToTileX(bbox.east, z)) - Math.floor(lngToTileX(bbox.west, z)) + 3) * (Math.floor(latToTileY(bbox.south, z)) - Math.floor(latToTileY(bbox.north, z)) + 3);
      while (z > 10 && count(z) > 40) z--;
      setStatus(`Bajando elevación (zoom ${z})…`);
      const dem = await TerrariumDem.load(bbox, z, (d, t) => setStatus(`Bajando elevación ${d}/${t}…`));
      setStatus("Generando geometría…");
      await new Promise((r) => setTimeout(r, 30));
      const b = buildTrack(expanded, dem, { ...params, startNear: startPoint ? { lat: startPoint.lat, lng: startPoint.lng } : null }, deco);
      setBuild(b);
      setShow3D(true);
      setStatus(`Listo: ${(b.stats.length / 1000).toFixed(2)} km, desnivel ${(b.stats.elevationMax - b.stats.elevationMin).toFixed(1)} m.`);
    } catch (e) {
      setStatus(`Error: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    if (!build) return;
    setBusy(true);
    try {
      setStatus("Armando kn5 y ZIP…");
      // la foto de preview sale de la vista 3D: si está cerrada, se abre un momento
      const was3D = show3D;
      if (!preview.current) {
        setShow3D(true);
        for (let i = 0; i < 40 && !preview.current; i++) await new Promise((r) => setTimeout(r, 50));
        await new Promise((r) => setTimeout(r, 300));
      }
      const shot = await preview.current?.screenshot();
      if (!was3D) setShow3D(false);
      const folder = slugify(name);
      const { blob } = await buildTrackZip(build, { name, folder, author, city, country, description: `Generado con AC Track Generator. ${(build.stats.length / 1000).toFixed(2)} km.` }, params.roadWidth, shot, params.stripWidth);
      const url = URL.createObjectURL(new Blob([blob as BlobPart], { type: "application/zip" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${folder}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setStatus(`Descargado ${folder}.zip (${(blob.length / 1e6).toFixed(1)} MB). Arrastralo a Content Manager.`);
    } catch (e) {
      setStatus(`Error: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function findRaceways() {
    setStatus("Buscando autódromos en OSM…");
    try {
      const w = await fetchRaceways(editor.current!.bbox());
      setWays(w);
      setSelWays(new Set());
      setStatus(w.length ? `${w.length} tramos de autódromo encontrados. Tocá los que formen el circuito y después "Usar seleccionados".` : "No hay autódromos (highway=raceway) en esta vista. Acercate o dibujalo a mano.");
    } catch (e) {
      setStatus(`Error: ${(e as Error).message}`);
    }
  }

  function useSelectedWays() {
    const chosen = ways.filter((w) => selWays.has(w.id)).map((w) => w.coords);
    if (!chosen.length) return setStatus("Seleccioná al menos un tramo.");
    const chain = simplify(chainWays(chosen), 1.0);
    setPoints(chain.map((p) => ({ id: uid(), lat: p.lat, lng: p.lng, snap: false })));
    setStartId(null);
    setWays([]);
    setSelWays(new Set());
    setStatus(`Circuito importado con ${chain.length} puntos. Podés arrastrarlos para corregir.`);
  }

  async function doSearch(e: React.FormEvent) {
    e.preventDefault();
    const r = await geocode(search);
    if (r) editor.current?.map.setView([r.lat, r.lng], 16);
    else setStatus("No encontré ese lugar.");
  }

  function saveProject() {
    const data = JSON.stringify({ points, params, name, author, city, country, startId, deco }, null, 2);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
    a.download = `${slugify(name)}.trackgen.json`;
    a.click();
  }

  function openProject(f: File) {
    f.text().then((t) => {
      const j = JSON.parse(t) as Saved;
      applyProject(uid(), j);
      setStatus(`Importaste "${j.name ?? "circuito"}" como circuito nuevo.`);
    });
  }

  const sel = points.find((p) => p.id === selected);
  const sd = deco.find((d) => d.id === selDeco);
  const updDeco = (id: string, patch: Partial<DecoItem>) => setDeco((ds) => ds.map((d) => (d.id === id ? ({ ...d, ...patch } as DecoItem) : d)));
  const toolEntry = tool ? catalog(tool) : null;

  function DecoPanel() {
    const group = (section: string, title: string, hint: string) => (
      <section>
        <h2>{title}</h2>
        <p className="hint">{hint}</p>
        <div className="tools">
          {CATALOG.filter((c) => c.section === section && !c.hidden).map((c) => (
            <button key={c.type} className={tool === c.type ? "on" : ""} onClick={() => pickTool(tool === c.type ? null : c.type)}>
              <span className="ic">{c.icon}</span> {c.label}
            </button>
          ))}
        </div>
      </section>
    );
    return (
      <>
        <p className="hint"><b>Cómo se usa:</b> 1) tocá un objeto de la lista (queda amarillo) · 2) hacé clic en el mapa.</p>
        <p className="hint">💡 Acercá bien el mapa con la ruedita antes de poner cosas: así quedan a la distancia justa de la pista.</p>
        {group("esencial", "Esenciales · con colisión", "Si el auto los choca, frena. Van al borde de la pista.")}
        {group("decorativo", "Decorativos · sin colisión", "Sólo para ver: el auto los atraviesa, ponelos lejos de la pista.")}
        {group("superficie", "Superficies", "Cambian el piso: la grava frena mucho, la tierra patina.")}
        {group("herramienta", "Herramientas", "Para corregir lo que genera la app.")}
        {toolEntry && (
          <div className="selbox">
            <b>{toolEntry.icon} {toolEntry.label}</b>
            <p className="hint">{toolEntry.help}</p>
            {pending && <p>✔ Inicio marcado. Ahora hacé clic donde termina.</p>}
            {zoneDraft.length > 0 && (
              <div className="btns">
                <span>{zoneDraft.length} puntos</span>
                <button onClick={finishZone} disabled={zoneDraft.length < (toolEntry.kind === "zone" ? 3 : 2)}>✅ {toolEntry.kind === "path" ? "Terminar calle" : toolEntry.kind === "wall" ? "Terminar" : "Terminar zona"}</button>
                <button onClick={() => setZoneDraft([])}>Cancelar</button>
              </div>
            )}
            <button onClick={() => pickTool(null)}>Listo (soltar herramienta)</button>
          </div>
        )}
        {sd && (
          <div className="selbox">
            <b>Seleccionado: {catalog(sd.type).icon} {catalog(sd.type).label}</b>
            {sd.kind === "linear" && sd.type === "width" && (
              <>
                <label className="row">
                  <span>Ancho en el tramo</span>
                  <input type="range" min={3} max={30} step={0.5} value={sd.width ?? params.roadWidth} onChange={(e) => updDeco(sd.id, { width: +e.target.value })} />
                  <b>{sd.width ?? params.roadWidth} m</b>
                </label>
                <p className="hint">El resto de la pista tiene {params.roadWidth} m. El cambio entra y sale de a poco (de 15 m para arriba, más largo cuanto más cambia) y se agranda o achica para los dos lados por igual. Los pianos, líneas y objetos al costado siguen el borde nuevo.</p>
              </>
            )}
            {sd.kind === "linear" && sd.type === "bank" && (
              <>
                <label className="row">
                  <span>Peralte</span>
                  <input type="range" min={0} max={35} step={0.5} value={sd.angle ?? 8} onChange={(e) => updDeco(sd.id, { angle: +e.target.value })} />
                  <b>{sd.angle ?? 8}°</b>
                </label>
                <div className="btns">
                  <span>Sube:</span>
                  {([[0, "Automático (afuera)"], [1, "Lado izquierdo"], [-1, "Lado derecho"]] as const).map(([v, l]) => (
                    <button key={v} className={sd.side === v ? "on" : ""} onClick={() => updDeco(sd.id, { side: v })}>{l}</button>
                  ))}
                </div>
                <p className="hint">
                  Izquierda y derecha según el sentido de carrera. "Automático" levanta el lado de afuera de la curva, como en los óvalos. Entra y sale de a poco (unos 20 m). Como referencia: 3–5° es suave, 10–12° se nota mucho, más de 20° es de óvalo.
                </p>
              </>
            )}
            {sd.kind === "linear" && sd.type === "centerline" && (
              <div className="btns">
                <span>Línea:</span>
                <button className={!sd.dashed ? "on" : ""} onClick={() => updDeco(sd.id, { dashed: false })}>Continua</button>
                <button className={sd.dashed ? "on" : ""} onClick={() => updDeco(sd.id, { dashed: true })}>Punteada</button>
              </div>
            )}
            {sd.kind === "linear" && (sd.type === "nokerb" || sd.type === "addkerb" || sd.type === "noline") && (
              <div className="btns">
                <span>Lado:</span>
                {([[1, "Izquierdo"], [-1, "Derecho"], [0, "Ambos"]] as const).map(([v, l]) => (
                  <button key={l} className={sd.side === v ? "on" : ""} onClick={() => updDeco(sd.id, { side: v })}>{l}</button>
                ))}
              </div>
            )}
            {sd.kind === "wall" && ["mhrow", "busrow", "truckrow", "carrow", "crowdrow"].includes(sd.type) && (
              <button onClick={() => updDeco(sd.id, { flip: !sd.flip })}>⇄ {sd.type === "crowdrow" ? "Dar vuelta a la gente" : "Dar vuelta los vehículos"}</button>
            )}
            {sd.kind === "point" && sd.type === "marshal" && (
              <div className="btns">
                <span>Bandera:</span>
                {([["#17a34a", "Verde"], ["#facc15", "Amarilla"], ["#2563eb", "Azul"], ["#dc2626", "Roja"], ["#f5f5f5", "Blanca"]] as const).map(([c, l]) => (
                  <button key={c} className={(sd.color ?? "#17a34a") === c ? "on" : ""} onClick={() => updDeco(sd.id, { color: c })}>{l}</button>
                ))}
                <input type="color" title="Otro color" value={sd.color ?? "#17a34a"} onChange={(e) => updDeco(sd.id, { color: e.target.value })} />
              </div>
            )}
            {sd.kind === "point" && sd.type === "shed" && (
              <div className="btns">
                <span>Tamaño:</span>
                {([[1, "Chico (10×6 m)"], [2, "Mediano (18×10 m)"], [3, "Grande (30×15 m)"]] as const).map(([v, l]) => (
                  <button key={v} className={(sd.size ?? 2) === v ? "on" : ""} onClick={() => updDeco(sd.id, { size: v })}>{l}</button>
                ))}
              </div>
            )}
            {sd.kind === "point" && sd.type === "rescue" && (
              <div className="btns">
                <span>Color:</span>
                {([["#c62828", "Roja"], ["#ef6c00", "Naranja"], ["#f5f5f5", "Blanca"], ["#fbc02d", "Amarilla"]] as const).map(([c, l]) => (
                  <button key={c} className={(sd.color ?? "#c62828") === c ? "on" : ""} onClick={() => updDeco(sd.id, { color: c })}>{l}</button>
                ))}
                <input type="color" title="Otro color" value={sd.color ?? "#c62828"} onChange={(e) => updDeco(sd.id, { color: e.target.value })} />
              </div>
            )}
            {sd.kind === "point" && sd.type === "tower" && (
              <div className="btns">
                <span>Tamaño:</span>
                {([[1, "Chica (~9 m)"], [2, "Mediana (~13 m)"], [3, "Grande (~18 m)"]] as const).map(([v, l]) => (
                  <button key={v} className={(sd.size ?? 2) === v ? "on" : ""} onClick={() => updDeco(sd.id, { size: v })}>{l}</button>
                ))}
              </div>
            )}
            {sd.kind === "point" && sd.type === "pothole" && (
              <>
                <label className="row">
                  <span>Diámetro</span>
                  <input type="range" min={0.3} max={4} step={0.1} value={sd.size ?? 1} onChange={(e) => updDeco(sd.id, { size: +e.target.value })} />
                  <b>{(sd.size ?? 1).toFixed(1)} m</b>
                </label>
                <label className="row">
                  <span>Profundidad</span>
                  <input type="range" min={2} max={25} step={1} value={sd.depth ?? 8} onChange={(e) => updDeco(sd.id, { depth: +e.target.value })} />
                  <b>{sd.depth ?? 8} cm</b>
                </label>
                <p className="hint">Ponelo sobre el asfalto. Para varios pozos juntos, poné varios chicos.</p>
              </>
            )}
            {sd.kind === "point" && sd.type === "gantrylight" && (
              <label className="row">
                <span>Largo del brazo</span>
                <input type="range" min={2} max={20} step={0.5} value={sd.size ?? 7} onChange={(e) => updDeco(sd.id, { size: +e.target.value })} />
                <b>{sd.size ?? 7} m</b>
              </label>
            )}
            {sd.kind === "point" && sd.type === "arch" && (
              <>
                <label className="row">
                  <span>Ancho (paso libre)</span>
                  <input type="range" min={3} max={30} step={0.5} value={sd.size ?? 10} onChange={(e) => updDeco(sd.id, { size: +e.target.value })} />
                  <b>{sd.size ?? 10} m</b>
                </label>
                <label className="row">
                  <span>Color</span>
                  <input type="color" value={sd.color ?? "#1e88e5"} onChange={(e) => updDeco(sd.id, { color: e.target.value })} />
                </label>
                <AdEditor key={sd.id} kind="arch" spec={sd.ad} onChange={(ad) => updDeco(sd.id, { ad })} />
              </>
            )}
            {sd.kind === "point" && sd.type === "billboard" && (
              <AdEditor key={sd.id} kind="billboard" spec={sd.ad} onChange={(ad) => updDeco(sd.id, { ad })} />
            )}
            {sd.kind === "wall" && AD_WALLS.includes(sd.type) && (
              <AdEditor
                key={sd.id}
                kind="wall"
                spec={sd.ad}
                trackSide={sd.ad?.img && preview2D.geo ? adPlacement(sd.pts, sd.type, sd.ad, preview2D.geo.proj, preview2D.geo.pts).trackSide : null}
                onChange={(ad) => updDeco(sd.id, { ad })}
              />
            )}
            {sd.kind === "zone" && sd.type === "patch" && (
              <div className="btns">
                <span>Agarre:</span>
                {([["a", "Pierde poco"], ["b", "Pierde bastante"], ["c", "Pierde mucho"]] as const).map(([g, l]) => (
                  <button key={g} className={(sd.grip ?? "b") === g ? "on" : ""} onClick={() => updDeco(sd.id, { grip: g })}>{l}</button>
                ))}
              </div>
            )}
            {sd.kind === "zone" && sd.type === "forest" && (
              <label className="row">
                <span>Distancia entre árboles</span>
                <input type="range" min={4} max={25} step={1} value={sd.spacing ?? 8} onChange={(e) => updDeco(sd.id, { spacing: +e.target.value })} />
                <b>{sd.spacing ?? 8} m</b>
              </label>
            )}
            {sd.kind === "linear" && sd.type !== "nokerb" && sd.type !== "addkerb" && sd.type !== "noline" && sd.type !== "centerline" && sd.type !== "bank" && sd.type !== "width" && (
              <>
                <label className="row">
                  <span>Distancia al centro</span>
                  <input type="range" min={Math.ceil(edgeDist + 0.5)} max={120} step={0.5} value={sd.offset} onChange={(e) => updDeco(sd.id, { offset: +e.target.value })} />
                  <b>{sd.offset} m</b>
                </label>
                <button onClick={() => updDeco(sd.id, { side: (sd.side === 1 ? -1 : 1) as 1 | -1 })}>⇄ Pasar al otro lado</button>
              </>
            )}
            {sd.kind === "path" && (
              <label className="row">
                <span>Ancho</span>
                <input type="range" min={3} max={30} step={0.5} value={sd.width} onChange={(e) => updDeco(sd.id, { width: +e.target.value })} />
                <b>{sd.width} m</b>
              </label>
            )}
            {sd.kind === "path" && (
              <>
                <div className="btns">
                  <span>Pianos:</span>
                  {([["none", "No"], ["curves", "En las curvas"], ["all", "En toda la calle"]] as const).map(([v, l]) => (
                    <button key={v} className={(sd.kerbs ?? "none") === v ? "on" : ""} onClick={() => updDeco(sd.id, { kerbs: v })}>{l}</button>
                  ))}
                </div>
                <label className="check">
                  <input type="checkbox" checked={!!sd.edgeLines} onChange={(e) => updDeco(sd.id, { edgeLines: e.target.checked })} /> Línea blanca en los bordes
                </label>
              </>
            )}
            {sd.kind === "path" && sd.type === "startroad" && (
              <>
                <div className="btns">
                  <span>La grilla empieza:</span>
                  <button className={sd.gridFront !== "track" ? "on" : ""} onClick={() => updDeco(sd.id, { gridFront: "road" })}>En esta recta</button>
                  <button className={sd.gridFront === "track" ? "on" : ""} onClick={() => updDeco(sd.id, { gridFront: "track" })}>En la pista</button>
                </div>
                <p className="hint">
                  "En esta recta": los primeros cajones van acá y, si la recta sale de la pista, los que no entran siguen para atrás por la pista. "En la pista": los primeros van detrás de la línea de largada y, al llegar a donde se une esta recta, siguen por acá.
                </p>
                <label className="check">
                  <input type="checkbox" checked={!!sd.onlyStart} onChange={(e) => updDeco(sd.id, { onlyStart: e.target.checked })} /> Sólo para largar (después cuenta como cortar camino)
                </label>
                <p className="hint">
                  Sirve para largar por un lugar que después no se usa (por ejemplo, la escapatoria de una chicana). Tildado, ese asfalto queda como fuera de pista para el juego: si alguien lo usa en las vueltas siguientes, es un corte. Ojo: el juego no distingue la primera vuelta, así que en la largada también puede marcar corte; probalo con las reglas de cortes de tu server.
                </p>
              </>
            )}
            {sd.kind === "path" && sd.type === "pitroad" && (
              <>
                <label className="row">
                  <span>🟢 Arranca el limitador</span>
                  <input type="range" min={0} max={1} step={0.01} value={sd.lim0 ?? PIT_LIMIT_DEFAULT[0]} onChange={(e) => updDeco(sd.id, { lim0: Math.min(+e.target.value, (sd.lim1 ?? PIT_LIMIT_DEFAULT[1]) - 0.02) })} />
                  <b>{Math.round((sd.lim0 ?? PIT_LIMIT_DEFAULT[0]) * 100)}%</b>
                </label>
                <label className="row">
                  <span>🏁 Termina el limitador</span>
                  <input type="range" min={0} max={1} step={0.01} value={sd.lim1 ?? PIT_LIMIT_DEFAULT[1]} onChange={(e) => updDeco(sd.id, { lim1: Math.max(+e.target.value, (sd.lim0 ?? PIT_LIMIT_DEFAULT[0]) + 0.02) })} />
                  <b>{Math.round((sd.lim1 ?? PIT_LIMIT_DEFAULT[1]) * 100)}%</b>
                </label>
                <button onClick={() => updDeco(sd.id, { pts: [...sd.pts].reverse(), lim0: 1 - (sd.lim1 ?? PIT_LIMIT_DEFAULT[1]), lim1: 1 - (sd.lim0 ?? PIT_LIMIT_DEFAULT[0]) })}>⇄ Invertir sentido (entrada ↔ salida)</button>
                <p className="hint">
                  En el mapa: ▶ es la entrada, y el tramo amarillo es donde va el limitador. Arrastrá 🟢 y 🏁 para moverlos. Ahí se pintan las líneas blancas y los boxes se ubican adentro de ese tramo.
                </p>
              </>
            )}
            {sd.kind === "point" && (
              <>
                <label className="check">
                  <input type="checkbox" checked={sd.yaw == null} onChange={(e) => updDeco(sd.id, { yaw: e.target.checked ? null : 0 })} /> {sd.type === "arch" ? "Cruzado sobre el camino (automático)" : "Mirar hacia la pista"}
                </label>
                {sd.yaw != null && (
                  <label className="row">
                    <span>Rotación</span>
                    <input type="range" min={0} max={355} step={5} value={sd.yaw} onChange={(e) => updDeco(sd.id, { yaw: +e.target.value })} />
                    <b>{sd.yaw}°</b>
                  </label>
                )}
                <p className="hint">Arrastralo en el mapa para moverlo.</p>
              </>
            )}
            <div className="btns">
              <button onClick={() => { setDeco(deco.filter((d) => d.id !== sd.id)); setSelDeco(null); }}>🗑 Borrar</button>
            </div>
          </div>
        )}
        <section>
          <p className="stat">
            {deco.length} objetos · clic en uno para editarlo · clic derecho para borrar
          </p>
          {deco.length > 0 && <button onClick={() => { if (confirm("¿Borrar toda la decoración?")) { setDeco([]); setSelDeco(null); } }}>Borrar toda la decoración</button>}
          <p className="hint">Cuando termines, tocá <b>Generar</b> de nuevo para ver todo en 3D.</p>
        </section>
      </>
    );
  }

  const colorPair = (k: "kerbColors" | "tireColors", label: string, def: [string, string]) => {
    const v = params[k] ?? def;
    const set = (i: 0 | 1, c: string) => setParams({ ...params, [k]: (i === 0 ? [c, v[1]] : [v[0], c]) as [string, string] });
    return (
      <label className="row colorpair">
        <span>{label}</span>
        <span className="color">1 <input type="color" value={v[0]} onChange={(e) => set(0, e.target.value)} /></span>
        <span className="color">2 <input type="color" value={v[1]} onChange={(e) => set(1, e.target.value)} /></span>
        {params[k] && <button title="Volver a los de fábrica" onClick={(e) => { e.preventDefault(); const { [k]: _, ...rest } = params; setParams(rest as BuildParams); }}>↺</button>}
      </label>
    );
  };
  const num = (k: keyof BuildParams, label: string, min: number, max: number, step: number, unit = "m") => (
    <label className="row">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={params[k] as number} onChange={(e) => setParams({ ...params, [k]: +e.target.value })} />
      <b>
        {params[k] as number} {unit}
      </b>
    </label>
  );

  return (
    <div className="app">
      <aside>
        <h1 className="logo">
          <img src={acLogo} alt="AC Track Generator by Río Uruguay Sim Racing" />
        </h1>
        <div className="account">
          {cloudCfg && user && (
            <div className="logged">
              <span>
                👤 {user} · {syncState === "sync" ? "☁ sincronizando…" : syncState === "error" ? "⚠ sin sincronizar" : lastSync ? "☁ al día" : "☁"}
              </span>
              <button onClick={() => syncAll()} title="Sincronizar ahora">↻</button>
              <button onClick={logout}>Salir</button>
            </div>
          )}
          {cloudMsg && <p className="hint warnmsg">{cloudMsg}</p>}
        </div>
        {isAdmin && <button className="adminbtn" onClick={() => setShowAdmin(!showAdmin)}>🔑 Llaves de acceso (admin)</button>}
        {!isAdmin && accessUntil && <p className="hint">Acceso hasta el {new Date(accessUntil).toLocaleDateString("es-AR")}.</p>}
        <div className="libbar">
          <button onClick={() => setShowLib(!showLib)}>📁 Mis circuitos ({Object.keys(projects).length})</button>
          <button onClick={newProject}>➕ Nuevo</button>
        </div>
        <p className="current">Editando: <b>{name}</b></p>
        {showLib && (
          <div className="lib">
            {Object.values(projects)
              .sort((a, b) => b.updated - a.updated)
              .map((pr) => (
                <div key={pr.id} className={`libitem ${pr.id === projId ? "cur" : ""}`}>
                  {variantMode && (
                    <input type="checkbox" checked={variantSel.has(pr.id)} onChange={(e) => setVariantSel((sv) => { const nn = new Set(sv); e.target.checked ? nn.add(pr.id) : nn.delete(pr.id); return nn; })} />
                  )}
                  <div style={{ flex: 1 }}>
                    <b>{pr.name ?? "Sin nombre"}</b>
                    <small>
                      {((pr.km ?? 0) / 1000).toFixed(2)} km · {pr.points?.length ?? 0} puntos · {pr.deco?.length ?? 0} objetos · {timeAgo(pr.updated)}
                    </small>
                  </div>
                  <div className="btns">
                    {pr.id === projId ? <span className="tag">abierto</span> : <button onClick={() => openFromLib(pr.id)}>Abrir</button>}
                    <button title="Duplicar" onClick={() => duplicateProject(pr.id)}>⧉</button>
                    <button title="Borrar" onClick={() => deleteProject(pr.id)}>🗑</button>
                  </div>
                </div>
              ))}
            <div className="variants">
              <button onClick={() => { setVariantMode(!variantMode); setVariantSel(new Set()); }}>🧩 {variantMode ? "Cancelar variantes" : "Pista con variantes (opcional)"}</button>
              {variantMode && (
                <>
                  <p className="hint">Tildá los circuitos que van juntos: cada uno va a ser una variante (layout) de la misma pista en Content Manager.</p>
                  <label className="row"><span>Nombre de la pista</span><input value={variantName} onChange={(e) => setVariantName(e.target.value)} /></label>
                  <button className="primary" disabled={busy || variantSel.size < 2} onClick={exportVariants}>📦 Generar y descargar ({variantSel.size} variantes)</button>
                </>
              )}
            </div>
            <p className="hint">Se guardan solos en este navegador. Para tener una copia aparte (o pasarlos a otra compu) usá 💾 Guardar proyecto.</p>
          </div>
        )}
        <form onSubmit={doSearch} className="search">
          <input placeholder="Buscar lugar (ej: Autódromo de Buenos Aires)" value={search} onChange={(e) => setSearch(e.target.value)} />
          <button>Ir</button>
        </form>

        <div className="tabs">
          <button className={tab === "trazado" ? "on" : ""} onClick={() => { setTab("trazado"); pickTool(null); setShow3D(false); }}>1 · Trazado</button>
          <button className={tab === "decorar" ? "on" : ""} onClick={() => { setTab("decorar"); setShow3D(false); }} disabled={points.length < 3}>2 · Decorar {deco.length > 0 && `(${deco.length})`}</button>
        </div>
        {tab === "decorar" && DecoPanel()}
        {tab === "trazado" && (<>
        <section>
          <h2>1. Trazado</h2>
          <div className="seg">
            <button className={drawing ? "on" : ""} onClick={() => setDrawing(true)}>✏️ Agregar puntos</button>
            <button className={!drawing ? "on" : ""} onClick={() => setDrawing(false)}>✋ Sólo mover</button>
          </div>
          <label className="check">
            <input type="checkbox" checked={snapNew} onChange={(e) => setSnapNew(e.target.checked)} /> Los puntos nuevos siguen calles (OSRM)
          </label>
          <p className="hint">Clic en el mapa agrega un punto (cerca del trazado lo inserta). Arrastrá para mover, clic derecho para borrar, clic para opciones del punto.</p>
          {sel && (
            <div className="selbox">
              <b>Punto {points.indexOf(sel) + 1}</b>
              <label className="check">
                <input type="checkbox" checked={sel.snap} onChange={(e) => setPoints(points.map((p) => (p.id === sel.id ? { ...p, snap: e.target.checked } : p)))} /> El tramo que llega acá sigue calles
              </label>
              <div className="btns">
                <button onClick={() => setStartId(sel.id)}>🏁 Largada acá</button>
                <button onClick={() => { setPoints(points.filter((p) => p.id !== sel.id)); setSelected(null); }}>🗑 Borrar</button>
              </div>
            </div>
          )}
          <div className="btns">
            <button onClick={findRaceways}>🔎 Autódromos de OSM en la vista</button>
            {ways.length > 0 && <button onClick={useSelectedWays}>✅ Usar seleccionados ({selWays.size})</button>}
          </div>
          <div className="btns">
            <button onClick={() => setPoints([...points].reverse())} disabled={points.length < 3}>⇄ Invertir sentido</button>
            <button onClick={() => { if (confirm("¿Borrar todos los puntos?")) { setPoints([]); setStartId(null); setBuild(null); } }}>Limpiar</button>
          </div>
          <p className="stat">
            {points.length} puntos · {(preview2D.length / 1000).toFixed(2)} km {startId ? "· largada fijada" : "· largada automática (recta más larga)"}
            {pendingRoutes && " · trazando calles…"}
            {failedRoutes > 0 && ` · ⚠ ${failedRoutes} tramo(s) por calle fallaron (quedan rectos)`}
          </p>
        </section>

        <section>
          <h2>2. Parámetros</h2>
          {num("roadWidth", "Ancho de pista", 6, 20, 0.5)}
          {num("stripWidth", "Pianos / banquina", 0.5, 3, 0.1)}
          {num("smoothing", "Suavizado en planta", 0, 20, 0.5)}
          {num("elevationSmoothing", "Suavizado de altura", 5, 80, 1)}
          {num("reliefPercent", "Relieve", 0, 100, 5, "%")}
          {num("kerbRadius", "Pianos si radio <", 40, 400, 10)}
          <label className="row">
            <span>Altura de pianos</span>
            <input type="range" min={0} max={20} step={1} value={params.kerbHeight ?? 0} onChange={(e) => setParams({ ...params, kerbHeight: +e.target.value })} />
            <b>{(params.kerbHeight ?? 0) === 0 ? "planos" : `${params.kerbHeight} cm`}</b>
          </label>
          <label className="row">
            <span>Pasto</span>
            <select value={params.grassRough ?? 2} onChange={(e) => setParams({ ...params, grassRough: +e.target.value })}>
              <option value={0}>Liso</option>
              <option value={1}>Normal (algo irregular)</option>
              <option value={2}>Con pozos chicos</option>
              <option value={3}>Muy pozeado</option>
            </select>
          </label>
          <label className="row">
            <span>Línea del medio</span>
            <select value={params.centerLine ?? "none"} onChange={(e) => setParams({ ...params, centerLine: e.target.value as BuildParams["centerLine"] })}>
              <option value="none">No</option>
              <option value="solid">Continua (toda la pista)</option>
              <option value="dashed">Punteada (toda la pista)</option>
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={params.rubber !== false} onChange={(e) => setParams({ ...params, rubber: e.target.checked })} /> Pista engomada (goma en la trazada y frenadas)
          </label>
          <label className="check">
            <input type="checkbox" checked={!!params.edgeAsphalt} onChange={(e) => setParams({ ...params, edgeAsphalt: e.target.checked })} /> Asfalto afuera de la línea blanca
          </label>
          {colorPair("kerbColors", "Colores de pianos", KERB_DEFAULT)}
          {colorPair("tireColors", "Colores de gomas", TIRE_DEFAULT)}
          {num("terrainMargin", "Terreno alrededor", 60, 1500, 10)}
          {num("gridSlots", "Lugares de grilla", 2, 30, 1, "")}
          <label className="row">
            <span>Grilla</span>
            <select value={params.gridType ?? "car"} onChange={(e) => setParams({ ...params, gridType: e.target.value as "car" | "kart" })}>
              <option value="car">Autos (intercalada, cada 8 m)</option>
              <option value="kart">Karting (intercalada, cada 3 m)</option>
            </select>
          </label>
          <label className="row">
            <span>Primer cajón</span>
            <select value={params.poleSide ?? "left"} onChange={(e) => setParams({ ...params, poleSide: e.target.value as "left" | "right" })}>
              <option value="left">A la izquierda</option>
              <option value="right">A la derecha</option>
            </select>
          </label>
          {params.gridType === "kart" && (
            <label className="check">
              <input type="checkbox" checked={params.gridLanes !== false} onChange={(e) => setParams({ ...params, gridLanes: e.target.checked })} /> Doble línea continua a los costados
            </label>
          )}
          <label className="check">
            <input type="checkbox" checked={params.gridBoxes !== false} onChange={(e) => setParams({ ...params, gridBoxes: e.target.checked })} /> Pintar cajones de largada
          </label>
        </section>

        <section>
          <h2>3. Datos</h2>
          <label className="row"><span>Nombre</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="row"><span>Autor</span><input value={author} onChange={(e) => setAuthor(e.target.value)} /></label>
          <label className="row"><span>Ciudad</span><input value={city} onChange={(e) => setCity(e.target.value)} /></label>
          <label className="row"><span>País</span><input value={country} onChange={(e) => setCountry(e.target.value)} /></label>
          <p className="hint">Carpeta: <code>content/tracks/{slugify(name)}</code></p>
        </section>
        </>)}

        <section className="actions">
          <button className="primary" disabled={busy || points.length < 3 || pendingRoutes} onClick={generate}>⛰ Generar con elevación real</button>
          <button className="primary" disabled={busy || !build} onClick={download}>📦 Descargar ZIP para Content Manager</button>
          {build && <button onClick={() => setShow3D(!show3D)}>{show3D ? "Ver mapa" : "Ver 3D"}</button>}
          {build && tab === "trazado" && <button onClick={() => { setTab("decorar"); setShow3D(false); }}>Siguiente: decorar →</button>}
          <div className="btns">
            <button onClick={saveProject}>💾 Guardar proyecto</button>
            <label className="filebtn">📂 Abrir<input type="file" accept=".json" onChange={(e) => e.target.files?.[0] && openProject(e.target.files[0])} /></label>
          </div>
        </section>
        {status && <p className="status">{status}</p>}
        {build && (
          <div className="stats">
            <div>Largo: <b>{(build.stats.length / 1000).toFixed(3)} km</b></div>
            <div>Altura: <b>{build.stats.elevationMin.toFixed(0)}–{build.stats.elevationMax.toFixed(0)} m s.n.m.</b></div>
            <div>Radio mínimo: <b>{build.stats.minRadius.toFixed(0)} m</b></div>
            <div>Sentido: <b>{build.stats.clockwise ? "horario" : "antihorario"}</b></div>
            <div>Triángulos: <b>{build.stats.triangles.toLocaleString("es-AR")}</b></div>
            {build.warnings.map((w) => <div key={w} className="warn">⚠ {w}</div>)}
          </div>
        )}
        <footer className="brand">
          <img src={rusrLogo} alt="Río Uruguay Sim Racing" />
        </footer>
      </aside>
      <main>
        {showAdmin && <AdminPanel onClose={() => setShowAdmin(false)} />}
        {status && !(show3D && build) && <div className="mapstatus">{status}</div>}
        <div ref={mapEl} className="map" style={{ visibility: show3D && build ? "hidden" : "visible" }} />
        {show3D && build && <Preview3D build={build} handleRef={preview} />}
      </main>
    </div>
  );
}
