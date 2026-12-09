-- =====================================================================
-- SERENO — banco de dados (Supabase / Postgres)
-- Cole este arquivo inteiro no SQL Editor do Supabase e clique em "Run".
-- ANTES de rodar, troque o e-mail da linha marcada com  >>>  pelo e-mail
-- da psicóloga dona do consultório. Só esse e-mail vira "psicologo".
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------- Configurações do consultório (linha única) ----------
create table if not exists settings (
  id int primary key default 1 check (id = 1),
  owner_email text not null default '',
  app_nome text default 'Paz na Psicologia',
  nome text default '', crp text default '', cpf text default '',
  cidade text default '', pix text default '', telefone text default '',
  politica_cancel_h int default 24,
  politica_texto text default 'Cancelamentos e remarcações devem ser feitos com pelo menos 24 horas de antecedência. Faltas sem aviso prévio são cobradas.',
  dur_padrao int default 50,
  valor_padrao numeric(10,2) default 180,
  disponibilidade jsonb default '{"1":["08:00","09:00","10:00","14:00","15:00","16:00","17:00"],"2":["08:00","09:00","10:00","14:00","15:00","16:00","17:00"],"3":["08:00","09:00","10:00","14:00","15:00","16:00","17:00"],"4":["08:00","09:00","10:00","14:00","15:00","16:00","17:00"],"5":["08:00","09:00","10:00","14:00","15:00"]}'::jsonb,
  tz text default 'America/Sao_Paulo',
  ics_token uuid default gen_random_uuid(),
  resumo_diario boolean default true,
  ultimo_resumo date,
  app_url text default ''
);
alter table settings add column if not exists prazo_pagamento_h int default 24;
alter table settings add column if not exists cancelar_sem_pagamento boolean default true;
alter table settings add column if not exists max_remarcacoes int default 1;
alter table settings add column if not exists pix_nome text default '';
alter table settings add column if not exists pix_cidade text default '';
insert into settings (id) values (1) on conflict do nothing;
-- >>> TROQUE AQUI pelo e-mail da psicóloga:
update settings set owner_email = 'paznapsicologia@gmail.com' where id = 1 and coalesce(owner_email, '') in ('', 'email.da.psicologa@exemplo.com');
-- Chave Pix da psicóloga (pode ser trocada depois em Ajustes):
update settings set pix = 'agdapaz.11@gmail.com' where id = 1 and coalesce(pix, '') in ('', 'paznapsicologia@gmail.com');

-- ---------- Pacientes ----------
create table if not exists patients (
  id uuid primary key default gen_random_uuid(),
  nome text not null, nome_social text, cpf text, tel text, email text,
  nasc date, endereco text, emerg text, responsavel text,
  valor numeric(10,2), modo text default 'online' check (modo in ('online','presencial')),
  abordagem text, complexidade text default 'baixa' check (complexidade in ('baixa','media','alta')),
  convenio text default 'Particular',
  status text default 'ativo' check (status in ('ativo','pausa','alta','encerrado')),
  obs_admin text,
  user_id uuid references auth.users on delete set null,
  created_at timestamptz default now()
);
create unique index if not exists patients_email_uq on patients (lower(email)) where email is not null and email <> '';

-- ---------- Perfis (quem pode entrar) ----------
create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  role text not null check (role in ('psicologo','secretaria','paciente')),
  email text, nome text,
  patient_id uuid references patients on delete set null,
  created_at timestamptz default now()
);
create table if not exists invites (
  email text primary key,
  role text not null check (role in ('secretaria')),
  created_at timestamptz default now()
);

-- ---------- Agenda ----------
create table if not exists sessions (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid references patients on delete cascade,
  tipo text default 'sessao' check (tipo in ('sessao','bloqueio')),
  titulo text,
  inicio timestamptz not null,
  dur int default 50,
  modo text default 'online' check (modo in ('online','presencial')),
  valor numeric(10,2) default 0,
  status text default 'agendada' check (status in ('agendada','confirmada','realizada','falta','cancelada','remarcada')),
  pago boolean default false,
  pago_em timestamptz, pag_metodo text, mp_payment_id text,
  room_name text,
  lembrete24 boolean default false, lembrete1 boolean default false,
  created_at timestamptz default now()
);
alter table sessions add column if not exists origem text default 'equipe';
alter table sessions add column if not exists cancelada_por text;
alter table sessions add column if not exists remarcacoes int default 0;
create index if not exists sessions_inicio_idx on sessions (inicio);
create index if not exists sessions_patient_idx on sessions (patient_id);

