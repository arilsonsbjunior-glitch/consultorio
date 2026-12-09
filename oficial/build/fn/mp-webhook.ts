// usa: email google wa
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
    .in("id", ids).eq("pago", false).select("*, patients(nome,email,tel)");
  await admin.from("pix_charges").update({ status: "pago" }).eq("mp_payment_id", String(p.id));
  await admin.from("sessions").update({ status: "confirmada" }).in("id", ids).eq("status", "agendada");
  if (up?.length) {
    const st = await cfg();
    const pac = up[0].patients;
    // Google: evento na agenda dela (com Meet se online) e convite para o paciente, agora que pagou
    for (const x of up) { try { await garantirEvento(x, pac, true); } catch (e) { console.log("Google", e); } }
    if (st.whatsapp_ativo !== false) await waModelo(pac?.tel, "pagamento_confirmado", [primeiro(pac?.nome), up.map((s: Any) => curto(s.inicio, st.tz)).join(", ")], { sessao: up[0].id, paciente: up[0].patient_id });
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
