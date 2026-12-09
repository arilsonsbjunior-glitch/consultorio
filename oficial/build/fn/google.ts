// usa: google
// Conecta a conta Google da psicóloga (para criar as salas no Google Meet).
// POST {acao:'conectar'} → endereço de autorização do Google; POST {acao:'desconectar'};
// GET ?code=&state= → volta do Google, guarda a chave e retorna ao app.
handler(async (req) => {
  const st = await cfg();
  const volta = `${env("SUPABASE_URL")}/functions/v1/google`;
  const u = new URL(req.url);
  if (req.method === "GET") {
    const code = u.searchParams.get("code"), state = u.searchParams.get("state");
    const { data: ga } = await admin.from("google_auth").select("estado").eq("id", 1).maybeSingle();
    const app = appUrl(st) || "/";
    if (!code || !state || !ga?.estado || state !== ga.estado) return Response.redirect(`${app}/#ajustes`, 302);
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"), redirect_uri: volta, grant_type: "authorization_code" }),
    });
    const t = await r.json();
    if (!r.ok || !t.refresh_token) { console.log("Google troca", t); return Response.redirect(`${app}/#ajustes`, 302); }
    const me = await (await fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers: { Authorization: `Bearer ${t.access_token}` } })).json();
    await admin.from("google_auth").update({ refresh_token: t.refresh_token, estado: null, updated_at: new Date().toISOString() }).eq("id", 1);
    await admin.from("settings").update({ google_email: me.email || "conectada", sala_provedor: "meet" }).eq("id", 1);
    try { await sincronizarGoogle(); } catch (e) { console.log("Google sync", e); }
    return Response.redirect(`${app}/#ajustes`, 302);
  }
  const me = await who(req);
  const { acao } = await req.json();
  if (acao === "sync") {
    if (!me || !["psicologo", "secretaria"].includes(me.role)) return json({ erro: "Sem permissão" }, 403);
    return json(await sincronizarGoogle());
  }
  if (!me || me.role !== "psicologo") return json({ erro: "Só a psicóloga pode conectar a conta Google" }, 403);
  if (acao === "desconectar") {
    await admin.from("google_auth").update({ refresh_token: null, estado: null }).eq("id", 1);
    await admin.from("settings").update({ google_email: null }).eq("id", 1);
    return json({ ok: true });
  }
  if (!env("GOOGLE_CLIENT_ID") || !env("GOOGLE_CLIENT_SECRET")) return json({ erro: "Falta configurar GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET no Supabase (veja o guia)." }, 400);
  const estado = crypto.randomUUID();
  await admin.from("google_auth").upsert({ id: 1, estado });
  const p = new URLSearchParams({
    client_id: env("GOOGLE_CLIENT_ID"), redirect_uri: volta, response_type: "code", access_type: "offline", prompt: "consent",
    scope: "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/userinfo.email", state: estado,
  });
  return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${p}` });
});