-- ---------- Financeiro e tarefas ----------
create table if not exists expenses (
  id uuid primary key default gen_random_uuid(),
  descr text not null, valor numeric(10,2) not null, data date not null default current_date,
  categoria text default 'Consultório', created_at timestamptz default now()
);
create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  texto text not null, feito boolean default false, created_at timestamptz default now()
);

-- ---------- Clínico (só psicóloga; paciente vê/edita só o que é dele) ----------
create table if not exists anamnese (
  patient_id uuid primary key references patients on delete cascade,
  dados jsonb default '{}'::jsonb,
  status text default 'rascunho' check (status in ('rascunho','solicitada','respondida','revisada')),
  updated_at timestamptz default now()
);
create table if not exists notes (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients on delete cascade,
  session_id uuid references sessions on delete set null,
  data date not null default current_date,
  texto text not null,
  created_at timestamptz default now(), updated_at timestamptz default now(),
  deleted_at timestamptz
);
create table if not exists note_history (
  id uuid primary key default gen_random_uuid(),
  note_id uuid references notes on delete cascade,
  texto_anterior text, acao text, por uuid, em timestamptz default now()
);
create table if not exists mood (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients on delete cascade,
  dia date not null default current_date,
  nota int not null check (nota between 1 and 5),
  tags text[] default '{}', texto text,
  created_at timestamptz default now(),
  unique (patient_id, dia)
);
create table if not exists scales (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients on delete cascade,
  tipo text not null,                 -- 'phq9' | 'gad7' | 'custom'
  titulo text, perguntas jsonb,       -- usado no questionário próprio
  respostas jsonb, escore int,
  status text default 'pendente' check (status in ('pendente','respondida')),
  solicitada_em timestamptz default now(), respondida_em timestamptz
);
create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients on delete cascade,
  tipo text, titulo text not null, texto text not null,
  compartilhado boolean default false,
  created_at timestamptz default now()
);
-- ---------- Cobranças Pix (QR Code e copia e cola ficam salvos) ----------
create table if not exists pix_charges (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid references patients on delete cascade,
  session_ids uuid[] not null,
  valor numeric(10,2) not null,
  copia_cola text not null,
  provedor text not null default 'chave' check (provedor in ('mercadopago','chave')),
  mp_payment_id text,
  status text not null default 'pendente' check (status in ('pendente','pago','expirado','cancelado')),
  expira_em timestamptz,
  created_at timestamptz default now()
);
create index if not exists pix_patient_idx on pix_charges (patient_id);

create table if not exists audit (
  id bigserial primary key, user_id uuid, patient_id uuid references patients on delete set null, acao text, em timestamptz default now()
);

-- =====================================================================
-- Funções auxiliares de papel
-- =====================================================================
create or replace function my_role() returns text language sql stable security definer set search_path = public as
$$ select role from profiles where id = auth.uid() $$;
create or replace function my_patient() returns uuid language sql stable security definer set search_path = public as
$$ select patient_id from profiles where id = auth.uid() $$;
create or replace function is_staff() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select role in ('psicologo','secretaria') from profiles where id = auth.uid()), false) $$;
create or replace function is_psi() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select role = 'psicologo' from profiles where id = auth.uid()), false) $$;

-- Novo usuário: só entra quem foi autorizado
create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare inv invites%rowtype; pid uuid; owner text;
begin
  select owner_email into owner from settings where id = 1;
  if lower(new.email) = lower(owner) and not exists (select 1 from profiles where role = 'psicologo') then
    insert into profiles (id, role, email) values (new.id, 'psicologo', new.email);
    return new;
  end if;
  select * into inv from invites where lower(email) = lower(new.email);
  if found then
    insert into profiles (id, role, email) values (new.id, inv.role, new.email);
    delete from invites where email = inv.email;
    return new;
  end if;
  select id into pid from patients where lower(email) = lower(new.email) limit 1;
  if pid is not null then
    insert into profiles (id, role, email, patient_id) values (new.id, 'paciente', new.email, pid);
    update patients set user_id = new.id where id = pid;
    return new;
  end if;
  raise exception 'E-mail não autorizado';
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- Histórico obrigatório do prontuário (nada é apagado de verdade)
create or replace function notes_hist() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.texto is distinct from old.texto or (new.deleted_at is not null and old.deleted_at is null) then
    insert into note_history (note_id, texto_anterior, acao, por)
    values (old.id, old.texto, case when new.deleted_at is not null and old.deleted_at is null then 'exclusao' else 'edicao' end, auth.uid());
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists notes_hist_t on notes;
create trigger notes_hist_t before update on notes for each row execute function notes_hist();

