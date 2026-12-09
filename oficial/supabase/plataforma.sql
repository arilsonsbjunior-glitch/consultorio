-- ===== Painel da plataforma: um "software" (produto) por aba e os números de cada um =====
-- Pode rodar mais de uma vez sem problema.

-- Produtos (softwares) da plataforma. Hoje: Gestão Psicoterapia. Os próximos entram como novas linhas.
create table if not exists produtos (
  id text primary key,
  nome text not null,
  preco numeric(10,2) not null default 19.90,
  dias_teste int not null default 30,
  ativo boolean not null default true,
  ordem int not null default 1,
  created_at timestamptz default now()
);
alter table produtos enable row level security;
insert into produtos (id, nome, preco, dias_teste, ordem) values ('psicoterapia', 'Gestão Psicoterapia', 19.90, 30, 1)
on conflict (id) do nothing;
drop policy if exists pr_adm on produtos;
create policy pr_adm on produtos for select using (is_admin());
grant select on produtos to authenticated;

-- Cada consultório pertence a um produto
alter table clinicas add column if not exists produto text not null default 'psicoterapia' references produtos(id);
alter table clinicas alter column valor_mensal set default 19.90;

-- Histórico de mensalidades recebidas (base da receita e da conversão)
create table if not exists mensalidades (
  id uuid primary key default gen_random_uuid(),
  clinica_id uuid not null references clinicas on delete cascade,
  produto text not null default 'psicoterapia' references produtos(id),
  meses int not null default 1,
  valor numeric(10,2) not null,
  pago_em timestamptz not null default now(),
  forma text default 'manual'
);
create index if not exists mensalidades_cli on mensalidades (clinica_id, pago_em);
alter table mensalidades enable row level security;
drop policy if exists me_adm on mensalidades;
create policy me_adm on mensalidades for select using (is_admin());
grant select on mensalidades to authenticated;

-- Linha do tempo de cada consultório (entrada, bloqueio, reativação, isenção)
create table if not exists clinica_eventos (
  id bigint generated always as identity primary key,
  clinica_id uuid not null references clinicas on delete cascade,
  tipo text not null,
  em timestamptz not null default now()
);
create index if not exists clinica_eventos_cli on clinica_eventos (clinica_id, em);
alter table clinica_eventos enable row level security;
drop policy if exists ev_adm on clinica_eventos;
create policy ev_adm on clinica_eventos for select using (is_admin());
grant select on clinica_eventos to authenticated;

create or replace function trg_clinica_evento() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into clinica_eventos (clinica_id, tipo, em) values (new.id, 'criada', coalesce(new.created_at, now()));
  else
    if new.status is distinct from old.status then
      insert into clinica_eventos (clinica_id, tipo) values (new.id, case when new.status = 'bloqueada' then 'bloqueada' else 'reativada' end);
    end if;
    if new.isento is distinct from old.isento then
      insert into clinica_eventos (clinica_id, tipo) values (new.id, case when new.isento then 'isentada' else 'cobranca' end);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists clinica_evento on clinicas;
create trigger clinica_evento after insert or update on clinicas for each row execute function trg_clinica_evento();
-- consultórios que já existiam ganham o evento de entrada
insert into clinica_eventos (clinica_id, tipo, em)
select c.id, 'criada', c.created_at from clinicas c
where not exists (select 1 from clinica_eventos e where e.clinica_id = c.id and e.tipo = 'criada');

-- Registrar mensalidade agora também grava o pagamento no histórico
create or replace function registrar_mensalidade(cid uuid, meses int) returns date language plpgsql security definer set search_path = public as $$
declare novo date; m int := greatest(1, coalesce(meses, 1)); c clinicas;
begin
  if not is_admin() then raise exception 'Sem permissão'; end if;
  update clinicas set pago_ate = (greatest(coalesce(pago_ate, current_date), current_date) + make_interval(months => m))::date, status = 'ativa'
  where id = cid returning * into c;
  insert into mensalidades (clinica_id, produto, meses, valor) values (cid, c.produto, m, coalesce(c.valor_mensal, 19.90) * m);
  return c.pago_ate;
