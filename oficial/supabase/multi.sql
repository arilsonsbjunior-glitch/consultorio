-- =====================================================================
-- PLATAFORMA PARA VÁRIAS PSICÓLOGAS (multi-consultório)
-- Rodar DEPOIS do schema.sql. Pode rodar mais de uma vez.
-- Cada psicóloga tem o seu consultório (clinica). Tudo que ela e os pacientes
-- dela veem fica preso ao consultório dela pela segurança por linha (RLS).
-- Psicóloga nova só entra depois de aprovada pelo administrador da plataforma
-- (CRP conferido no Cadastro Nacional do CFP).
-- =====================================================================

-- ---------- Consultórios ----------
create table if not exists clinicas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  status text not null default 'ativa' check (status in ('ativa','bloqueada')),
  created_at timestamptz default now()
);
alter table clinicas enable row level security;

-- ---------- Administradores da plataforma ----------
create table if not exists plataforma_admins (email text primary key);
alter table plataforma_admins enable row level security;
insert into plataforma_admins (email) values ('arilson.sbjunior@gmail.com') on conflict do nothing;

-- ---------- Pedidos de cadastro de psicólogas (também é a lista de contatos da plataforma) ----------
create table if not exists cadastros_psi (
  id uuid primary key default gen_random_uuid(),
  nome text not null, email text not null, crp text not null, uf text not null,
  telefone text, cidade text, aceita_novidades boolean default false,
  status text not null default 'pendente' check (status in ('pendente','aprovado','recusado')),
  motivo text, clinica_id uuid references clinicas on delete set null,
  created_at timestamptz default now(), analisado_em timestamptz
);
create unique index if not exists cadastros_psi_email_uq on cadastros_psi (lower(email));
alter table cadastros_psi enable row level security;

-- ---------- Configurações: uma linha por consultório ----------
alter table settings drop constraint if exists settings_id_check;
create sequence if not exists settings_id_seq start 2 owned by settings.id;
alter table settings alter column id set default nextval('settings_id_seq');
alter table settings add column if not exists clinica_id uuid references clinicas on delete cascade;
alter table settings add column if not exists mp_conectado boolean default false;
alter table settings add column if not exists uf text default '';
create unique index if not exists settings_clinica_uq on settings (clinica_id);

-- Consultório da Agda (o que já existia) vira o primeiro
do $$ declare cid uuid; begin
  select clinica_id into cid from settings where id = 1;
  if cid is null then
    insert into clinicas (nome, status) values ('Agda Paz', 'ativa') returning id into cid;
    update settings set clinica_id = cid where id = 1;
  end if;
end $$;

-- ---------- Papéis ----------
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check check (role in ('admin','psicologo','secretaria','paciente'));
alter table profiles add column if not exists clinica_id uuid references clinicas on delete cascade;

create or replace function my_clinica() returns uuid language sql stable security definer set search_path = public as
$$ select clinica_id from profiles where id = auth.uid() $$;
create or replace function is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select role = 'admin' from profiles where id = auth.uid()), false) $$;
-- equipe só vale com o consultório ativo
create or replace function is_staff() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select p.role in ('psicologo','secretaria') and c.status = 'ativa' from profiles p join clinicas c on c.id = p.clinica_id where p.id = auth.uid()), false) $$;
create or replace function is_psi() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select p.role = 'psicologo' and c.status = 'ativa' from profiles p join clinicas c on c.id = p.clinica_id where p.id = auth.uid()), false) $$;

-- ---------- Toda tabela de dados ganha o consultório ----------
do $$ declare t text; cid uuid; begin
  select clinica_id into cid from settings where id = 1;
  foreach t in array array['patients','invites','sessions','expenses','tasks','anamnese','notes','mood','scales','documents','pix_charges','audit','google_busy','wa_log'] loop
    execute format('alter table %I add column if not exists clinica_id uuid references clinicas on delete cascade', t);
    execute format('update %I set clinica_id = %L where clinica_id is null', t, cid);
    execute format('alter table %I alter column clinica_id set default my_clinica()', t);
  end loop;
  update profiles set clinica_id = cid where clinica_id is null and role <> 'admin';