-- =====================================================================
-- Segurança por linha (RLS)
-- =====================================================================
alter table settings enable row level security;
alter table patients enable row level security;
alter table profiles enable row level security;
alter table invites enable row level security;
alter table sessions enable row level security;
alter table expenses enable row level security;
alter table tasks enable row level security;
alter table anamnese enable row level security;
alter table notes enable row level security;
alter table note_history enable row level security;
alter table mood enable row level security;
alter table scales enable row level security;
alter table documents enable row level security;
alter table audit enable row level security;
alter table pix_charges enable row level security;

do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy if exists %I on %I', r.policyname, r.tablename);
  end loop;
end $$;

create policy s_sel on settings for select using (is_staff());
create policy s_upd on settings for update using (is_psi()) with check (is_psi());

create policy p_staff on patients for all using (is_staff()) with check (is_staff());
create policy p_self on patients for select using (id = my_patient());

create policy pr_self on profiles for select using (id = auth.uid() or is_psi());
create policy pr_psi_del on profiles for delete using (is_psi() and role = 'secretaria');
create policy inv_psi on invites for all using (is_psi()) with check (is_psi());

create policy se_staff on sessions for all using (is_staff()) with check (is_staff());
create policy se_self on sessions for select using (patient_id = my_patient());

create policy ex_staff on expenses for all using (is_staff()) with check (is_staff());
create policy tk_staff on tasks for all using (is_staff()) with check (is_staff());

create policy an_psi on anamnese for all using (is_psi()) with check (is_psi());
create policy an_self on anamnese for select using (patient_id = my_patient());

create policy no_sel on notes for select using (is_psi());
create policy no_ins on notes for insert with check (is_psi());
create policy no_upd on notes for update using (is_psi()) with check (is_psi());
-- sem política de DELETE: exclusão real é impossível (exclusão = deleted_at)
create policy nh_psi on note_history for select using (is_psi());

create policy mo_psi on mood for select using (is_psi());
create policy mo_self on mood for all using (patient_id = my_patient()) with check (patient_id = my_patient());

create policy sc_psi on scales for all using (is_psi()) with check (is_psi());
create policy sc_self on scales for select using (patient_id = my_patient());

create policy dc_psi on documents for all using (is_psi()) with check (is_psi());
create policy dc_self on documents for select using (patient_id = my_patient() and compartilhado);

create policy au_psi on audit for select using (is_psi());

create policy px_staff on pix_charges for all using (is_staff()) with check (is_staff());
create policy px_self on pix_charges for select using (patient_id = my_patient());

-- =====================================================================
-- Funções chamadas pelo app (portal do paciente e utilidades)
-- =====================================================================
create or replace function public_info() returns json language sql stable security definer set search_path = public as $$
  select json_build_object('app_nome', app_nome, 'nome', nome, 'crp', crp, 'cpf', cpf, 'cidade', cidade, 'pix', pix,
    'politica_cancel_h', politica_cancel_h, 'politica_texto', politica_texto, 'tz', tz,
    'prazo_pagamento_h', prazo_pagamento_h, 'cancelar_sem_pagamento', cancelar_sem_pagamento, 'max_remarcacoes', max_remarcacoes)
  from settings where id = 1 and auth.uid() is not null
$$;

create or replace function log_access(pid uuid, acao text) returns void language sql security definer set search_path = public as $$
  insert into audit (user_id, patient_id, acao) select auth.uid(), pid, acao where is_psi()
$$;

