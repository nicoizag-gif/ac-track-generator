// Decoración del circuito: tipos y catálogo.
import type { LatLng } from "./geo";

export type LinearType = "guardrail" | "tirewall" | "concrete" | "fence" | "pitrow" | "standrow" | "pitlane" | "tirerow" | "tentrow" | "bleacherrow" | "motorhomerow" | "nokerb" | "addkerb" | "noline" | "centerline" | "bank" | "width";
export type PointType = "shed" | "ambulance" | "rescue" | "marshal" | "tower" | "pothole" | "gantrylight" | "arch" | "bus" | "truck" | "toiletS" | "toiletM" | "toiletL" | "cone" | "motorhome" | "bleacher" | "kartlight" | "tent" | "tirestack" | "grandstand" | "pitbuilding" | "tree" | "trees" | "lighttower" | "billboard";
export type ZoneType = "gravel" | "dirt" | "asphalt" | "forest" | "patch";

/** Objeto a lo largo de la pista, entre dos fracciones de vuelta (sentido de carrera). */
export interface LinearItem {
  id: string;
  kind: "linear";
  type: LinearType;
  f0: number;
  f1: number;
  side: 1 | -1 | 0; // 1 = izquierda, -1 = derecha (según el sentido de carrera), 0 = ambos (goma / pincel de pianos)
  offset: number; // metros desde el eje de la pista
  dashed?: boolean; // línea del medio: punteada
  pathId?: string; // pincel/goma aplicado a una calle dibujada (f0/f1 son fracciones del largo de esa calle)
  width?: number; // pincel de ancho: ancho total del asfalto en el tramo (m)
  angle?: number; // peralte: grados (con `side`: 0 = automático, levanta el lado de afuera de la curva; 1 = levanta la izquierda; -1 = la derecha)
}

export interface PointItem {
  id: string;
  kind: "point";
  type: PointType;
  lat: number;
  lng: number;
  yaw: number | null; // grados; null = mirando a la pista
  seed: number;
  ad?: AdSpec; // carteles / arco: imagen o texto propio
  color?: string; // arco inflable / bandera del banderillero: color (#rrggbb)
  size?: number; // arco: ancho libre (m) · semáforo de pórtico: largo del brazo (m) · pozo: diámetro (m) · torre: 1 chica, 2 mediana, 3 grande
  depth?: number; // pozo: profundidad (cm)
}

/** Publicidad: imagen propia o texto. `img` es el PNG ya armado (data URL) que usa el generador. */
export interface AdSpec {
  mode: "image" | "text";
  img?: string;
  text?: string;
  fg?: string;
  bg?: string;
  // sólo paredones:
  repeat?: boolean; // repetir a lo largo de todo el muro (si no, una sola vez)
  pos?: number; // 0..1: dónde va a lo largo del muro (centro del cartel)
  side?: "both" | "a" | "b"; // de qué lado del muro se ve
  aspect?: number; // ancho/alto de la imagen (para saber cuánto ocupa)
}

export interface ZoneItem {
  id: string;
  kind: "zone";
  type: ZoneType;
  poly: LatLng[];
  spacing?: number; // arboleda: metros entre árboles
  grip?: "a" | "b" | "c"; // parche: cuánto agarre pierde (a = poco, c = mucho)
}

/** Pared / barrera dibujada a mano: tramos rectos entre los puntos del usuario. */
export type WallType = "guardrail" | "tirewall" | "concrete" | "pitwall" | "fence" | "tirerow" | "farmfence" | "mhrow" | "busrow" | "truckrow" | "carrow" | "crowdrow";
export interface WallItem {
  id: string;
  kind: "wall";
  type: WallType;
  pts: LatLng[];
  flip?: boolean; // filas de vehículos: hacia qué lado miran
  ad?: AdSpec; // paredones: publicidad / texto pintado
}

/** Paredes que aceptan publicidad o texto pintado. */
export const AD_WALLS = ["concrete", "pitwall", "tirewall"];

