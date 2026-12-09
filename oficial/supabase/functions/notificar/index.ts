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
// ---- WhatsApp (API oficial da Meta) ----
// Fica desligado até existirem os segredos WA_TOKEN e WA_PHONE_ID.
// Modelos de mensagem (criar e aprovar no WhatsApp Manager, idioma Português (BR)):
//  sessao_reservada     {{1}} nome, {{2}} psicóloga, {{3}} data/hora, {{4}} prazo   + botão de link "Pagar agora"
//  pagamento_confirmado {{1}} nome, {{2}} data/hora                                  + botão de link "Abrir app"
//  lembrete_sessao      {{1}} nome, {{2}} psicóloga, {{3}} data/hora                 + botões rápidos "Confirmar" e "Cancelar"
//  lembrete_pagamento   {{1}} nome, {{2}} data/hora, {{3}} prazo                     + botão de link "Pagar agora"
//  boas_vindas          {{1}} nome, {{2}} psicóloga                                  + botão de link "Abrir o app"
//    Texto sugerido: "Olá, {{1}}! Seja bem-vindo(a). {{2}} cadastrou você no app do consultório, onde você
//    agenda suas sessões, faz o pagamento e entra na sala online. Para entrar, toque no botão abaixo e use
//    o seu e-mail; você recebe um link de acesso, sem senha."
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
async function waModelo(tel: unknown, nome: string, params: string[], opts: { sessao?: string; paciente?: string; rapidos?: string[] } = {}) {
  const para = waNum(tel);
  if (!waLigado() || !para) return false;
  const comps: Any[] = [{ type: "body", parameters: params.map((t) => ({ type: "text", text: String(t) })) }];
  (opts.rapidos || []).forEach((p, i) => comps.push({ type: "button", sub_type: "quick_reply", index: String(i), parameters: [{ type: "payload", payload: p }] }));
  const [ok, resp] = await waEnviar({ to: para, type: "template", template: { name: nome, language: { code: "pt_BR" }, components: comps } });
  await admin.from("wa_log").insert({ session_id: opts.sessao || null, patient_id: opts.paciente || null, tipo: nome, para, ok, resposta: resp });
  return ok;
}
async function waTexto(tel: unknown, texto: string) {
  const para = waNum(tel);
  if (!waLigado() || !para) return false;
  const [ok] = await waEnviar({ to: para, type: "text", text: { body: texto } });
  return ok;
}
const curto = (iso: string, tz = "America/Sao_Paulo") => new Date(iso).toLocaleString("pt-BR", { timeZone: tz, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(".", "");
const nomePsi = (st: Any) => String(st?.nome || "sua psicóloga");
const primeiro = (n: unknown) => String(n ?? "").trim().split(" ")[0] || "tudo bem";
// Avisos por e-mail disparados pela equipe + status das integrações.
handler(async (req) => {
  const me = await who(req);
  if (!me) return json({ erro: "Não autenticado" }, 401);
  const { tipo, patient_id, session_id } = await req.json();
  const st = await cfg();
  if (tipo === "remarcacao") {
    const { data: s } = await admin.from("sessions").select("*, patients(nome,email)").eq("id", session_id).maybeSingle();
    if (!s || (me.role === "paciente" && s.patient_id !== me.patient_id)) return json({ erro: "Sessão não encontrada" }, 404);
    const url = appUrl(st);
    const { data: psi } = await admin.from("profiles").select("email").eq("role", "psicologo").limit(1).maybeSingle();
    await sendEmail(psi?.email, `Sessão remarcada: ${String(s.patients?.nome || "")}`, emailHtml(st, "Sessão remarcada pelo paciente",
      `<b>${esc(s.patients?.nome)}</b> remarcou a sessão para <b>${esc(quando(s.inicio, st.tz))}</b>. Esta foi a remarcação permitida pelo portal.`,
      url ? { texto: "Ver na agenda", url: `${url}/#agenda` } : undefined));
    const ok = await sendEmail(s.patients?.email, "Sessão remarcada", emailHtml(st, "Sua sessão foi remarcada",
      `Olá, ${esc(String(s.patients?.nome || "").split(" ")[0])}! Sua sessão agora é <b>${esc(quando(s.inicio, st.tz))}</b>. Lembrete: cada sessão pode ser remarcada só uma vez pelo portal.`,
      url ? { texto: "Abrir meu portal", url: `${url}/#sessoes` } : undefined));
    return json({ enviado: ok });
  }
  if (tipo === "agendamento") {
    // chamado pelo portal logo depois que o paciente reserva um horário
    const { data: s } = await admin.from("sessions").select("*, patients(nome,email,tel)").eq("id", session_id).maybeSingle();
    if (!s || (me.role === "paciente" && s.patient_id !== me.patient_id)) return json({ erro: "Sessão não encontrada" }, 404);
    const url = appUrl(st);
    const prazo = new Date(new Date(s.inicio).getTime() - (st.prazo_pagamento_h || 24) * 3600000);
    const prazoTxt = esc(quando(prazo.toISOString(), st.tz));
    const nome = esc(String(s.patients?.nome || "").split(" ")[0]);
    const pagoOk = s.pago || s.pag_metodo === "isento";
    const prazoCurto = curto(prazo.toISOString(), st.tz);
    const okPac = await sendEmail(s.patients?.email, "Sessão reservada", emailHtml(st, "Seu horário está reservado",
      `Olá, ${nome}! Reservamos sua sessão de <b>${esc(quando(s.inicio, st.tz))}</b>.` +
      (pagoOk ? "" : `<br><br>Para confirmar, faça o pagamento até <b>${prazoTxt}</b>.${st.cancelar_sem_pagamento ? " Se o pagamento não for feito até lá, o horário volta a ficar livre." : ""} O link da sala é liberado depois do pagamento.`),
      url ? { texto: pagoOk ? "Abrir meu portal" : "Pagar agora", url: `${url}/#${pagoOk ? "inicio" : "pagamentos"}` } : undefined));
    const { data: psi } = await admin.from("profiles").select("email").eq("role", "psicologo").limit(1).maybeSingle();
    await sendEmail(psi?.email, `Novo agendamento: ${String(s.patients?.nome || "")}`, emailHtml(st, "Novo agendamento pelo portal",
      `<b>${esc(s.patients?.nome)}</b> reservou <b>${esc(quando(s.inicio, st.tz))}</b> (${esc(s.modo)}).<br>Situação: ${pagoOk ? "pago" : `aguardando pagamento até ${prazoTxt}`}.`,
      url ? { texto: "Ver na agenda", url: `${url}/#agenda` } : undefined));
    let wa = false;
    if (!pagoOk && st.whatsapp_ativo !== false) wa = await waModelo(s.patients?.tel, "sessao_reservada", [primeiro(s.patients?.nome), nomePsi(st), curto(s.inicio, st.tz), prazoCurto], { sessao: s.id, paciente: s.patient_id });
    return json({ enviado: okPac, whatsapp: wa });
  }
  if (tipo === "pago") {
    if (!["psicologo", "secretaria"].includes(me.role)) return json({ erro: "Sem permissão" }, 403);
    const { data: s } = await admin.from("sessions").select("*, patients(nome,email,tel)").eq("id", session_id).maybeSingle();
    if (!s?.pago) return json({ erro: "Sessão ainda não está paga" }, 400);
    try { await garantirEvento(s, s.patients, true); } catch (e) { console.log("Google", e); }
    const url = appUrl(st);
    const okm = await sendEmail(s.patients?.email, "Pagamento confirmado", emailHtml(st, "Recebemos seu pagamento",
      `Obrigada, ${esc(primeiro(s.patients?.nome))}! Sua sessão de <b>${esc(quando(s.inicio, st.tz))}</b> está garantida. No horário, abra o app e toque em <b>Entrar na sessão</b>.`,
      url ? { texto: "Abrir o app", url: `${url}/#inicio` } : undefined));
    const wa = st.whatsapp_ativo !== false ? await waModelo(s.patients?.tel, "pagamento_confirmado", [primeiro(s.patients?.nome), curto(s.inicio, st.tz)], { sessao: s.id, paciente: s.patient_id }) : false;
    return json({ enviado: okm, whatsapp: wa });
  }
  if (!["psicologo", "secretaria"].includes(me.role)) return json({ erro: "Sem permissão" }, 403);
  if (tipo === "boas_vindas") {
    // mandado junto com o convite de acesso (que vai por e-mail): uma mensagem de boas-vindas no WhatsApp
    const { data: p } = await admin.from("patients").select("id,nome,tel").eq("id", patient_id).maybeSingle();
    if (!p) return json({ erro: "Paciente não encontrado" }, 404);
    const wa = st.whatsapp_ativo !== false ? await waModelo(p.tel, "boas_vindas", [primeiro(p.nome), nomePsi(st)], { paciente: p.id }) : false;
    return json({ whatsapp: wa });
  }
  if (tipo === "status") {
    return json({
      resend: !!env("RESEND_API_KEY"), mercadopago: !!env("MP_ACCESS_TOKEN"), webhook: !!env("MP_WEBHOOK_SECRET"),
      daily: !!env("DAILY_API_KEY") && !!env("DAILY_DOMAIN"), google: !!env("GOOGLE_CLIENT_ID") && !!env("GOOGLE_CLIENT_SECRET"), google_conta: !!(await gToken()), whatsapp: waLigado(), mp: !!env("MP_ACCESS_TOKEN"), cron: !!env("CRON_SECRET"), app_url: appUrl(st),
    });
  }
  if ((tipo === "escala" || tipo === "anamnese") && me.role !== "psicologo") return json({ erro: "Sem permissão" }, 403);
  const { data: p } = await admin.from("patients").select("nome,email").eq("id", patient_id).single();
  const url = appUrl(st);
  const M: Record<string, [string, string, string]> = {
    escala: ["Um questionário para você responder", "Sua psicóloga enviou um breve questionário. Ele leva poucos minutos e ajuda a acompanhar sua evolução.", "/#formularios"],
    anamnese: ["Ficha inicial para preencher", "Antes de começarmos, pedimos que você preencha a ficha inicial (anamnese). Suas respostas ficam protegidas e só a sua psicóloga tem acesso.", "/#formularios"],
    documento: ["Um novo documento para você", "Há um novo documento disponível no seu portal.", "/#documentos"],
  };
  const m = M[tipo];
  if (!m) return json({ erro: "Tipo de aviso inválido" }, 400);
  const ok = await sendEmail(p?.email, m[0], emailHtml(st, m[0], `Olá, ${esc(String(p?.nome || "").split(" ")[0])}! ${m[1]}`,
    url ? { texto: "Abrir meu portal", url: url + m[2] } : undefined));
  return json({ enviado: ok });
});
