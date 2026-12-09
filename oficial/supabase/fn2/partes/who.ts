async function who(req: Request): Promise<Any | null> {
  const t = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!t) return null;
  const { data } = await admin.auth.getUser(t);
  if (!data?.user) return null;
  const { data: p } = await admin.from("profiles").select("*").eq("id", data.user.id).maybeSingle();
  if (!p) return null;
  if (p.clinica_id) {
    const { data: c } = await admin.from("clinicas").select("status").eq("id", p.clinica_id).maybeSingle();
    if (c?.status !== "ativa") return null;
  }
  return p;
}
const ehEquipe = (me: Any, cid: string) => ["psicologo", "secretaria"].includes(me.role) && me.clinica_id === cid;
