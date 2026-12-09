// usa: email wa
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
