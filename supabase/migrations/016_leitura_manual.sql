-- ============================================================================
-- FuelFlow v2 — Migração 016: leitura manual (mecânica) ao lado da electrónica
--   O contador electrónico continua a contar os litros e o dinheiro.
--   O manual é pedido no fecho e na troca de tanque e fica guardado para
--   conferência: se os litros do manual e do electrónico não baterem, o admin
--   vê um aviso (tolerância em Configuração › Empresa).
-- Pode ser corrida mais do que uma vez.
-- ============================================================================
alter table fuelflow.hoses add column if not exists leitura_manual numeric(14,2) not null default 0;
alter table fuelflow.app_settings add column if not exists tolerancia_manual numeric(10,2) not null default 2;
alter table fuelflow.switch_readings add column if not exists leitura_manual numeric(14,2);

alter table fuelflow.shift_readings add column if not exists manual_inicial numeric(14,2);
alter table fuelflow.shift_readings add column if not exists manual_final numeric(14,2);
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'fuelflow'
                  and table_name = 'shift_readings' and column_name = 'manual_litros') then
    alter table fuelflow.shift_readings add column manual_litros numeric(14,2)
      generated always as (manual_final - manual_inicial) stored;
    -- manual − electrónico (litros); vazio enquanto falta alguma leitura
    alter table fuelflow.shift_readings add column manual_dif numeric(14,2)
      generated always as ((manual_final - manual_inicial) - (leitura_final - leitura_inicial)) stored;
  end if;
end $$;

-- O operador pode escrever a leitura manual final (as regras por linha limitam ao seu turno aberto)
grant update (manual_final) on fuelflow.shift_readings to authenticated;

-- Ao abrir o turno, o manual inicial vem do último manual da mangueira
create or replace function fuelflow.readings_manual_start()
returns trigger language plpgsql security definer set search_path = fuelflow as $$
begin
  if new.manual_inicial is null then
    select leitura_manual into new.manual_inicial from fuelflow.hoses where id = new.hose_id;
  end if;
  return new;
end $$;
drop trigger if exists shift_readings_manual_start on fuelflow.shift_readings;
create trigger shift_readings_manual_start before insert on fuelflow.shift_readings
  for each row execute function fuelflow.readings_manual_start();

-- Último manual conhecido da mangueira neste turno (inicial ou troca de tanque)
create or replace function fuelflow.manual_checkpoint(p_shift_id bigint, p_hose_id bigint)
returns numeric language sql stable security definer set search_path = fuelflow as $$
  select greatest(
    coalesce((select manual_inicial from fuelflow.shift_readings where shift_id = p_shift_id and hose_id = p_hose_id), 0),
    coalesce((select max(sr.leitura_manual) from fuelflow.switch_readings sr join fuelflow.tank_switches sw on sw.id = sr.switch_id
               where sw.shift_id = p_shift_id and sr.hose_id = p_hose_id), 0));
$$;

create or replace function fuelflow.readings_manual_check()
returns trigger language plpgsql security definer set search_path = fuelflow as $$
declare v_min numeric;
begin
  if new.manual_final is not null then
    v_min := fuelflow.manual_checkpoint(new.shift_id, new.hose_id);
    if new.manual_final < v_min then
      raise exception 'A leitura manual final não pode ser menor que %.', v_min;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists shift_readings_manual_check on fuelflow.shift_readings;
create trigger shift_readings_manual_check before update of manual_final on fuelflow.shift_readings
  for each row execute function fuelflow.readings_manual_check();

-- Ao fechar (por qualquer caminho), o manual final passa a ser o manual actual da mangueira
create or replace function fuelflow.shifts_manual_close()
returns trigger language plpgsql security definer set search_path = fuelflow as $$
begin
  if new.estado = 'fechado' and old.estado = 'aberto' then
    update fuelflow.hoses h set leitura_manual = r.manual_final
    from fuelflow.shift_readings r
    where r.shift_id = new.id and r.hose_id = h.id and r.manual_final is not null;
  end if;
  return new;
end $$;
drop trigger if exists shifts_manual_close on fuelflow.shifts;
create trigger shifts_manual_close after update of estado on fuelflow.shifts
  for each row execute function fuelflow.shifts_manual_close();

-- Fecho do caixa: passa a exigir também a leitura manual de cada mangueira
create or replace function fuelflow.close_shift_with_dips(p_shift_id bigint, p_dips jsonb default '[]'::jsonb)
returns void language plpgsql security definer set search_path = fuelflow as $$
declare
  v_t    record;
  v_val  numeric;
  v_falta text;
