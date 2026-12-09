// Aviso do Mercado Pago: confere a assinatura do consultório (?c=) e marca as sessões como pagas.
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
  let cid = u.searchParams.get("c") || "";
  if (!cid) { const { data: s1 } = await admin.from("settings").select("clinica_id").eq("id", 1).maybeSingle(); cid = s1?.clinica_id || ""; }
  if (!/^[0-9a-f-]{36}$/i.test(cid)) return json({ erro: "Consultório inválido" }, 400);
  const { token, segredo } = await mpChaves(cid);
  if (!token) return json({ erro: "Mercado Pago não configurado" }, 500);
  if (segredo) {
    const sig = req.headers.get("x-signature") || "";
    const rid = req.headers.get("x-request-id") || "";
    const parts = Object.fromEntries(sig.split(",").map((p) => p.trim().split("=").map((x) => x.trim())));
    const id = /^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId;
    let manifest = `id:${id};`;
    if (rid) manifest += `request-id:${rid};`;
    manifest += `ts:${parts.ts};`;
    if ((await hmacHex(segredo, manifest)) !== parts.v1) return json({ erro: "Assinatura inválida" }, 401);
  }
  const r = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(dataId)}`, { headers: { Authorization: `Bearer ${token}` } });
  const p = await r.json();
  if (!r.ok) return json({ erro: "Pagamento não encontrado" }, 404);
  if (p.status !== "approved") return json({ ok: true, status: p.status });
  const ids = String(p.external_reference || "").split(",").filter(Boolean);
  if (!ids.length) return json({ ok: true, semReferencia: true });
  const metodo = p.payment_method_id === "pix" ? "pix" : p.payment_type_id === "credit_card" ? "cartao" : (p.payment_type_id || "mercadopago");
  const { data: up } = await admin.from("sessions")
    .update({ pago: true, pago_em: p.date_approved || new Date().toISOString(), pag_metodo: metodo, mp_payment_id: String(p.id) })
    .in("id", ids).eq("clinica_id", cid).eq("pago", false).select("*, patients(nome,email,tel)");
  await admin.from("pix_charges").update({ status: "pago" }).eq("mp_payment_id", String(p.id)).eq("clinica_id", cid);
  await admin.from("sessions").update({ status: "confirmada" }).in("id", ids).eq("clinica_id", cid).eq("status", "agendada");
  if (up?.length) {
    const st = await cfg(cid);
    const pac = up[0].patients;
    for (const x of up) { try { await garantirEvento(x, pac); } catch (e) { console.log("Google", e); } }
    if (st.whatsapp_ativo !== false) await waModelo(pac?.tel, "pagamento_confirmado", [primeiro(pac?.nome), up.map((s: Any) => curto(s.inicio, st.tz)).join(", ")], { clinica: cid, sessao: up[0].id, paciente: up[0].patient_id });
    const total = up.reduce((a: number, s: Any) => a + Number(s.valor), 0);
    const url = appUrl(st);
    await sendEmail(pac?.email, "Pagamento confirmado", emailHtml(st, "Recebemos seu pagamento",
      `Obrigada, ${esc(primeiro(pac?.nome))}! Confirmamos o pagamento de <b>${brl(total)}</b> referente a ${up.map((s: Any) => esc(quando(s.inicio, st.tz))).join("; ")}. A sala é liberada no app 15 minutos antes da sessão.`,
      url ? { texto: "Abrir o app", url: `${url}/#meus` } : undefined));
    await sendEmail(await psiEmail(cid), `Pagamento recebido: ${String(pac?.nome || "")}`, emailHtml(st, "Pagamento recebido",
      `<b>${esc(pac?.nome)}</b> pagou <b>${brl(total)}</b> (${esc(metodo)}). ${up.length === 1 ? "A sessão" : "As sessões"} de ${up.map((s: Any) => esc(quando(s.inicio, st.tz))).join("; ")} ${up.length === 1 ? "está confirmada" : "estão confirmadas"} na agenda.`,
      url ? { texto: "Ver agenda", url: `${url}/#agenda` } : undefined));
  }
  return json({ ok: true, atualizadas: up?.length || 0 });
});
