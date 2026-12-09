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
