-- ============================================================================
-- FuelFlow v2 — Migração 014: mudança de preço com turnos abertos
--   Até aqui o turno inteiro era contado ao preço da abertura. Agora, quando o
--   admin muda o preço de um combustível com turnos abertos, regista os
--   contadores desse momento: os litros antes contam ao preço antigo e os
--   litros depois ao preço novo.
--   shift_readings.valor = litros × preço da abertura + ajuste_preco, onde
--   ajuste_preco = Σ (litros depois de cada mudança) × (preço novo − preço antes).
-- Pode ser corrida mais do que uma vez.
-- ============================================================================

create table if not exists fuelflow.shift_price_changes (
  id           bigint generated always as identity primary key,
  shift_id     bigint not null references fuelflow.shifts(id) on delete cascade,
  hose_id      bigint not null references fuelflow.hoses(id),
  product_id   bigint not null references fuelflow.products(id),
  leitura      numeric(14,2) not null,
  preco_antes  numeric(12,2) not null,
  preco_depois numeric(12,2) not null,
  feito_em     timestamptz not null default now(),
  feito_por    uuid references fuelflow.profiles(id) on delete set null default auth.uid()
);
create index if not exists shift_price_changes_shift_idx on fuelflow.shift_price_changes (shift_id, hose_id);
alter table fuelflow.shift_price_changes enable row level security;
drop policy if exists price_changes_read on fuelflow.shift_price_changes;
create policy price_changes_read on fuelflow.shift_price_changes for select using (fuelflow.can_see_shift(shift_id));
grant select on fuelflow.shift_price_changes to authenticated;

-- Ajuste do valor pelas mudanças de preço
alter table fuelflow.shift_readings add column if not exists ajuste_preco numeric(14,2) not null default 0;
do $$
begin
  -- valor passa a somar o ajuste (só se ainda não somar)
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'fuelflow' and table_name = 'shift_readings' and column_name = 'valor'
       and generation_expression like '%ajuste_preco%') then
    alter table fuelflow.shift_readings drop column valor;
    alter table fuelflow.shift_readings add column valor numeric(14,2)
      generated always as ((coalesce(leitura_final, leitura_inicial) - leitura_inicial) * preco + ajuste_preco) stored;
  end if;
end $$;

create or replace function fuelflow.price_adjust(p_shift_id bigint, p_hose_id bigint, p_final numeric)
returns numeric language sql stable security definer set search_path = fuelflow as $$
  select coalesce(sum(greatest(coalesce(p_final, 0) - c.leitura, 0) * (c.preco_depois - c.preco_antes)), 0)
  from fuelflow.shift_price_changes c
  where c.shift_id = p_shift_id and c.hose_id = p_hose_id;
$$;

create or replace function fuelflow.readings_price_adjust()
returns trigger language plpgsql security definer set search_path = fuelflow as $$
declare v_min numeric;
begin
  if new.leitura_final is not null then
    select max(leitura) into v_min from fuelflow.shift_price_changes where shift_id = new.shift_id and hose_id = new.hose_id;
    if v_min is not null and new.leitura_final < v_min then
      raise exception 'A leitura final não pode ser menor que % (contador na mudança de preço).', v_min;
    end if;
  end if;
  new.ajuste_preco := fuelflow.price_adjust(new.shift_id, new.hose_id, new.leitura_final);
  return new;
end $$;
drop trigger if exists shift_readings_price_adjust on fuelflow.shift_readings;
create trigger shift_readings_price_adjust before update of leitura_final on fuelflow.shift_readings
  for each row execute function fuelflow.readings_price_adjust();

-- Mangueiras de turnos abertos que vendem este produto (para o admin escrever os contadores)
create or replace function fuelflow.open_readings_for_product(p_product_id bigint)
returns table (reading_id bigint, shift_id bigint, area text, operador text, hose_id bigint, codigo text, bomba text,
               minimo numeric, preco_actual numeric)
