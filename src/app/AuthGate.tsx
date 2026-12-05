// Pantalla de entrada: sin cuenta no se entra a la app.
import { useEffect, useState } from "react";
import App from "../App";
import acLogo from "../assets/ac-track-generator.webp";
import rusrLogo from "../assets/rio-uruguay-sim-racing.webp";
import { getClient, myAccess, traducir, type AccessInfo } from "./cloud";
import KeyScreen from "./KeyScreen";

type Mode = "in" | "up" | "forgot" | "recovery";

/** A dónde vuelve el link de los mails (sólo si la app está publicada en una web). */
const redirectTo = () => (location.protocol.startsWith("http") ? location.origin + location.pathname : undefined);

export default function AuthGate() {
  const sb = getClient();
  const [user, setUser] = useState<{ id: string; email: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<Mode>("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [msg, setMsg] = useState<{ text: string; ok?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [access, setAccess] = useState<AccessInfo | null>(null);
  const [accessErr, setAccessErr] = useState("");

  useEffect(() => {
    if (!sb) {
      setReady(true);
      return;
    }
    sb.auth.getSession().then(({ data }) => {
      const u = data.session?.user;
      setUser(u ? { id: u.id, email: u.email ?? "" } : null);
      setReady(true);
    });
    const { data: sub } = sb.auth.onAuthStateChange((ev, session) => {
      if (ev === "PASSWORD_RECOVERY") {
        setMode("recovery");
        setMsg(null);
        return;
      }
      const u = session?.user;
      setUser(u ? { id: u.id, email: u.email ?? "" } : null);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // Acceso (llave) de la cuenta que entró
  useEffect(() => {
    setAccess(null);
    setAccessErr("");
    if (!user || !sb) return;
    myAccess().then(setAccess).catch((e) => setAccessErr((e as Error).message));
  }, [user?.id]);

  const loading = <div className="gate"><div className="gatecard"><p className="hint center">Cargando…</p></div></div>;
  if (!ready) return loading;
  if (user && mode !== "recovery") {
    if (accessErr)
      return <div className="gate"><div className="gatecard"><p className="gateerr">No se pudo verificar tu acceso: {accessErr}</p><button className="primary" onClick={() => location.reload()}>Reintentar</button></div></div>;
    if (!access) return loading;
    if (!access.access) return <KeyScreen email={user.email} expiredAt={access.expires_at} onGranted={() => myAccess().then(setAccess)} />;
    return <App key={user.id} userId={user.id} isAdmin={access.admin} accessUntil={access.expires_at} />;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!sb) return;
    setMsg(null);
    if ((mode === "up" || mode === "recovery") && password !== password2) return setMsg({ text: "Las contraseñas no coinciden." });
    setBusy(true);
    try {
      if (mode === "in") {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === "up") {
        const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo() } });
        if (error) throw error;
        if (!data.session) {
          setMode("in");
          setPassword("");
          setPassword2("");
          setMsg({ ok: true, text: `Te mandamos un mail a ${email}. Tocá el link para confirmar la cuenta y después entrá acá.` });
        }
      } else if (mode === "forgot") {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() });
        if (error) throw error;
        setMsg({ ok: true, text: `Si ${email} tiene cuenta, te llegó un mail con un link para elegir una contraseña nueva.` });
      } else if (mode === "recovery") {
        const { error } = await sb.auth.updateUser({ password });
        if (error) throw error;
        setPassword("");
        setPassword2("");
        setMode("in");
        setMsg({ ok: true, text: "Contraseña cambiada. ¡Listo!" });
      }
    } catch (err) {
      setMsg({ text: traducir((err as Error).message) });
    } finally {
      setBusy(false);
    }
  }

  const title = { in: "Entrar", up: "Crear cuenta", forgot: "Recuperar contraseña", recovery: "Elegí una contraseña nueva" }[mode];

  return (
    <div className="gate">
      <form className="gatecard" onSubmit={submit}>
        <img className="gatelogo" src={acLogo} alt="AC Track Generator by Río Uruguay Sim Racing" />
        {!sb ? (
          <p className="hint">Esta versión no tiene servidor configurado.</p>
        ) : (
          <>
            {(mode === "in" || mode === "up") && (
              <div className="tabs">
                <button type="button" className={mode === "in" ? "on" : ""} onClick={() => { setMode("in"); setMsg(null); }}>Entrar</button>
                <button type="button" className={mode === "up" ? "on" : ""} onClick={() => { setMode("up"); setMsg(null); }}>Crear cuenta</button>
              </div>
            )}
            {(mode === "forgot" || mode === "recovery") && <h2>{title}</h2>}
            {mode !== "recovery" && (
              <input type="email" required placeholder="Mail" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            )}
            {mode !== "forgot" && (
              <input type="password" required minLength={6} placeholder={mode === "recovery" ? "Contraseña nueva" : "Contraseña"} autoComplete={mode === "in" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
            )}
            {(mode === "up" || mode === "recovery") && (
              <input type="password" required minLength={6} placeholder="Repetí la contraseña" autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} />
            )}
            <button type="submit" className="primary" disabled={busy}>{busy ? "Un momento…" : title}</button>
            {msg && <p className={msg.ok ? "gateok" : "gateerr"}>{msg.text}</p>}
            {mode === "in" && <button type="button" className="link" onClick={() => { setMode("forgot"); setMsg(null); }}>¿Olvidaste tu contraseña?</button>}
            {mode === "forgot" && <button type="button" className="link" onClick={() => { setMode("in"); setMsg(null); }}>← Volver a entrar</button>}
          </>
        )}
        <img className="gatebrand" src={rusrLogo} alt="Río Uruguay Sim Racing" />
      </form>
    </div>
  );
}
