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
const brl = (n: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(n) || 0);
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
function quando(iso: string, tz = "America/Sao_Paulo") {
  return new Date(iso).toLocaleString("pt-BR", { timeZone: tz, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}
const curto = (iso: string, tz = "America/Sao_Paulo") => new Date(iso).toLocaleString("pt-BR", { timeZone: tz, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(".", "");
const primeiro = (n: unknown) => String(n ?? "").trim().split(" ")[0] || "tudo bem";
const nomePsi = (st: Any) => String(st?.nome || "sua psicóloga");
async function psiEmail(cid: string): Promise<string | null> {
  const { data } = await admin.from("profiles").select("email").eq("role", "psicologo").eq("clinica_id", cid).limit(1).maybeSingle();
  return data?.email || null;
}
function emailHtml(st: Any, titulo: string, corpo: string, botao?: { texto: string; url: string }) {
  const marca = esc(st?.app_nome || "Consultório");
  const prof = esc([st?.nome, st?.crp].filter(Boolean).join(" · "));
  return `<!doctype html><html><body style="margin:0;background:#f4f0fc;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#09031c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px;padding:36px 32px;border:1px solid #ece7f7">
<tr><td style="font-size:15px;font-weight:700;color:#43257a">${marca}</td></tr>
<tr><td style="padding-top:18px;font-size:24px;font-weight:700;line-height:1.25">${esc(titulo)}</td></tr>
<tr><td style="padding-top:14px;font-size:16px;line-height:1.6;color:#3d3850">${corpo}</td></tr>
${botao ? `<tr><td style="padding-top:26px"><a href="${esc(botao.url)}" style="display:inline-block;background:#905df4;color:#ffffff;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:6px">${esc(botao.texto)}</a></td></tr>` : ""}
<tr><td style="padding-top:30px;font-size:13px;color:#76767b;border-top:1px solid #f2f0f7">${prof}<br>Mensagem automática. Por sigilo, nenhuma informação clínica é enviada por e-mail.</td></tr>
</table></td></tr></table></body></html>`;
}
async function sendEmail(to: string | null | undefined, subject: string, html: string) {
  const key = env("RESEND_API_KEY");
  if (!key || !to) { console.log("[e-mail não enviado: Resend não configurado ou sem destinatário]", to, subject); return false; }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env("EMAIL_FROM") || "Paz na Psicologia <onboarding@resend.dev>", to: [to], subject, html }),
  });
  if (!r.ok) console.log("Resend", r.status, await r.text());
  return r.ok;
}
// Chaves do Mercado Pago do consultório (cada psicóloga recebe na própria conta)
async function mpChaves(cid: string): Promise<{ token: string; segredo: string }> {
  const { data } = await admin.from("clinica_segredos").select("*").eq("clinica_id", cid).maybeSingle();
  if (data?.mp_access_token) return { token: data.mp_access_token, segredo: data.mp_webhook_secret || "" };
  const { data: s1 } = await admin.from("settings").select("clinica_id").eq("id", 1).maybeSingle();
  if (s1?.clinica_id === cid) return { token: env("MP_ACCESS_TOKEN"), segredo: env("MP_WEBHOOK_SECRET") };
  return { token: "", segredo: "" };
}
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
// ---- WhatsApp (um número da plataforma; o nome da psicóloga vai no texto) ----
const waNum = (t: unknown) => { let d = String(t ?? "").replace(/\D/g, ""); if (!d) return ""; if (d.length <= 11) d = "55" + d; return d; };
const waLigado = () => !!(env("WA_TOKEN") && env("WA_PHONE_ID"));
async function waEnviar(corpo: Any): Promise<[boolean, string]> {
  const r = await fetch(`https://graph.facebook.com/v22.0/${env("WA_PHONE_ID")}/messages`, {
    method: "POST", headers: { Authorization: `Bearer ${env("WA_TOKEN")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", ...corpo }),
  });
  const t = await r.text();
  if (!r.ok) console.log("WhatsApp", r.status, t);
  return [r.ok, t.slice(0, 500)];
}
async function waModelo(tel: unknown, nome: string, params: string[], opts: { clinica: string; sessao?: string; paciente?: string; rapidos?: string[] }) {
  const para = waNum(tel);
  if (!waLigado() || !para) return false;
  const comps: Any[] = [{ type: "body", parameters: params.map((t) => ({ type: "text", text: String(t) })) }];
  (opts.rapidos || []).forEach((p, i) => comps.push({ type: "button", sub_type: "quick_reply", index: String(i), parameters: [{ type: "payload", payload: p }] }));
  const [ok, resp] = await waEnviar({ to: para, type: "template", template: { name: nome, language: { code: "pt_BR" }, components: comps } });
  await admin.from("wa_log").insert({ clinica_id: opts.clinica, session_id: opts.sessao || null, patient_id: opts.paciente || null, tipo: nome, para, ok, resposta: resp });
  return ok;
}
// Aviso do Mercado Pago: confere a assinatura do consultório (?c=) e marca as sessões como pagas.
async function hmacHex(secret: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
handler(async (req) => {
  const u = new URL(req.url);
  let body: Any = {};
  try { body = await req.json(); } catch { /* aviso sem corpo */ }
  const tipo = body.type || u.searchParams.get("type") || u.searchParams.get("topic");
  const dataId = String(body?.data?.id ?? u.searchParams.get("data.id") ?? u.searchParams.get("id") ?? "");
  if (tipo !== "payment" || !dataId) return json({ ok: true, ignorado: true });
  let cid = u.searchParams.get("c") || "";
  if (!cid) { const { data: s1 } = await admin.from("settings").select("clinica_id").eq("id", 1).maybeSingle(); cid = s1?.clinica_id || ""; }
  if (!/^[0-9a-f-]{36}$/i.test(cid)) return json({ erro: "Consultório inválido" }, 400);
  const { token, segredo } = await mpChaves(cid);
  if (!token) return json({ erro: "Mercado Pago não configurado" }, 500);
  if (segredo) {
    const sig = req.headers.get("x-signature") || "";
    const rid = req.headers.get("x-request-id") || "";
    const parts = Object.fromEntries(sig.split(",").map((p) => p.trim().split("=").map((x) => x.trim())));
    const id = /^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId;
    let manifest = `id:${id};`;
    if (rid) manifest += `request-id:${rid};`;
    manifest += `ts:${parts.ts};`;
    if ((await hmacHex(segredo, manifest)) !== parts.v1) return json({ erro: "Assinatura inválida" }, 401);
  }
  const r = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(dataId)}`, { headers: { Authorization: `Bearer ${token}` } });
  const p = await r.json();
  if (!r.ok) return json({ erro: "Pagamento não encontrado" }, 404);
  if (p.status !== "approved") return json({ ok: true, status: p.status });
  const ids = String(p.external_reference || "").split(",").filter(Boolean);
  if (!ids.length) return json({ ok: true, semReferencia: true });
  const metodo = p.payment_method_id === "pix" ? "pix" : p.payment_type_id === "credit_card" ? "cartao" : (p.payment_type_id || "mercadopago");
  const { data: up } = await admin.from("sessions")
    .update({ pago: true, pago_em: p.date_approved || new Date().toISOString(), pag_metodo: metodo, mp_payment_id: String(p.id) })
    .in("id", ids).eq("clinica_id", cid).eq("pago", false).select("*, patients(nome,email,tel)");
  await admin.from("pix_charges").update({ status: "pago" }).eq("mp_payment_id", String(p.id)).eq("clinica_id", cid);
  await admin.from("sessions").update({ status: "confirmada" }).in("id", ids).eq("clinica_id", cid).eq("status", "agendada");
  if (up?.length) {
    const st = await cfg(cid);
    const pac = up[0].patients;
    for (const x of up) { try { await garantirEvento(x, pac); } catch (e) { console.log("Google", e); } }
    if (st.whatsapp_ativo !== false) await waModelo(pac?.tel, "pagamento_confirmado", [primeiro(pac?.nome), up.map((s: Any) => curto(s.inicio, st.tz)).join(", ")], { clinica: cid, sessao: up[0].id, paciente: up[0].patient_id });
    const total = up.reduce((a: number, s: Any) => a + Number(s.valor), 0);
    const url = appUrl(st);
    await sendEmail(pac?.email, "Pagamento confirmado", emailHtml(st, "Recebemos seu pagamento",
      `Obrigada, ${esc(primeiro(pac?.nome))}! Confirmamos o pagamento de <b>${brl(total)}</b> referente a ${up.map((s: Any) => esc(quando(s.inicio, st.tz))).join("; ")}. A sala é liberada no app 15 minutos antes da sessão.`,
      url ? { texto: "Abrir o app", url: `${url}/#meus` } : undefined));
    await sendEmail(await psiEmail(cid), `Pagamento recebido: ${String(pac?.nome || "")}`, emailHtml(st, "Pagamento recebido",
      `<b>${esc(pac?.nome)}</b> pagou <b>${brl(total)}</b> (${esc(metodo)}). ${up.length === 1 ? "A sessão" : "As sessões"} de ${up.map((s: Any) => esc(quando(s.inicio, st.tz))).join("; ")} ${up.length === 1 ? "está confirmada" : "estão confirmadas"} na agenda.`,
      url ? { texto: "Ver agenda", url: `${url}/#agenda` } : undefined));
  }
  return json({ ok: true, atualizadas: up?.length || 0 });
});
