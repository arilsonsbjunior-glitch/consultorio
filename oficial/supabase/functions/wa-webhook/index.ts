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
// Recebe do WhatsApp as respostas dos botões "Confirmar" e "Cancelar".
// Publicar SEM verificação de JWT. A Meta confere este endereço com WA_VERIFY_TOKEN.
async function hmacHex(secret: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
handler(async (req) => {
  const u = new URL(req.url);
  if (req.method === "GET") {
    const ok = u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === env("WA_VERIFY_TOKEN") && env("WA_VERIFY_TOKEN");
    return ok ? new Response(u.searchParams.get("hub.challenge") || "", { status: 200 }) : new Response("Não autorizado", { status: 403 });
  }
  const raw = await req.text();
  const sec = env("WA_APP_SECRET");
  if (sec && req.headers.get("x-hub-signature-256") !== "sha256=" + (await hmacHex(sec, raw))) return json({ erro: "Assinatura inválida" }, 401);
  let body: Any = {};
  try { body = JSON.parse(raw); } catch { return json({ ok: true }); }
  const st = await cfg();
  const msgs = (body.entry || []).flatMap((e: Any) => (e.changes || []).flatMap((c: Any) => c.value?.messages || []));
  for (const m of msgs) {
    const payload = m.button?.payload || m.interactive?.button_reply?.id || "";
    const [acao, sid] = String(payload).split(":");
    if (!sid || !["confirmar", "cancelar"].includes(acao)) continue;
    const { data: s } = await admin.from("sessions").select("*, patients(nome,email,tel)").eq("id", sid).maybeSingle();
    if (!s || waNum(s.patients?.tel) !== waNum(m.from)) continue;
    const quandoTxt = curto(s.inicio, st.tz);
    const { data: psi } = await admin.from("profiles").select("email").eq("role", "psicologo").limit(1).maybeSingle();
    if (["cancelada", "remarcada", "realizada"].includes(s.status)) { await waTexto(m.from, `Essa sessão (${quandoTxt}) não está mais ativa na agenda.`); continue; }
    if (acao === "confirmar") {
      await admin.from("sessions").update({ status: "confirmada" }).eq("id", sid);
      await waTexto(m.from, `Presença confirmada para ${quandoTxt}. Até lá! 💜`);
      continue;
    }
    const prazoH = st.politica_cancel_h || 24;
    if (new Date(s.inicio).getTime() - Date.now() >= prazoH * 3600000) {
      await admin.from("sessions").update({ status: "cancelada", cancelada_por: "paciente" }).eq("id", sid);
      await waTexto(m.from, `Sessão de ${quandoTxt} cancelada. Se quiser, é só marcar outro horário pelo app.`);
      await sendEmail(psi?.email, `Sessão cancelada pelo WhatsApp: ${s.patients?.nome}`, emailHtml(st, "Sessão cancelada pelo paciente",
        `<b>${esc(s.patients?.nome)}</b> cancelou pelo WhatsApp a sessão de <b>${esc(quando(s.inicio, st.tz))}</b>. O horário voltou a ficar livre.`));
    } else {
      await waTexto(m.from, `Faltam menos de ${prazoH} horas para a sessão, então o cancelamento precisa ser combinado direto com ${nomePsi(st)}. Já avisamos ela.`);
      await sendEmail(psi?.email, `Pedido de cancelamento: ${s.patients?.nome}`, emailHtml(st, "Pedido de cancelamento fora do prazo",
        `<b>${esc(s.patients?.nome)}</b> tocou em "Cancelar" no WhatsApp para a sessão de <b>${esc(quando(s.inicio, st.tz))}</b>, com menos de ${prazoH} horas de antecedência. A sessão continua na agenda até você decidir.`));
    }
  }
  return json({ ok: true });
});
