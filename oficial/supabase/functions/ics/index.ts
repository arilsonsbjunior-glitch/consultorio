// ---- trecho comum (igual em todas as funções) ----
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const env = (k: string) => Deno.env.get(k) ?? "";
const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

// deno-lint-ignore no-explicit-any
type Any = any;

async function who(req: Request): Promise<Any | null> {
  const t = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!t) return null;
  const { data } = await admin.auth.getUser(t);
  if (!data?.user) return null;
  const { data: p } = await admin.from("profiles").select("*").eq("id", data.user.id).maybeSingle();
  return p;
}
async function cfg(): Promise<Any> {
  const { data } = await admin.from("settings").select("*").eq("id", 1).single();
  return data;
}
const appUrl = (st: Any) => (env("APP_URL") || st?.app_url || "").replace(/\/$/, "");
const brl = (n: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(n) || 0);
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
function quando(iso: string, tz = "America/Sao_Paulo") {
  return new Date(iso).toLocaleString("pt-BR", {
    timeZone: tz, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
  });
}

function handler(fn: (req: Request) => Promise<Response>) {
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
    try { return await fn(req); } catch (e) {
      console.error(e);
      return json({ erro: String((e as Error)?.message || e) }, 500);
    }
  });
}
// Calendário privado (assinar no Google Agenda / Apple Calendário). Publicar SEM verificação de JWT.
handler(async (req) => {
  const tk = new URL(req.url).searchParams.get("token") || "";
  const st = await cfg();
  if (!tk || tk !== st.ics_token) return new Response("Não autorizado", { status: 401 });
  const { data } = await admin.from("sessions").select("id,inicio,dur,modo,status,tipo,titulo, patients(nome)")
    .neq("status", "cancelada").gte("inicio", new Date(Date.now() - 60 * 86400000).toISOString())
    .lte("inicio", new Date(Date.now() + 365 * 86400000).toISOString());
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const clean = (s: string) => s.replace(/[\\,;]/g, " ").replace(/\n/g, " ");
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Paz na Psicologia//Agenda//PT", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:" + clean(st.app_nome || "Consultório"), "X-WR-TIMEZONE:" + st.tz];
  for (const s of data || []) {
    const a = new Date(s.inicio), b = new Date(a.getTime() + (s.dur || 50) * 60000);
    const nome = String(s.patients?.nome || "Paciente").split(" ").map((w: string, i: number) => (i ? w[0] + "." : w)).join(" ");
    const titulo = s.tipo === "bloqueio" ? (s.titulo || "Horário bloqueado") : `Sessão — ${nome}`;
    L.push("BEGIN:VEVENT", `UID:${s.id}@sereno`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(a)}`, `DTEND:${f(b)}`,
      `SUMMARY:${clean(titulo)}`, `DESCRIPTION:${clean(`${s.modo} · ${s.status}`)}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + clean(titulo), "TRIGGER:-PT30M", "END:VALARM", "END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return new Response(L.join("\r\n"), { headers: { ...cors, "Content-Type": "text/calendar; charset=utf-8" } });
});
