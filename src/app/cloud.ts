// Cuentas (mail + contraseña) y sincronización de circuitos con Supabase.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const CFG_KEY = "ac-trackgen-cloud";

export interface CloudConfig {
  url: string;
  anonKey: string;
}

/** Configuración: la que viene compilada (variables VITE_) o la que se cargó a mano en la app. */
export function loadConfig(): CloudConfig | null {
  const envUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (envUrl && envKey) return { url: envUrl, anonKey: envKey };
  try {
    const c = JSON.parse(localStorage.getItem(CFG_KEY) ?? "null");
    if (c?.url && c?.anonKey) return c;
  } catch {
    /* nada */
  }
  return null;
}

export function saveConfig(c: CloudConfig | null) {
  try {
    if (c) localStorage.setItem(CFG_KEY, JSON.stringify(c));
    else localStorage.removeItem(CFG_KEY);
  } catch {
    /* nada */
  }
  client = null;
}

let client: SupabaseClient | null = null;
export function getClient(): SupabaseClient | null {
  if (client) return client;
  const c = loadConfig();
  if (!c) return null;
  client = createClient(c.url, c.anonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "ac-trackgen-auth" } });
  return client;
}

export interface RemoteRow {
  id: string;
  name: string | null;
  data: Record<string, unknown>;
  updated: number;
  deleted: boolean;
}

const TABLE = "track_projects";

export async function fetchAll(): Promise<RemoteRow[]> {
  const sb = getClient()!;
  const { data, error } = await sb.from(TABLE).select("id,name,data,updated,deleted");
  if (error) throw new Error(traducir(error.message));
  return (data ?? []) as RemoteRow[];
}

export async function upsertRows(rows: { id: string; name: string | null; data: unknown; updated: number; deleted: boolean }[]) {
  if (!rows.length) return;
  const sb = getClient()!;
  const { error } = await sb.from(TABLE).upsert(rows, { onConflict: "user_id,id" });
  if (error) throw new Error(traducir(error.message));
}

/** Mensajes de error de Supabase en criollo. */
export function traducir(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes("invalid login credentials")) return "Mail o contraseña incorrectos.";
  if (m.includes("email not confirmed")) return "Todavía no confirmaste el mail: revisá tu casilla (y el spam) y tocá el link.";
  if (m.includes("user already registered")) return "Ya existe una cuenta con ese mail. Probá con Entrar.";
  if (m.includes("password should be at least")) return "La contraseña tiene que tener al menos 6 caracteres.";
  if (m.includes("unable to validate email") || m.includes("invalid format")) return "Ese mail no parece válido.";
  if (m.includes("rate limit")) return "Demasiados intentos seguidos. Esperá un minuto y probá de nuevo.";
  if (m.includes("failed to fetch") || m.includes("networkerror")) return "No hay conexión con el servidor. Revisá internet o la configuración del servidor.";
  if (m.includes("relation") && m.includes("does not exist")) return "Falta crear la tabla en Supabase (el script schema.sql).";
  return msg;
}

// ---------------- Llaves de acceso ----------------
export interface AccessInfo {
  access: boolean;
  admin: boolean;
  expires_at: string | null;
}
export interface AppSettings {
  price_text: string;
  instagram: string;
  whatsapp: string;
  message: string;
}
export interface KeyRow {
  id: string;
  code: string;
  note: string;
  valid_days: number | null;
  created_at: string;
  revoked: boolean;
  redeemed_at: string | null;
  redeemed_email: string | null;
  expires_at: string | null;
}

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await getClient()!.rpc(fn, args);
  if (error) throw new Error(traducir(error.message));
  return data as T;
}

export const myAccess = () => rpc<AccessInfo>("my_access");
export const redeemKey = (code: string) => rpc<{ ok: boolean; error?: string; expires_at?: string | null }>("redeem_key", { p_code: code });
export const adminListKeys = () => rpc<KeyRow[]>("admin_list_keys");
export const adminCreateKeys = (count: number, note: string, validDays: number | null) =>
  rpc<KeyRow[]>("admin_create_keys", { p_count: count, p_note: note, p_valid_days: validDays });
export const adminRevokeKey = (id: string, revoked: boolean) => rpc<void>("admin_revoke_key", { p_id: id, p_revoked: revoked });
export const adminUpdateSettings = (s: AppSettings) =>
  rpc<void>("admin_update_settings", { p_price: s.price_text, p_instagram: s.instagram, p_whatsapp: s.whatsapp, p_message: s.message });

export async function getSettings(): Promise<AppSettings> {
  const { data, error } = await getClient()!.from("app_settings").select("price_text,instagram,whatsapp,message").eq("id", 1).single();
  if (error) throw new Error(traducir(error.message));
  return data as AppSettings;
}