end $$;
-- pacientes: e-mail único dentro de cada consultório
drop index if exists patients_email_uq;
create unique index if not exists patients_email_clinica_uq on patients (clinica_id, lower(email)) where email is not null and email <> '';
-- convites: o mesmo e-mail pode ser convidado por consultórios diferentes
alter table invites drop constraint if exists invites_pkey;
alter table invites drop constraint if exists invites_role_check;
alter table invites add constraint invites_role_check check (role in ('psicologo','secretaria'));
create unique index if not exists invites_email_clinica_uq on invites (lower(email), clinica_id);
create index if not exists sessions_clinica_idx on sessions (clinica_id, inicio);
create index if not exists patients_clinica_idx on patients (clinica_id);

-- Google: uma conexão por consultório
alter table google_auth drop constraint if exists google_auth_id_check;
alter table google_auth add column if not exists clinica_id uuid references clinicas on delete cascade;
update google_auth set clinica_id = (select clinica_id from settings where id = 1) where id = 1 and clinica_id is null;
create unique index if not exists google_auth_clinica_uq on google_auth (clinica_id);
create sequence if not exists google_auth_id_seq start 2 owned by google_auth.id;
alter table google_auth alter column id set default nextval('google_auth_id_seq');

-- Chaves do Mercado Pago de cada consultório (ninguém lê pelo app; só as funções do servidor)
create table if not exists clinica_segredos (
  clinica_id uuid primary key references clinicas on delete cascade,
  mp_access_token text, mp_webhook_secret text, updated_at timestamptz default now()
);
alter table clinica_segredos enable row level security;

-- ---------- Novo usuário: quem pode entrar ----------
create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare inv invites%rowtype; pt patients%rowtype; cid uuid;
begin
  -- administrador da plataforma
  if exists (select 1 from plataforma_admins where lower(email) = lower(new.email)) then
    insert into profiles (id, role, email) values (new.id, 'admin', new.email);
    return new;
  end if;
  -- dona de um consultório (configurado pelo e-mail em settings) que ainda não tem psicóloga
  select s.clinica_id into cid from settings s where lower(s.owner_email) = lower(new.email)
    and not exists (select 1 from profiles p where p.clinica_id = s.clinica_id and p.role = 'psicologo') limit 1;
  if cid is not null then
    insert into profiles (id, role, email, clinica_id) values (new.id, 'psicologo', new.email, cid);
    return new;
  end if;
  -- psicóloga aprovada ou secretária convidada
  select * into inv from invites where lower(email) = lower(new.email) order by created_at desc limit 1;
  if found then
    insert into profiles (id, role, email, clinica_id) values (new.id, inv.role, new.email, inv.clinica_id);
    delete from invites where lower(email) = lower(new.email) and clinica_id = inv.clinica_id;
    return new;
  end if;
  -- paciente cadastrado por uma psicóloga
  select * into pt from patients where lower(email) = lower(new.email) order by created_at desc limit 1;
  if found then
    insert into profiles (id, role, email, patient_id, clinica_id) values (new.id, 'paciente', new.email, pt.id, pt.clinica_id);
    update patients set user_id = new.id where id = pt.id;
    return new;
  end if;
  raise exception 'E-mail não autorizado';
end $$;
revoke all on function handle_new_user() from public, anon, authenticated;

-- ---------- Regras de acesso (RLS) presas ao consultório ----------
do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy if exists %I on %I', r.policyname, r.tablename);
  end loop;
end $$;

create policy cl_sel on clinicas for select using (id = my_clinica() or is_admin());
create policy cl_adm on clinicas for update using (is_admin()) with check (is_admin());
create policy ca_adm on cadastros_psi for select using (is_admin());
create policy ca_adm_upd on cadastros_psi for update using (is_admin()) with check (is_admin());
create policy pa_adm on plataforma_admins for select using (is_admin());

create policy s_sel on settings for select using ((is_staff() and clinica_id = my_clinica()) or is_admin());
create policy s_upd on settings for update using (is_psi() and clinica_id = my_clinica()) with check (is_psi() and clinica_id = my_clinica());

create policy p_staff on patients for all using (is_staff() and clinica_id = my_clinica()) with check (is_staff() and clinica_id = my_clinica());
create policy p_self on patients for select using (id = my_patient());

