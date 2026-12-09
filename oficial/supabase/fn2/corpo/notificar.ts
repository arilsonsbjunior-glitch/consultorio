// Avisos por e-mail e WhatsApp disparados pelo app + situação das integrações do consultório.
handler(async (req) => {
  const me = await who(req);
  if (!me || !me.clinica_id) return json({ erro: "Não autenticado" }, 401);
  const { tipo, patient_id, session_id } = await req.json();
  const cid = me.clinica_id;
  const st = await cfg(cid);
  const url = appUrl(st);
  const staff = ehEquipe(me, cid);
  const sessao = async () => {
    const { data: s } = await admin.from("sessions").select("*, patients(nome,email,tel)").eq("id", session_id).eq("clinica_id", cid).maybeSingle();
    return s && (staff || s.patient_id === me.patient_id) ? s : null;
  };
  if (tipo === "remarcacao") {
    const s = await sessao();
    if (!s) return json({ erro: "Sessão não encontrada" }, 404);
    await sendEmail(await psiEmail(cid), `Sessão remarcada: ${String(s.patients?.nome || "")}`, emailHtml(st, "Sessão remarcada pelo paciente",
      `<b>${esc(s.patients?.nome)}</b> remarcou a sessão para <b>${esc(quando(s.inicio, st.tz))}</b>. Esta foi a remarcação permitida pelo app.`,
      url ? { texto: "Ver na agenda", url: `${url}/#agenda` } : undefined));
    const ok = await sendEmail(s.patients?.email, "Sessão remarcada", emailHtml(st, "Sua sessão foi remarcada",
      `Olá, ${esc(primeiro(s.patients?.nome))}! Sua sessão agora é <b>${esc(quando(s.inicio, st.tz))}</b>. Lembrete: cada sessão pode ser remarcada só uma vez pelo app.`,
      url ? { texto: "Abrir o app", url: `${url}/#meus` } : undefined));
    return json({ enviado: ok });
  }
  if (tipo === "agendamento") {
    const s = await sessao();
    if (!s) return json({ erro: "Sessão não encontrada" }, 404);
    const prazo = new Date(new Date(s.inicio).getTime() - (st.prazo_pagamento_h || 24) * 3600000);
    const prazoTxt = esc(quando(prazo.toISOString(), st.tz));
    const pagoOk = s.pago || s.pag_metodo === "isento";
    const okPac = await sendEmail(s.patients?.email, "Sessão reservada", emailHtml(st, "Seu horário está reservado",
      `Olá, ${esc(primeiro(s.patients?.nome))}! Reservamos sua sessão com ${esc(nomePsi(st))} em <b>${esc(quando(s.inicio, st.tz))}</b>.` +
      (pagoOk ? "" : `<br><br>Para confirmar, faça o pagamento até <b>${prazoTxt}</b>.${st.cancelar_sem_pagamento ? " Se o pagamento não for feito até lá, o horário volta a ficar livre." : ""} O link da sala é liberado depois do pagamento.`),
      url ? { texto: pagoOk ? "Abrir o app" : "Pagar agora", url: `${url}/#meus` } : undefined));
    if (me.role === "paciente") {
      await sendEmail(await psiEmail(cid), `Novo agendamento: ${String(s.patients?.nome || "")}`, emailHtml(st, "Novo agendamento pelo app",
        `<b>${esc(s.patients?.nome)}</b> reservou <b>${esc(quando(s.inicio, st.tz))}</b> (${esc(s.modo)}).<br>Situação: ${pagoOk ? "pago" : `aguardando pagamento até ${prazoTxt}`}.`,
        url ? { texto: "Ver na agenda", url: `${url}/#agenda` } : undefined));
    }
    let wa = false;
    if (!pagoOk && st.whatsapp_ativo !== false) wa = await waModelo(s.patients?.tel, "sessao_reservada", [primeiro(s.patients?.nome), nomePsi(st), curto(s.inicio, st.tz), curto(prazo.toISOString(), st.tz)], { clinica: cid, sessao: s.id, paciente: s.patient_id });
    return json({ enviado: okPac, whatsapp: wa });
  }
  if (!staff) return json({ erro: "Sem permissão" }, 403);
  if (tipo === "pago") {
    const s = await sessao();
    if (!s?.pago) return json({ erro: "Sessão ainda não está paga" }, 400);
    try { await garantirEvento(s, s.patients); } catch (e) { console.log("Google", e); }
    const okm = await sendEmail(s.patients?.email, "Pagamento confirmado", emailHtml(st, "Recebemos seu pagamento",
      `Obrigada, ${esc(primeiro(s.patients?.nome))}! Sua sessão de <b>${esc(quando(s.inicio, st.tz))}</b> está garantida. No horário, abra o app e toque em <b>Entrar na sala</b> (ela abre 15 minutos antes).`,
      url ? { texto: "Abrir o app", url: `${url}/#meus` } : undefined));
    const wa = st.whatsapp_ativo !== false ? await waModelo(s.patients?.tel, "pagamento_confirmado", [primeiro(s.patients?.nome), curto(s.inicio, st.tz)], { clinica: cid, sessao: s.id, paciente: s.patient_id }) : false;
    return json({ enviado: okm, whatsapp: wa });
  }
  if (tipo === "boas_vindas") {
    const { data: p } = await admin.from("patients").select("id,nome,tel").eq("id", patient_id).eq("clinica_id", cid).maybeSingle();
    if (!p) return json({ erro: "Paciente não encontrado" }, 404);
    const wa = st.whatsapp_ativo !== false ? await waModelo(p.tel, "boas_vindas", [primeiro(p.nome), nomePsi(st)], { clinica: cid, paciente: p.id }) : false;
    return json({ whatsapp: wa });
  }
  if (tipo === "status") {
    const mp = await mpChaves(cid);
    return json({
      resend: !!env("RESEND_API_KEY"), mercadopago: !!mp.token, webhook: !!mp.segredo, daily: false,
      google: !!env("GOOGLE_CLIENT_ID") && !!env("GOOGLE_CLIENT_SECRET"), google_conta: !!(await gToken(cid)), whatsapp: waLigado(), mp: !!mp.token, cron: true, app_url: url,
    });
  }
  if ((tipo === "escala" || tipo === "anamnese") && me.role !== "psicologo") return json({ erro: "Sem permissão" }, 403);
  const { data: p } = await admin.from("patients").select("nome,email").eq("id", patient_id).eq("clinica_id", cid).maybeSingle();
  if (!p) return json({ erro: "Paciente não encontrado" }, 404);
  const M: Record<string, [string, string]> = {
    escala: ["Um questionário para você responder", `${nomePsi(st)} enviou um breve questionário. Ele leva poucos minutos e ajuda a acompanhar sua evolução.`],
    anamnese: ["Ficha inicial para preencher", `Antes de começarmos, ${nomePsi(st)} pede que você preencha a ficha inicial (anamnese). Suas respostas ficam protegidas e só ela tem acesso.`],
    documento: ["Um novo documento para você", `${nomePsi(st)} compartilhou um novo documento com você no app.`],
  };
  const m = M[tipo];
  if (!m) return json({ erro: "Tipo de aviso inválido" }, 400);
  const ok = await sendEmail(p.email, m[0], emailHtml(st, m[0], `Olá, ${esc(primeiro(p.nome))}! ${esc(m[1])}`,
    url ? { texto: "Abrir o app", url: `${url}/#pedidos` } : undefined));
  return json({ enviado: ok });
});
