// usa: google
// Libera a sala de vídeo: psicóloga sempre; paciente só com pagamento confirmado e no horário.
handler(async (req) => {
  const me = await who(req);
  if (!me) return json({ erro: "Não autenticado" }, 401);
  const { session_id } = await req.json();
  const { data: s } = await admin.from("sessions").select("*, patients(nome,email)").eq("id", session_id).maybeSingle();
  if (!s || s.tipo !== "sessao") return json({ erro: "Sessão não encontrada" }, 404);
  const isPsi = me.role === "psicologo";
  const isPac = me.role === "paciente" && s.patient_id === me.patient_id;
  if (!isPsi && !isPac) return json({ erro: "Sem permissão" }, 403);
  if (s.status === "cancelada") return json({ bloqueado: true, motivo: "cancelada", texto: "Esta sessão foi cancelada." });
  const ini = new Date(s.inicio).getTime(), fim = ini + (s.dur || 50) * 60000, now = Date.now();
  if (isPac) {
    if (!s.pago && s.pag_metodo !== "isento") return json({ bloqueado: true, motivo: "pagamento", texto: "A sala é liberada assim que o pagamento é confirmado." });
    if (now < ini - 15 * 60000) return json({ bloqueado: true, motivo: "cedo", abre: new Date(ini - 15 * 60000).toISOString(), texto: "A sala abre 15 minutos antes do horário." });
    if (now > fim + 30 * 60000) return json({ bloqueado: true, motivo: "encerrada", texto: "O horário desta sessão já terminou." });
  }
  const st = await cfg();
  if ((st?.sala_provedor || "meet") === "meet") {
    const pago = s.pago || s.pag_metodo === "isento";
    const url = await garantirMeet(s, s.patients, pago);
    if (url) return json({ provedor: "meet", url });
  }
  const nomeUser = isPsi ? "Psicóloga" : String(s.patients?.nome || "Paciente").split(" ")[0];
  const key = env("DAILY_API_KEY");
  const dom = env("DAILY_DOMAIN").replace(/^https?:\/\//, "").replace(/\.daily\.co.*$/, "").replace(/\/.*$/, "");
  if (!key || !dom) {
    let room = s.room_name;
    if (!room || !room.startsWith("sereno-")) {
      room = "sereno-" + crypto.randomUUID();
      await admin.from("sessions").update({ room_name: room }).eq("id", s.id);
    }
    return json({ provedor: "jitsi", url: `https://meet.jit.si/${room}` });
  }
  const H = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  const name = "s" + String(s.id).replace(/-/g, "");
  const g = await fetch(`https://api.daily.co/v1/rooms/${name}`, { headers: H });
  if (g.status === 404) {
    const c = await fetch("https://api.daily.co/v1/rooms", {
      method: "POST", headers: H,
      body: JSON.stringify({ name, privacy: "private", properties: { exp: Math.floor((fim + 3 * 3600000) / 1000), enable_chat: true, enable_prejoin_ui: true } }),
    });
    if (!c.ok) { console.log("Daily sala", await c.text()); return json({ erro: "Não foi possível criar a sala de vídeo" }, 502); }
  } else if (!g.ok) { console.log("Daily", await g.text()); return json({ erro: "Erro no serviço de vídeo" }, 502); }
  const exp = isPsi ? Math.floor(Math.max(fim + 3 * 3600000, now + 3 * 3600000) / 1000) : Math.floor((fim + 30 * 60000) / 1000);
  const t = await fetch("https://api.daily.co/v1/meeting-tokens", {
    method: "POST", headers: H,
    body: JSON.stringify({ properties: { room_name: name, is_owner: isPsi, user_name: nomeUser, exp, eject_at_token_exp: !isPsi } }),
  });
  const td = await t.json();
  if (!t.ok) { console.log("Daily token", td); return json({ erro: "Erro ao gerar o acesso à sala" }, 502); }
  if (s.room_name !== name) await admin.from("sessions").update({ room_name: name }).eq("id", s.id);
  return json({ provedor: "daily", url: `https://${dom}.daily.co/${name}?t=${td.token}` });
});
