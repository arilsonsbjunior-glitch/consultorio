// Mensalidade da plataforma (R$ 19,90) cobrada todo mês no cartão pelo Mercado Pago da plataforma.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const env = (k: string) => Deno.env.get(k) ?? "";
const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const MP = "https://api.mercadopago.com";
// deno-lint-ignore no-explicit-any
type Any = any;
const mp = async (path: string, init: RequestInit = {}) => {
  const r = await fetch(MP + path, { ...init, headers: { Authorization: `Bearer ${env("MP_PLATAFORMA_TOKEN")}`, "Content-Type": "application/json", ...(init.headers || {}) } });
  const j: Any = await r.json().catch(() => ({}));
  if (!r.ok) console.log("MP", path, r.status, JSON.stringify(j).slice(0, 400));
  return { ok: r.ok, j };
};
async function quem(req: Request): Promise<Any | null> {
  const t = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!t) return null;
  const { data } = await admin.auth.getUser(t);
  if (!data?.user) return null;
  const { data: p } = await admin.from("profiles").select("*").eq("id", data.user.id).maybeSingle();
  return p;
}
async function aplicarAssinatura(pre: Any) {
  const cid = pre?.external_reference;
  if (!cid) return;
  const st = pre.status === "authorized" ? "ativa" : pre.status === "cancelled" ? "cancelada" : pre.status === "paused" ? "pausada" : "pendente";
  await admin.from("clinicas").update({ mp_assinatura_id: pre.id, assinatura_status: st }).eq("id", cid);
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (!env("MP_PLATAFORMA_TOKEN")) return json({ erro: "Cobrança automática ainda não configurada na plataforma." }, 400);
    const u = new URL(req.url);
    let b: Any = {};
    try { b = await req.json(); } catch { /* aviso sem corpo */ }
    // ---- Pedido do app (psicóloga logada) ----
    if (b.acao) {
      const me = await quem(req);
      if (!me || me.role !== "psicologo" || !me.clinica_id) return json({ erro: "Só a psicóloga dona do consultório pode cuidar da mensalidade." }, 403);
      const { data: c } = await admin.from("clinicas").select("*").eq("id", me.clinica_id).single();
      if (c.isento) return json({ erro: "Seu consultório é isento de mensalidade." }, 400);
      if (b.acao === "assinar") {
        const { data: s1 } = await admin.from("settings").select("app_url").eq("id", 1).maybeSingle();
        const app = (env("APP_URL") || s1?.app_url || "https://app.paznapsicologia.com.br").replace(/\/$/, "");
        const hoje = new Date();
        const inicio = c.pago_ate && new Date(c.pago_ate + "T12:00:00-03:00") > hoje ? new Date(c.pago_ate + "T12:00:00-03:00") : new Date(hoje.getTime() + 5 * 60000);
        const { ok, j } = await mp("/preapproval", {
          method: "POST",
          body: JSON.stringify({
            reason: "Paz na Psicologia · Gestão Psicoterapia (mensal)",
            external_reference: c.id,
            payer_email: String(b.email || me.email).trim().toLowerCase(),
            back_url: `${app}/#ajustes`,
            status: "pending",
            auto_recurring: { frequency: 1, frequency_type: "months", start_date: inicio.toISOString(), transaction_amount: Number(c.valor_mensal || 19.9), currency_id: "BRL" },
          }),
        });
        if (!ok) return json({ erro: j?.message || "Não foi possível abrir a assinatura no Mercado Pago." }, 400);
        await admin.from("clinicas").update({ mp_assinatura_id: j.id, assinatura_status: "pendente" }).eq("id", c.id);
        return json({ url: j.init_point });
      }
      if (b.acao === "cancelar") {
        if (c.mp_assinatura_id) await mp(`/preapproval/${c.mp_assinatura_id}`, { method: "PUT", body: JSON.stringify({ status: "cancelled" }) });
        await admin.from("clinicas").update({ assinatura_status: "cancelada" }).eq("id", c.id);
        return json({ ok: true });
      }
      if (b.acao === "status") {
        if (c.mp_assinatura_id) { const { ok, j } = await mp(`/preapproval/${c.mp_assinatura_id}`); if (ok) await aplicarAssinatura(j); }
        const { data: c2 } = await admin.from("clinicas").select("assinatura_status,pago_ate").eq("id", c.id).single();
        return json(c2);
      }
      return json({ erro: "Ação inválida" }, 400);
    }
    // ---- Aviso do Mercado Pago (webhook) ----
    const tipo = b.type || b.topic || u.searchParams.get("type") || u.searchParams.get("topic") || "";
    const id = String(b?.data?.id ?? u.searchParams.get("data.id") ?? u.searchParams.get("id") ?? "");
    if (!id) return json({ ok: true, ignorado: true });
    if (tipo.includes("preapproval") && !tipo.includes("authorized_payment")) {
      const { ok, j } = await mp(`/preapproval/${encodeURIComponent(id)}`);
      if (ok) await aplicarAssinatura(j);
      return json({ ok: true });
    }
    if (tipo.includes("authorized_payment")) {
      const { ok, j } = await mp(`/authorized_payments/${encodeURIComponent(id)}`);
      if (!ok) return json({ ok: true });
      const aprovado = j.payment?.status === "approved";
      if (!aprovado) return json({ ok: true, status: j.payment?.status || j.status });
      const pre = await mp(`/preapproval/${j.preapproval_id}`);
      const cid = pre.j?.external_reference;
      if (!cid) return json({ ok: true });
      await aplicarAssinatura(pre.j);
      const { error } = await admin.rpc("mensalidade_mp", { cid, pid: String(j.payment?.id || j.id), v: Number(j.transaction_amount || 19.9) });
      if (error) console.log("mensalidade", error.message);
      return json({ ok: true, registrado: true });
    }
    return json({ ok: true, ignorado: true });
  } catch (e) { console.error(e); return json({ erro: String((e as Error)?.message || e) }, 500); }
});
