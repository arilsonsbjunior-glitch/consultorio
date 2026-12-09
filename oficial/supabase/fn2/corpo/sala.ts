// Sala de vídeo: psicóloga do consultório sempre; paciente só com pagamento confirmado e a partir de 15 minutos antes.
// Cada sessão tem a sua sala (Google Meet da psicóloga, ou Jitsi quando o Google não está conectado).
handler(async (req) => {
  const me = await who(req);
  if (!me) return json({ erro: "Não autenticado" }, 401);
  const { session_id } = await req.json();
  const { data: s } = await admin.from("sessions").select("*, patients(nome,email)").eq("id", session_id).maybeSingle();
  if (!s || s.tipo !== "sessao") return json({ erro: "Sessão não encontrada" }, 404);
  const isPsi = me.role === "psicologo" && me.clinica_id === s.clinica_id;
  const isPac = me.role === "paciente" && s.patient_id === me.patient_id;
  if (!isPsi && !isPac) return json({ erro: "Sem permissão" }, 403);
  if (s.status === "cancelada") return json({ bloqueado: true, motivo: "cancelada", texto: "Esta sessão foi cancelada." });
  if (s.modo === "presencial") return json({ bloqueado: true, motivo: "presencial", texto: "Esta sessão é presencial." });
  const ini = new Date(s.inicio).getTime(), fim = ini + (s.dur || 50) * 60000, now = Date.now();
  if (isPac) {
    if (!s.pago && s.pag_metodo !== "isento") return json({ bloqueado: true, motivo: "pagamento", texto: "A sala é liberada assim que o pagamento é confirmado." });
    if (now < ini - 15 * 60000) return json({ bloqueado: true, motivo: "cedo", abre: new Date(ini - 15 * 60000).toISOString(), texto: "A sala abre 15 minutos antes do horário." });
    if (now > fim + 30 * 60000) return json({ bloqueado: true, motivo: "encerrada", texto: "O horário desta sessão já terminou." });
  }
  const st = await cfg(s.clinica_id);
  if ((st?.sala_provedor || "meet") === "meet") {
    const url = await garantirEvento(s, s.patients);
    if (url) return json({ provedor: "meet", url });
  }
  let room = s.room_name;
  if (!room || !room.startsWith("paz-")) {
    room = "paz-" + crypto.randomUUID();
    await admin.from("sessions").update({ room_name: room }).eq("id", s.id);
  }
  return json({ provedor: "jitsi", url: `https://meet.jit.si/${room}` });
});
