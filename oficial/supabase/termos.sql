-- ===== Termos de uso + aceite obrigatório + aprovação automática do cadastro de psicólogas =====
create table if not exists plataforma_config (
  id int primary key default 1 check (id = 1),
  auto_aprovar boolean not null default true,
  termos_versao text not null default '2026-12-09'
);
insert into plataforma_config (id) values (1) on conflict do nothing;
alter table plataforma_config enable row level security;
drop policy if exists pc_adm on plataforma_config;
create policy pc_adm on plataforma_config for select using (is_admin());
grant select on plataforma_config to authenticated;

alter table profiles add column if not exists termos_em timestamptz;
alter table profiles add column if not exists termos_versao text;
alter table cadastros_psi add column if not exists termos_em timestamptz;
alter table cadastros_psi add column if not exists termos_versao text;
alter table cadastros_psi add column if not exists aprovado_auto boolean default false;
alter table cadastros_psi add column if not exists crp_conferido boolean default false;
alter table cadastros_psi add column if not exists alerta text;

-- Região do CRP de cada estado (Conselho Federal de Psicologia)
create or replace function crp_regiao(uf text) returns text language sql immutable as $$
  select case upper(uf)
    when 'DF' then '01' when 'PE' then '02' when 'BA' then '03' when 'MG' then '04' when 'RJ' then '05'
    when 'SP' then '06' when 'RS' then '07' when 'PR' then '08' when 'GO' then '09' when 'PA' then '10'
    when 'AP' then '10' when 'CE' then '11' when 'SC' then '12' when 'PB' then '13' when 'MS' then '14'
    when 'AL' then '15' when 'ES' then '16' when 'RN' then '17' when 'MT' then '18' when 'SE' then '19'
    when 'AM' then '20' when 'RR' then '20' when 'PI' then '21' when 'MA' then '22' when 'TO' then '23'
    when 'AC' then '24' when 'RO' then '24' end
$$;

