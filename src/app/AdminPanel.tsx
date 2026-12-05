// Panel del administrador: llaves de acceso, precio y contactos.
import { useEffect, useState } from "react";
import { adminCreateKeys, adminListKeys, adminRevokeKey, adminUpdateSettings, getSettings, type AppSettings, type KeyRow } from "./cloud";

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString("es-AR") : "");

export default function AdminPanel({ onClose }: { onClose: () => void }) {
  const [keys, setKeys] = useState<KeyRow[]>([]);
  const [cfg, setCfg] = useState<AppSettings | null>(null);
  const [count, setCount] = useState(1);
  const [note, setNote] = useState("");
  const [validity, setValidity] = useState<"forever" | "days">("forever");
  const [days, setDays] = useState(30);
  const [fresh, setFresh] = useState<string[]>([]);
  const [msg, setMsg] = useState("");
  const [filter, setFilter] = useState("");

  const reload = () => adminListKeys().then(setKeys).catch((e) => setMsg((e as Error).message));
  useEffect(() => {
    reload();
    getSettings().then(setCfg).catch(() => {});
  }, []);

  async function create() {
    setMsg("");
    try {
      const rows = await adminCreateKeys(count, note.trim(), validity === "forever" ? null : days);
      setFresh(rows.map((r) => r.code));
      setNote("");
      reload();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  async function toggle(k: KeyRow) {
    if (!k.revoked && k.redeemed_email && !confirm(`¿Anular la llave de ${k.redeemed_email}? Pierde el acceso en el momento.`)) return;
    await adminRevokeKey(k.id, !k.revoked).catch((e) => setMsg((e as Error).message));
    reload();
  }

  async function saveCfg() {
    if (!cfg) return;
    try {
      await adminUpdateSettings(cfg);
      setCfg(await getSettings());
      setMsg("✔ Configuración guardada.");
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => setMsg(`✔ Copiado: ${t.split("\n")[0]}${t.includes("\n") ? "…" : ""}`));

  const status = (k: KeyRow) => {
    if (k.revoked) return <span className="st off">Anulada</span>;
    if (!k.redeemed_email) return <span className="st new">Sin usar</span>;
    const expired = k.expires_at && new Date(k.expires_at) < new Date();
    return <span className={`st ${expired ? "off" : "on"}`}>{k.redeemed_email}{k.expires_at ? ` · ${expired ? "venció" : "hasta"} ${fmt(k.expires_at)}` : ""}</span>;
  };

  const shown = keys.filter((k) => !filter || `${k.code} ${k.note} ${k.redeemed_email ?? ""}`.toLowerCase().includes(filter.toLowerCase()));
  const stats = { total: keys.length, used: keys.filter((k) => k.redeemed_email && !k.revoked).length, free: keys.filter((k) => !k.redeemed_email && !k.revoked).length };

  return (
    <div className="admin">
      <div className="adminhead">
        <h2>🔑 Llaves de acceso</h2>
        <button onClick={onClose}>✕ Cerrar</button>
      </div>
      {msg && <p className="status">{msg}</p>}

      <section>
        <h3>Generar llaves</h3>
        <div className="grid2">
          <label>Cantidad<input type="number" min={1} max={50} value={count} onChange={(e) => setCount(Math.max(1, Math.min(50, +e.target.value)))} /></label>
          <label>Nota (para quién)<input placeholder="ej: Juan – pagó transferencia" value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <label>Duración
            <select value={validity} onChange={(e) => setValidity(e.target.value as "forever" | "days")}>
              <option value="forever">Para siempre</option>
              <option value="days">Por días (préstamo / prueba)</option>
            </select>
          </label>
          {validity === "days" && <label>Días desde que la activa<input type="number" min={1} value={days} onChange={(e) => setDays(Math.max(1, +e.target.value))} /></label>}
        </div>
        <button className="primary" onClick={create}>Generar {count > 1 ? `${count} llaves` : "llave"}</button>
        {fresh.length > 0 && (
          <div className="fresh">
            <p>Llaves nuevas, listas para mandar:</p>
            {fresh.map((c) => (
              <div key={c} className="keyline"><code>{c}</code><button onClick={() => copy(c)}>Copiar</button></div>
            ))}
            {fresh.length > 1 && <button onClick={() => copy(fresh.join("\n"))}>Copiar todas</button>}
          </div>
        )}
      </section>

      <section>
        <h3>Todas las llaves <small>({stats.total} · {stats.used} en uso · {stats.free} sin usar)</small></h3>
        <input className="filter" placeholder="Buscar por llave, nota o mail" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <table className="keys">
          <thead><tr><th>Llave</th><th>Nota</th><th>Duración</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {shown.map((k) => (
              <tr key={k.id} className={k.revoked ? "dim" : ""}>
                <td><code>{k.code}</code></td>
                <td>{k.note}</td>
                <td>{k.valid_days ? `${k.valid_days} días` : "Para siempre"}</td>
                <td>{status(k)}</td>
                <td className="acts">
                  <button onClick={() => copy(k.code)}>Copiar</button>
                  <button onClick={() => toggle(k)}>{k.revoked ? "Reactivar" : "Anular"}</button>
                </td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={5} className="hint">Todavía no hay llaves.</td></tr>}
          </tbody>
        </table>
      </section>

      {cfg && (
        <section>
          <h3>Lo que ve quien no tiene llave</h3>
          <div className="grid2">
            <label>Precio (texto)<input value={cfg.price_text} onChange={(e) => setCfg({ ...cfg, price_text: e.target.value })} /></label>
            <label>Instagram (usuario, sin @)<input placeholder="riouruguaysimracing" value={cfg.instagram} onChange={(e) => setCfg({ ...cfg, instagram: e.target.value })} /></label>
            <label>WhatsApp (con código de país)<input placeholder="5491112345678" value={cfg.whatsapp} onChange={(e) => setCfg({ ...cfg, whatsapp: e.target.value })} /></label>
            <label>Mensaje<input value={cfg.message} onChange={(e) => setCfg({ ...cfg, message: e.target.value })} /></label>
          </div>
          <p className="hint">Si dejás Instagram o WhatsApp vacío, ese botón no aparece.</p>
          <button onClick={saveCfg}>Guardar</button>
        </section>
      )}
    </div>
  );
}
