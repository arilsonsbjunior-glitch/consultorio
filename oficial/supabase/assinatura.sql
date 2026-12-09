-- ===== Mensalidade da plataforma (R$ 19,90/mês por psicóloga; a Agda é isenta) =====
alter table clinicas add column if not exists isento boolean default false;
alter table clinicas add column if not exists pago_ate date;
alter table clinicas add column if not exists valor_mensal numeric(10,2) default 19.90;
update clinicas set isento = true where id = (select clinica_id from settings where id = 1);
create or replace function registrar_mensalidade(cid uuid, meses int) returns date language plpgsql security definer set search_path = public as $$
declare novo date;
begin
  if not is_admin() then raise exception 'Sem permissão'; end if;
  update clinicas set pago_ate = (greatest(coalesce(pago_ate, current_date), current_date) + make_interval(months => greatest(1, meses)))::date, status = 'ativa'
  where id = cid returning pago_ate into novo;
  return novo;
end $$;
create or replace function definir_isencao(cid uuid, isento boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Sem permissão'; end if;
  update clinicas set isento = definir_isencao.isento where id = cid;
end $$;
-- psicóloga recém-aprovada ganha 30 dias para começar
create or replace function trg_clinica_nova() returns trigger language plpgsql as $$
begin
  if new.pago_ate is null and not coalesce(new.isento, false) then new.pago_ate := (current_date + 30); end if;
  return new;
end $$;
drop trigger if exists clinica_nova on clinicas;
create trigger clinica_nova before insert on clinicas for each row execute function trg_clinica_nova();
grant execute on function registrar_mensalidade(uuid, int), definir_isencao(uuid, boolean) to authenticated;
-- a psicóloga vê a própria situação (para o aviso de vencimento)
create or replace function minha_assinatura() returns json language sql stable security definer set search_path = public as $$
  select json_build_object('isento', isento, 'pago_ate', pago_ate, 'valor', valor_mensal, 'status', status) from clinicas where id = my_clinica()
$$;
grant execute on function minha_assinatura() to authenticated;
select id, nome, isento, pago_ate from clinicas;
update clinicas set valor_mensal = 19.90;
