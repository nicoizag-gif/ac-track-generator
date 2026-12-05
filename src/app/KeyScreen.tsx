// Pantalla "Ingresá tu llave de acceso" (cuenta sin acceso vigente).
import { useEffect, useState } from "react";
import acLogo from "../assets/ac-track-generator.webp";
import rusrLogo from "../assets/rio-uruguay-sim-racing.webp";
import { getClient, getSettings, redeemKey, type AppSettings } from "./cloud";

export default function KeyScreen({ email, expiredAt, onGranted }: { email: string; expiredAt: string | null; onGranted: () => void }) {
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<{ text: string; ok?: boolean } | null>(
    expiredAt ? { text: `Tu acceso venció el ${new Date(expiredAt).toLocaleDateString("es-AR")}. Ingresá una llave nueva para seguir.` } : null
  );
  const [busy, setBusy] = useState(false);
  const [cfg, setCfg] = useState<AppSettings | null>(null);

  useEffect(() => {
    getSettings().then(setCfg).catch(() => {});
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await redeemKey(code);
      if (!r.ok) setMsg({ text: r.error ?? "No se pudo activar la llave." });
      else {
        setMsg({ ok: true, text: r.expires_at ? `¡Listo! Acceso activado hasta el ${new Date(r.expires_at).toLocaleDateString("es-AR")}.` : "¡Listo! Acceso activado." });
        setTimeout(onGranted, 900);
      }
    } catch (err) {
      setMsg({ text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const waText = encodeURIComponent(`Hola! Quiero una llave para AC Track Generator. Mi cuenta: ${email}`);

  return (
    <div className="gate">
      <form className="gatecard" onSubmit={submit}>
        <img className="gatelogo" src={acLogo} alt="AC Track Generator by Río Uruguay Sim Racing" />
        <h2>Ingresá tu llave de acceso</h2>
        <input
          required
          placeholder="RUSR-XXXX-XXXX-XXXX"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          className="keyinput"
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" className="primary" disabled={busy}>{busy ? "Verificando…" : "Activar"}</button>
        {msg && <p className={msg.ok ? "gateok" : "gateerr"}>{msg.text}</p>}
        <div className="buykey">
          <p>
            ¿No tenés llave? <b>Solicitala por {cfg?.price_text ?? "…"}</b>
          </p>
          {cfg?.message && <p className="hint">{cfg.message}</p>}
          <div className="btns">
            {cfg?.instagram && (
              <a className="ig" href={`https://ig.me/m/${cfg.instagram}`} target="_blank" rel="noreferrer">📷 Pedirla por Instagram</a>
            )}
            {cfg?.whatsapp && (
              <a className="wa" href={`https://wa.me/${cfg.whatsapp}?text=${waText}`} target="_blank" rel="noreferrer">💬 Pedirla por WhatsApp</a>
            )}
          </div>
        </div>
        <p className="hint center">Entraste como {email} · <button type="button" className="link" onClick={() => getClient()?.auth.signOut()}>salir</button></p>
        <img className="gatebrand" src={rusrLogo} alt="Río Uruguay Sim Racing" />
      </form>
    </div>
  );
}