-- Aprovação (sem checagem de quem chama; só é usada por dentro)
create or replace function _aprovar_cadastro(cad uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare c cadastros_psi%rowtype; cid uuid;
begin
  select * into c from cadastros_psi where id = cad;
  if not found then raise exception 'Cadastro não encontrado'; end if;
  if c.clinica_id is not null then return c.clinica_id; end if;
  insert into clinicas (nome, status) values (c.nome, 'ativa') returning id into cid;
  insert into settings (clinica_id, owner_email, app_nome, nome, crp, cidade, uf, pix, pix_nome, pix_cidade, app_url)
  values (cid, c.email, 'Paz na Psicologia', c.nome, 'CRP ' || c.crp, coalesce(c.cidade, ''), c.uf, '', c.nome, coalesce(c.cidade, ''),
    (select app_url from settings where id = 1));
  insert into google_auth (clinica_id) values (cid) on conflict do nothing;
  insert into invites (email, role, clinica_id) values (c.email, 'psicologo', cid);
  update cadastros_psi set status = 'aprovado', clinica_id = cid, analisado_em = now(), motivo = null where id = cad;
  return cid;
end $$;
revoke all on function _aprovar_cadastro(uuid) from public, anon, authenticated;

create or replace function aprovar_cadastro_psi(cad uuid) returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Sem permissão'; end if;
  update cadastros_psi set crp_conferido = true where id = cad;
  return _aprovar_cadastro(cad);
end $$;

-- Cadastro: exige aceite dos termos e confere a região do CRP com a UF. A aprovação automática (com consulta ao CFP) é feita pela função cadastro-psi.
drop function if exists pedir_cadastro_psi(text, text, text, text, text, text, boolean);
create or replace function pedir_cadastro_psi(p_nome text, p_email text, p_crp text, p_uf text, p_telefone text, p_cidade text, p_aceita boolean, p_termos boolean)
returns text language plpgsql security definer set search_path = public as $$
declare e text := lower(trim(p_email)); c text := upper(regexp_replace(coalesce(p_crp, ''), '\s', '', 'g')); u text := upper(trim(coalesce(p_uf, '')));
  cad uuid; al text;
begin
  if not coalesce(p_termos, false) then raise exception 'Para continuar, aceite os Termos de Uso e a Política de Privacidade'; end if;
  if length(trim(coalesce(p_nome, ''))) < 5 or trim(p_nome) !~ '\s' then raise exception 'Informe seu nome completo, como está no CRP'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'E-mail inválido'; end if;
  if crp_regiao(u) is null then raise exception 'Informe a UF do seu CRP'; end if;
  c := regexp_replace(c, '^CRP-?', '');
  if c ~ '^[0-9]{1,2}[/-][0-9]{4,6}$' then c := lpad(split_part(regexp_replace(c, '-', '/'), '/', 1), 2, '0') || '/' || split_part(regexp_replace(c, '-', '/'), '/', 2); end if;
  if c !~ '^[0-9]{2}/[0-9]{4,6}$' then raise exception 'CRP no formato região/número, com 4 a 6 números depois da barra (ex.: 16/12345)'; end if;
  if split_part(c, '/', 1) <> crp_regiao(u) then
    raise exception 'O CRP de % começa com % (ex.: %/12345). Confira a região e a UF.', u, crp_regiao(u), crp_regiao(u);
  end if;
  if exists (select 1 from profiles where lower(profiles.email) = e and role in ('psicologo','admin')) then
    raise exception 'Este e-mail já tem acesso. Use "Entrar".';
  end if;
  if exists (select 1 from cadastros_psi x where x.crp = c and lower(x.email) <> e and x.status = 'aprovado') then
    al := 'Este CRP já está em outro cadastro aprovado';
  end if;
  insert into cadastros_psi (nome, email, crp, uf, telefone, cidade, aceita_novidades, termos_em, termos_versao, alerta)
  values (trim(p_nome), e, c, u, nullif(trim(coalesce(p_telefone, '')), ''), nullif(trim(coalesce(p_cidade, '')), ''), coalesce(p_aceita, false), now(), (select termos_versao from plataforma_config where id = 1), al)
  on conflict (lower(email)) do update set nome = excluded.nome, crp = excluded.crp, uf = excluded.uf, telefone = excluded.telefone,
    cidade = excluded.cidade, aceita_novidades = excluded.aceita_novidades, termos_em = excluded.termos_em, termos_versao = excluded.termos_versao,
    alerta = excluded.alerta, status = case when cadastros_psi.status = 'recusado' then cadastros_psi.status else cadastros_psi.status end
  returning id into cad;
  if (select status from cadastros_psi where id = cad) = 'recusado' then raise exception 'Este cadastro não foi aprovado. Fale com o suporte.'; end if;
  return cad::text;
end $$;
revoke all on function pedir_cadastro_psi(text, text, text, text, text, text, boolean, boolean) from public;
grant execute on function pedir_cadastro_psi(text, text, text, text, text, text, boolean, boolean) to anon, authenticated, service_role;
grant execute on function _aprovar_cadastro(uuid) to service_role;
grant select, update on cadastros_psi, plataforma_config to service_role;

-- Aceite dos termos por quem já tem acesso (psicóloga, secretária, paciente)
create or replace function termos_versao_atual() returns text language sql stable security definer set search_path = public as $$
  select termos_versao from plataforma_config where id = 1
$$;
create or replace function aceitar_termos() returns void language sql security definer set search_path = public as $$
  update profiles set termos_em = now(), termos_versao = (select termos_versao from plataforma_config where id = 1) where id = auth.uid();
$$;
revoke all on function aceitar_termos() from public, anon;
grant execute on function aceitar_termos(), termos_versao_atual() to authenticated;

-- Administração: ligar/desligar aprovação automática e marcar CRP conferido
create or replace function definir_auto_aprovacao(ligar boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Sem permissão'; end if;
  update plataforma_config set auto_aprovar = ligar where id = 1;
end $$;
create or replace function marcar_crp_conferido(cad uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Sem permissão'; end if;
  update cadastros_psi set crp_conferido = true, alerta = null where id = cad;
end $$;
grant execute on function definir_auto_aprovacao(boolean), marcar_crp_conferido(uuid), aprovar_cadastro_psi(uuid) to authenticated;
update cadastros_psi set crp_conferido = true where status = 'aprovado' and not coalesce(aprovado_auto, false);