/** Calle libre: recorrido abierto con ancho, por donde el usuario quiera. */
export interface PathItem {
  id: string;
  kind: "path";
  type: "road" | "gravelroad" | "pitroad" | "startroad";
  pts: LatLng[];
  width: number;
  // calle de boxes: tramo con limitador (0..1 del largo, en el sentido en que se dibujó)
  lim0?: number;
  lim1?: number;
  // recta de largada aparte: después de largar, usarla cuenta como cortar camino
  onlyStart?: boolean;
  gridFront?: "road" | "track";
  kerbs?: "none" | "curves" | "all"; // pianos a los costados de la calle
  edgeLines?: boolean; // línea blanca en los bordes // dónde arranca la grilla: en esta recta (por defecto) o en la pista y sigue por la recta
}

export const PIT_LIMIT_DEFAULT: [number, number] = [0.12, 0.88];

export type DecoItem = LinearItem | PointItem | ZoneItem | PathItem | WallItem;

export type Section = "esencial" | "decorativo" | "superficie" | "herramienta";

export interface CatalogEntry {
  type: LinearType | PointType | ZoneType | WallType | "road" | "gravelroad" | "pitroad" | "startroad";
  kind: DecoItem["kind"];
  section: Section;
  label: string;
  icon: string;
  color: string; // para dibujarlo en el mapa
  help: string;
  hidden?: boolean; // tipos viejos que se siguen pudiendo abrir pero ya no se ofrecen
}

