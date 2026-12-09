// usa: email google wa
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
    const { data: s } = await admin.from("sessions").select("*, patients(nome,email,tel)").eq("id", session_id).maybeSingle();
    if (!s || (me.role === "paciente" && s.patient_id !== me.patient_id)) return json({ erro: "Sessão não encontrada" }, 404);
    const url = appUrl(st);
    const prazo = new Date(new Date(s.inicio).getTime() - (st.prazo_pagamento_h || 24) * 3600000);
    const prazoTxt = esc(quando(prazo.toISOString(), st.tz));
    const nome = esc(String(s.patients?.nome || "").split(" ")[0]);
    const pagoOk = s.pago || s.pag_metodo === "isento";
    const prazoCurto = curto(prazo.toISOString(), st.tz);
    const okPac = await sendEmail(s.patients?.email, "Sessão reservada", emailHtml(st, "Seu horário está reservado",
      `Olá, ${nome}! Reservamos sua sessão de <b>${esc(quando(s.inicio, st.tz))}</b>.` +
      (pagoOk ? "" : `<br><br>Para confirmar, faça o pagamento até <b>${prazoTxt}</b>.${st.cancelar_sem_pagamento ? " Se o pagamento não for feito até lá, o horário volta a ficar livre." : ""} O link da sala é liberado depois do pagamento.`),
      url ? { texto: pagoOk ? "Abrir meu portal" : "Pagar agora", url: `${url}/#${pagoOk ? "inicio" : "pagamentos"}` } : undefined));
    const { data: psi } = await admin.from("profiles").select("email").eq("role", "psicologo").limit(1).maybeSingle();
    await sendEmail(psi?.email, `Novo agendamento: ${String(s.patients?.nome || "")}`, emailHtml(st, "Novo agendamento pelo portal",
      `<b>${esc(s.patients?.nome)}</b> reservou <b>${esc(quando(s.inicio, st.tz))}</b> (${esc(s.modo)}).<br>Situação: ${pagoOk ? "pago" : `aguardando pagamento até ${prazoTxt}`}.`,
      url ? { texto: "Ver na agenda", url: `${url}/#agenda` } : undefined));
    let wa = false;
    if (!pagoOk && st.whatsapp_ativo !== false) wa = await waModelo(s.patients?.tel, "sessao_reservada", [primeiro(s.patients?.nome), nomePsi(st), curto(s.inicio, st.tz), prazoCurto], { sessao: s.id, paciente: s.patient_id });
    return json({ enviado: okPac, whatsapp: wa });
  }
  if (tipo === "pago") {
    if (!["psicologo", "secretaria"].includes(me.role)) return json({ erro: "Sem permissão" }, 403);
    const { data: s } = await admin.from("sessions").select("*, patients(nome,email,tel)").eq("id", session_id).maybeSingle();
    if (!s?.pago) return json({ erro: "Sessão ainda não está paga" }, 400);
    try { await garantirEvento(s, s.patients, true); } catch (e) { console.log("Google", e); }
    const url = appUrl(st);
    const okm = await sendEmail(s.patients?.email, "Pagamento confirmado", emailHtml(st, "Recebemos seu pagamento",
      `Obrigada, ${esc(primeiro(s.patients?.nome))}! Sua sessão de <b>${esc(quando(s.inicio, st.tz))}</b> está garantida. No horário, abra o app e toque em <b>Entrar na sessão</b>.`,
      url ? { texto: "Abrir o app", url: `${url}/#inicio` } : undefined));
    const wa = st.whatsapp_ativo !== false ? await waModelo(s.patients?.tel, "pagamento_confirmado", [primeiro(s.patients?.nome), curto(s.inicio, st.tz)], { sessao: s.id, paciente: s.patient_id }) : false;
    return json({ enviado: okm, whatsapp: wa });
  }
  if (!["psicologo", "secretaria"].includes(me.role)) return json({ erro: "Sem permissão" }, 403);
  if (tipo === "boas_vindas") {
    // mandado junto com o convite de acesso (que vai por e-mail): uma mensagem de boas-vindas no WhatsApp
    const { data: p } = await admin.from("patients").select("id,nome,tel").eq("id", patient_id).maybeSingle();
    if (!p) return json({ erro: "Paciente não encontrado" }, 404);
    const wa = st.whatsapp_ativo !== false ? await waModelo(p.tel, "boas_vindas", [primeiro(p.nome), nomePsi(st)], { paciente: p.id }) : false;
    return json({ whatsapp: wa });
  }
  if (tipo === "status") {
    return json({
      resend: !!env("RESEND_API_KEY"), mercadopago: !!env("MP_ACCESS_TOKEN"), webhook: !!env("MP_WEBHOOK_SECRET"),
      daily: !!env("DAILY_API_KEY") && !!env("DAILY_DOMAIN"), google: !!env("GOOGLE_CLIENT_ID") && !!env("GOOGLE_CLIENT_SECRET"), google_conta: !!(await gToken()), whatsapp: waLigado(), mp: !!env("MP_ACCESS_TOKEN"), cron: !!env("CRON_SECRET"), app_url: appUrl(st),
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
