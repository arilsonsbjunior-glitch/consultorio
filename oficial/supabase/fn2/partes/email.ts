async function psiEmail(cid: string): Promise<string | null> {
  const { data } = await admin.from("profiles").select("email").eq("role", "psicologo").eq("clinica_id", cid).limit(1).maybeSingle();
  return data?.email || null;
}
function emailHtml(st: Any, titulo: string, corpo: string, botao?: { texto: string; url: string }) {
  const marca = esc(st?.app_nome || "Consultório");
  const prof = esc([st?.nome, st?.crp].filter(Boolean).join(" · "));
  return `<!doctype html><html><body style="margin:0;background:#f4f0fc;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#09031c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px;padding:36px 32px;border:1px solid #ece7f7">
<tr><td style="font-size:15px;font-weight:700;color:#43257a">${marca}</td></tr>
<tr><td style="padding-top:18px;font-size:24px;font-weight:700;line-height:1.25">${esc(titulo)}</td></tr>
<tr><td style="padding-top:14px;font-size:16px;line-height:1.6;color:#3d3850">${corpo}</td></tr>
${botao ? `<tr><td style="padding-top:26px"><a href="${esc(botao.url)}" style="display:inline-block;background:#905df4;color:#ffffff;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:6px">${esc(botao.texto)}</a></td></tr>` : ""}
<tr><td style="padding-top:30px;font-size:13px;color:#76767b;border-top:1px solid #f2f0f7">${prof}<br>Mensagem automática. Por sigilo, nenhuma informação clínica é enviada por e-mail.</td></tr>
</table></td></tr></table></body></html>`;
}
async function sendEmail(to: string | null | undefined, subject: string, html: string) {
  const key = env("RESEND_API_KEY");
  if (!key || !to) { console.log("[e-mail não enviado: Resend não configurado ou sem destinatário]", to, subject); return false; }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env("EMAIL_FROM") || "Paz na Psicologia <onboarding@resend.dev>", to: [to], subject, html }),
  });
  if (!r.ok) console.log("Resend", r.status, await r.text());
  return r.ok;
}