-- Horários livres (sem expor dados de outros pacientes)
create or replace function free_slots(dias int default 21) returns setof timestamptz language plpgsql stable security definer set search_path = public as $$
declare st settings%rowtype; d date; t text; ts timestamptz; vdur int; antes interval;
begin
  if auth.uid() is null then return; end if;
  select * into st from settings where id = 1;
  vdur := coalesce(st.dur_padrao, 50);
  -- o paciente só vê horários com tempo de pagar antes do prazo
  antes := make_interval(hours => greatest(12, case when st.cancelar_sem_pagamento then coalesce(st.prazo_pagamento_h, 24) + 2 else 12 end));
  for d in select generate_series((now() at time zone st.tz)::date, (now() at time zone st.tz)::date + dias, interval '1 day')::date loop
    for t in select jsonb_array_elements_text(coalesce(st.disponibilidade -> extract(dow from d)::int::text, '[]'::jsonb)) loop
      ts := (d + t::time) at time zone st.tz;
      if ts > now() + antes and not exists (
        select 1 from sessions s where s.status not in ('cancelada','remarcada')
        and s.inicio < ts + make_interval(mins => vdur) and s.inicio + make_interval(mins => s.dur) > ts) then
        return next ts;
      end if;
    end loop;
  end loop;
end $$;