begin
  select string_agg(h.codigo, ', ' order by h.ordem) into v_falta
  from fuelflow.shift_readings r join fuelflow.hoses h on h.id = r.hose_id
  where r.shift_id = p_shift_id and r.manual_final is null;
  if v_falta is not null then raise exception 'Falta a leitura manual de: %', v_falta; end if;
  v_falta := null;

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

  delete from fuelflow.tank_dips where shift_id = p_shift_id and origem = 'fecho';
  insert into fuelflow.tank_dips (tank_id, nivel_medido, shift_id, origem, ajustar)
  select (x->>'tank_id')::bigint, (x->>'nivel')::numeric, p_shift_id, 'fecho', false
  from jsonb_array_elements(coalesce(p_dips, '[]'::jsonb)) x
  where nullif(x->>'nivel', '') is not null
    and (x->>'tank_id')::bigint in (select tank_id from fuelflow.tanks_to_dip(p_shift_id));
end $$;

-- Troca de tanque com os dois contadores (electrónico conta; manual fica registado). Tudo ou nada.
create or replace function fuelflow.switch_tank_full(p_side_id bigint, p_product_id bigint, p_tank_to bigint,
  p_sobra numeric, p_readings jsonb, p_notas text default null, p_manual jsonb default '[]'::jsonb)
returns bigint language plpgsql security definer set search_path = fuelflow as $$
declare
  v_id    bigint;
  v_shift bigint;
  v_r     record;
  v_m     numeric;
  v_min   numeric;
begin
  v_id := fuelflow.switch_tank(p_side_id, p_product_id, p_tank_to, p_sobra, p_readings, p_notas);
  select shift_id into v_shift from fuelflow.tank_switches where id = v_id;
  if v_shift is null then return v_id; end if;   -- sem turno aberto (ex.: admin a ligar um tanque)
  for v_r in select sr.hose_id, h.codigo from fuelflow.switch_readings sr join fuelflow.hoses h on h.id = sr.hose_id where sr.switch_id = v_id loop
    v_m := (select (x->>'leitura_manual')::numeric from jsonb_array_elements(coalesce(p_manual, '[]'::jsonb)) x
             where (x->>'hose_id')::bigint = v_r.hose_id and nullif(x->>'leitura_manual', '') is not null limit 1);
    if v_m is null then raise exception 'Escreve também o contador manual de %.', v_r.codigo; end if;
    v_min := fuelflow.manual_checkpoint(v_shift, v_r.hose_id);
    if v_m < v_min then raise exception 'O contador manual de % não pode ser menor que %.', v_r.codigo, v_min; end if;
    update fuelflow.switch_readings set leitura_manual = v_m where switch_id = v_id and hose_id = v_r.hose_id;
  end loop;
  return v_id;
end $$;

-- Admin: acertar os contadores manuais (sem turno aberto nessas mangueiras)
create or replace function fuelflow.set_manual_counters(p_items jsonb)
returns void language plpgsql security definer set search_path = fuelflow as $$
declare v_busy text; v_item jsonb;
begin
  if not fuelflow.is_admin() then raise exception 'Apenas o admin pode alterar contadores'; end if;
  select string_agg(h.codigo, ', ') into v_busy
  from fuelflow.shift_readings r join fuelflow.shifts s on s.id = r.shift_id and s.estado = 'aberto'
  join fuelflow.hoses h on h.id = r.hose_id
  where r.hose_id in (select (x->>'id')::bigint from jsonb_array_elements(p_items) x);
  if v_busy is not null then raise exception 'Fecha primeiro o turno aberto destas mangueiras: %', v_busy; end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if (v_item->>'leitura_manual')::numeric < 0 then raise exception 'Contador manual inválido'; end if;
    update fuelflow.hoses set leitura_manual = (v_item->>'leitura_manual')::numeric where id = (v_item->>'id')::bigint;
  end loop;
end $$;

revoke execute on function fuelflow.switch_tank_full(bigint, bigint, bigint, numeric, jsonb, text, jsonb),
  fuelflow.set_manual_counters(jsonb), fuelflow.manual_checkpoint(bigint, bigint) from public, anon;
grant execute on function fuelflow.switch_tank_full(bigint, bigint, bigint, numeric, jsonb, text, jsonb),
  fuelflow.set_manual_counters(jsonb), fuelflow.manual_checkpoint(bigint, bigint) to authenticated;

notify pgrst, 'reload schema';
