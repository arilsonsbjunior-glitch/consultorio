-- ===== Mensalidade automática pelo Mercado Pago (conta da plataforma) =====
alter table clinicas add column if not exists mp_assinatura_id text;
alter table clinicas add column if not exists assinatura_status text;
alter table mensalidades add column if not exists mp_pagamento_id text;
create unique index if not exists mensalidades_mp on mensalidades (mp_pagamento_id) where mp_pagamento_id is not null;
create or replace function minha_assinatura() returns json language sql stable security definer set search_path = public as $$
  select json_build_object('isento', isento, 'pago_ate', pago_ate, 'valor', valor_mensal, 'status', status, 'assinatura', assinatura_status, 'pagou', exists (select 1 from mensalidades m where m.clinica_id = clinicas.id)) from clinicas where id = my_clinica()
$$;
-- Usada só pelo servidor quando o Mercado Pago confirma uma cobrança
create or replace function mensalidade_mp(cid uuid, pid text, v numeric) returns date language plpgsql security definer set search_path = public as $$
declare c clinicas;
begin
  if exists (select 1 from mensalidades where mp_pagamento_id = pid) then return (select pago_ate from clinicas where id = cid); end if;
  update clinicas set pago_ate = (greatest(coalesce(pago_ate, current_date), current_date) + interval '1 month')::date, status = 'ativa', assinatura_status = 'ativa'
  where id = cid returning * into c;
  insert into mensalidades (clinica_id, produto, meses, valor, forma, mp_pagamento_id) values (cid, c.produto, 1, coalesce(v, c.valor_mensal), 'mercadopago', pid);
  return c.pago_ate;
end $$;
revoke all on function mensalidade_mp(uuid, text, numeric) from public, anon, authenticated;
grant execute on function mensalidade_mp(uuid, text, numeric) to service_role;