create or replace function patient_confirm(sid uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update sessions set status = 'confirmada' where id = sid and patient_id = my_patient() and status = 'agendada' and inicio > now();
  if not found then raise exception 'Sessão não encontrada ou já confirmada'; end if;
end $$;

create or replace function patient_cancel(sid uuid) returns void language plpgsql security definer set search_path = public as $$
declare s sessions%rowtype; h int;
begin
  select * into s from sessions where id = sid and patient_id = my_patient();
  if not found then raise exception 'Sessão não encontrada'; end if;
  select politica_cancel_h into h from settings where id = 1;
  if s.inicio - now() < make_interval(hours => h) then
    raise exception 'Fora do prazo de cancelamento (% horas). Fale com sua psicóloga.', h;
  end if;
  update sessions set status = 'cancelada' where id = sid;
end $$;

create or replace function patient_reschedule(sid uuid, novo timestamptz) returns void language plpgsql security definer set search_path = public as $$
declare s sessions%rowtype; h int; mx int;
begin
  select * into s from sessions where id = sid and patient_id = my_patient() and status in ('agendada','confirmada');
  if not found then raise exception 'Sessão não encontrada'; end if;
  select politica_cancel_h, coalesce(max_remarcacoes, 1) into h, mx from settings where id = 1;
  if coalesce(s.remarcacoes, 0) >= mx then
    raise exception 'Esta sessão já foi remarcada pelo portal (limite: %). Para mudar de novo, fale com sua psicóloga.', mx;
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
  select * into st from settings where id = 1;
  insert into sessions (patient_id, inicio, dur, modo, valor, origem)
  values (p.id, novo, st.dur_padrao, p.modo, coalesce(p.valor, st.valor_padrao), 'paciente') returning id into nid;
  return nid;
end $$;

create or replace function patient_save_anamnese(d jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  update anamnese set dados = d, status = 'respondida', updated_at = now()
  where patient_id = my_patient() and status = 'solicitada';
  if not found then raise exception 'Nenhuma anamnese aguardando resposta'; end if;
end $$;

create or replace function patient_answer_scale(sid uuid, r jsonb, e int) returns void language plpgsql security definer set search_path = public as $$
begin
  update scales set respostas = r, escore = e, status = 'respondida', respondida_em = now()
  where id = sid and patient_id = my_patient() and status = 'pendente';
  if not found then raise exception 'Questionário não encontrado'; end if;
end $$;

-- Atualização em tempo real (a agenda e o portal mudam sozinhos quando o pagamento cai)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin execute 'alter publication supabase_realtime add table sessions'; exception when duplicate_object then null; end;
    begin execute 'alter publication supabase_realtime add table pix_charges'; exception when duplicate_object then null; end;
  end if;
end $$;

revoke all on function handle_new_user() from public, anon, authenticated;
grant execute on function public_info, log_access, free_slots, patient_confirm, patient_cancel,
  patient_reschedule, patient_book, patient_save_anamnese, patient_answer_scale to authenticated;

-- ============ Google Meet ============
-- Sala de vídeo pelo Google Meet da conta Google da psicóloga.
-- A chave de acesso ao Google e os links das salas ficam em tabelas sem nenhuma regra de leitura:
-- só as funções do servidor enxergam. Assim o paciente nunca vê o link antes de pagar.
alter table settings add column if not exists sala_provedor text not null default 'meet';
alter table settings add column if not exists google_email text;
create table if not exists google_auth (
  id int primary key default 1 check (id = 1),
  refresh_token text,
  estado text,
  updated_at timestamptz default now()
);
alter table google_auth enable row level security;
insert into google_auth (id) values (1) on conflict do nothing;
create table if not exists salas (
  session_id uuid primary key references sessions(id) on delete cascade,
  url text not null,
  event_id text,
  inicio timestamptz,
  convidado boolean default false,
  created_at timestamptz default now()
);
alter table salas enable row level security;

-- nome da marca
update settings set app_nome = 'Paz na Psicologia' where id = 1 and coalesce(app_nome, 'Sereno') = 'Sereno';

-- dados da psicóloga
update settings set nome = 'Agda Paz', crp = 'CRP 16/10055', cidade = 'Vitória', pix_nome = 'Agda Paz', pix_cidade = 'Vitoria', app_url = 'https://app.paznapsicologia.com.br'
 where id = 1 and coalesce(nome, '') in ('', 'Dra. Fulana');

-- acesso da API às tabelas (projetos novos do Supabase não concedem sozinhos; as regras RLS continuam protegendo)
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant execute on all functions in schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
revoke all on function handle_new_user() from public, anon, authenticated;

-- ============ Google nos dois sentidos + WhatsApp ============
alter table salas alter column url drop not null;
-- Horários ocupados no Google Agenda da psicóloga (preenchido pela função lembretes a cada 15 min)
create table if not exists google_busy (id bigserial primary key, inicio timestamptz not null, fim timestamptz not null);
alter table google_busy enable row level security;
drop policy if exists gb_staff on google_busy;
create policy gb_staff on google_busy for select using (is_staff());
-- Registro das mensagens de WhatsApp enviadas
create table if not exists wa_log (id bigserial primary key, session_id uuid references sessions on delete set null, patient_id uuid,
  tipo text, para text, ok boolean, resposta text, em timestamptz default now());
alter table wa_log enable row level security;
drop policy if exists wl_staff on wa_log;
create policy wl_staff on wa_log for select using (is_staff());
alter table settings add column if not exists whatsapp_ativo boolean default true;
-- Horários livres agora também respeitam os compromissos do Google Agenda
create or replace function free_slots(dias int default 21) returns setof timestamptz language plpgsql stable security definer set search_path = public as $$
declare st settings%rowtype; d date; t text; ts timestamptz; vdur int; antes interval;
begin
  if auth.uid() is null then return; end if;
  select * into st from settings where id = 1;
  vdur := coalesce(st.dur_padrao, 50);
  antes := make_interval(hours => greatest(12, case when st.cancelar_sem_pagamento then coalesce(st.prazo_pagamento_h, 24) + 2 else 12 end));
  for d in select generate_series((now() at time zone st.tz)::date, (now() at time zone st.tz)::date + dias, interval '1 day')::date loop
    for t in select jsonb_array_elements_text(coalesce(st.disponibilidade -> extract(dow from d)::int::text, '[]'::jsonb)) loop
      ts := (d + t::time) at time zone st.tz;
      if ts > now() + antes
        and not exists (select 1 from sessions s where s.status not in ('cancelada','remarcada')
          and s.inicio < ts + make_interval(mins => vdur) and s.inicio + make_interval(mins => s.dur) > ts)
        and not exists (select 1 from google_busy g where g.inicio < ts + make_interval(mins => vdur) and g.fim > ts) then
        return next ts;
      end if;
    end loop;
  end loop;
end $$;
grant all on google_busy, wa_log to service_role;
grant select on google_busy, wa_log to authenticated;
grant usage, select on all sequences in schema public to service_role;

-- ===== Perfil do paciente: foto e cor do app (o paciente só mexe nesses dois campos, pela função abaixo) =====
alter table profiles add column if not exists foto text;
alter table profiles add column if not exists cor text;
create or replace function set_my_profile(foto text, cor text) returns void
language sql security definer set search_path = public as $$
  update profiles set foto = left(set_my_profile.foto, 300000), cor = left(set_my_profile.cor, 20) where id = auth.uid();
$$;
revoke all on function set_my_profile(text, text) from public, anon;
grant execute on function set_my_profile(text, text) to authenticated;
