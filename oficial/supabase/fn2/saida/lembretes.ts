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
// Sincroniza um consultório nos dois sentidos (app → Google e Google → app)
async function sincronizarGoogle(cid: string): Promise<Any> {
  const tk = await gToken(cid);
  if (!tk) return { google: false };
  const H = { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" };
  let removidos = 0, movidos = 0, criados = 0;
  const { data: ss } = await admin.from("salas").select("*, sessions!inner(inicio,dur,status,clinica_id)").eq("sessions.clinica_id", cid);
  for (const x of ss || []) {
    const s = x.sessions;
    if (!s || ["cancelada", "remarcada"].includes(s.status)) {
      if (x.event_id) await fetch(`${GCAL}/${x.event_id}?sendUpdates=none`, { method: "DELETE", headers: H });
      await admin.from("salas").delete().eq("session_id", x.session_id); removidos++;
    } else if (x.inicio && x.event_id && new Date(x.inicio).getTime() !== new Date(s.inicio).getTime()) {
      const ini = new Date(s.inicio), fim = new Date(ini.getTime() + (s.dur || 50) * 60000);
      const r = await fetch(`${GCAL}/${x.event_id}?sendUpdates=none`, { method: "PATCH", headers: H, body: JSON.stringify({ start: { dateTime: ini.toISOString() }, end: { dateTime: fim.toISOString() } }) });
      if (r.ok) { await admin.from("salas").update({ inicio: s.inicio }).eq("session_id", x.session_id); movidos++; }
    }
  }
  const agora = Date.now(), ate = agora + 60 * 864e5;
  const { data: fut } = await admin.from("sessions").select("*, patients(nome,email)").eq("clinica_id", cid).eq("tipo", "sessao")
    .in("status", ["agendada", "confirmada"]).gte("inicio", new Date(agora - 3600000).toISOString()).lte("inicio", new Date(ate).toISOString());
  const { data: tem } = await admin.from("salas").select("session_id").in("session_id", (fut || []).map((s: Any) => s.id));
  const ja = new Set((tem || []).map((x: Any) => x.session_id));
  for (const s of fut || []) if (!ja.has(s.id)) { try { await garantirEvento(s, s.patients, tk); criados++; } catch (e) { console.log("Google evento", e); } }
  const { data: nossos } = await admin.from("salas").select("event_id, sessions!inner(clinica_id)").eq("sessions.clinica_id", cid);
  const ids = new Set((nossos || []).map((x: Any) => x.event_id));
  const q = new URLSearchParams({ timeMin: new Date(agora).toISOString(), timeMax: new Date(ate).toISOString(), singleEvents: "true", maxResults: "2500", orderBy: "startTime" });
  const r = await fetch(`${GCAL}?${q}`, { headers: H });
  const j = await r.json();
  if (!r.ok) { console.log("Google leitura", j); return { google: true, removidos, movidos, criados, ocupados: null }; }
  const st = await cfg(cid);
  const dia = (d: string) => new Date(`${d}T00:00:00${st?.tz === "America/Sao_Paulo" ? "-03:00" : "Z"}`).toISOString();
  const busy = (j.items || []).filter((e: Any) => e.status !== "cancelled" && e.transparency !== "transparent" && !ids.has(e.id) && !e.extendedProperties?.private?.paz_sessao)
    .map((e: Any) => ({ clinica_id: cid, inicio: e.start?.dateTime || dia(e.start?.date), fim: e.end?.dateTime || dia(e.end?.date) }))
    .filter((b: Any) => b.inicio && b.fim);
  await admin.from("google_busy").delete().eq("clinica_id", cid);
  if (busy.length) await admin.from("google_busy").insert(busy);
  return { google: true, removidos, movidos, criados, ocupados: busy.length };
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
// Roda a cada 15 minutos (agendado no banco), para cada consultório ativo:
// libera horários não pagos, lembretes 24h e 1h antes, resumo diário e sincronia com o Google.
async function rodarConsultorio(cid: string, now: number) {
  const st = await cfg(cid);
  if (!st) return { lembretes: 0, liberadas: 0 };
  const url = appUrl(st);
  const psi = await psiEmail(cid);
  let n = 0, liberadas = 0;
  if (st.cancelar_sem_pagamento) {
    const limite = new Date(now + (st.prazo_pagamento_h || 24) * 3600000).toISOString();
    const { data: venc } = await admin.from("sessions").select("*, patients(nome,email)").eq("clinica_id", cid)
      .eq("tipo", "sessao").eq("origem", "paciente").eq("pago", false).in("status", ["agendada", "confirmada"])
      .gte("inicio", new Date(now).toISOString()).lte("inicio", limite);
    for (const s of (venc || []).filter((x: Any) => x.pag_metodo !== "isento")) {
      await admin.from("sessions").update({ status: "cancelada", cancelada_por: "sem_pagamento" }).eq("id", s.id);
      liberadas++;
      await sendEmail(s.patients?.email, "Horário liberado", emailHtml(st, "Seu horário foi liberado",
        `Olá, ${esc(primeiro(s.patients?.nome))}! Como o pagamento da sessão de <b>${esc(quando(s.inicio, st.tz))}</b> não foi confirmado dentro do prazo, o horário voltou a ficar disponível. Se quiser, é só reservar outro horário pelo app.`,
        url ? { texto: "Reservar outro horário", url: `${url}/#agendar` } : undefined));
      await sendEmail(psi, `Horário liberado: ${String(s.patients?.nome || "")}`, emailHtml(st, "Horário liberado por falta de pagamento",
        `A reserva de <b>${esc(s.patients?.nome)}</b> para <b>${esc(quando(s.inicio, st.tz))}</b> foi cancelada automaticamente e o horário voltou para a agenda livre.`,
        url ? { texto: "Ver agenda", url: `${url}/#agenda` } : undefined));
    }
  }
  const prazoDe = (s: Any) => new Date(new Date(s.inicio).getTime() - (st.prazo_pagamento_h || 24) * 3600000).toISOString();
  async function janela(campo: string, de: number, ate: number, assunto: string, txt: string) {
    const { data } = await admin.from("sessions").select("*, patients(nome,email,tel)").eq("clinica_id", cid)
      .eq("tipo", "sessao").in("status", ["agendada", "confirmada"]).eq(campo, false)
      .gte("inicio", new Date(now + de).toISOString()).lte("inicio", new Date(now + ate).toISOString());
    for (const s of data || []) {
      const p = s.patients;
      const pago = s.pago || s.pag_metodo === "isento";
      const extras = [
        s.status === "agendada" && pago ? "Por favor, confirme sua presença no app." : "",
        !pago ? `O pagamento ainda está em aberto. A sala online é liberada assim que ele é confirmado.${s.origem === "paciente" && st.cancelar_sem_pagamento ? ` Pague até <b>${esc(quando(prazoDe(s), st.tz))}</b> para não perder o horário.` : ""}` : "",
        s.modo === "online" ? "A sessão é online: a sala abre no app 15 minutos antes; é só tocar em <b>Entrar na sala</b>." : "A sessão é presencial.",
      ].filter(Boolean).join("<br>");
      if (campo === "lembrete24" && st.whatsapp_ativo !== false && p?.tel) {
        if (pago) await waModelo(p.tel, "lembrete_sessao", [primeiro(p.nome), nomePsi(st), curto(s.inicio, st.tz)], { clinica: cid, sessao: s.id, paciente: s.patient_id, rapidos: [`confirmar:${s.id}`, `cancelar:${s.id}`] });
        else await waModelo(p.tel, "lembrete_pagamento", [primeiro(p.nome), curto(s.inicio, st.tz), curto(prazoDe(s), st.tz)], { clinica: cid, sessao: s.id, paciente: s.patient_id });
      }
      const ok = await sendEmail(p?.email, assunto, emailHtml(st, assunto,
        `Olá, ${esc(primeiro(p?.nome))}! ${txt} <b>${esc(quando(s.inicio, st.tz))}</b> com ${esc(nomePsi(st))}.<br><br>${extras}`,
        url ? (pago ? { texto: "Abrir o app", url: `${url}/#meus` } : { texto: "Pagar agora", url: `${url}/#meus` }) : undefined));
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
    const { data: ss } = await admin.from("sessions").select("inicio,modo,pago,pag_metodo,tipo,titulo, patients(nome)").eq("clinica_id", cid)
      .neq("status", "cancelada").gte("inicio", new Date(now - 12 * 3600000).toISOString())
      .lte("inicio", new Date(now + 24 * 3600000).toISOString()).order("inicio");
    const doDia = (ss || []).filter((s: Any) => new Date(s.inicio).toLocaleDateString("en-CA", { timeZone: st.tz }) === hoje);
    const lista = doDia.length
      ? "<ul style='padding-left:18px;margin:0'>" + doDia.map((s: Any) =>
        `<li style='margin:6px 0'><b>${new Date(s.inicio).toLocaleTimeString("pt-BR", { timeZone: st.tz, hour: "2-digit", minute: "2-digit" })}</b> — ${esc(s.tipo === "bloqueio" ? (s.titulo || "Horário bloqueado") : s.patients?.nome)} · ${s.modo}${s.tipo === "sessao" && !s.pago && s.pag_metodo !== "isento" ? " · <span style='color:#a3641c'>pagamento em aberto</span>" : ""}</li>`).join("") + "</ul>"
      : "Nenhuma sessão na agenda de hoje.";
    if (doDia.length) await sendEmail(psi, `Agenda de hoje — ${doDia.length} ${doDia.length === 1 ? "sessão" : "sessões"}`,
      emailHtml(st, "Bom dia! Esta é a sua agenda de hoje", lista, url ? { texto: "Abrir os agendamentos", url: `${url}/#agendamentos` } : undefined));
    await admin.from("settings").update({ ultimo_resumo: hoje }).eq("clinica_id", cid);
  }
  let google: Any = null;
  try { google = await sincronizarGoogle(cid); } catch (e) { console.log("Google sync", e); }
  return { lembretes: n, liberadas, google: google?.google || false };
}
handler(async (req) => {
  const { data: ck } = await admin.from("cron_key").select("chave").eq("id", 1).maybeSingle();
  const sec = env("CRON_SECRET") || ck?.chave || "";
  if (!sec || req.headers.get("x-cron-secret") !== sec) return json({ erro: "Não autorizado" }, 401);
  const now = Date.now();
  const { data: cls } = await admin.from("clinicas").select("id").eq("status", "ativa");
  let lembretes = 0, liberadas = 0;
  for (const c of cls || []) {
    try { const r = await rodarConsultorio(c.id, now); lembretes += r.lembretes; liberadas += r.liberadas; }
    catch (e) { console.log("Consultório", c.id, e); }
  }
  return json({ ok: true, consultorios: (cls || []).length, lembretes, liberadas });
});
