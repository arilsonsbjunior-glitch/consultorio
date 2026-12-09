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
// Roda a cada 15 minutos (agendado no banco). Lembretes 24h e 1h antes + resumo diário da agenda.
// Publicar SEM verificação de JWT; protegido pelo cabeçalho x-cron-secret.
handler(async (req) => {
  const { data: ck } = await admin.from("cron_key").select("chave").eq("id", 1).maybeSingle();
  const sec = env("CRON_SECRET") || ck?.chave || "";
  if (!sec || req.headers.get("x-cron-secret") !== sec) return json({ erro: "Não autorizado" }, 401);
  const st = await cfg();
  const url = appUrl(st);
  const now = Date.now();
  let n = 0, liberadas = 0;
  // 1) Libera horários reservados pelo portal que não foram pagos dentro do prazo
  if (st.cancelar_sem_pagamento) {
    const limite = new Date(now + (st.prazo_pagamento_h || 24) * 3600000).toISOString();
    const { data: venc } = await admin.from("sessions").select("*, patients(nome,email)")
      .eq("tipo", "sessao").eq("origem", "paciente").eq("pago", false).in("status", ["agendada", "confirmada"])
      .gte("inicio", new Date(now).toISOString()).lte("inicio", limite);
    const { data: psi } = await admin.from("profiles").select("email").eq("role", "psicologo").limit(1).maybeSingle();
    for (const s of (venc || []).filter((x: Any) => x.pag_metodo !== "isento")) {
      await admin.from("sessions").update({ status: "cancelada", cancelada_por: "sem_pagamento" }).eq("id", s.id);
      liberadas++;
      await sendEmail(s.patients?.email, "Horário liberado", emailHtml(st, "Seu horário foi liberado",
        `Olá, ${esc(String(s.patients?.nome || "").split(" ")[0])}! Como o pagamento da sessão de <b>${esc(quando(s.inicio, st.tz))}</b> não foi confirmado dentro do prazo, o horário voltou a ficar disponível. Se quiser, é só reservar outro horário pelo portal.`,
        url ? { texto: "Reservar outro horário", url: `${url}/#sessoes` } : undefined));
      await sendEmail(psi?.email, `Horário liberado: ${String(s.patients?.nome || "")}`, emailHtml(st, "Horário liberado por falta de pagamento",
        `A reserva de <b>${esc(s.patients?.nome)}</b> para <b>${esc(quando(s.inicio, st.tz))}</b> foi cancelada automaticamente e o horário voltou para a agenda livre.`,
        url ? { texto: "Ver agenda", url: `${url}/#agenda` } : undefined));
    }
  }
  async function janela(campo: string, de: number, ate: number, assunto: string, txt: string) {
    const { data } = await admin.from("sessions").select("*, patients(nome,email,tel)")
      .eq("tipo", "sessao").in("status", ["agendada", "confirmada"]).eq(campo, false)
      .gte("inicio", new Date(now + de).toISOString()).lte("inicio", new Date(now + ate).toISOString());
    for (const s of data || []) {
      const p = s.patients;
      const pago = s.pago || s.pag_metodo === "isento";
      const extras = [
        s.status === "agendada" ? "Por favor, confirme sua presença no portal." : "",
        !pago ? `O pagamento ainda está em aberto. A sala online é liberada assim que ele é confirmado.${s.origem === "paciente" && st.cancelar_sem_pagamento ? ` Pague até <b>${esc(quando(new Date(new Date(s.inicio).getTime() - (st.prazo_pagamento_h || 24) * 3600000).toISOString(), st.tz))}</b> para não perder o horário.` : ""}` : "",
        s.modo === "online" ? "A sessão é online: no horário, abra o portal e toque em <b>Entrar na sessão</b>." : "A sessão é presencial.",
      ].filter(Boolean).join("<br>");
      if (campo === "lembrete24" && st.whatsapp_ativo !== false && p?.tel) {
        if (pago) await waModelo(p.tel, "lembrete_sessao", [primeiro(p.nome), nomePsi(st), curto(s.inicio, st.tz)], { sessao: s.id, paciente: s.patient_id, rapidos: [`confirmar:${s.id}`, `cancelar:${s.id}`] });
        else await waModelo(p.tel, "lembrete_pagamento", [primeiro(p.nome), curto(s.inicio, st.tz), curto(new Date(new Date(s.inicio).getTime() - (st.prazo_pagamento_h || 24) * 3600000).toISOString(), st.tz)], { sessao: s.id, paciente: s.patient_id });
      }
      const ok = await sendEmail(p?.email, assunto, emailHtml(st, assunto,
        `Olá, ${esc(String(p?.nome || "").split(" ")[0])}! ${txt} <b>${esc(quando(s.inicio, st.tz))}</b>.<br><br>${extras}`,
        url ? (pago ? { texto: "Abrir meu portal", url: `${url}/#inicio` } : { texto: "Pagar agora", url: `${url}/#pagamentos` }) : undefined));
      await admin.from("sessions").update({ [campo]: true }).eq("id", s.id);
      if (ok) n++;
    }
  }
  const pz = (st.prazo_pagamento_h || 24) * 3600000;
  await janela("lembrete24", Math.max(20 * 3600000, pz + 2 * 3600000), Math.max(24 * 3600000, pz + 30 * 3600000), "Lembrete da sua sessão", "Passando para lembrar da sua sessão:");
  await janela("lembrete1", 0, 75 * 60000, "Sua sessão começa em breve", "Sua sessão começa em breve:");

  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: st.tz });
  const hora = Number(new Date().toLocaleString("en-US", { timeZone: st.tz, hour: "2-digit", hour12: false }));
  if (st.resumo_diario && hora >= 7 && st.ultimo_resumo !== hoje) {
    const { data: psi } = await admin.from("profiles").select("email").eq("role", "psicologo").limit(1).maybeSingle();
    const { data: ss } = await admin.from("sessions").select("inicio,modo,pago,pag_metodo,tipo,titulo, patients(nome)")
      .neq("status", "cancelada").gte("inicio", new Date(now - 12 * 3600000).toISOString())
      .lte("inicio", new Date(now + 24 * 3600000).toISOString()).order("inicio");
    const doDia = (ss || []).filter((s: Any) => new Date(s.inicio).toLocaleDateString("en-CA", { timeZone: st.tz }) === hoje);
    const lista = doDia.length
      ? "<ul style='padding-left:18px;margin:0'>" + doDia.map((s: Any) =>
        `<li style='margin:6px 0'><b>${new Date(s.inicio).toLocaleTimeString("pt-BR", { timeZone: st.tz, hour: "2-digit", minute: "2-digit" })}</b> — ${esc(s.tipo === "bloqueio" ? (s.titulo || "Horário bloqueado") : s.patients?.nome)} · ${s.modo}${s.tipo === "sessao" && !s.pago && s.pag_metodo !== "isento" ? " · <span style='color:#a3641c'>pagamento em aberto</span>" : ""}</li>`).join("") + "</ul>"
      : "Nenhuma sessão na agenda de hoje.";
    await sendEmail(psi?.email, `Agenda de hoje — ${doDia.length} ${doDia.length === 1 ? "sessão" : "sessões"}`,
      emailHtml(st, "Bom dia! Esta é a sua agenda de hoje", lista, url ? { texto: "Abrir o painel", url: `${url}/#painel` } : undefined));
    await admin.from("settings").update({ ultimo_resumo: hoje }).eq("id", 1);
  }
  // Google Meet: salas para sessões online já pagas da próxima semana + sincronia de canceladas/remarcadas
  let google: Any = null;
  try { google = await sincronizarGoogle(); } catch (e) { console.log("Google sync", e); }
  return json({ ok: true, lembretes: n, liberadas, google });
});