create policy pr_self on profiles for select using (id = auth.uid() or (is_psi() and clinica_id = my_clinica()) or is_admin());
create policy pr_psi_del on profiles for delete using (is_psi() and clinica_id = my_clinica() and role = 'secretaria');
create policy inv_psi on invites for all using (is_psi() and clinica_id = my_clinica()) with check (is_psi() and clinica_id = my_clinica() and role = 'secretaria');

create policy se_staff on sessions for all using (is_staff() and clinica_id = my_clinica()) with check (is_staff() and clinica_id = my_clinica());
create policy se_self on sessions for select using (patient_id = my_patient());

create policy ex_staff on expenses for all using (is_staff() and clinica_id = my_clinica()) with check (is_staff() and clinica_id = my_clinica());
create policy tk_staff on tasks for all using (is_staff() and clinica_id = my_clinica()) with check (is_staff() and clinica_id = my_clinica());

create policy an_psi on anamnese for all using (is_psi() and clinica_id = my_clinica()) with check (is_psi() and clinica_id = my_clinica());
create policy an_self on anamnese for select using (patient_id = my_patient());

create policy no_sel on notes for select using (is_psi() and clinica_id = my_clinica());
create policy no_ins on notes for insert with check (is_psi() and clinica_id = my_clinica());
create policy no_upd on notes for update using (is_psi() and clinica_id = my_clinica()) with check (is_psi() and clinica_id = my_clinica());
create policy nh_psi on note_history for select using (is_psi() and exists (select 1 from notes n where n.id = note_id and n.clinica_id = my_clinica()));

create policy mo_psi on mood for select using (is_psi() and clinica_id = my_clinica());
create policy mo_self on mood for all using (patient_id = my_patient()) with check (patient_id = my_patient());

create policy sc_psi on scales for all using (is_psi() and clinica_id = my_clinica()) with check (is_psi() and clinica_id = my_clinica());
create policy sc_self on scales for select using (patient_id = my_patient());

create policy dc_psi on documents for all using (is_psi() and clinica_id = my_clinica()) with check (is_psi() and clinica_id = my_clinica());
create policy dc_self on documents for select using (patient_id = my_patient() and compartilhado);

create policy au_psi on audit for select using (is_psi() and clinica_id = my_clinica());

create policy px_staff on pix_charges for all using (is_staff() and clinica_id = my_clinica()) with check (is_staff() and clinica_id = my_clinica());
create policy px_self on pix_charges for select using (patient_id = my_patient());

create policy gb_staff on google_busy for select using (is_staff() and clinica_id = my_clinica());
create policy wl_staff on wa_log for select using (is_staff() and clinica_id = my_clinica());

-- ---------- Funções do app, agora por consultório ----------
create or replace function public_info() returns json language sql stable security definer set search_path = public as $$
  select json_build_object('app_nome', app_nome, 'nome', nome, 'crp', crp, 'cpf', cpf, 'cidade', cidade, 'pix', pix,
    'politica_cancel_h', politica_cancel_h, 'politica_texto', politica_texto, 'tz', tz,
    'prazo_pagamento_h', prazo_pagamento_h, 'cancelar_sem_pagamento', cancelar_sem_pagamento, 'max_remarcacoes', max_remarcacoes,
    'clinica_status', (select status from clinicas where id = settings.clinica_id))
  from settings where clinica_id = my_clinica() and auth.uid() is not null
$$;

create or replace function log_access(pid uuid, acao text) returns void language sql security definer set search_path = public as $$
  insert into audit (user_id, patient_id, acao, clinica_id) select auth.uid(), pid, acao, my_clinica() where is_psi()
$$;

create or replace function free_slots(dias int default 21) returns setof timestamptz language plpgsql stable security definer set search_path = public as $$
declare st settings%rowtype; d date; t text; ts timestamptz; vdur int; antes interval; cid uuid;
begin
  if auth.uid() is null then return; end if;
  cid := my_clinica();
  select * into st from settings where clinica_id = cid;
  if not found then return; end if;
  vdur := coalesce(st.dur_padrao, 50);
  antes := make_interval(hours => greatest(12, case when st.cancelar_sem_pagamento then coalesce(st.prazo_pagamento_h, 24) + 2 else 12 end));
  for d in select generate_series((now() at time zone st.tz)::date, (now() at time zone st.tz)::date + dias, interval '1 day')::date loop
    for t in select jsonb_array_elements_text(coalesce(st.disponibilidade -> extract(dow from d)::int::text, '[]'::jsonb)) loop
      ts := (d + t::time) at time zone st.tz;
      if ts > now() + antes
        and not exists (select 1 from sessions s where s.clinica_id = cid and s.status not in ('cancelada','remarcada')
          and s.inicio < ts + make_interval(mins => vdur) and s.inicio + make_interval(mins => s.dur) > ts)
        and not exists (select 1 from google_busy g where g.clinica_id = cid and g.inicio < ts + make_interval(mins => vdur) and g.fim > ts) then
        return next ts;
      end if;
    end loop;
  end loop;
