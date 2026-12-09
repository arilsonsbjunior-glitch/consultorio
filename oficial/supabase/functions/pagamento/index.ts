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
// Cria o link de pagamento (Mercado Pago Checkout Pro: Pix e cartão) para uma ou mais sessões.
handler(async (req) => {
  const me = await who(req);
  if (!me) return json({ erro: "Não autenticado" }, 401);
  const { session_ids, enviar_email } = await req.json();
  if (!Array.isArray(session_ids) || !session_ids.length) return json({ erro: "Nenhuma sessão selecionada" }, 400);
  const { data: ss } = await admin.from("sessions").select("*, patients(id,nome,email)").in("id", session_ids);
  if (!ss?.length) return json({ erro: "Sessões não encontradas" }, 404);
  const staff = me.role === "psicologo" || me.role === "secretaria";
  if (!staff && ss.some((s: Any) => s.patient_id !== me.patient_id)) return json({ erro: "Sem permissão" }, 403);
  const abertas = ss.filter((s: Any) => !s.pago && s.pag_metodo !== "isento" && s.status !== "cancelada" && s.tipo === "sessao");
  if (!abertas.length) return json({ erro: "Essas sessões já estão pagas" }, 400);
  if (new Set(abertas.map((s: Any) => s.patient_id)).size > 1) return json({ erro: "Selecione sessões de um único paciente" }, 400);
  const st = await cfg();
  const url = appUrl(st);
  const pac = abertas[0].patients;
  const token = env("MP_ACCESS_TOKEN");
  if (!token) return json({ erro: "Pagamento online ainda não configurado. Use o Pix informado pela psicóloga.", pix: st.pix || null }, 400);
  const pref: Any = {
    items: abertas.map((s: Any) => ({
      id: s.id,
      title: `Sessão de psicoterapia — ${new Date(s.inicio).toLocaleDateString("pt-BR", { timeZone: st.tz })}`,
      quantity: 1, unit_price: Number(s.valor), currency_id: "BRL",
    })),
    external_reference: abertas.map((s: Any) => s.id).join(","),
    notification_url: `${env("SUPABASE_URL")}/functions/v1/mp-webhook`,
    statement_descriptor: String(st.app_nome || "PSICOLOGIA").slice(0, 13),
  };
  if (pac?.email) pref.payer = { email: pac.email };
  if (url) { pref.back_urls = { success: `${url}/#pagamentos`, pending: `${url}/#pagamentos`, failure: `${url}/#pagamentos` }; pref.auto_return = "approved"; }
  const r = await fetch("https://api.mercadopago.com/checkout/preferences", {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(pref),
  });
  const d = await r.json();
  if (!r.ok) { console.log("Mercado Pago", r.status, d); return json({ erro: "O Mercado Pago recusou a cobrança. Confira as credenciais." }, 502); }
  let enviado = false;
  if (enviar_email && staff) {
    const total = abertas.reduce((a: number, s: Any) => a + Number(s.valor), 0);
    const ref = abertas.length === 1 ? `sua sessão de ${esc(quando(abertas[0].inicio, st.tz))}` : `${abertas.length} sessões`;
    enviado = await sendEmail(pac?.email, `Pagamento da sessão — ${brl(total)}`, emailHtml(st, "Link de pagamento",
      `Olá, ${esc(String(pac?.nome || "").split(" ")[0])}! Segue o link para o pagamento de ${ref}, no valor de <b>${brl(total)}</b>. Você pode pagar com Pix ou cartão.`,
      { texto: "Pagar agora", url: d.init_point }));
  }
  return json({ url: d.init_point, enviado });
});
