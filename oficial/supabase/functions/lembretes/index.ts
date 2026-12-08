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
// Roda a cada 15 minutos (agendado no banco). Lembretes 24h e 1h antes + resumo diário da agenda.
// Publicar SEM verificação de JWT; protegido pelo cabeçalho x-cron-secret.
handler(async (req) => {
  const sec = env("CRON_SECRET");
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
    const { data } = await admin.from("sessions").select("*, patients(nome,email)")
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
  return json({ ok: true, lembretes: n, liberadas });
});