language sql stable security definer set search_path = fuelflow as $$
  select r.id, s.id, sd.nome, p.nome, h.id, h.codigo, h.bomba,
         greatest(r.leitura_inicial,
                  coalesce((select max(c.leitura) from fuelflow.shift_price_changes c where c.shift_id = s.id and c.hose_id = h.id), 0),
                  coalesce((select max(sr.leitura) from fuelflow.switch_readings sr join fuelflow.tank_switches sw on sw.id = sr.switch_id
                             where sw.shift_id = s.id and sr.hose_id = h.id), 0)),
         coalesce((select c.preco_depois from fuelflow.shift_price_changes c where c.shift_id = s.id and c.hose_id = h.id order by c.id desc limit 1), r.preco)
  from fuelflow.shift_readings r
  join fuelflow.shifts s on s.id = r.shift_id and s.estado = 'aberto'
  join fuelflow.sides sd on sd.id = s.side_id
  join fuelflow.hoses h on h.id = r.hose_id
  left join fuelflow.profiles p on p.id = s.operador_id
  where r.product_id = p_product_id and fuelflow.is_admin()
  order by sd.ordem, h.ordem, h.codigo;
$$;

-- Mudar o preço de um produto. Com turnos abertos exige o contador de cada mangueira desse produto.
create or replace function fuelflow.change_product_price(p_product_id bigint, p_preco numeric, p_readings jsonb default '[]'::jsonb)
returns integer language plpgsql security definer set search_path = fuelflow as $$
declare
  v_r record;
  v_val numeric;
  v_n integer := 0;
begin
  if not fuelflow.is_admin() then raise exception 'Apenas o admin pode mudar preços'; end if;
  if p_preco is null or p_preco <= 0 then raise exception 'Preço inválido'; end if;
  perform 1 from fuelflow.products where id = p_product_id for update;
  if not found then raise exception 'Produto não encontrado'; end if;

  for v_r in select * from fuelflow.open_readings_for_product(p_product_id) loop
    v_val := (select (x->>'leitura')::numeric from jsonb_array_elements(coalesce(p_readings, '[]'::jsonb)) x
               where (x->>'reading_id')::bigint = v_r.reading_id limit 1);
    if v_val is null then
      raise exception 'Falta o contador de % (%) no turno aberto do %.', v_r.codigo, v_r.bomba, v_r.area;
    end if;
    if v_val < v_r.minimo then
      raise exception 'O contador de % (%) não pode ser menor que %.', v_r.codigo, v_r.area, v_r.minimo;
    end if;
    if v_r.preco_actual <> p_preco then
      insert into fuelflow.shift_price_changes (shift_id, hose_id, product_id, leitura, preco_antes, preco_depois)
      values (v_r.shift_id, v_r.hose_id, p_product_id, v_val, v_r.preco_actual, p_preco);
      update fuelflow.shift_readings set ajuste_preco = fuelflow.price_adjust(shift_id, hose_id, leitura_final)
       where id = v_r.reading_id;
      v_n := v_n + 1;
    end if;
  end loop;

  perform set_config('fuelflow.mudanca_preco', '1', true);
  update fuelflow.products set preco = p_preco where id = p_product_id;
  return v_n;
end $$;

-- Protecção: com turnos abertos, o preço de um combustível só muda pela função acima (que pede os contadores)
create or replace function fuelflow.products_price_guard()
returns trigger language plpgsql security definer set search_path = fuelflow as $$
begin
  if new.preco is distinct from old.preco
     and coalesce(current_setting('fuelflow.mudanca_preco', true), '') <> '1'
     and exists (select 1 from fuelflow.shift_readings r join fuelflow.shifts s on s.id = r.shift_id
                  where s.estado = 'aberto' and r.product_id = new.id) then
    raise exception 'Há turnos abertos a vender %. Muda o preço em Configuração › Produtos e preços, que pede os contadores desse momento.', new.nome;
  end if;
  return new;
end $$;
drop trigger if exists products_price_guard on fuelflow.products;
create trigger products_price_guard before update of preco on fuelflow.products
  for each row execute function fuelflow.products_price_guard();

revoke execute on function fuelflow.change_product_price(bigint, numeric, jsonb), fuelflow.open_readings_for_product(bigint),
  fuelflow.price_adjust(bigint, bigint, numeric) from public, anon;
grant execute on function fuelflow.change_product_price(bigint, numeric, jsonb), fuelflow.open_readings_for_product(bigint),
  fuelflow.price_adjust(bigint, bigint, numeric) to authenticated;

notify pgrst, 'reload schema';