end $$;

-- Situação de cada consultório
create or replace function situacao_clinica(c clinicas) returns text language sql stable security definer set search_path = public as $$
  select case
    when c.status = 'bloqueada' then 'bloqueada'
    when c.isento then 'isenta'
    when c.pago_ate is not null and c.pago_ate < current_date then 'atrasada'
    when exists (select 1 from mensalidades m where m.clinica_id = c.id) then 'pagante'
    else 'teste' end
$$;

-- Lista de consultórios de um produto, com a situação e números de uso (só contagens; nada de pacientes)
create or replace function plataforma_consultorios(p_produto text default 'psicoterapia') returns table (
  id uuid, nome text, created_at timestamptz, status text, isento boolean, pago_ate date, valor_mensal numeric,
  situacao text, meses_pagos bigint, total_pago numeric, sessoes_30d bigint, pacientes bigint, email text, crp text, uf text, cidade text
) language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Sem permissão'; end if;
  return query
  select c.id, c.nome, c.created_at, c.status, c.isento, c.pago_ate, c.valor_mensal, situacao_clinica(c),
    coalesce((select sum(m.meses) from mensalidades m where m.clinica_id = c.id), 0)::bigint,
    coalesce((select sum(m.valor) from mensalidades m where m.clinica_id = c.id), 0),
    (select count(*) from sessions s where s.clinica_id = c.id and s.tipo = 'sessao' and s.status <> 'cancelada'
       and s.inicio between now() - interval '30 days' and now()),
    (select count(*) from patients p where p.clinica_id = c.id),
    cp.email, cp.crp, cp.uf, cp.cidade
  from clinicas c
  left join lateral (select x.email, x.crp, x.uf, x.cidade from cadastros_psi x where x.clinica_id = c.id order by x.created_at desc limit 1) cp on true
  where c.produto = p_produto
  order by c.created_at desc;
end $$;

-- Números do produto (o "painel")
create or replace function plataforma_metricas(p_produto text default 'psicoterapia') returns json
language plpgsql stable security definer set search_path = public as $$
declare
  r json; ini_mes date := date_trunc('month', current_date)::date;
