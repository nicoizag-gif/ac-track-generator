// Editor de publicidad: subir una imagen o escribir un texto, para carteles y paredones.
import { useRef, useState } from "react";
import type { AdSpec } from "../core/deco";

const FONT = "900 {px}px 'Arial Black', Impact, 'Helvetica Neue', Arial, sans-serif";
const font = (px: number) => FONT.replace("{px}", String(px));

/** Cartel: 7,8 × 2,3 m → imagen 512 × 151. */
const BB_W = 512, BB_H = 151;

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}

/** Arma la imagen (PNG data URL) a partir de un texto. */
export function renderText(text: string, fg: string, bg: string, kind: "billboard" | "wall" | "arch"): { img: string; aspect: number } {
  const t = text.trim() || " ";
  if (kind !== "wall") {
    const [c, g] = canvas(BB_W, BB_H);
    g.fillStyle = bg;
    g.fillRect(0, 0, BB_W, BB_H);
    let px = 110;
    g.font = font(px);
    while (px > 18 && g.measureText(t).width > BB_W - 40) g.font = font((px -= 4));
    g.fillStyle = fg;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(t, BB_W / 2, BB_H / 2 + px * 0.05);
    return { img: c.toDataURL("image/png"), aspect: BB_W / BB_H };
  }
  // paredón: franja de 128 px de alto, se repite a lo largo del muro
  const H = 128;
  let px = 84;
  const [, m] = canvas(1, 1);
  m.font = font(px);
  let tw = m.measureText(t).width;
  if (tw > 1800) { px = Math.floor((px * 1800) / tw); m.font = font(px); tw = m.measureText(t).width; }
  const W = Math.ceil(tw + H * 0.8); // margen a los costados
  const [c, g] = canvas(W, H);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.font = font(px);
  g.fillStyle = fg;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(t, W / 2, H / 2 + px * 0.05);
  return { img: c.toDataURL("image/png"), aspect: W / H };
}

/** Ajusta una imagen subida al formato del cartel o del paredón. */
function renderImage(img: HTMLImageElement, kind: "billboard" | "wall" | "arch"): { img: string; aspect: number } {
  if (kind !== "wall") {
    const [c, g] = canvas(BB_W, BB_H);
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, BB_W, BB_H);
    const s = Math.min(BB_W / img.width, BB_H / img.height);
    const w = img.width * s, h = img.height * s;
    g.drawImage(img, (BB_W - w) / 2, (BB_H - h) / 2, w, h);
    return { img: c.toDataURL("image/png"), aspect: BB_W / BB_H };
  }
  const H = 160;
  const s = H / img.height;
  const w = Math.max(16, Math.min(1400, Math.round(img.width * s)));
  const pad = Math.round(H * 0.25);
  const [c, g] = canvas(w + pad * 2, H);
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, w + pad * 2, H);
  g.drawImage(img, pad, 0, w, H);
  return { img: c.toDataURL("image/png"), aspect: (w + pad * 2) / H };
}

export function AdEditor({ spec, kind, onChange, trackSide = null }: { spec?: AdSpec; kind: "billboard" | "wall" | "arch"; onChange: (s: AdSpec | undefined) => void; trackSide?: "a" | "b" | null }) {
  const file = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState("");
  const mode = spec?.mode ?? null;
  const fg = spec?.fg ?? "#ffffff", bg = spec?.bg ?? "#1565c0";

  const setText = (patch: Partial<AdSpec>) => {
    const next: AdSpec = { ...spec, mode: "text", text: spec?.text ?? "", fg, bg, ...patch };
    if (next.text?.trim()) Object.assign(next, renderText(next.text, next.fg!, next.bg!, kind));
    else { next.img = undefined; next.aspect = undefined; }
    onChange(next);
  };

  const onFile = (f?: File) => {
    if (!f) return;
    setErr("");
    if (!f.type.startsWith("image/")) return setErr("Ese archivo no es una imagen.");
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      onChange({ ...spec, mode: "image", text: undefined, ...renderImage(img, kind) });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => setErr("No pude abrir esa imagen. Probá con un JPG o PNG.");
    img.src = url;
  };

  return (
    <div className="adeditor">
      <b>{kind === "billboard" ? "Publicidad del cartel" : kind === "arch" ? "Logo del arco" : "Publicidad o texto en el paredón"}</b>
      <div className="btns">
        <button className={mode === "image" ? "on" : ""} onClick={() => file.current?.click()}>🖼 Subir imagen</button>
        <button className={mode === "text" ? "on" : ""} onClick={() => setText({})}>🔤 Escribir texto</button>
        {spec && <button onClick={() => onChange(undefined)}>✖ Quitar</button>}
      </div>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
      {mode === "text" && (
        <>
          <input type="text" placeholder={kind === "wall" ? "Ej: CONCEPCIÓN DEL URUGUAY" : "Ej: RÍO URUGUAY SIM RACING"} value={spec?.text ?? ""} maxLength={60} onChange={(e) => setText({ text: e.target.value })} autoFocus />
          <div className="btns">
            <label className="color">Letras <input type="color" value={fg} onChange={(e) => setText({ fg: e.target.value })} /></label>
            <label className="color">Fondo <input type="color" value={bg} onChange={(e) => setText({ bg: e.target.value })} /></label>
          </div>
        </>
      )}
      {spec?.img && <img className="adthumb" src={spec.img} alt="vista previa" />}
      {err && <p className="hint err">{err}</p>}
      {kind === "wall" && spec?.img && (() => {
        const place = (patch: Partial<AdSpec>) => onChange({ ...spec, ...patch });
        const sides: [AdSpec["side"], string][] = trackSide
          ? [["both", "Los dos lados"], [trackSide, "Lado de la pista"], [trackSide === "a" ? "b" : "a", "Lado de afuera"]]
          : [["both", "Los dos lados"], ["a", "Un lado"], ["b", "El otro lado"]];
        return (
          <>
            <label className="check">
              <input type="checkbox" checked={!!spec.repeat} onChange={(e) => place({ repeat: e.target.checked })} /> Repetir a lo largo de todo el muro
            </label>
            {!spec.repeat && (
              <label className="row">
                <span>Dónde va</span>
                <input type="range" min={0} max={1} step={0.01} value={spec.pos ?? 0.5} onChange={(e) => place({ pos: +e.target.value })} />
                <b>{Math.round((spec.pos ?? 0.5) * 100)}%</b>
              </label>
            )}
            <div className="btns">
              <span>Se ve de:</span>
              {sides.map(([v, l]) => (
                <button key={l} className={(spec.side ?? "both") === v ? "on" : ""} onClick={() => place({ side: v })}>{l}</button>
              ))}
            </div>
          </>
        );
      })()}
      <p className="hint">
        {kind === "arch"
          ? "El logo va arriba del arco, de los dos lados. Conviene una imagen apaisada (unas 3,5 veces más ancha que alta)."
          : kind === "billboard"
          ? "La imagen se ajusta al cartel (7,8 × 2,3 m). Conviene que sea apaisada, unas 3,5 veces más ancha que alta."
          : spec?.img
            ? spec.repeat
              ? "Se repite en todo el muro. Generá de nuevo para verlo en 3D."
              : "En el mapa está marcada en rojo y blanco: arrastrá el 🪧 por el muro o usá la barra para ubicarla (0% = donde empezaste a dibujar el muro). Generá de nuevo para verlo en 3D."
            : "Escribí un texto o subí una imagen. Va pintado una sola vez y vos elegís dónde."}
      </p>
    </div>
  );
}
