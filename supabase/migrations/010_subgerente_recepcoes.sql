-- ============================================================================
-- FuelFlow v2 — Migração 010: subgerente e recepção de combustível no telemóvel
--   * Nova função de utilizador: subgerente (entra pelo lado dos operadores)
--   * Recepções guardam a medição da vareta antes e depois da descarga
--   * register_delivery(): o subgerente (ou o admin) regista a descarga
-- Pode ser corrida mais do que uma vez.
-- ============================================================================

-- 1) Função subgerente
alter table fuelflow.profiles drop constraint if exists profiles_role_check;
alter table fuelflow.profiles add constraint profiles_role_check check (role in ('admin','subgerente','operador'));

create or replace function fuelflow.can_receive()
returns boolean language sql stable security definer set search_path = fuelflow as $$
  select exists (select 1 from fuelflow.profiles where id = auth.uid() and activo and role in ('admin','subgerente'));
$$;

-- 2) Vareta antes/depois em cada recepção
alter table fuelflow.tank_deliveries add column if not exists nivel_antes numeric(12,2);
alter table fuelflow.tank_deliveries add column if not exists nivel_depois numeric(12,2);

-- O subgerente vê as recepções (para a lista no telemóvel); alterar/apagar continua só para o admin
drop policy if exists tank_deliveries_sub_select on fuelflow.tank_deliveries;
create policy tank_deliveries_sub_select on fuelflow.tank_deliveries for select using (fuelflow.can_receive());

-- 3) Registar recepção (subgerente ou admin)
create or replace function fuelflow.register_delivery(
  p_tank_id bigint, p_quantidade numeric, p_guia text default null, p_fornecedor text default null,
  p_nivel_antes numeric default null, p_nivel_depois numeric default null, p_notas text default null,
  p_data date default null, p_preco_custo numeric default null)
returns fuelflow.tank_deliveries
language plpgsql security definer set search_path = fuelflow as $$
declare
  v_tank fuelflow.tanks;
  v_row fuelflow.tank_deliveries;
begin
  if not fuelflow.can_receive() then
    raise exception 'Só o subgerente ou o administrador podem registar recepções.';
  end if;
  select * into v_tank from fuelflow.tanks where id = p_tank_id;
  if v_tank.id is null or not v_tank.activo then
    raise exception 'Tanque não encontrado ou inactivo.';
  end if;
  if p_quantidade is null or p_quantidade <= 0 then
    raise exception 'Indica os litros da guia.';
  end if;
  if p_nivel_antes is not null and p_nivel_depois is not null and p_nivel_depois < p_nivel_antes then
    raise exception 'A medição depois da descarga não pode ser menor que a de antes.';
  end if;
  insert into fuelflow.tank_deliveries (tank_id, data, quantidade, fornecedor, guia, preco_custo, notas, nivel_antes, nivel_depois)
  values (p_tank_id, coalesce(p_data, current_date), p_quantidade, coalesce(nullif(trim(p_fornecedor), ''), 'Petromoc'),
          nullif(trim(p_guia), ''), p_preco_custo, nullif(trim(p_notas), ''), p_nivel_antes, p_nivel_depois)
  returning * into v_row;
  return v_row;
end $$;
revoke execute on function fuelflow.register_delivery(bigint, numeric, text, text, numeric, numeric, text, date, numeric) from public, anon;
grant execute on function fuelflow.register_delivery(bigint, numeric, text, text, numeric, numeric, text, date, numeric) to authenticated;

notify pgrst, 'reload schema';
