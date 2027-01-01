-- ============================================================================
-- FuelFlow v2 — Migração 012: clientes pré-pagos e pós-pagos
--   * pos (pós-pago): abastece primeiro e paga depois (como até agora)
--   * pre (pré-pago): paga (carrega) primeiro e só abastece até ao saldo carregado
--   O saldo continua a ser lançamentos − pagamentos: num pré-pago fica negativo
--   (= dinheiro disponível). Um lançamento que passe o saldo disponível é recusado.
-- Pode ser corrida mais do que uma vez.
-- ============================================================================
alter table fuelflow.clients add column if not exists modalidade text not null default 'pos';
do $$ begin
  alter table fuelflow.clients add constraint clients_modalidade_chk check (modalidade in ('pos','pre'));
exception when duplicate_object then null; end $$;

-- Saldos: mais a modalidade (no fim, para o "create or replace" aceitar)
create or replace view fuelflow.client_balances with (security_invoker = true) as
select c.id, c.nome, c.nuit, c.contacto, c.limite_credito, c.activo,
       coalesce(cs.total, 0)                            as total_credito,
       coalesce(pg.total, 0)                            as total_pago,
       coalesce(cs.total, 0) - coalesce(pg.total, 0)    as saldo,
       cs.ultimo                                        as ultimo_lancamento,
       pg.ultimo                                        as ultimo_pagamento,
       c.modalidade
from fuelflow.clients c
left join (select client_id, sum(total) total, max(data) ultimo from fuelflow.credit_sales group by client_id) cs on cs.client_id = c.id
left join (select client_id, sum(valor) total, max(data) ultimo from fuelflow.payments group by client_id) pg on pg.client_id = c.id;

-- O operador vê o saldo do cliente escolhido (e se é pré-pago)
drop function if exists fuelflow.client_credit_status(bigint);
create function fuelflow.client_credit_status(p_client_id bigint)
returns table (saldo numeric, limite_credito numeric, modalidade text)
language sql stable security definer set search_path = fuelflow as $$
  select coalesce((select sum(total) from fuelflow.credit_sales where client_id = c.id), 0)
       - coalesce((select sum(valor) from fuelflow.payments where client_id = c.id), 0),
         c.limite_credito, c.modalidade
  from fuelflow.clients c
  where c.id = p_client_id and fuelflow.is_active();
$$;
grant execute on function fuelflow.client_credit_status(bigint) to authenticated;

-- Pré-pago: não deixa abastecer mais do que o saldo carregado.
-- O nome começa por "zz" para correr depois do trigger que fixa o preço.
create or replace function fuelflow.check_prepaid()
returns trigger language plpgsql security definer set search_path = fuelflow as $$
declare
  v_mod text;
  v_disp numeric;
  v_valor numeric;
begin
  select modalidade into v_mod from fuelflow.clients where id = new.client_id;
  if v_mod is distinct from 'pre' then return new; end if;
  perform 1 from fuelflow.clients where id = new.client_id for update;   -- dois lançamentos ao mesmo tempo não passam o saldo
  v_valor := round(new.quantidade * new.preco_unit, 2);
  select coalesce((select sum(valor) from fuelflow.payments where client_id = new.client_id), 0)
       - coalesce((select sum(total) from fuelflow.credit_sales where client_id = new.client_id
                    and (tg_op = 'INSERT' or id <> new.id)), 0)
    into v_disp;
  if v_valor > v_disp + 0.005 then
    raise exception 'Saldo pré-pago insuficiente: disponível % MT, este abastecimento é % MT.',
      replace(to_char(greatest(v_disp, 0), 'FM999999990.00'), '.', ','), replace(to_char(v_valor, 'FM999999990.00'), '.', ',');
  end if;
  return new;
end $$;

drop trigger if exists credit_sales_zz_prepaid on fuelflow.credit_sales;
create trigger credit_sales_zz_prepaid before insert or update on fuelflow.credit_sales
  for each row execute function fuelflow.check_prepaid();

notify pgrst, 'reload schema';
