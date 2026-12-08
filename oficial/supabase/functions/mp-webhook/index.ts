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
// Recebe o aviso do Mercado Pago, confere a assinatura e marca as sessões como pagas.
// Publicar SEM verificação de JWT (o Mercado Pago não envia login).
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
  const secret = env("MP_WEBHOOK_SECRET");
  if (secret) {
    const sig = req.headers.get("x-signature") || "";
    const rid = req.headers.get("x-request-id") || "";
    const parts = Object.fromEntries(sig.split(",").map((p) => p.trim().split("=").map((x) => x.trim())));
    const id = /^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId;
    let manifest = `id:${id};`;
    if (rid) manifest += `request-id:${rid};`;
    manifest += `ts:${parts.ts};`;
    if ((await hmacHex(secret, manifest)) !== parts.v1) return json({ erro: "Assinatura inválida" }, 401);
  }
  const token = env("MP_ACCESS_TOKEN");
  if (!token) return json({ erro: "Mercado Pago não configurado" }, 500);
  const r = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(dataId)}`, { headers: { Authorization: `Bearer ${token}` } });
  const p = await r.json();
  if (!r.ok) return json({ erro: "Pagamento não encontrado" }, 404);
  if (p.status !== "approved") return json({ ok: true, status: p.status });
  const ids = String(p.external_reference || "").split(",").filter(Boolean);
  if (!ids.length) return json({ ok: true, semReferencia: true });
  const metodo = p.payment_method_id === "pix" ? "pix" : p.payment_type_id === "credit_card" ? "cartao" : (p.payment_type_id || "mercadopago");
  const { data: up } = await admin.from("sessions")
    .update({ pago: true, pago_em: p.date_approved || new Date().toISOString(), pag_metodo: metodo, mp_payment_id: String(p.id) })
    .in("id", ids).eq("pago", false).select("*, patients(nome,email)");
  await admin.from("pix_charges").update({ status: "pago" }).eq("mp_payment_id", String(p.id));
  await admin.from("sessions").update({ status: "confirmada" }).in("id", ids).eq("status", "agendada");
  if (up?.length) {
    const st = await cfg();
    const pac = up[0].patients;
    const total = up.reduce((a: number, s: Any) => a + Number(s.valor), 0);
    const url = appUrl(st);
    await sendEmail(pac?.email, "Pagamento confirmado", emailHtml(st, "Recebemos seu pagamento",
      `Obrigada, ${esc(String(pac?.nome || "").split(" ")[0])}! Confirmamos o pagamento de <b>${brl(total)}</b> referente a ${up.map((s: Any) => esc(quando(s.inicio, st.tz))).join("; ")}. O recibo fica disponível no seu portal.`,
      url ? { texto: "Abrir meu portal", url: `${url}/#pagamentos` } : undefined));
    const { data: psi } = await admin.from("profiles").select("email").eq("role", "psicologo").limit(1).maybeSingle();
    await sendEmail(psi?.email, `Pagamento recebido: ${String(pac?.nome || "")}`, emailHtml(st, "Pagamento recebido",
      `<b>${esc(pac?.nome)}</b> pagou <b>${brl(total)}</b> (${esc(metodo)}). ${up.length === 1 ? "A sessão" : "As sessões"} de ${up.map((s: Any) => esc(quando(s.inicio, st.tz))).join("; ")} ${up.length === 1 ? "está confirmada" : "estão confirmadas"} na agenda.`,
      url ? { texto: "Ver agenda", url: `${url}/#agenda` } : undefined));
  }
  return json({ ok: true, atualizadas: up?.length || 0 });
});
