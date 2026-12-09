// Plataforma Paz na Psicologia — várias psicólogas; tudo filtrado pelo consultório (clinica_id).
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
function handler(fn: (req: Request) => Promise<Response>) {
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
    try { return await fn(req); } catch (e) {
      console.error(e);
      return json({ erro: String((e as Error)?.message || e) }, 500);
    }
  });
}
async function cfg(cid: string): Promise<Any> {
  const { data } = await admin.from("settings").select("*").eq("clinica_id", cid).single();
  return data;
}
const appUrl = (st: Any) => (env("APP_URL") || st?.app_url || "").replace(/\/$/, "");
// Calendário privado de cada consultório (assinar no Google Agenda / Apple Calendário).
handler(async (req) => {
  const tk = new URL(req.url).searchParams.get("token") || "";
  if (!/^[0-9a-f-]{36}$/i.test(tk)) return new Response("Não autorizado", { status: 401 });
  const { data: st } = await admin.from("settings").select("*").eq("ics_token", tk).maybeSingle();
  if (!st) return new Response("Não autorizado", { status: 401 });
  const { data } = await admin.from("sessions").select("id,inicio,dur,modo,status,tipo,titulo, patients(nome)").eq("clinica_id", st.clinica_id)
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
    L.push("BEGIN:VEVENT", `UID:${s.id}@paz`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(a)}`, `DTEND:${f(b)}`,
      `SUMMARY:${clean(titulo)}`, `DESCRIPTION:${clean(`${s.modo} · ${s.status}`)}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + clean(titulo), "TRIGGER:-PT30M", "END:VALARM", "END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return new Response(L.join("\r\n"), { headers: { ...cors, "Content-Type": "text/calendar; charset=utf-8" } });
});
