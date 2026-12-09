// Cadastro de psicóloga: confere os dados, consulta o CRP no Conselho e aprova sozinho quando está ativo.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const env = (k: string) => Deno.env.get(k) ?? "";
const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
// deno-lint-ignore no-explicit-any
type Any = any;
async function consultarCfp(crp: string, uf: string, nome: string): Promise<"ativo" | "nao" | "indisponivel"> {
  const tk = env("INFOSIMPLES_TOKEN");
  if (!tk) return "indisponivel";
  try {
    const r = await fetch("https://api.infosimples.com/api/v2/consultas/cfp/cadastro", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: tk, timeout: "90", registro: crp.split("/")[1], uf }),
    });
    const j: Any = await r.json();
    if (j.code !== 200) { console.log("CFP", j.code, j.code_message); return j.code === 612 ? "nao" : "indisponivel"; }
    const lista: Any[] = (j.data || []).flatMap((d: Any) => d.resultados || d.inscricoes || []);
    const num = crp.split("/")[1].replace(/^0+/, "");
    const p1 = norm(nome).split(" ")[0];
    const ok = lista.some((x) => /ATIV/.test(norm(x.situacao)) && String(x.registro || "").replace(/\D/g, "").replace(/^0+/, "").endsWith(num) && norm(x.nome).includes(p1));
    return ok ? "ativo" : "nao";
  } catch (e) { console.log("CFP erro", e); return "indisponivel"; }
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b: Any = await req.json();
    const { data: cad, error } = await admin.rpc("pedir_cadastro_psi", {
      p_nome: b.nome, p_email: b.email, p_crp: b.crp, p_uf: b.uf, p_telefone: b.telefone || "", p_cidade: b.cidade || "", p_aceita: !!b.aceita, p_termos: !!b.termos,
    });
    if (error) return json({ erro: error.message }, 400);
    const { data: c } = await admin.from("cadastros_psi").select("*").eq("id", cad).single();
    if (c.status === "aprovado") return json({ status: "aprovado" });
    const { data: cfg } = await admin.from("plataforma_config").select("*").eq("id", 1).single();
    if (!cfg?.auto_aprovar || c.alerta) return json({ status: "pendente" });
    const v = await consultarCfp(c.crp, c.uf, c.nome);
    if (v === "nao") {
      await admin.from("cadastros_psi").update({ alerta: "CRP não encontrado como ativo no Conselho" }).eq("id", cad);
      return json({ status: "pendente" });
    }
    const { error: e2 } = await admin.rpc("_aprovar_cadastro", { cad });
    if (e2) return json({ erro: e2.message }, 400);
    await admin.from("cadastros_psi").update({ aprovado_auto: true, crp_conferido: v === "ativo" }).eq("id", cad);
    return json({ status: "aprovado", conferido: v === "ativo" });
  } catch (e) { console.error(e); return json({ erro: String((e as Error)?.message || e) }, 500); }
});