export const CATALOG: CatalogEntry[] = [
  { type: "guardrail", kind: "wall", section: "esencial", label: "Guardarraíl", icon: "〰", color: "#cfd8dc", help: "Clics por donde va (cada clic es una esquina). Terminá con ✅ Terminar. " },
  { type: "tirewall", kind: "wall", section: "esencial", label: "Muro de cubiertas", icon: "⚫", color: "#212121", help: "Clics por donde va (cada clic es una esquina). Terminá con ✅ Terminar. " },
  { type: "concrete", kind: "wall", section: "esencial", label: "Muro de hormigón", icon: "▬", color: "#9e9e9e", help: "Clics por donde va (cada clic es una esquina). Terminá con ✅ Terminar. Después le podés poner publicidad o un texto." },
  { type: "pitwall", kind: "wall", section: "esencial", label: "Paredón con alambrado (boxes)", icon: "🧱", color: "#b0bec5", help: "Clics por donde va (cada clic es una esquina). Terminá con ✅ Terminar. Muro de 1,2 m con alambrado arriba hasta 4 m, como el de la recta de boxes. Después le podés poner publicidad o un texto." },
  { type: "fence", kind: "wall", section: "esencial", label: "Alambrado", icon: "#", color: "#80cbc4", help: "Clics por donde va (cada clic es una esquina). Terminá con ✅ Terminar. 3 m de alto." },
  { type: "tirerow", kind: "wall", section: "esencial", label: "Fila de gomas", icon: "⭕", color: "#424242", help: "Clics por donde va (cada clic es una esquina). Terminá con ✅ Terminar. Cubiertas apiladas de a dos." },
  { type: "farmfence", kind: "wall", section: "esencial", label: "Tranquera de campo", icon: "🚧", color: "#a1887f", help: "Clics por donde va (cada clic es una esquina). Terminá con ✅ Terminar. Postes y 3 travesaños de madera, 1,2 m." },
  { type: "tirestack", kind: "point", section: "esencial", label: "Pilas de cubiertas", icon: "◎", color: "#000000", help: "Clic donde la querés. Tienen colisión." },
  { type: "pitrow", kind: "linear", section: "decorativo", label: "Fila de garajes (edificios)", icon: "🔧", color: "#f5f5f5", help: "Clic donde empieza la fila y clic donde termina. Se llena de garajes de 8 m mirando a la pista." },
  { type: "standrow", kind: "linear", section: "decorativo", label: "Fila de tribunas", icon: "🏟", color: "#5c6bc0", help: "Clic donde empieza la fila y clic donde termina. Se llena de tribunas de 15 m mirando a la pista." },
  { type: "kartlight", kind: "point", section: "decorativo", label: "Semáforo de karting", icon: "🚦", color: "#fdd835", help: "Clic al costado de la línea de largada. Mira solo hacia la pista." },
  { type: "marshal", kind: "point", section: "decorativo", label: "Banderillero", icon: "🧍", color: "#7cb342", help: "Clic donde va (al costado de la pista). Persona con chaleco reflectante y la bandera en alto, mirando a la pista. Después le cambiás el color de la bandera." },
  { type: "shed", kind: "point", section: "decorativo", label: "Galpón abierto", icon: "🏚", color: "#78909c", help: "Clic donde va. Galpón de columnas con techo de chapa a dos aguas y los costados abiertos, a lo largo de la pista. Después elegís el tamaño. Las columnas tienen colisión." },
  { type: "ambulance", kind: "point", section: "decorativo", label: "Ambulancia", icon: "🚑", color: "#eceff1", help: "Clic donde va. Queda estacionada a lo largo de la pista; la podés girar a mano. Tiene colisión." },
  { type: "rescue", kind: "point", section: "decorativo", label: "Camioneta de rescate", icon: "🛻", color: "#c62828", help: "Clic donde va. Camioneta doble cabina con barra de luces y equipo en la caja. Después le cambiás el color. Tiene colisión." },
  { type: "tower", kind: "point", section: "decorativo", label: "Torre de control", icon: "🗼", color: "#90a4ae", help: "Clic donde va. La cabina vidriada mira a la pista. Después elegís el tamaño: chica, mediana o grande." },
  { type: "gantrylight", kind: "point", section: "decorativo", label: "Semáforo de pórtico", icon: "🚥", color: "#fbc02d", help: "Clic al costado de la pista, a la altura de la largada. El brazo sale solo hacia la pista y las luces cuelgan arriba del asfalto. Después podés cambiar el largo del brazo." },
  { type: "arch", kind: "point", section: "decorativo", label: "Arco inflable", icon: "⛩", color: "#1e88e5", help: "Clic en el medio de la calle donde lo querés (por ejemplo la salida de boxes). Queda cruzado sobre el camino. Después le elegís el color, el ancho y le ponés un logo." },
  { type: "tent", kind: "point", section: "decorativo", label: "Carpa", icon: "⛺", color: "#e53935", help: "Clic donde la querés." },
  { type: "tentrow", kind: "linear", section: "decorativo", label: "Fila de carpas", icon: "🎪", color: "#ef5350", help: "Clic donde empieza la fila y clic donde termina. Carpas de 3,5 m de colores, mirando a la pista." },
  { type: "bleacher", kind: "point", section: "decorativo", label: "Tribuna de tablones", icon: "🪵", color: "#8d6e63", help: "Clic donde la querés. Gradas de caño y madera de 8 m, mirando a la pista." },
  { type: "bleacherrow", kind: "linear", section: "decorativo", label: "Fila de tablones", icon: "🪵", color: "#a1887f", help: "Clic donde empieza la fila y clic donde termina. Gradas de tablones de 8 m una al lado de la otra." },
  { type: "motorhome", kind: "point", section: "decorativo", label: "Motorhome", icon: "🚐", color: "#eceff1", help: "Clic donde lo querés y después giralo con Rotación." },
  { type: "mhrow", kind: "wall", section: "decorativo", label: "Fila de motorhomes", icon: "🚐", color: "#cfd8dc", help: "Clics por donde va la fila (cada clic es una esquina) y ✅ Terminar. Quedan estacionados costado con costado; con ⇄ los das vuelta." },
  { type: "bus", kind: "point", section: "decorativo", label: "Colectivo", icon: "🚌", color: "#90caf9", help: "Clic donde lo querés y después giralo con Rotación." },
  { type: "busrow", kind: "wall", section: "decorativo", label: "Fila de colectivos", icon: "🚌", color: "#64b5f6", help: "Clics por donde va la fila (cada clic es una esquina) y ✅ Terminar. Quedan estacionados costado con costado; con ⇄ los das vuelta." },
  { type: "truck", kind: "point", section: "decorativo", label: "Camión de equipo", icon: "🚛", color: "#ef9a9a", help: "Clic donde lo querés y después giralo con Rotación." },
  { type: "carrow", kind: "wall", section: "decorativo", label: "Fila de autos (sedán, pickup y motos)", icon: "🚗", color: "#90caf9", help: "Clics por donde va la fila (cada clic es una esquina) y ✅ Terminar. Quedan estacionados de trompa, mezclados: sedanes, pickups y motos de distintos colores; con ⇄ los das vuelta." },
  { type: "crowdrow", kind: "wall", section: "decorativo", label: "Fila de espectadores", icon: "👥", color: "#ffb74d", help: "Clics por donde va la fila (cada clic es una esquina) y ✅ Terminar. Gente parada en dos filas, con ropa de distintos colores, algunos con los brazos arriba. Miran hacia un lado; con ⇄ los das vuelta." },
  { type: "truckrow", kind: "wall", section: "decorativo", label: "Fila de camiones", icon: "🚛", color: "#e57373", help: "Clics por donde va la fila (cada clic es una esquina) y ✅ Terminar. Quedan estacionados costado con costado; con ⇄ los das vuelta." },
  { type: "toiletS", kind: "point", section: "decorativo", label: "Baño chico", icon: "🚻", color: "#1e88e5", help: "Un baño químico. Clic donde lo querés." },
  { type: "toiletM", kind: "point", section: "decorativo", label: "Baños medianos", icon: "🚻", color: "#1565c0", help: "Fila de 4 baños químicos. Clic donde los querés." },
  { type: "toiletL", kind: "point", section: "decorativo", label: "Baños grandes", icon: "🚻", color: "#0d47a1", help: "Edificio de baños de 12 m con 4 puertas. Clic donde lo querés." },
  { type: "cone", kind: "point", section: "decorativo", label: "Cono", icon: "🔶", color: "#ff6d00", help: "Cada clic pone un cono." },
  { type: "patch", kind: "zone", section: "superficie", label: "Parche de asfalto", icon: "⬛", color: "#37474f", help: "Clics marcando el contorno del parche SOBRE la pista y ✅ Terminar zona. Queda asfalto más nuevo y oscuro con la junta de brea, y con menos agarre (elegís cuánto)." },
  { type: "pothole", kind: "point", section: "superficie", label: "Pozo", icon: "🕳", color: "#212121", help: "Clic sobre la pista donde va el pozo. Es un hundimiento de verdad: el auto lo pisa. Después elegís el diámetro y la profundidad." },
  { type: "forest", kind: "zone", section: "decorativo", label: "Arboleda", icon: "🌳", color: "#2e7d32", help: "Clics marcando el contorno de la zona y ✅ Terminar zona: se llena de árboles. La densidad se cambia después." },
  { type: "motorhomerow", kind: "linear", section: "decorativo", label: "Fila de motorhomes (vieja)", icon: "🚐", color: "#cfd8dc", help: "", hidden: true },
  { type: "grandstand", kind: "point", section: "decorativo", label: "Tribuna", icon: "🏟", color: "#3f51b5", help: "Clic donde la querés. Mira sola hacia la pista." },
  { type: "pitbuilding", kind: "point", section: "decorativo", label: "Edificio de boxes", icon: "🏢", color: "#eeeeee", help: "Clic donde lo querés. Mira solo hacia la pista." },
  { type: "tree", kind: "point", section: "decorativo", label: "Árbol", icon: "🌳", color: "#2e7d32", help: "Clic para plantar uno." },
  { type: "trees", kind: "point", section: "decorativo", label: "Grupo de árboles", icon: "🌲", color: "#1b5e20", help: "Clic: planta 8 árboles alrededor." },
  { type: "lighttower", kind: "point", section: "decorativo", label: "Torre de iluminación", icon: "💡", color: "#ffeb3b", help: "Clic donde la querés." },
  { type: "billboard", kind: "point", section: "decorativo", label: "Cartel publicitario", icon: "🪧", color: "#e53935", help: "Clic donde lo querés. Después, a la izquierda, le subís tu imagen o le escribís un texto." },
  { type: "startroad", kind: "path", section: "superficie", label: "Recta de largada aparte", icon: "🏁", color: "#eceff1", help: "Dibujala con clics EN EL SENTIDO DE MARCHA y terminala pegada a la pista, donde se une. La grilla y los cajones van acá en vez de en la pista: se larga ahí y después se entra al circuito." },
  { type: "pitroad", kind: "path", section: "superficie", label: "Calle de boxes", icon: "🅿", color: "#90a4ae", help: "Dibujala con clics EN EL SENTIDO EN QUE SE ANDA: empezá en la entrada (pegado a la pista), seguí por donde va y terminá en la salida. Después marcás dónde arranca y dónde termina el limitador. Podés hacer más de una." },
  { type: "pitlane", kind: "linear", section: "superficie", label: "Calle de boxes automática (vieja)", icon: "🅿", color: "#b0bec5", help: "", hidden: true },
  { type: "road", kind: "path", section: "superficie", label: "Calle libre (asfalto)", icon: "🛣", color: "#78909c", help: "Clics por donde querés que pase la calle. Terminá con el botón. Se maneja como asfalto pero cuenta como fuera de pista." },
  { type: "gravelroad", kind: "path", section: "superficie", label: "Calle libre de grava", icon: "🛤", color: "#bcaaa4", help: "Clics por donde querés que pase el camino. Terminá con el botón. Piso de grava: frena y patina." },
  { type: "asphalt", kind: "zone", section: "superficie", label: "Playón de asfalto", icon: "⬛", color: "#607d8b", help: "Clics marcando el contorno (paddock, estacionamiento). Terminá con el botón o clic en el primer punto." },
  { type: "gravel", kind: "zone", section: "superficie", label: "Grava", icon: "░", color: "#d7ccc8", help: "Clics para marcar el contorno de la zona. Terminá con el botón o clic en el primer punto." },
  { type: "dirt", kind: "zone", section: "superficie", label: "Tierra / barro", icon: "▒", color: "#795548", help: "Clics para marcar el contorno de la zona. Terminá con el botón o clic en el primer punto." },
];

