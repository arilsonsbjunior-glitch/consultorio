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
// Chaves do Mercado Pago do consultório (cada psicóloga recebe na própria conta)
async function mpChaves(cid: string): Promise<{ token: string; segredo: string }> {
  const { data } = await admin.from("clinica_segredos").select("*").eq("clinica_id", cid).maybeSingle();
  if (data?.mp_access_token) return { token: data.mp_access_token, segredo: data.mp_webhook_secret || "" };
  const { data: s1 } = await admin.from("settings").select("clinica_id").eq("id", 1).maybeSingle();
  if (s1?.clinica_id === cid) return { token: env("MP_ACCESS_TOKEN"), segredo: env("MP_WEBHOOK_SECRET") };
  return { token: "", segredo: "" };
}
// Cobrança Pix (QR Code + copia e cola). Com Mercado Pago do consultório: Pix com confirmação automática; sem ele: Pix pela chave da psicóloga.
function tlv(id: string, v: string) { return id + String(v.length).padStart(2, "0") + v; }
function crc16(s: string) {
  let c = 0xffff;
  for (let i = 0; i < s.length; i++) {
    c ^= s.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
  }
  return c.toString(16).toUpperCase().padStart(4, "0");
}
const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 .-]/g, "").toUpperCase().trim();
function brCode(chave: string, nome: string, cidade: string, valor: number, txid: string) {
  const mai = tlv("00", "br.gov.bcb.pix") + tlv("01", chave.trim());
  let p = tlv("00", "01") + tlv("26", mai) + tlv("52", "0000") + tlv("53", "986") + tlv("54", valor.toFixed(2)) + tlv("58", "BR") +
    tlv("59", semAcento(nome).slice(0, 25) || "RECEBEDOR") + tlv("60", semAcento(cidade).slice(0, 15) || "BRASIL") +
    tlv("62", tlv("05", txid.replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***")) + "6304";
  return p + crc16(p);
}
function isoBr(d: Date) { // horário de Brasília com fuso explícito, como o Mercado Pago pede
  const z = new Date(d.getTime() - 3 * 3600000);
  return z.toISOString().replace("Z", "-03:00");
}
handler(async (req) => {
  const me = await who(req);
  if (!me) return json({ erro: "Não autenticado" }, 401);
  const { session_ids } = await req.json();
  if (!Array.isArray(session_ids) || !session_ids.length) return json({ erro: "Nenhuma sessão selecionada" }, 400);
  const { data: ss } = await admin.from("sessions").select("*, patients(id,nome,email)").in("id", session_ids);
  if (!ss?.length) return json({ erro: "Sessões não encontradas" }, 404);
  const cid = ss[0].clinica_id;
  if (ss.some((s: Any) => s.clinica_id !== cid)) return json({ erro: "Sessões de consultórios diferentes" }, 400);
  const staff = ehEquipe(me, cid);
  if (!staff && ss.some((s: Any) => s.patient_id !== me.patient_id)) return json({ erro: "Sem permissão" }, 403);
  const abertas = ss.filter((s: Any) => !s.pago && s.pag_metodo !== "isento" && s.status !== "cancelada" && s.tipo === "sessao");
  if (!abertas.length) return json({ erro: "Essas sessões já estão pagas" }, 400);
  if (new Set(abertas.map((s: Any) => s.patient_id)).size > 1) return json({ erro: "Selecione sessões de um único paciente" }, 400);
  const ids = abertas.map((s: Any) => s.id).sort();
  const pid = abertas[0].patient_id, pac = abertas[0].patients;
  const total = abertas.reduce((a: number, s: Any) => a + Number(s.valor), 0);
  // reaproveita um Pix ainda válido para as mesmas sessões
  const { data: ex } = await admin.from("pix_charges").select("*").eq("patient_id", pid).eq("status", "pendente").order("created_at", { ascending: false });
  const igual = (ex || []).find((c: Any) => [...c.session_ids].sort().join() === ids.join() && Number(c.valor) === total && (!c.expira_em || new Date(c.expira_em).getTime() > Date.now() + 5 * 60000));
  if (igual) return json(igual);
  const st = await cfg(cid);
  const { token } = await mpChaves(cid);
  let row: Any;
  if (token) {
    const primeira = Math.min(...abertas.map((s: Any) => new Date(s.inicio).getTime()));
    const prazo = primeira - (st.prazo_pagamento_h || 24) * 3600000;
    const exp = new Date(Math.max(Date.now() + 30 * 60000, Math.min(prazo, Date.now() + 3 * 86400000)));
    const r = await fetch("https://api.mercadopago.com/v1/payments", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "X-Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify({
        transaction_amount: Number(total.toFixed(2)),
        description: abertas.length === 1 ? "Sessão de psicoterapia" : `${abertas.length} sessões de psicoterapia`,
        payment_method_id: "pix",
        payer: { email: pac?.email || "paciente@exemplo.com", first_name: String(pac?.nome || "").split(" ")[0] },
        external_reference: ids.join(","),
        notification_url: `${env("SUPABASE_URL")}/functions/v1/mp-webhook?c=${cid}`,
        date_of_expiration: isoBr(exp),
      }),
    });
    const d = await r.json();
    if (!r.ok) { console.log("Mercado Pago Pix", r.status, d); return json({ erro: "O Mercado Pago não gerou o Pix. Confira se a conta tem uma chave Pix cadastrada." }, 502); }
    row = { clinica_id: cid, patient_id: pid, session_ids: ids, valor: total, copia_cola: d.point_of_interaction?.transaction_data?.qr_code, provedor: "mercadopago", mp_payment_id: String(d.id), expira_em: exp.toISOString() };
  } else {
    if (!st.pix) return json({ erro: "A chave Pix ainda não foi cadastrada em Ajustes." }, 400);
    const txid = "PAZ" + crypto.randomUUID().replace(/-/g, "").slice(0, 20);
    row = { clinica_id: cid, patient_id: pid, session_ids: ids, valor: total, copia_cola: brCode(st.pix, st.pix_nome || st.nome, st.pix_cidade || st.cidade, total, txid), provedor: "chave" };
  }
  const { data: saved, error } = await admin.from("pix_charges").insert(row).select("*").single();
  if (error) return json({ erro: error.message }, 500);
  return json(saved);
});
