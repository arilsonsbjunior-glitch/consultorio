// Sincroniza um consultório nos dois sentidos (app → Google e Google → app)
async function sincronizarGoogle(cid: string): Promise<Any> {
  const tk = await gToken(cid);
  if (!tk) return { google: false };
  const H = { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" };
  let removidos = 0, movidos = 0, criados = 0;
  const { data: ss } = await admin.from("salas").select("*, sessions!inner(inicio,dur,status,clinica_id)").eq("sessions.clinica_id", cid);
  for (const x of ss || []) {
    const s = x.sessions;
    if (!s || ["cancelada", "remarcada"].includes(s.status)) {
      if (x.event_id) await fetch(`${GCAL}/${x.event_id}?sendUpdates=none`, { method: "DELETE", headers: H });
      await admin.from("salas").delete().eq("session_id", x.session_id); removidos++;
    } else if (x.inicio && x.event_id && new Date(x.inicio).getTime() !== new Date(s.inicio).getTime()) {
      const ini = new Date(s.inicio), fim = new Date(ini.getTime() + (s.dur || 50) * 60000);
      const r = await fetch(`${GCAL}/${x.event_id}?sendUpdates=none`, { method: "PATCH", headers: H, body: JSON.stringify({ start: { dateTime: ini.toISOString() }, end: { dateTime: fim.toISOString() } }) });
      if (r.ok) { await admin.from("salas").update({ inicio: s.inicio }).eq("session_id", x.session_id); movidos++; }
    }
  }
  const agora = Date.now(), ate = agora + 60 * 864e5;
  const { data: fut } = await admin.from("sessions").select("*, patients(nome,email)").eq("clinica_id", cid).eq("tipo", "sessao")
    .in("status", ["agendada", "confirmada"]).gte("inicio", new Date(agora - 3600000).toISOString()).lte("inicio", new Date(ate).toISOString());
  const { data: tem } = await admin.from("salas").select("session_id").in("session_id", (fut || []).map((s: Any) => s.id));
  const ja = new Set((tem || []).map((x: Any) => x.session_id));
  for (const s of fut || []) if (!ja.has(s.id)) { try { await garantirEvento(s, s.patients, tk); criados++; } catch (e) { console.log("Google evento", e); } }
  const { data: nossos } = await admin.from("salas").select("event_id, sessions!inner(clinica_id)").eq("sessions.clinica_id", cid);
  const ids = new Set((nossos || []).map((x: Any) => x.event_id));
  const q = new URLSearchParams({ timeMin: new Date(agora).toISOString(), timeMax: new Date(ate).toISOString(), singleEvents: "true", maxResults: "2500", orderBy: "startTime" });
  const r = await fetch(`${GCAL}?${q}`, { headers: H });
  const j = await r.json();
  if (!r.ok) { console.log("Google leitura", j); return { google: true, removidos, movidos, criados, ocupados: null }; }
  const st = await cfg(cid);
  const dia = (d: string) => new Date(`${d}T00:00:00${st?.tz === "America/Sao_Paulo" ? "-03:00" : "Z"}`).toISOString();
  const busy = (j.items || []).filter((e: Any) => e.status !== "cancelled" && e.transparency !== "transparent" && !ids.has(e.id) && !e.extendedProperties?.private?.paz_sessao)
    .map((e: Any) => ({ clinica_id: cid, inicio: e.start?.dateTime || dia(e.start?.date), fim: e.end?.dateTime || dia(e.end?.date) }))
    .filter((b: Any) => b.inicio && b.fim);
  await admin.from("google_busy").delete().eq("clinica_id", cid);
  if (busy.length) await admin.from("google_busy").insert(busy);
  return { google: true, removidos, movidos, criados, ocupados: busy.length };
}