CATALOG.push({ type: "addkerb", kind: "linear", section: "herramienta", label: "Pincel de pianos", icon: "🖌", color: "#ffeb3b", help: "Clic donde empieza y clic donde termina el tramo CON piano. Clic sobre el borde de un lado pinta ese lado; clic en el medio del asfalto pinta los dos." });
CATALOG.push({ type: "width", kind: "linear", section: "herramienta", label: "Pincel de ancho", icon: "↔", color: "#26c6da", help: "Clic donde empieza y clic donde termina el tramo. Después elegís cuántos metros de ancho tiene ahí la pista (más ancha o más angosta). Cambia de a poco en la entrada y la salida." });
CATALOG.push({ type: "bank", kind: "linear", section: "herramienta", label: "Pincel de peralte", icon: "📐", color: "#ff9800", help: "Clic donde empieza y clic donde termina la curva con peralte. Después elegís cuántos grados y para qué lado (automático levanta el lado de afuera de la curva). Entra y sale de a poco." });
CATALOG.push({ type: "centerline", kind: "linear", section: "herramienta", label: "Pincel de línea del medio", icon: "〰", color: "#ffffff", help: "Clic donde empieza y clic donde termina el tramo con línea blanca en el medio de la pista. Después elegís si es continua o punteada." });
CATALOG.push({ type: "noline", kind: "linear", section: "herramienta", label: "Goma de borrar líneas", icon: "🧼", color: "#e0e0e0", help: "Clic donde empieza y clic donde termina el tramo SIN línea blanca de borde. Clic sobre el borde de un lado borra ese lado; clic en el medio del asfalto borra los dos." });
CATALOG.push({ type: "nokerb", kind: "linear", section: "herramienta", label: "Goma de borrar pianos", icon: "🧽", color: "#ff5252", help: "Clic donde empieza y clic donde termina el tramo SIN piano. Clic sobre el piano de un lado borra ese lado; clic en el medio del asfalto borra los dos." });

export const catalog = (t: string) => CATALOG.find((c) => c.type === t)!;

export const PIT_WIDTH = 10;

/** Distancia lateral (desde el eje) del centro de la calle de boxes, con rampas de entrada y salida. */
export function pitLateral(s: number, total: number, offset: number, edge: number): number {
  const minLat = edge + PIT_WIDTH / 2;
  const full = Math.max(minLat, offset);
  const ramp = Math.min(90, total / 3);
  const t = Math.min(s, total - s) / ramp;
  const k = Math.max(0, Math.min(1, t));
  return minLat + (full - minLat) * k * k * (3 - 2 * k);
}

/** Todos los puntos del mapa que usa la decoración (calles, muros, zonas y objetos sueltos): el terreno tiene que cubrirlos. */
export function decoExtent(deco: DecoItem[]): LatLng[] {
  const out: LatLng[] = [];
  for (const d of deco) {
    if (d.kind === "path" || d.kind === "wall") out.push(...d.pts);
    else if (d.kind === "zone") out.push(...d.poly);
    else if (d.kind === "point") out.push({ lat: d.lat, lng: d.lng });
  }
  return out;
}
