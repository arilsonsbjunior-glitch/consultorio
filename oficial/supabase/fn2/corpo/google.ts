// Conecta a conta Google de cada psicóloga (Agenda + Meet).
// POST {acao:'conectar'|'desconectar'|'sync'}; GET ?code=&state= é a volta do Google.
handler(async (req) => {
  const volta = `${env("SUPABASE_URL")}/functions/v1/google`;
  const u = new URL(req.url);
  if (req.method === "GET") {
    const code = u.searchParams.get("code"), state = u.searchParams.get("state");
    const { data: ga } = state ? await admin.from("google_auth").select("clinica_id").eq("estado", state).maybeSingle() : { data: null };
    const st = ga?.clinica_id ? await cfg(ga.clinica_id) : null;
    const app = appUrl(st) || "/";
    if (!code || !ga?.clinica_id) return Response.redirect(`${app}/#ajustes`, 302);
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"), redirect_uri: volta, grant_type: "authorization_code" }),
    });
    const t = await r.json();
    if (!r.ok || !t.refresh_token) { console.log("Google troca", t); return Response.redirect(`${app}/#ajustes`, 302); }
    const me = await (await fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers: { Authorization: `Bearer ${t.access_token}` } })).json();
    await admin.from("google_auth").update({ refresh_token: t.refresh_token, estado: null, updated_at: new Date().toISOString() }).eq("clinica_id", ga.clinica_id);
    await admin.from("settings").update({ google_email: me.email || "conectada", sala_provedor: "meet" }).eq("clinica_id", ga.clinica_id);
    try { await sincronizarGoogle(ga.clinica_id); } catch (e) { console.log("Google sync", e); }
    return Response.redirect(`${app}/#ajustes`, 302);
  }
  const me = await who(req);
  const { acao } = await req.json();
  if (!me?.clinica_id) return json({ erro: "Sem permissão" }, 403);
  const cid = me.clinica_id;
  if (acao === "sync") {
    if (!ehEquipe(me, cid)) return json({ erro: "Sem permissão" }, 403);
    return json(await sincronizarGoogle(cid));
  }
  if (me.role !== "psicologo") return json({ erro: "Só a psicóloga pode conectar a conta Google" }, 403);
  if (acao === "desconectar") {
    await admin.from("google_auth").update({ refresh_token: null, estado: null }).eq("clinica_id", cid);
    await admin.from("settings").update({ google_email: null }).eq("clinica_id", cid);
    return json({ ok: true });
  }
  if (!env("GOOGLE_CLIENT_ID") || !env("GOOGLE_CLIENT_SECRET")) return json({ erro: "A conexão com o Google ainda não foi ativada na plataforma." }, 400);
  const estado = crypto.randomUUID();
  const { data: ja } = await admin.from("google_auth").select("id").eq("clinica_id", cid).maybeSingle();
  if (ja) await admin.from("google_auth").update({ estado }).eq("clinica_id", cid);
  else await admin.from("google_auth").insert({ clinica_id: cid, estado });
  const p = new URLSearchParams({
    client_id: env("GOOGLE_CLIENT_ID"), redirect_uri: volta, response_type: "code", access_type: "offline", prompt: "consent",
    scope: "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/userinfo.email", state: estado,
  });
  return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${p}` });
});
