-- ============================================================================
-- FuelFlow v2 — Migração 015: vareta dos tanques no fecho do turno
--   O caixa mede os tanques do seu lado ao fechar o turno (medição cega: não vê
--   o nível do sistema). Obrigatório para os tanques a trabalhar. A diferença
--   (vareta − sistema) fica guardada e o admin vê alertas e a tendência.
-- Pode ser corrida mais do que uma vez.
-- ============================================================================
alter table fuelflow.app_settings add column if not exists tolerancia_vareta numeric(10,2) not null default 50;
alter table fuelflow.tank_dips add column if not exists shift_id bigint references fuelflow.shifts(id) on delete set null;
alter table fuelflow.tank_dips add column if not exists origem text not null default 'manual';
create index if not exists tank_dips_tank_idx on fuelflow.tank_dips (tank_id, medido_em desc);

-- Tanques a medir no fecho (o caixa vê nome, produto e capacidade; nunca o nível do sistema)
create or replace function fuelflow.tanks_to_dip(p_shift_id bigint)
returns table (tank_id bigint, nome text, product_id bigint, capacidade numeric, estado text, obrigatorio boolean)
language sql stable security definer set search_path = fuelflow as $$
  select t.id, t.nome, t.product_id, t.capacidade, t.estado, t.estado = 'activo'
  from fuelflow.shifts s
  join fuelflow.sides sd on sd.id = s.side_id and sd.tipo = 'combustivel'
  join fuelflow.tanks t on t.side_id = s.side_id and t.activo
  where s.id = p_shift_id and fuelflow.can_see_shift(p_shift_id)
  order by (t.estado = 'activo') desc, t.nome;
$$;

-- Fechar o turno com a vareta: tudo na mesma transacção (se a vareta falhar, o turno não fecha)
create or replace function fuelflow.close_shift_with_dips(p_shift_id bigint, p_dips jsonb default '[]'::jsonb)
returns void language plpgsql security definer set search_path = fuelflow as $$
declare
  v_t    record;
  v_val  numeric;
  v_falta text;
begin
  -- validar antes de fechar
  for v_t in select * from fuelflow.tanks_to_dip(p_shift_id) loop
    v_val := (select (x->>'nivel')::numeric from jsonb_array_elements(coalesce(p_dips, '[]'::jsonb)) x
               where (x->>'tank_id')::bigint = v_t.tank_id and nullif(x->>'nivel', '') is not null limit 1);
    if v_val is null and v_t.obrigatorio then
      v_falta := concat_ws(', ', v_falta, v_t.nome);
    elsif v_val is not null and (v_val < 0 or (v_t.capacidade > 0 and v_val > v_t.capacidade)) then
      raise exception 'A vareta do % tem de estar entre 0 e % L.', v_t.nome, v_t.capacidade;
    end if;
  end loop;
  if v_falta is not null then raise exception 'Falta a vareta de: %', v_falta; end if;

  perform fuelflow.close_shift(p_shift_id);

  -- depois do fecho o nível do sistema já tem as saídas deste turno
  delete from fuelflow.tank_dips where shift_id = p_shift_id and origem = 'fecho';
  insert into fuelflow.tank_dips (tank_id, nivel_medido, shift_id, origem, ajustar)
  select (x->>'tank_id')::bigint, (x->>'nivel')::numeric, p_shift_id, 'fecho', false
  from jsonb_array_elements(coalesce(p_dips, '[]'::jsonb)) x
  where nullif(x->>'nivel', '') is not null
    and (x->>'tank_id')::bigint in (select tank_id from fuelflow.tanks_to_dip(p_shift_id));
end $$;

revoke execute on function fuelflow.close_shift_with_dips(bigint, jsonb), fuelflow.tanks_to_dip(bigint) from public, anon;
grant execute on function fuelflow.close_shift_with_dips(bigint, jsonb), fuelflow.tanks_to_dip(bigint) to authenticated;

notify pgrst, 'reload schema';
