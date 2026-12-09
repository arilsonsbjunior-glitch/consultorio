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
// Avisos por e-mail e WhatsApp disparados pelo app + situação das integrações do consultório.
handler(async (req) => {
  const me = await who(req);
  if (!me || !me.clinica_id) return json({ erro: "Não autenticado" }, 401);
  const { tipo, patient_id, session_id } = await req.json();
  const cid = me.clinica_id;
  const st = await cfg(cid);
  const url = appUrl(st);
  const staff = ehEquipe(me, cid);
  const sessao = async () => {
    const { data: s } = await admin.from("sessions").select("*, patients(nome,email,tel)").eq("id", session_id).eq("clinica_id", cid).maybeSingle();
    return s && (staff || s.patient_id === me.patient_id) ? s : null;
  };
  if (tipo === "remarcacao") {
    const s = await sessao();
    if (!s) return json({ erro: "Sessão não encontrada" }, 404);
    await sendEmail(await psiEmail(cid), `Sessão remarcada: ${String(s.patients?.nome || "")}`, emailHtml(st, "Sessão remarcada pelo paciente",
      `<b>${esc(s.patients?.nome)}</b> remarcou a sessão para <b>${esc(quando(s.inicio, st.tz))}</b>. Esta foi a remarcação permitida pelo app.`,
      url ? { texto: "Ver na agenda", url: `${url}/#agenda` } : undefined));
    const ok = await sendEmail(s.patients?.email, "Sessão remarcada", emailHtml(st, "Sua sessão foi remarcada",
      `Olá, ${esc(primeiro(s.patients?.nome))}! Sua sessão agora é <b>${esc(quando(s.inicio, st.tz))}</b>. Lembrete: cada sessão pode ser remarcada só uma vez pelo app.`,
      url ? { texto: "Abrir o app", url: `${url}/#meus` } : undefined));
    return json({ enviado: ok });
  }
  if (tipo === "agendamento") {
    const s = await sessao();
    if (!s) return json({ erro: "Sessão não encontrada" }, 404);
    const prazo = new Date(new Date(s.inicio).getTime() - (st.prazo_pagamento_h || 24) * 3600000);
    const prazoTxt = esc(quando(prazo.toISOString(), st.tz));
    const pagoOk = s.pago || s.pag_metodo === "isento";
    const okPac = await sendEmail(s.patients?.email, "Sessão reservada", emailHtml(st, "Seu horário está reservado",
      `Olá, ${esc(primeiro(s.patients?.nome))}! Reservamos sua sessão com ${esc(nomePsi(st))} em <b>${esc(quando(s.inicio, st.tz))}</b>.` +
      (pagoOk ? "" : `<br><br>Para confirmar, faça o pagamento até <b>${prazoTxt}</b>.${st.cancelar_sem_pagamento ? " Se o pagamento não for feito até lá, o horário volta a ficar livre." : ""} O link da sala é liberado depois do pagamento.`),
      url ? { texto: pagoOk ? "Abrir o app" : "Pagar agora", url: `${url}/#meus` } : undefined));
    if (me.role === "paciente") {
      await sendEmail(await psiEmail(cid), `Novo agendamento: ${String(s.patients?.nome || "")}`, emailHtml(st, "Novo agendamento pelo app",
        `<b>${esc(s.patients?.nome)}</b> reservou <b>${esc(quando(s.inicio, st.tz))}</b> (${esc(s.modo)}).<br>Situação: ${pagoOk ? "pago" : `aguardando pagamento até ${prazoTxt}`}.`,
        url ? { texto: "Ver na agenda", url: `${url}/#agenda` } : undefined));
    }
    let wa = false;
    if (!pagoOk && st.whatsapp_ativo !== false) wa = await waModelo(s.patients?.tel, "sessao_reservada", [primeiro(s.patients?.nome), nomePsi(st), curto(s.inicio, st.tz), curto(prazo.toISOString(), st.tz)], { clinica: cid, sessao: s.id, paciente: s.patient_id });
    return json({ enviado: okPac, whatsapp: wa });
  }
  if (!staff) return json({ erro: "Sem permissão" }, 403);
  if (tipo === "pago") {
    const s = await sessao();
    if (!s?.pago) return json({ erro: "Sessão ainda não está paga" }, 400);
    try { await garantirEvento(s, s.patients); } catch (e) { console.log("Google", e); }
    const okm = await sendEmail(s.patients?.email, "Pagamento confirmado", emailHtml(st, "Recebemos seu pagamento",
      `Obrigada, ${esc(primeiro(s.patients?.nome))}! Sua sessão de <b>${esc(quando(s.inicio, st.tz))}</b> está garantida. No horário, abra o app e toque em <b>Entrar na sala</b> (ela abre 15 minutos antes).`,
      url ? { texto: "Abrir o app", url: `${url}/#meus` } : undefined));
    const wa = st.whatsapp_ativo !== false ? await waModelo(s.patients?.tel, "pagamento_confirmado", [primeiro(s.patients?.nome), curto(s.inicio, st.tz)], { clinica: cid, sessao: s.id, paciente: s.patient_id }) : false;
    return json({ enviado: okm, whatsapp: wa });
  }
  if (tipo === "boas_vindas") {
    const { data: p } = await admin.from("patients").select("id,nome,tel").eq("id", patient_id).eq("clinica_id", cid).maybeSingle();
    if (!p) return json({ erro: "Paciente não encontrado" }, 404);
    const wa = st.whatsapp_ativo !== false ? await waModelo(p.tel, "boas_vindas", [primeiro(p.nome), nomePsi(st)], { clinica: cid, paciente: p.id }) : false;
    return json({ whatsapp: wa });
  }
  if (tipo === "status") {
    const mp = await mpChaves(cid);
    return json({
      resend: !!env("RESEND_API_KEY"), mercadopago: !!mp.token, webhook: !!mp.segredo, daily: false,
      google: !!env("GOOGLE_CLIENT_ID") && !!env("GOOGLE_CLIENT_SECRET"), google_conta: !!(await gToken(cid)), whatsapp: waLigado(), mp: !!mp.token, cron: true, app_url: url,
    });
  }
  if ((tipo === "escala" || tipo === "anamnese") && me.role !== "psicologo") return json({ erro: "Sem permissão" }, 403);
  const { data: p } = await admin.from("patients").select("nome,email").eq("id", patient_id).eq("clinica_id", cid).maybeSingle();
  if (!p) return json({ erro: "Paciente não encontrado" }, 404);
  const M: Record<string, [string, string]> = {
    escala: ["Um questionário para você responder", `${nomePsi(st)} enviou um breve questionário. Ele leva poucos minutos e ajuda a acompanhar sua evolução.`],
    anamnese: ["Ficha inicial para preencher", `Antes de começarmos, ${nomePsi(st)} pede que você preencha a ficha inicial (anamnese). Suas respostas ficam protegidas e só ela tem acesso.`],
    documento: ["Um novo documento para você", `${nomePsi(st)} compartilhou um novo documento com você no app.`],
  };
  const m = M[tipo];
  if (!m) return json({ erro: "Tipo de aviso inválido" }, 400);
  const ok = await sendEmail(p.email, m[0], emailHtml(st, m[0], `Olá, ${esc(primeiro(p.nome))}! ${esc(m[1])}`,
    url ? { texto: "Abrir o app", url: `${url}/#pedidos` } : undefined));
  return json({ enviado: ok });
});
