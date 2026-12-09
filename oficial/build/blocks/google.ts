// ---- Google Agenda + Meet (nos dois sentidos) ----
async function gToken(): Promise<string | null> {
  if (!env("GOOGLE_CLIENT_ID") || !env("GOOGLE_CLIENT_SECRET")) return null;
  const { data } = await admin.from("google_auth").select("refresh_token").eq("id", 1).maybeSingle();
  if (!data?.refresh_token) return null;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"), refresh_token: data.refresh_token, grant_type: "refresh_token" }),
  });
  const j = await r.json();
  if (!r.ok) { console.log("Google token", j); return null; }
  return j.access_token;
}
const GCAL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
// Garante que a sessão tem um evento no Google Agenda da psicóloga.
// Online: o evento já nasce com link do Meet (só a psicóloga vê).
// convidar=true (sessão paga): o paciente entra como convidado e recebe o convite do Google.
async function garantirEvento(s: Any, pac: Any, convidar: boolean, tk?: string | null): Promise<string | null> {
  // Regra da Agda: o paciente nunca recebe o convite do Google com o link; ele só vê o link pelo app,
  // 15 minutos antes e com o pagamento confirmado. Cada sessão tem a sua própria sala do Meet.
  convidar = false;
  const { data: ex } = await admin.from("salas").select("*").eq("session_id", s.id).maybeSingle();
  tk = tk ?? await gToken();
  const H = { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" };
  if (ex?.event_id) {
    if (tk && convidar && !ex.convidado && pac?.email) {
      const r = await fetch(`${GCAL}/${ex.event_id}?sendUpdates=all`, { method: "PATCH", headers: H,
        body: JSON.stringify({ attendees: [{ email: pac.email, displayName: pac.nome || undefined }] }) });
      if (r.ok) await admin.from("salas").update({ convidado: true }).eq("session_id", s.id); else console.log("Google convite", await r.text());
    }
    return ex.url || null;
  }
  if (!tk) return null;
  const online = s.modo === "online";
  const ini = new Date(s.inicio), fim = new Date(ini.getTime() + (s.dur || 50) * 60000);
  const comConvite = convidar && !!pac?.email;
  const body: Any = {
    summary: `Sessão · ${String(pac?.nome || "Paciente").split(" ")[0]}`,
    description: `Sessão ${online ? "online" : "presencial"}. Criada pelo app Paz na Psicologia.`,
    start: { dateTime: ini.toISOString() }, end: { dateTime: fim.toISOString() },
    visibility: "private", guestsCanSeeOtherGuests: false, guestsCanInviteOthers: false,
    extendedProperties: { private: { paz_sessao: String(s.id) } },
  };
  if (online) body.conferenceData = { createRequest: { requestId: String(s.id), conferenceSolutionKey: { type: "hangoutsMeet" } } };
  if (comConvite) body.attendees = [{ email: pac.email, displayName: pac.nome || undefined }];
  const r = await fetch(`${GCAL}?conferenceDataVersion=1&sendUpdates=${comConvite ? "all" : "none"}`, { method: "POST", headers: H, body: JSON.stringify(body) });
  const ev = await r.json();
  if (!r.ok) { console.log("Google Agenda", ev); return null; }
  let url: string | undefined = ev.hangoutLink;
  for (let i = 0; online && i < 4 && !url; i++) {
    await new Promise((ok) => setTimeout(ok, 1500));
    url = (await (await fetch(`${GCAL}/${ev.id}`, { headers: H })).json()).hangoutLink;
  }
  await admin.from("salas").upsert({ session_id: s.id, url: url || null, event_id: ev.id, inicio: s.inicio, convidado: comConvite });
  return url || null;
}
const garantirMeet = garantirEvento;
// Sincroniza nos dois sentidos:
//  app → Google: toda sessão futura vira evento; canceladas somem; remarcadas mudam de horário; pagas convidam o paciente.
//  Google → app: compromissos dela no Google bloqueiam esses horários no app (tabela google_busy).
async function sincronizarGoogle(): Promise<Any> {
  const tk = await gToken();
  if (!tk) return { google: false };
  const H = { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" };
  let removidos = 0, movidos = 0, criados = 0;
  const { data: ss } = await admin.from("salas").select("*, sessions(inicio,dur,status)");
  for (const x of ss || []) {
    const s = x.sessions;
    if (!s || ["cancelada", "remarcada"].includes(s.status)) {
      if (x.event_id) await fetch(`${GCAL}/${x.event_id}?sendUpdates=all`, { method: "DELETE", headers: H });
      await admin.from("salas").delete().eq("session_id", x.session_id); removidos++;
    } else if (x.inicio && x.event_id && new Date(x.inicio).getTime() !== new Date(s.inicio).getTime()) {
      const ini = new Date(s.inicio), fim = new Date(ini.getTime() + (s.dur || 50) * 60000);
      const r = await fetch(`${GCAL}/${x.event_id}?sendUpdates=all`, { method: "PATCH", headers: H, body: JSON.stringify({ start: { dateTime: ini.toISOString() }, end: { dateTime: fim.toISOString() } }) });
      if (r.ok) { await admin.from("salas").update({ inicio: s.inicio }).eq("session_id", x.session_id); movidos++; }
    }
  }
  const agora = Date.now(), ate = agora + 60 * 864e5;
  const { data: fut } = await admin.from("sessions").select("*, patients(nome,email)").eq("tipo", "sessao")
    .in("status", ["agendada", "confirmada"]).gte("inicio", new Date(agora - 3600000).toISOString()).lte("inicio", new Date(ate).toISOString());
  const { data: tem } = await admin.from("salas").select("session_id,convidado");
  const mapa = new Map((tem || []).map((x: Any) => [x.session_id, x]));
  for (const s of fut || []) {
    const pago = s.pago || s.pag_metodo === "isento";
    const ja: Any = mapa.get(s.id);
    if (!ja || (pago && !ja.convidado && s.patients?.email)) { try { await garantirEvento(s, s.patients, pago, tk); criados++; } catch (e) { console.log("Google evento", e); } }
  }
  // Google → app
  const { data: nossos } = await admin.from("salas").select("event_id");
  const ids = new Set((nossos || []).map((x: Any) => x.event_id));
  const q = new URLSearchParams({ timeMin: new Date(agora).toISOString(), timeMax: new Date(ate).toISOString(), singleEvents: "true", maxResults: "2500", orderBy: "startTime" });
  const r = await fetch(`${GCAL}?${q}`, { headers: H });
  const j = await r.json();
  if (!r.ok) { console.log("Google leitura", j); return { google: true, removidos, movidos, criados, ocupados: null }; }
  const st = await cfg();
  const dia = (d: string) => new Date(`${d}T00:00:00${st?.tz === "America/Sao_Paulo" ? "-03:00" : "Z"}`).toISOString();
  const busy = (j.items || []).filter((e: Any) => e.status !== "cancelled" && e.transparency !== "transparent" && !ids.has(e.id) && !e.extendedProperties?.private?.paz_sessao)
    .map((e: Any) => ({ inicio: e.start?.dateTime || dia(e.start?.date), fim: e.end?.dateTime || dia(e.end?.date) }))
    .filter((b: Any) => b.inicio && b.fim);
  await admin.from("google_busy").delete().gte("id", 0);
  if (busy.length) await admin.from("google_busy").insert(busy);
  return { google: true, removidos, movidos, criados, ocupados: busy.length };
}
