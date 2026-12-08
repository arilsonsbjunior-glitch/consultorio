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
  return `<!doctype html><html><body style="margin:0;background:#eef0e6;font-family:Manrope,Segoe UI,Helvetica,Arial,sans-serif;color:#1f2619">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:24px;padding:36px 32px;border:1px solid #dfe3d2">
<tr><td style="font-size:15px;font-weight:700;color:#6c55d9;letter-spacing:-.01em">${marca}</td></tr>
<tr><td style="padding-top:18px;font-size:24px;font-weight:700;line-height:1.25">${esc(titulo)}</td></tr>
<tr><td style="padding-top:14px;font-size:16px;line-height:1.6;color:#3a4232">${corpo}</td></tr>
${botao ? `<tr><td style="padding-top:26px"><a href="${esc(botao.url)}" style="display:inline-block;background:#9b87f5;color:#ffffff;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:999px">${esc(botao.texto)}</a></td></tr>` : ""}
<tr><td style="padding-top:30px;font-size:13px;color:#7a8270;border-top:1px solid #eef0e6">${prof}<br>Mensagem automática. Por sigilo, nenhuma informação clínica é enviada por e-mail.</td></tr>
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
    const { data: s } = await admin.from("sessions").select("*, patients(nome,email)").eq("id", session_id).maybeSingle();
    if (!s || (me.role === "paciente" && s.patient_id !== me.patient_id)) return json({ erro: "Sessão não encontrada" }, 404);
    const url = appUrl(st);
    const prazo = new Date(new Date(s.inicio).getTime() - (st.prazo_pagamento_h || 24) * 3600000);
    const prazoTxt = esc(quando(prazo.toISOString(), st.tz));
    const nome = esc(String(s.patients?.nome || "").split(" ")[0]);
    const pagoOk = s.pago || s.pag_metodo === "isento";
    const okPac = await sendEmail(s.patients?.email, "Sessão reservada", emailHtml(st, "Seu horário está reservado",
      `Olá, ${nome}! Reservamos sua sessão de <b>${esc(quando(s.inicio, st.tz))}</b>.` +
      (pagoOk ? "" : `<br><br>Para confirmar, faça o pagamento até <b>${prazoTxt}</b>.${st.cancelar_sem_pagamento ? " Se o pagamento não for feito até lá, o horário volta a ficar livre." : ""} O link da sala é liberado depois do pagamento.`),
      url ? { texto: pagoOk ? "Abrir meu portal" : "Pagar agora", url: `${url}/#${pagoOk ? "inicio" : "pagamentos"}` } : undefined));
    const { data: psi } = await admin.from("profiles").select("email").eq("role", "psicologo").limit(1).maybeSingle();
    await sendEmail(psi?.email, `Novo agendamento: ${String(s.patients?.nome || "")}`, emailHtml(st, "Novo agendamento pelo portal",
      `<b>${esc(s.patients?.nome)}</b> reservou <b>${esc(quando(s.inicio, st.tz))}</b> (${esc(s.modo)}).<br>Situação: ${pagoOk ? "pago" : `aguardando pagamento até ${prazoTxt}`}.`,
      url ? { texto: "Ver na agenda", url: `${url}/#agenda` } : undefined));
    return json({ enviado: okPac });
  }
  if (!["psicologo", "secretaria"].includes(me.role)) return json({ erro: "Sem permissão" }, 403);
  if (tipo === "status") {
    return json({
      resend: !!env("RESEND_API_KEY"), mercadopago: !!env("MP_ACCESS_TOKEN"), webhook: !!env("MP_WEBHOOK_SECRET"),
      daily: !!env("DAILY_API_KEY") && !!env("DAILY_DOMAIN"), cron: !!env("CRON_SECRET"), app_url: appUrl(st),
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