begin
  if not is_admin() then raise exception 'Sem permissão'; end if;
  with cl as (
    select c.*, situacao_clinica(c) as sit from clinicas c where c.produto = p_produto
  ),
  -- consultório que estava ativo (não isento, não bloqueado) num instante t
  ativo_em as (
    select c.id, c.created_at, c.isento from clinicas c where c.produto = p_produto
  ),
  meses as (
    select generate_series(date_trunc('month', current_date) - interval '11 months', date_trunc('month', current_date), interval '1 month')::date as mes
  ),
  serie as (
    select to_char(m.mes, 'YYYY-MM') as mes,
      (select count(*) from cl where cl.created_at >= m.mes and cl.created_at < m.mes + interval '1 month') as novos,
      (select coalesce(sum(x.valor), 0) from mensalidades x where x.produto = p_produto and x.pago_em >= m.mes and x.pago_em < m.mes + interval '1 month') as receita,
      (select count(*) from mensalidades x where x.produto = p_produto and x.pago_em >= m.mes and x.pago_em < m.mes + interval '1 month') as pagamentos,
      (select count(*) from clinica_eventos e join cl on cl.id = e.clinica_id where e.tipo = 'bloqueada' and e.em >= m.mes and e.em < m.mes + interval '1 month') as bloqueios,
      (select count(*) from ativo_em a where a.created_at < m.mes + interval '1 month' and not coalesce(a.isento, false)
         and coalesce((select e.tipo from clinica_eventos e where e.clinica_id = a.id and e.tipo in ('bloqueada','reativada') and e.em < m.mes + interval '1 month' order by e.em desc limit 1), 'reativada') <> 'bloqueada') as base
    from meses m order by m.mes
  ),
  base_ini as (
    select count(*) as n from ativo_em a where a.created_at < ini_mes and not coalesce(a.isento, false)
      and coalesce((select e.tipo from clinica_eventos e where e.clinica_id = a.id and e.tipo in ('bloqueada','reativada') and e.em < ini_mes order by e.em desc limit 1), 'reativada') <> 'bloqueada'
  ),
  churn_mes as (
    select count(distinct e.clinica_id) as n from clinica_eventos e join cl on cl.id = e.clinica_id
    where e.tipo = 'bloqueada' and e.em >= ini_mes and not cl.isento
  ),
  -- conversão do teste: só conta quem já terminou o período de teste
  conv as (
    select count(*) as elegiveis,
      count(*) filter (where exists (select 1 from mensalidades m where m.clinica_id = cl.id)) as convertidas
    from cl join produtos p on p.id = cl.produto
    where not cl.isento and cl.created_at < now() - make_interval(days => p.dias_teste)
  )
  select json_build_object(
    'produto', (select row_to_json(p) from produtos p where p.id = p_produto),
    'hoje', current_date,
    'total', (select count(*) from cl),
    'pagantes', (select count(*) from cl where sit = 'pagante'),
    'teste', (select count(*) from cl where sit = 'teste'),
    'atrasadas', (select count(*) from cl where sit = 'atrasada'),
    'isentas', (select count(*) from cl where sit = 'isenta'),
    'bloqueadas', (select count(*) from cl where sit = 'bloqueada'),
    'mrr', (select coalesce(sum(valor_mensal), 0) from cl where sit = 'pagante'),
    'mrr_potencial', (select coalesce(sum(valor_mensal), 0) from cl where sit in ('pagante', 'teste', 'atrasada')),
    'recebido_mes', (select coalesce(sum(valor), 0) from mensalidades where produto = p_produto and pago_em >= ini_mes),
    'recebido_total', (select coalesce(sum(valor), 0) from mensalidades where produto = p_produto),
    'novos_mes', (select count(*) from cl where created_at >= ini_mes),
    'novos_mes_ant', (select count(*) from cl where created_at >= ini_mes - interval '1 month' and created_at < ini_mes),
    'pedidos_pendentes', (select count(*) from cadastros_psi where status = 'pendente'),
    'pedidos_total', (select count(*) from cadastros_psi),
    'pedidos_aprovados', (select count(*) from cadastros_psi where status = 'aprovado'),
    'pedidos_recusados', (select count(*) from cadastros_psi where status = 'recusado'),
    'pedidos_30d', (select count(*) from cadastros_psi where created_at >= now() - interval '30 days'),
    'conv_elegiveis', (select elegiveis from conv),
    'conv_convertidas', (select convertidas from conv),
    'churn_mes', (select n from churn_mes),
    'base_inicio_mes', (select n from base_ini),
    'em_uso', (select count(*) from cl where cl.status = 'ativa' and exists (
        select 1 from sessions s where s.clinica_id = cl.id and s.tipo = 'sessao' and s.status <> 'cancelada' and s.inicio between now() - interval '30 days' and now())),
    'contatos', (select count(*) from cadastros_psi where aceita_novidades),
    'vencendo', (select coalesce(json_agg(json_build_object('id', id, 'nome', nome, 'pago_ate', pago_ate, 'sit', sit) order by pago_ate), '[]'::json)
                 from cl where not isento and status = 'ativa' and pago_ate between current_date - 30 and current_date + 7),
    'por_uf', (select coalesce(json_agg(json_build_object('uf', uf, 'n', n) order by n desc), '[]'::json)
               from (select upper(uf) as uf, count(*) as n from cadastros_psi where status = 'aprovado' group by upper(uf)) u),
    'serie', (select json_agg(row_to_json(s)) from serie s)
  ) into r;
  return r;
end $$;

grant execute on function plataforma_metricas(text), plataforma_consultorios(text), situacao_clinica(clinicas) to authenticated;
revoke execute on function plataforma_metricas(text), plataforma_consultorios(text) from anon;
