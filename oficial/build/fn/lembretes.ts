// usa: email google wa
// Roda a cada 15 minutos (agendado no banco). Lembretes 24h e 1h antes + resumo diário da agenda.
// Publicar SEM verificação de JWT; protegido pelo cabeçalho x-cron-secret.
handler(async (req) => {
  const { data: ck } = await admin.from("cron_key").select("chave").eq("id", 1).maybeSingle();
  const sec = env("CRON_SECRET") || ck?.chave || "";
  if (!sec || req.headers.get("x-cron-secret") !== sec) return json({ erro: "Não autorizado" }, 401);
  const st = await cfg();
  const url = appUrl(st);
  const now = Date.now();
  let n = 0, liberadas = 0;
  // 1) Libera horários reservados pelo portal que não foram pagos dentro do prazo
  if (st.cancelar_sem_pagamento) {
    const limite = new Date(now + (st.prazo_pagamento_h || 24) * 3600000).toISOString();
    const { data: venc } = await admin.from("sessions").select("*, patients(nome,email)")
      .eq("tipo", "sessao").eq("origem", "paciente").eq("pago", false).in("status", ["agendada", "confirmada"])
      .gte("inicio", new Date(now).toISOString()).lte("inicio", limite);
    const { data: psi } = await admin.from("profiles").select("email").eq("role", "psicologo").limit(1).maybeSingle();
    for (const s of (venc || []).filter((x: Any) => x.pag_metodo !== "isento")) {
      await admin.from("sessions").update({ status: "cancelada", cancelada_por: "sem_pagamento" }).eq("id", s.id);
      liberadas++;
      await sendEmail(s.patients?.email, "Horário liberado", emailHtml(st, "Seu horário foi liberado",
        `Olá, ${esc(String(s.patients?.nome || "").split(" ")[0])}! Como o pagamento da sessão de <b>${esc(quando(s.inicio, st.tz))}</b> não foi confirmado dentro do prazo, o horário voltou a ficar disponível. Se quiser, é só reservar outro horário pelo portal.`,
        url ? { texto: "Reservar outro horário", url: `${url}/#sessoes` } : undefined));
      await sendEmail(psi?.email, `Horário liberado: ${String(s.patients?.nome || "")}`, emailHtml(st, "Horário liberado por falta de pagamento",
        `A reserva de <b>${esc(s.patients?.nome)}</b> para <b>${esc(quando(s.inicio, st.tz))}</b> foi cancelada automaticamente e o horário voltou para a agenda livre.`,
        url ? { texto: "Ver agenda", url: `${url}/#agenda` } : undefined));
    }
  }
  async function janela(campo: string, de: number, ate: number, assunto: string, txt: string) {
    const { data } = await admin.from("sessions").select("*, patients(nome,email,tel)")
      .eq("tipo", "sessao").in("status", ["agendada", "confirmada"]).eq(campo, false)
      .gte("inicio", new Date(now + de).toISOString()).lte("inicio", new Date(now + ate).toISOString());
    for (const s of data || []) {
      const p = s.patients;
      const pago = s.pago || s.pag_metodo === "isento";
      const extras = [
        s.status === "agendada" ? "Por favor, confirme sua presença no portal." : "",
        !pago ? `O pagamento ainda está em aberto. A sala online é liberada assim que ele é confirmado.${s.origem === "paciente" && st.cancelar_sem_pagamento ? ` Pague até <b>${esc(quando(new Date(new Date(s.inicio).getTime() - (st.prazo_pagamento_h || 24) * 3600000).toISOString(), st.tz))}</b> para não perder o horário.` : ""}` : "",
        s.modo === "online" ? "A sessão é online: no horário, abra o portal e toque em <b>Entrar na sessão</b>." : "A sessão é presencial.",
      ].filter(Boolean).join("<br>");
      if (campo === "lembrete24" && st.whatsapp_ativo !== false && p?.tel) {
        if (pago) await waModelo(p.tel, "lembrete_sessao", [primeiro(p.nome), nomePsi(st), curto(s.inicio, st.tz)], { sessao: s.id, paciente: s.patient_id, rapidos: [`confirmar:${s.id}`, `cancelar:${s.id}`] });
        else await waModelo(p.tel, "lembrete_pagamento", [primeiro(p.nome), curto(s.inicio, st.tz), curto(new Date(new Date(s.inicio).getTime() - (st.prazo_pagamento_h || 24) * 3600000).toISOString(), st.tz)], { sessao: s.id, paciente: s.patient_id });
      }
      const ok = await sendEmail(p?.email, assunto, emailHtml(st, assunto,
        `Olá, ${esc(String(p?.nome || "").split(" ")[0])}! ${txt} <b>${esc(quando(s.inicio, st.tz))}</b>.<br><br>${extras}`,
        url ? (pago ? { texto: "Abrir meu portal", url: `${url}/#inicio` } : { texto: "Pagar agora", url: `${url}/#pagamentos` }) : undefined));
      await admin.from("sessions").update({ [campo]: true }).eq("id", s.id);
      if (ok) n++;
    }
  }
  const pz = (st.prazo_pagamento_h || 24) * 3600000;
  await janela("lembrete24", Math.max(20 * 3600000, pz + 2 * 3600000), Math.max(24 * 3600000, pz + 30 * 3600000), "Lembrete da sua sessão", "Passando para lembrar da sua sessão:");
  await janela("lembrete1", 0, 75 * 60000, "Sua sessão começa em breve", "Sua sessão começa em breve:");

  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: st.tz });
  const hora = Number(new Date().toLocaleString("en-US", { timeZone: st.tz, hour: "2-digit", hour12: false }));
  if (st.resumo_diario && hora >= 7 && st.ultimo_resumo !== hoje) {
    const { data: psi } = await admin.from("profiles").select("email").eq("role", "psicologo").limit(1).maybeSingle();
    const { data: ss } = await admin.from("sessions").select("inicio,modo,pago,pag_metodo,tipo,titulo, patients(nome)")
      .neq("status", "cancelada").gte("inicio", new Date(now - 12 * 3600000).toISOString())
      .lte("inicio", new Date(now + 24 * 3600000).toISOString()).order("inicio");
    const doDia = (ss || []).filter((s: Any) => new Date(s.inicio).toLocaleDateString("en-CA", { timeZone: st.tz }) === hoje);
    const lista = doDia.length
      ? "<ul style='padding-left:18px;margin:0'>" + doDia.map((s: Any) =>
        `<li style='margin:6px 0'><b>${new Date(s.inicio).toLocaleTimeString("pt-BR", { timeZone: st.tz, hour: "2-digit", minute: "2-digit" })}</b> — ${esc(s.tipo === "bloqueio" ? (s.titulo || "Horário bloqueado") : s.patients?.nome)} · ${s.modo}${s.tipo === "sessao" && !s.pago && s.pag_metodo !== "isento" ? " · <span style='color:#a3641c'>pagamento em aberto</span>" : ""}</li>`).join("") + "</ul>"
      : "Nenhuma sessão na agenda de hoje.";
    await sendEmail(psi?.email, `Agenda de hoje — ${doDia.length} ${doDia.length === 1 ? "sessão" : "sessões"}`,
      emailHtml(st, "Bom dia! Esta é a sua agenda de hoje", lista, url ? { texto: "Abrir o painel", url: `${url}/#painel` } : undefined));
    await admin.from("settings").update({ ultimo_resumo: hoje }).eq("id", 1);
  }
  // Google Meet: salas para sessões online já pagas da próxima semana + sincronia de canceladas/remarcadas
  let google: Any = null;
  try { google = await sincronizarGoogle(); } catch (e) { console.log("Google sync", e); }
  return json({ ok: true, lembretes: n, liberadas, google });
});
