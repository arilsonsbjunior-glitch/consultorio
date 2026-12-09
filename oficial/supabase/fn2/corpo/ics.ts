// Calendário privado de cada consultório (assinar no Google Agenda / Apple Calendário).
handler(async (req) => {
  const tk = new URL(req.url).searchParams.get("token") || "";
  if (!/^[0-9a-f-]{36}$/i.test(tk)) return new Response("Não autorizado", { status: 401 });
  const { data: st } = await admin.from("settings").select("*").eq("ics_token", tk).maybeSingle();
  if (!st) return new Response("Não autorizado", { status: 401 });
  const { data } = await admin.from("sessions").select("id,inicio,dur,modo,status,tipo,titulo, patients(nome)").eq("clinica_id", st.clinica_id)
    .neq("status", "cancelada").gte("inicio", new Date(Date.now() - 60 * 86400000).toISOString())
    .lte("inicio", new Date(Date.now() + 365 * 86400000).toISOString());
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const clean = (s: string) => s.replace(/[\\,;]/g, " ").replace(/\n/g, " ");
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Paz na Psicologia//Agenda//PT", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:" + clean(st.app_nome || "Consultório"), "X-WR-TIMEZONE:" + st.tz];
  for (const s of data || []) {
    const a = new Date(s.inicio), b = new Date(a.getTime() + (s.dur || 50) * 60000);
    const nome = String(s.patients?.nome || "Paciente").split(" ").map((w: string, i: number) => (i ? w[0] + "." : w)).join(" ");
    const titulo = s.tipo === "bloqueio" ? (s.titulo || "Horário bloqueado") : `Sessão — ${nome}`;
    L.push("BEGIN:VEVENT", `UID:${s.id}@paz`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(a)}`, `DTEND:${f(b)}`,
      `SUMMARY:${clean(titulo)}`, `DESCRIPTION:${clean(`${s.modo} · ${s.status}`)}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + clean(titulo), "TRIGGER:-PT30M", "END:VALARM", "END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return new Response(L.join("\r\n"), { headers: { ...cors, "Content-Type": "text/calendar; charset=utf-8" } });
});
