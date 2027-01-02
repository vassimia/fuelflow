-- ============================================================================
-- FuelFlow v2 — Migração 019: o admin pode apagar um turno
--   Para turnos abertos sem querer (ou de teste). Se o turno já foi fechado,
--   primeiro é reaberto (repõe o stock dos tanques e os contadores das mangueiras,
--   com as verificações de sempre) e depois apagado com tudo o que tem:
--   leituras, lançamentos a crédito, valores entregues, vendas, serviços, botijas,
--   medições do fecho.
--   Não apaga se: tiver trocas de tanque, ou lançamentos a crédito já num resumo
--   de consumo, ou já houver turnos depois deste nas mesmas mangueiras.
--   Também: ao reabrir um turno, o contador manual das mangueiras volta ao inicial.
-- Pode ser corrida mais do que uma vez.
-- ============================================================================

-- Reabrir repõe também o contador manual (se ninguém trabalhou depois na mangueira)
create or replace function fuelflow.shifts_manual_reopen()
returns trigger language plpgsql security definer set search_path = fuelflow as $$
begin
  if new.estado = 'aberto' and old.estado <> 'aberto' then
    update fuelflow.hoses h set leitura_manual = r.manual_inicial
    from fuelflow.shift_readings r
    where r.shift_id = new.id and r.hose_id = h.id
      and r.manual_inicial is not null and r.manual_final is not null
      and h.leitura_manual = r.manual_final;
  end if;
  return new;
end $$;
drop trigger if exists shifts_manual_reopen on fuelflow.shifts;
create trigger shifts_manual_reopen after update of estado on fuelflow.shifts
  for each row execute function fuelflow.shifts_manual_reopen();

create or replace function fuelflow.delete_shift(p_shift_id bigint)
returns void language plpgsql security definer set search_path = fuelflow as $$
declare
  v_s fuelflow.shifts;
begin
  if not fuelflow.is_admin() then raise exception 'Apenas o admin pode apagar turnos'; end if;
  select * into v_s from fuelflow.shifts where id = p_shift_id for update;
  if not found then raise exception 'Turno não encontrado'; end if;
  if exists (select 1 from fuelflow.tank_switches where shift_id = p_shift_id) then
    raise exception 'Este turno tem trocas de tanque registadas. Não é possível apagá-lo.';
  end if;
  if exists (select 1 from fuelflow.credit_sales where shift_id = p_shift_id and invoice_id is not null) then
    raise exception 'Este turno tem lançamentos a crédito que já estão num resumo de consumo. Apaga primeiro o resumo.';
  end if;

  -- Fechado ou validado: reabre primeiro (repõe tanques e contadores)
  if v_s.estado <> 'aberto' then
    perform fuelflow.reopen_shift(p_shift_id);
  end if;

  delete from fuelflow.credit_sales where shift_id = p_shift_id;
  delete from fuelflow.tank_dips    where shift_id = p_shift_id;
  delete from fuelflow.shifts       where id = p_shift_id;   -- o resto apaga em cascata
end $$;
revoke execute on function fuelflow.delete_shift(bigint) from public, anon;
grant execute on function fuelflow.delete_shift(bigint) to authenticated;

notify pgrst, 'reload schema';
