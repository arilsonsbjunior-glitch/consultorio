// Chaves do Mercado Pago do consultório (cada psicóloga recebe na própria conta)
async function mpChaves(cid: string): Promise<{ token: string; segredo: string }> {
  const { data } = await admin.from("clinica_segredos").select("*").eq("clinica_id", cid).maybeSingle();
  if (data?.mp_access_token) return { token: data.mp_access_token, segredo: data.mp_webhook_secret || "" };
  const { data: s1 } = await admin.from("settings").select("clinica_id").eq("id", 1).maybeSingle();
  if (s1?.clinica_id === cid) return { token: env("MP_ACCESS_TOKEN"), segredo: env("MP_WEBHOOK_SECRET") };
  return { token: "", segredo: "" };
}