end $$;

create or replace function patient_cancel(sid uuid) returns void language plpgsql security definer set search_path = public as $$
declare s sessions%rowtype; h int;
begin
  select * into s from sessions where id = sid and patient_id = my_patient();
  if not found then raise exception 'Sessão não encontrada'; end if;
  select politica_cancel_h into h from settings where clinica_id = s.clinica_id;
  if s.inicio - now() < make_interval(hours => h) then
    raise exception 'Fora do prazo de cancelamento (% horas). Fale com sua psicóloga.', h;
  end if;
  update sessions set status = 'cancelada', cancelada_por = 'paciente' where id = sid;
end $$;

create or replace function patient_reschedule(sid uuid, novo timestamptz) returns void language plpgsql security definer set search_path = public as $$
declare s sessions%rowtype; h int; mx int;
begin
  select * into s from sessions where id = sid and patient_id = my_patient() and status in ('agendada','confirmada');
  if not found then raise exception 'Sessão não encontrada'; end if;
  select politica_cancel_h, coalesce(max_remarcacoes, 1) into h, mx from settings where clinica_id = s.clinica_id;
  if coalesce(s.remarcacoes, 0) >= mx then
    raise exception 'Esta sessão já foi remarcada pelo app (limite: %). Para mudar de novo, fale com sua psicóloga.', mx;
  end if;
  if s.inicio - now() < make_interval(hours => h) then
    raise exception 'Fora do prazo para remarcar (% horas). Fale com sua psicóloga.', h;
  end if;
  if not exists (select 1 from free_slots(60) f where f = novo) then raise exception 'Horário indisponível'; end if;
  update sessions set inicio = novo, status = 'agendada', lembrete24 = false, lembrete1 = false, room_name = null,
    remarcacoes = coalesce(remarcacoes, 0) + 1 where id = sid;
end $$;

create or replace function patient_book(novo timestamptz) returns uuid language plpgsql security definer set search_path = public as $$
declare p patients%rowtype; st settings%rowtype; nid uuid;
begin
  select * into p from patients where id = my_patient() and status = 'ativo';
  if not found then raise exception 'Cadastro inativo'; end if;
  if not exists (select 1 from free_slots(60) f where f = novo) then raise exception 'Horário indisponível'; end if;
  if (select count(*) from sessions where patient_id = p.id and origem = 'paciente' and not pago
      and coalesce(pag_metodo, '') <> 'isento' and status in ('agendada','confirmada') and inicio > now()) >= 2 then
    raise exception 'Você já tem reservas aguardando pagamento. Pague ou cancele uma delas antes de reservar outra.';
  end if;
  select * into st from settings where clinica_id = p.clinica_id;
  insert into sessions (patient_id, inicio, dur, modo, valor, origem, clinica_id)
  values (p.id, novo, st.dur_padrao, p.modo, coalesce(p.valor, st.valor_padrao), 'paciente', p.clinica_id) returning id into nid;
  return nid;
end $$;

