// usa: email
// Cria o link de pagamento (Mercado Pago Checkout Pro: Pix e cartão) para uma ou mais sessões.
handler(async (req) => {
  const me = await who(req);
  if (!me) return json({ erro: "Não autenticado" }, 401);
  const { session_ids, enviar_email } = await req.json();
  if (!Array.isArray(session_ids) || !session_ids.length) return json({ erro: "Nenhuma sessão selecionada" }, 400);
  const { data: ss } = await admin.from("sessions").select("*, patients(id,nome,email)").in("id", session_ids);
  if (!ss?.length) return json({ erro: "Sessões não encontradas" }, 404);
  const staff = me.role === "psicologo" || me.role === "secretaria";
  if (!staff && ss.some((s: Any) => s.patient_id !== me.patient_id)) return json({ erro: "Sem permissão" }, 403);
  const abertas = ss.filter((s: Any) => !s.pago && s.pag_metodo !== "isento" && s.status !== "cancelada" && s.tipo === "sessao");
  if (!abertas.length) return json({ erro: "Essas sessões já estão pagas" }, 400);
  if (new Set(abertas.map((s: Any) => s.patient_id)).size > 1) return json({ erro: "Selecione sessões de um único paciente" }, 400);
  const st = await cfg();
  const url = appUrl(st);
  const pac = abertas[0].patients;
  const token = env("MP_ACCESS_TOKEN");
  if (!token) return json({ erro: "Pagamento online ainda não configurado. Use o Pix informado pela psicóloga.", pix: st.pix || null }, 400);
  const pref: Any = {
    items: abertas.map((s: Any) => ({
      id: s.id,
      title: `Sessão de psicoterapia — ${new Date(s.inicio).toLocaleDateString("pt-BR", { timeZone: st.tz })}`,
      quantity: 1, unit_price: Number(s.valor), currency_id: "BRL",
    })),
    external_reference: abertas.map((s: Any) => s.id).join(","),
    notification_url: `${env("SUPABASE_URL")}/functions/v1/mp-webhook`,
    statement_descriptor: String(st.app_nome || "PSICOLOGIA").slice(0, 13),
  };
  if (pac?.email) pref.payer = { email: pac.email };
  if (url) { pref.back_urls = { success: `${url}/#pagamentos`, pending: `${url}/#pagamentos`, failure: `${url}/#pagamentos` }; pref.auto_return = "approved"; }
  const r = await fetch("https://api.mercadopago.com/checkout/preferences", {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(pref),
  });
  const d = await r.json();
  if (!r.ok) { console.log("Mercado Pago", r.status, d); return json({ erro: "O Mercado Pago recusou a cobrança. Confira as credenciais." }, 502); }
  let enviado = false;
  if (enviar_email && staff) {
    const total = abertas.reduce((a: number, s: Any) => a + Number(s.valor), 0);
    const ref = abertas.length === 1 ? `sua sessão de ${esc(quando(abertas[0].inicio, st.tz))}` : `${abertas.length} sessões`;
    enviado = await sendEmail(pac?.email, `Pagamento da sessão — ${brl(total)}`, emailHtml(st, "Link de pagamento",
      `Olá, ${esc(String(pac?.nome || "").split(" ")[0])}! Segue o link para o pagamento de ${ref}, no valor de <b>${brl(total)}</b>. Você pode pagar com Pix ou cartão.`,
      { texto: "Pagar agora", url: d.init_point }));
  }
  return json({ url: d.init_point, enviado });
});
