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
function emailHtml(st: Any, titulo: string, corpo: string, botao?: { texto: string; url: string }) {
  const marca = esc(st?.app_nome || "Consultório");
  const prof = esc([st?.nome, st?.crp].filter(Boolean).join(" · "));
  return `<!doctype html><html><body style="margin:0;background:#f3eef0;font-family:Urbanist,Segoe UI,Helvetica,Arial,sans-serif;color:#1f2619">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:24px;padding:36px 32px;border:1px solid #ead9df">
<tr><td style="font-size:15px;font-weight:700;color:#7a1f3d;letter-spacing:-.01em">${marca}</td></tr>
<tr><td style="padding-top:18px;font-size:24px;font-weight:700;line-height:1.25">${esc(titulo)}</td></tr>
<tr><td style="padding-top:14px;font-size:16px;line-height:1.6;color:#3a4232">${corpo}</td></tr>
${botao ? `<tr><td style="padding-top:26px"><a href="${esc(botao.url)}" style="display:inline-block;background:#7a1f3d;color:#ffffff;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:999px">${esc(botao.texto)}</a></td></tr>` : ""}
<tr><td style="padding-top:30px;font-size:13px;color:#7a8270;border-top:1px solid #f3eef0">${prof}<br>Mensagem automática. Por sigilo, nenhuma informação clínica é enviada por e-mail.</td></tr>
</table></td></tr></table></body></html>`;
}
async function sendEmail(to: string | null | undefined, subject: string, html: string, attachments?: Any[]) {
  const key = env("RESEND_API_KEY");
  if (!key || !to) { console.log("[e-mail não enviado: Resend não configurado ou sem destinatário]", to, subject); return false; }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env("EMAIL_FROM") || "Consultório <onboarding@resend.dev>", to: [to], subject, html, attachments }),
  });
  if (!r.ok) console.log("Resend", r.status, await r.text());
  return r.ok;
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
// ---- fim do trecho comum ----
// ---- Google Meet (trecho comum) ----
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
// Cria (uma vez) o evento no Google Agenda da psicóloga com link do Meet.
// convidar=true só depois do pagamento: aí o paciente entra como convidado e recebe o convite do Google.
async function garantirMeet(s: Any, pac: Any, convidar: boolean): Promise<string | null> {
  const { data: ex } = await admin.from("salas").select("*").eq("session_id", s.id).maybeSingle();
  const tk = await gToken();
  if (ex?.url) {
    if (tk && ex.event_id && convidar && !ex.convidado && pac?.email) {
      const r = await fetch(`${GCAL}/${ex.event_id}?sendUpdates=all`, {
        method: "PATCH", headers: { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" },
        body: JSON.stringify({ attendees: [{ email: pac.email, displayName: pac.nome || undefined }] }),
      });
      if (r.ok) await admin.from("salas").update({ convidado: true }).eq("session_id", s.id); else console.log("Google convite", await r.text());
    }
    return ex.url;
  }
  if (!tk) return null;
  const ini = new Date(s.inicio), fim = new Date(ini.getTime() + (s.dur || 50) * 60000);
  const comConvite = convidar && !!pac?.email;
  const body: Any = {
    summary: `Sessão · ${String(pac?.nome || "Paciente").split(" ")[0]}`,
    description: "Sessão online. Criada pelo app do consultório.",
    start: { dateTime: ini.toISOString() }, end: { dateTime: fim.toISOString() },
    visibility: "private", guestsCanSeeOtherGuests: false, guestsCanInviteOthers: false,
    conferenceData: { createRequest: { requestId: String(s.id), conferenceSolutionKey: { type: "hangoutsMeet" } } },
  };
  if (comConvite) body.attendees = [{ email: pac.email, displayName: pac.nome || undefined }];
  const H = { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" };
  const r = await fetch(`${GCAL}?conferenceDataVersion=1&sendUpdates=${comConvite ? "all" : "none"}`, { method: "POST", headers: H, body: JSON.stringify(body) });
  const ev = await r.json();
  if (!r.ok) { console.log("Google Agenda", ev); return null; }
  let url: string | undefined = ev.hangoutLink;
  for (let i = 0; i < 4 && !url; i++) {
    await new Promise((ok) => setTimeout(ok, 1500));
    const g = await (await fetch(`${GCAL}/${ev.id}`, { headers: H })).json();
    url = g.hangoutLink;
  }
  if (!url) return null;
  await admin.from("salas").upsert({ session_id: s.id, url, event_id: ev.id, inicio: s.inicio, convidado: comConvite });
  return url;
}
// Mantém o Google Agenda igual ao app: apaga salas de sessões canceladas e move as remarcadas.
async function sincronizarMeet() {
  const tk = await gToken();
  if (!tk) return 0;
  const { data: ss } = await admin.from("salas").select("*, sessions(inicio,dur,status)");
  let n = 0;
  for (const x of ss || []) {
    const s = x.sessions, H = { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" };
    if (!s || ["cancelada", "remarcada"].includes(s.status)) {
      if (x.event_id) await fetch(`${GCAL}/${x.event_id}?sendUpdates=all`, { method: "DELETE", headers: H });
      await admin.from("salas").delete().eq("session_id", x.session_id); n++;
    } else if (x.inicio && new Date(x.inicio).getTime() !== new Date(s.inicio).getTime() && x.event_id) {
      const ini = new Date(s.inicio), fim = new Date(ini.getTime() + (s.dur || 50) * 60000);
      const r = await fetch(`${GCAL}/${x.event_id}?sendUpdates=all`, { method: "PATCH", headers: H, body: JSON.stringify({ start: { dateTime: ini.toISOString() }, end: { dateTime: fim.toISOString() } }) });
      if (r.ok) { await admin.from("salas").update({ inicio: s.inicio }).eq("session_id", x.session_id); n++; }
    }
  }
  return n;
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
