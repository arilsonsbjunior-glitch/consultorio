async function waTexto(tel: unknown, texto: string) {
  const para = waNum(tel);
  if (!waLigado() || !para) return false;
  const [ok] = await waEnviar({ to: para, type: "text", text: { body: texto } });
  return ok;
}