-- ---------- Cadastro de psicólogas ----------
-- Qualquer pessoa (sem login) pode pedir cadastro. Nada é liberado até o administrador aprovar.
drop function if exists pedir_cadastro_psi(text, text, text, text, text, text, boolean);
create or replace function pedir_cadastro_psi(p_nome text, p_email text, p_crp text, p_uf text, p_telefone text, p_cidade text, p_aceita boolean)
returns text language plpgsql security definer set search_path = public as $$
declare e text := lower(trim(p_email)); c text := upper(regexp_replace(coalesce(p_crp, ''), '\s', '', 'g')); u text := upper(trim(coalesce(p_uf, '')));
begin
  if length(trim(coalesce(p_nome, ''))) < 3 then raise exception 'Informe seu nome completo'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'E-mail inválido'; end if;
  if u !~ '^[A-Z]{2}$' then raise exception 'Informe a UF do seu CRP'; end if;
  c := regexp_replace(c, '^CRP', '');
  if c !~ '^[0-9]{2}/[0-9]{3,6}$' then raise exception 'CRP no formato 00/00000 (região/número)'; end if;
  if exists (select 1 from profiles where lower(profiles.email) = e and role in ('psicologo','admin')) then
    raise exception 'Este e-mail já tem acesso. Use "Entrar".';
  end if;
  insert into cadastros_psi (nome, email, crp, uf, telefone, cidade, aceita_novidades)
  values (trim(p_nome), e, c, u, nullif(trim(coalesce(p_telefone, '')), ''), nullif(trim(coalesce(p_cidade, '')), ''), coalesce(p_aceita, false))
  on conflict (lower(email)) do update set nome = excluded.nome, crp = excluded.crp, uf = excluded.uf, telefone = excluded.telefone,
    cidade = excluded.cidade, aceita_novidades = excluded.aceita_novidades,
    status = case when cadastros_psi.status = 'recusado' then 'pendente' else cadastros_psi.status end;
  return 'ok';
end $$;
revoke all on function pedir_cadastro_psi(text, text, text, text, text, text, boolean) from public;
grant execute on function pedir_cadastro_psi(text, text, text, text, text, text, boolean) to anon, authenticated;

-- Aprovar: cria o consultório e o convite. A psicóloga entra com o e-mail do cadastro.
create or replace function aprovar_cadastro_psi(cad uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare c cadastros_psi%rowtype; cid uuid;
begin
  if not is_admin() then raise exception 'Sem permissão'; end if;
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
create or replace function recusar_cadastro_psi(cad uuid, motivo text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Sem permissão'; end if;
  update cadastros_psi set status = 'recusado', motivo = recusar_cadastro_psi.motivo, analisado_em = now() where id = cad and clinica_id is null;
end $$;
create or replace function bloquear_clinica(cid uuid, bloquear boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Sem permissão'; end if;
  update clinicas set status = case when bloquear then 'bloqueada' else 'ativa' end where id = cid;
end $$;

-- Mercado Pago do consultório: a psicóloga grava as chaves, mas ninguém consegue lê-las pelo app
create or replace function salvar_mercadopago(token text, segredo text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_psi() then raise exception 'Só a psicóloga pode conectar o Mercado Pago'; end if;
  insert into clinica_segredos (clinica_id, mp_access_token, mp_webhook_secret, updated_at)
  values (my_clinica(), nullif(trim(token), ''), nullif(trim(segredo), ''), now())
  on conflict (clinica_id) do update set
    mp_access_token = coalesce(nullif(trim(token), ''), clinica_segredos.mp_access_token),
    mp_webhook_secret = coalesce(nullif(trim(segredo), ''), clinica_segredos.mp_webhook_secret), updated_at = now();
  update settings set mp_conectado = true where clinica_id = my_clinica();
end $$;
create or replace function desconectar_mercadopago() returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_psi() then raise exception 'Sem permissão'; end if;
  delete from clinica_segredos where clinica_id = my_clinica();
  update settings set mp_conectado = false where clinica_id = my_clinica();
end $$;

-- convite de secretária agora é do consultório
drop function if exists convidar_secretaria(text);
create or replace function convidar_secretaria(p_email text) returns void language sql security definer set search_path = public as $$
  insert into invites (email, role, clinica_id) select lower(trim(p_email)), 'secretaria', my_clinica() where is_psi()
  on conflict do nothing;
$$;

grant execute on function public_info, log_access, free_slots, patient_confirm, patient_cancel,
  patient_reschedule, patient_book, patient_save_anamnese, patient_answer_scale, my_clinica, is_admin,
  aprovar_cadastro_psi, recusar_cadastro_psi, bloquear_clinica, salvar_mercadopago, desconectar_mercadopago,
  convidar_secretaria to authenticated;
grant all on clinicas, cadastros_psi, plataforma_admins, clinica_segredos to service_role;
grant select, update on clinicas, cadastros_psi to authenticated;
grant select on plataforma_admins to authenticated;
revoke all on clinica_segredos from anon, authenticated;
grant usage, select on all sequences in schema public to service_role;
