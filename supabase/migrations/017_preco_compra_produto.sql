-- ============================================================================
-- FuelFlow v2 — Migração 017: preço de compra no cadastro do produto
--   O admin define o preço de compra de cada produto (só ele o vê). Cada
--   recepção guarda automaticamente o preço em vigor nesse dia, por isso o
--   subgerente só regista o nº da factura da Petromoc, os litros e a vareta.
--   O histórico dos preços fica guardado (as margens antigas não mudam).
-- Pode ser corrida mais do que uma vez.
-- ============================================================================
create table if not exists fuelflow.product_costs (
  id          bigint generated always as identity primary key,
  product_id  bigint not null references fuelflow.products(id) on delete cascade,
  preco       numeric(12,2) not null check (preco > 0),
  desde       timestamptz not null default now(),
  created_by  uuid references fuelflow.profiles(id) on delete set null default auth.uid()
);
create index if not exists product_costs_idx on fuelflow.product_costs (product_id, desde desc);
alter table fuelflow.product_costs enable row level security;
drop policy if exists product_costs_admin on fuelflow.product_costs;
create policy product_costs_admin on fuelflow.product_costs for all using (fuelflow.is_admin()) with check (fuelflow.is_admin());
grant select, insert on fuelflow.product_costs to authenticated;

-- Preço de compra em vigor de um produto (para a recepção)
create or replace function fuelflow.current_cost(p_product_id bigint)
returns numeric language sql stable security definer set search_path = fuelflow as $$
  select preco from fuelflow.product_costs where product_id = p_product_id order by desde desc, id desc limit 1;
$$;
revoke execute on function fuelflow.current_cost(bigint) from public, anon;

-- Recepção sem preço → fica com o preço de compra em vigor do produto do tanque
create or replace function fuelflow.deliveries_fill_cost()
returns trigger language plpgsql security definer set search_path = fuelflow as $$
begin
  if new.preco_custo is null then
    new.preco_custo := fuelflow.current_cost((select product_id from fuelflow.tanks where id = new.tank_id));
  end if;
  return new;
end $$;
drop trigger if exists tank_deliveries_fill_cost on fuelflow.tank_deliveries;
create trigger tank_deliveries_fill_cost before insert on fuelflow.tank_deliveries
  for each row execute function fuelflow.deliveries_fill_cost();

notify pgrst, 'reload schema';
