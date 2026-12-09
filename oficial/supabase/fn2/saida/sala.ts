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
async function who(req: Request): Promise<Any | null> {
  const t = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!t) return null;
  const { data } = await admin.auth.getUser(t);
  if (!data?.user) return null;
  const { data: p } = await admin.from("profiles").select("*").eq("id", data.user.id).maybeSingle();
  if (!p) return null;
  if (p.clinica_id) {
    const { data: c } = await admin.from("clinicas").select("status").eq("id", p.clinica_id).maybeSingle();
    if (c?.status !== "ativa") return null;
  }
  return p;
}
const ehEquipe = (me: Any, cid: string) => ["psicologo", "secretaria"].includes(me.role) && me.clinica_id === cid;
const brl = (n: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(n) || 0);
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
function quando(iso: string, tz = "America/Sao_Paulo") {
  return new Date(iso).toLocaleString("pt-BR", { timeZone: tz, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}
const curto = (iso: string, tz = "America/Sao_Paulo") => new Date(iso).toLocaleString("pt-BR", { timeZone: tz, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(".", "");
const primeiro = (n: unknown) => String(n ?? "").trim().split(" ")[0] || "tudo bem";
const nomePsi = (st: Any) => String(st?.nome || "sua psicóloga");
// ---- Google Agenda + Meet (conta Google de cada psicóloga) ----
async function gToken(cid: string): Promise<string | null> {
  if (!env("GOOGLE_CLIENT_ID") || !env("GOOGLE_CLIENT_SECRET")) return null;
  const { data } = await admin.from("google_auth").select("refresh_token").eq("clinica_id", cid).maybeSingle();
  if (!data?.refresh_token) return null;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"), refresh_token: data.refresh_token, grant_type: "refresh_token" }),
  });
  const j = await r.json();
  if (!r.ok) { console.log("Google token", j); return null; }
  return j.access_token;
}
const GCAL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
// Cada sessão tem o seu evento e a sua sala do Meet. O paciente nunca é convidado pelo Google:
// o link só aparece para ele no app, 15 minutos antes e com o pagamento confirmado.
async function garantirEvento(s: Any, pac: Any, tk?: string | null): Promise<string | null> {
  const { data: ex } = await admin.from("salas").select("*").eq("session_id", s.id).maybeSingle();
  if (ex?.event_id) return ex.url || null;
  tk = tk ?? await gToken(s.clinica_id);
  if (!tk) return null;
  const H = { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" };
  const online = s.modo === "online";
  const ini = new Date(s.inicio), fim = new Date(ini.getTime() + (s.dur || 50) * 60000);
  const body: Any = {
    summary: `Sessão · ${primeiro(pac?.nome || "Paciente")}`,
    description: `Sessão ${online ? "online" : "presencial"}. Criada pelo app Paz na Psicologia.`,
    start: { dateTime: ini.toISOString() }, end: { dateTime: fim.toISOString() },
    visibility: "private", guestsCanSeeOtherGuests: false, guestsCanInviteOthers: false,
    extendedProperties: { private: { paz_sessao: String(s.id) } },
  };
  if (online) body.conferenceData = { createRequest: { requestId: String(s.id), conferenceSolutionKey: { type: "hangoutsMeet" } } };
  const r = await fetch(`${GCAL}?conferenceDataVersion=1&sendUpdates=none`, { method: "POST", headers: H, body: JSON.stringify(body) });
  const ev = await r.json();
  if (!r.ok) { console.log("Google Agenda", ev); return null; }
  let url: string | undefined = ev.hangoutLink;
  for (let i = 0; online && i < 4 && !url; i++) {
    await new Promise((ok) => setTimeout(ok, 1500));
    url = (await (await fetch(`${GCAL}/${ev.id}`, { headers: H })).json()).hangoutLink;
  }
  await admin.from("salas").upsert({ session_id: s.id, url: url || null, event_id: ev.id, inicio: s.inicio, convidado: false });
  return url || null;
}
// Sala de vídeo: psicóloga do consultório sempre; paciente só com pagamento confirmado e a partir de 15 minutos antes.
// Cada sessão tem a sua sala (Google Meet da psicóloga, ou Jitsi quando o Google não está conectado).
handler(async (req) => {
  const me = await who(req);
  if (!me) return json({ erro: "Não autenticado" }, 401);
  const { session_id } = await req.json();
  const { data: s } = await admin.from("sessions").select("*, patients(nome,email)").eq("id", session_id).maybeSingle();
  if (!s || s.tipo !== "sessao") return json({ erro: "Sessão não encontrada" }, 404);
  const isPsi = me.role === "psicologo" && me.clinica_id === s.clinica_id;
  const isPac = me.role === "paciente" && s.patient_id === me.patient_id;
  if (!isPsi && !isPac) return json({ erro: "Sem permissão" }, 403);
  if (s.status === "cancelada") return json({ bloqueado: true, motivo: "cancelada", texto: "Esta sessão foi cancelada." });
  if (s.modo === "presencial") return json({ bloqueado: true, motivo: "presencial", texto: "Esta sessão é presencial." });
  const ini = new Date(s.inicio).getTime(), fim = ini + (s.dur || 50) * 60000, now = Date.now();
  if (isPac) {
    if (!s.pago && s.pag_metodo !== "isento") return json({ bloqueado: true, motivo: "pagamento", texto: "A sala é liberada assim que o pagamento é confirmado." });
    if (now < ini - 15 * 60000) return json({ bloqueado: true, motivo: "cedo", abre: new Date(ini - 15 * 60000).toISOString(), texto: "A sala abre 15 minutos antes do horário." });
    if (now > fim + 30 * 60000) return json({ bloqueado: true, motivo: "encerrada", texto: "O horário desta sessão já terminou." });
  }
  const st = await cfg(s.clinica_id);
  if ((st?.sala_provedor || "meet") === "meet") {
    const url = await garantirEvento(s, s.patients);
    if (url) return json({ provedor: "meet", url });
  }
  let room = s.room_name;
  if (!room || !room.startsWith("paz-")) {
    room = "paz-" + crypto.randomUUID();
    await admin.from("sessions").update({ room_name: room }).eq("id", s.id);
  }
  return json({ provedor: "jitsi", url: `https://meet.jit.si/${room}` });
});
