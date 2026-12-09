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
// ---- Google Agenda + Meet (nos dois sentidos) ----
async function gToken(): Promise<string | null> {
  if (!env("GOOGLE_CLIENT_ID") || !env("GOOGLE_CLIENT_SECRET")) return null;
  const { data } = await admin.from("google_auth").select("refresh_token").eq("id", 1).maybeSingle();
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
// Garante que a sessão tem um evento no Google Agenda da psicóloga.
// Online: o evento já nasce com link do Meet (só a psicóloga vê).
// convidar=true (sessão paga): o paciente entra como convidado e recebe o convite do Google.
async function garantirEvento(s: Any, pac: Any, convidar: boolean, tk?: string | null): Promise<string | null> {
  // Regra da Agda: o paciente nunca recebe o convite do Google com o link; ele só vê o link pelo app,
  // 15 minutos antes e com o pagamento confirmado. Cada sessão tem a sua própria sala do Meet.
  convidar = false;
  const { data: ex } = await admin.from("salas").select("*").eq("session_id", s.id).maybeSingle();
  tk = tk ?? await gToken();
  const H = { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" };
  if (ex?.event_id) {
    if (tk && convidar && !ex.convidado && pac?.email) {
      const r = await fetch(`${GCAL}/${ex.event_id}?sendUpdates=all`, { method: "PATCH", headers: H,
        body: JSON.stringify({ attendees: [{ email: pac.email, displayName: pac.nome || undefined }] }) });
      if (r.ok) await admin.from("salas").update({ convidado: true }).eq("session_id", s.id); else console.log("Google convite", await r.text());
    }
    return ex.url || null;
  }
  if (!tk) return null;
  const online = s.modo === "online";
  const ini = new Date(s.inicio), fim = new Date(ini.getTime() + (s.dur || 50) * 60000);
  const comConvite = convidar && !!pac?.email;
  const body: Any = {
    summary: `Sessão · ${String(pac?.nome || "Paciente").split(" ")[0]}`,
    description: `Sessão ${online ? "online" : "presencial"}. Criada pelo app Paz na Psicologia.`,
    start: { dateTime: ini.toISOString() }, end: { dateTime: fim.toISOString() },
    visibility: "private", guestsCanSeeOtherGuests: false, guestsCanInviteOthers: false,
    extendedProperties: { private: { paz_sessao: String(s.id) } },
  };
  if (online) body.conferenceData = { createRequest: { requestId: String(s.id), conferenceSolutionKey: { type: "hangoutsMeet" } } };
  if (comConvite) body.attendees = [{ email: pac.email, displayName: pac.nome || undefined }];
  const r = await fetch(`${GCAL}?conferenceDataVersion=1&sendUpdates=${comConvite ? "all" : "none"}`, { method: "POST", headers: H, body: JSON.stringify(body) });
  const ev = await r.json();
  if (!r.ok) { console.log("Google Agenda", ev); return null; }
  let url: string | undefined = ev.hangoutLink;
  for (let i = 0; online && i < 4 && !url; i++) {
    await new Promise((ok) => setTimeout(ok, 1500));
    url = (await (await fetch(`${GCAL}/${ev.id}`, { headers: H })).json()).hangoutLink;
  }
  await admin.from("salas").upsert({ session_id: s.id, url: url || null, event_id: ev.id, inicio: s.inicio, convidado: comConvite });
  return url || null;
}
const garantirMeet = garantirEvento;
// Sincroniza nos dois sentidos:
//  app → Google: toda sessão futura vira evento; canceladas somem; remarcadas mudam de horário; pagas convidam o paciente.
//  Google → app: compromissos dela no Google bloqueiam esses horários no app (tabela google_busy).
async function sincronizarGoogle(): Promise<Any> {
  const tk = await gToken();
  if (!tk) return { google: false };
  const H = { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" };
  let removidos = 0, movidos = 0, criados = 0;
  const { data: ss } = await admin.from("salas").select("*, sessions(inicio,dur,status)");
  for (const x of ss || []) {
    const s = x.sessions;
    if (!s || ["cancelada", "remarcada"].includes(s.status)) {
      if (x.event_id) await fetch(`${GCAL}/${x.event_id}?sendUpdates=all`, { method: "DELETE", headers: H });
      await admin.from("salas").delete().eq("session_id", x.session_id); removidos++;
    } else if (x.inicio && x.event_id && new Date(x.inicio).getTime() !== new Date(s.inicio).getTime()) {
      const ini = new Date(s.inicio), fim = new Date(ini.getTime() + (s.dur || 50) * 60000);
      const r = await fetch(`${GCAL}/${x.event_id}?sendUpdates=all`, { method: "PATCH", headers: H, body: JSON.stringify({ start: { dateTime: ini.toISOString() }, end: { dateTime: fim.toISOString() } }) });
      if (r.ok) { await admin.from("salas").update({ inicio: s.inicio }).eq("session_id", x.session_id); movidos++; }
    }
  }
  const agora = Date.now(), ate = agora + 60 * 864e5;
  const { data: fut } = await admin.from("sessions").select("*, patients(nome,email)").eq("tipo", "sessao")
    .in("status", ["agendada", "confirmada"]).gte("inicio", new Date(agora - 3600000).toISOString()).lte("inicio", new Date(ate).toISOString());
  const { data: tem } = await admin.from("salas").select("session_id,convidado");
  const mapa = new Map((tem || []).map((x: Any) => [x.session_id, x]));
  for (const s of fut || []) {
    const pago = s.pago || s.pag_metodo === "isento";
    const ja: Any = mapa.get(s.id);
    if (!ja || (pago && !ja.convidado && s.patients?.email)) { try { await garantirEvento(s, s.patients, pago, tk); criados++; } catch (e) { console.log("Google evento", e); } }
  }
  // Google → app
  const { data: nossos } = await admin.from("salas").select("event_id");
  const ids = new Set((nossos || []).map((x: Any) => x.event_id));
  const q = new URLSearchParams({ timeMin: new Date(agora).toISOString(), timeMax: new Date(ate).toISOString(), singleEvents: "true", maxResults: "2500", orderBy: "startTime" });
  const r = await fetch(`${GCAL}?${q}`, { headers: H });
  const j = await r.json();
  if (!r.ok) { console.log("Google leitura", j); return { google: true, removidos, movidos, criados, ocupados: null }; }
  const st = await cfg();
  const dia = (d: string) => new Date(`${d}T00:00:00${st?.tz === "America/Sao_Paulo" ? "-03:00" : "Z"}`).toISOString();
  const busy = (j.items || []).filter((e: Any) => e.status !== "cancelled" && e.transparency !== "transparent" && !ids.has(e.id) && !e.extendedProperties?.private?.paz_sessao)
    .map((e: Any) => ({ inicio: e.start?.dateTime || dia(e.start?.date), fim: e.end?.dateTime || dia(e.end?.date) }))
    .filter((b: Any) => b.inicio && b.fim);
  await admin.from("google_busy").delete().gte("id", 0);
  if (busy.length) await admin.from("google_busy").insert(busy);
  return { google: true, removidos, movidos, criados, ocupados: busy.length };
}
// Libera a sala de vídeo: psicóloga sempre; paciente só com pagamento confirmado e no horário.
handler(async (req) => {
  const me = await who(req);
  if (!me) return json({ erro: "Não autenticado" }, 401);
  const { session_id } = await req.json();
  const { data: s } = await admin.from("sessions").select("*, patients(nome,email)").eq("id", session_id).maybeSingle();
  if (!s || s.tipo !== "sessao") return json({ erro: "Sessão não encontrada" }, 404);
  const isPsi = me.role === "psicologo";
  const isPac = me.role === "paciente" && s.patient_id === me.patient_id;
  if (!isPsi && !isPac) return json({ erro: "Sem permissão" }, 403);
  if (s.status === "cancelada") return json({ bloqueado: true, motivo: "cancelada", texto: "Esta sessão foi cancelada." });
  const ini = new Date(s.inicio).getTime(), fim = ini + (s.dur || 50) * 60000, now = Date.now();
  if (isPac) {
    if (!s.pago && s.pag_metodo !== "isento") return json({ bloqueado: true, motivo: "pagamento", texto: "A sala é liberada assim que o pagamento é confirmado." });
    if (now < ini - 15 * 60000) return json({ bloqueado: true, motivo: "cedo", abre: new Date(ini - 15 * 60000).toISOString(), texto: "A sala abre 15 minutos antes do horário." });
    if (now > fim + 30 * 60000) return json({ bloqueado: true, motivo: "encerrada", texto: "O horário desta sessão já terminou." });
  }
  const st = await cfg();
  if ((st?.sala_provedor || "meet") === "meet") {
    const pago = s.pago || s.pag_metodo === "isento";
    const url = await garantirMeet(s, s.patients, pago);
    if (url) return json({ provedor: "meet", url });
  }
  const nomeUser = isPsi ? "Psicóloga" : String(s.patients?.nome || "Paciente").split(" ")[0];
  const key = env("DAILY_API_KEY");
  const dom = env("DAILY_DOMAIN").replace(/^https?:\/\//, "").replace(/\.daily\.co.*$/, "").replace(/\/.*$/, "");
  if (!key || !dom) {
    let room = s.room_name;
    if (!room || !room.startsWith("sereno-")) {
      room = "sereno-" + crypto.randomUUID();
      await admin.from("sessions").update({ room_name: room }).eq("id", s.id);
    }
    return json({ provedor: "jitsi", url: `https://meet.jit.si/${room}` });
  }
  const H = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  const name = "s" + String(s.id).replace(/-/g, "");
  const g = await fetch(`https://api.daily.co/v1/rooms/${name}`, { headers: H });
  if (g.status === 404) {
    const c = await fetch("https://api.daily.co/v1/rooms", {
      method: "POST", headers: H,
      body: JSON.stringify({ name, privacy: "private", properties: { exp: Math.floor((fim + 3 * 3600000) / 1000), enable_chat: true, enable_prejoin_ui: true } }),
    });
    if (!c.ok) { console.log("Daily sala", await c.text()); return json({ erro: "Não foi possível criar a sala de vídeo" }, 502); }
  } else if (!g.ok) { console.log("Daily", await g.text()); return json({ erro: "Erro no serviço de vídeo" }, 502); }
  const exp = isPsi ? Math.floor(Math.max(fim + 3 * 3600000, now + 3 * 3600000) / 1000) : Math.floor((fim + 30 * 60000) / 1000);
  const t = await fetch("https://api.daily.co/v1/meeting-tokens", {
    method: "POST", headers: H,
    body: JSON.stringify({ properties: { room_name: name, is_owner: isPsi, user_name: nomeUser, exp, eject_at_token_exp: !isPsi } }),
  });
  const td = await t.json();
  if (!t.ok) { console.log("Daily token", td); return json({ erro: "Erro ao gerar o acesso à sala" }, 502); }
  if (s.room_name !== name) await admin.from("sessions").update({ room_name: name }).eq("id", s.id);
  return json({ provedor: "daily", url: `https://${dom}.daily.co/${name}?t=${td.token}` });
});
