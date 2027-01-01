-- ============================================================================
-- FuelFlow v2 — Migração 008: ÁREAS DO POSTO
--   Lado A, Lado B e Posto AMAD (bombas), Loja, Lavagem e Recauchutagem.
--   Cada área tem o seu turno e fecho de caixa (um operador por área de cada vez).
--   Cada operador só entra nas áreas que o admin autorizar.
--   Lavagem e Recauchutagem: cada serviço registado (matrícula, tipo, quem fez, valor).
--   Loja: o operador regista o total vendido.
-- Pode ser corrida mais do que uma vez.
-- ============================================================================

-- 1. Tipo de área
alter table fuelflow.sides add column if not exists tipo text not null default 'combustivel';
do $$ begin
  alter table fuelflow.sides add constraint sides_tipo_chk check (tipo in ('combustivel','loja','lavagem','recauchutagem'));
exception when duplicate_object then null; end $$;

insert into fuelflow.sides (nome, ordem, tipo)
select v.nome, v.ordem, v.tipo from (values
  ('Posto AMAD', 3, 'combustivel'), ('Loja', 4, 'loja'), ('Lavagem', 5, 'lavagem'), ('Recauchutagem', 6, 'recauchutagem')
) v(nome, ordem, tipo)
where not exists (select 1 from fuelflow.sides s where s.nome = v.nome);

-- 2. Áreas autorizadas por operador (vazio/nulo = nenhuma restrição, só para admins)
alter table fuelflow.profiles add column if not exists areas bigint[];

-- 3. Tabela de serviços (preços)
create table if not exists fuelflow.service_types (
  id          bigint generated always as identity primary key,
  area_tipo   text not null check (area_tipo in ('lavagem','recauchutagem','loja')),
  nome        text not null,
  preco       numeric(12,2) not null default 0 check (preco >= 0),
  activo      boolean not null default true,
  ordem       int not null default 0,
  created_at  timestamptz not null default now()
);
insert into fuelflow.service_types (area_tipo, nome, ordem)
select v.a, v.n, v.o from (values
  ('lavagem', 'Lavagem simples', 1), ('lavagem', 'Lavagem completa', 2), ('lavagem', 'Lavagem de motor', 3), ('lavagem', 'Aspiração', 4),
  ('recauchutagem', 'Reparação de furo', 1), ('recauchutagem', 'Montagem de pneu', 2), ('recauchutagem', 'Calibragem', 3), ('recauchutagem', 'Equilibragem', 4)
) v(a, n, o)
where not exists (select 1 from fuelflow.service_types);

-- 4. Serviços e vendas registados no turno (Lavagem, Recauchutagem, Loja)
create table if not exists fuelflow.area_services (
  id               bigint generated always as identity primary key,
  shift_id         bigint not null references fuelflow.shifts(id) on delete cascade,
  service_type_id  bigint references fuelflow.service_types(id) on delete set null,
  descricao        text,
  matricula        text,
  feito_por        text,
  quantidade       numeric(10,2) not null default 1 check (quantidade > 0),
  valor            numeric(14,2) not null check (valor >= 0),
  notas            text,
  created_by       uuid references fuelflow.profiles(id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now()
);
create index if not exists area_services_shift_idx on fuelflow.area_services (shift_id);

-- O operador não escolhe o preço de um serviço com preço na tabela
create or replace function fuelflow.enforce_service_price()
returns trigger language plpgsql security definer set search_path = fuelflow as $$
declare v_p numeric;
begin
  if new.service_type_id is not null then
    select preco into v_p from fuelflow.service_types where id = new.service_type_id;
    if v_p > 0 and not fuelflow.is_admin() then new.valor := round(v_p * new.quantidade, 2); end if;
  end if;
  return new;
end $$;
drop trigger if exists area_services_price on fuelflow.area_services;
create trigger area_services_price before insert or update on fuelflow.area_services
  for each row execute function fuelflow.enforce_service_price();

-- 5. Totais do turno: serviços e vendas da loja entram em "outras vendas"
create or replace function fuelflow.shift_totals(p_shift_id bigint)
returns table (total_bomba numeric, total_outras numeric, total_credito numeric,
               total_esperado numeric, total_declarado numeric, diferenca numeric)
language sql stable security definer set search_path = fuelflow as $$
  with t as (
    select
      coalesce((select sum(valor) from fuelflow.shift_readings where shift_id = p_shift_id), 0) b,
      coalesce((select sum(total) from fuelflow.other_sales   where shift_id = p_shift_id), 0)
        + coalesce((select sum(valor) from fuelflow.area_services where shift_id = p_shift_id), 0) o,
      coalesce((select sum(cs.total) from fuelflow.credit_sales cs join fuelflow.products p on p.id = cs.product_id
                where cs.shift_id = p_shift_id and p.tipo = 'combustivel'), 0) c,
      coalesce((select sum(valor) from fuelflow.cash_entries  where shift_id = p_shift_id), 0) d
  )
  select b, o, c, b + o - c, d, d - (b + o - c) from t
  where fuelflow.can_see_shift(p_shift_id);
$$;

-- 6. Pode o utilizador actual trabalhar nesta área?
create or replace function fuelflow.can_use_area(p_side_id bigint)
returns boolean language sql stable security definer set search_path = fuelflow as $$
  select exists (
    select 1 from fuelflow.profiles p
    where p.id = auth.uid() and p.activo
      and (p.role = 'admin' or (p.areas is not null and p_side_id = any(p.areas)))
  );
$$;

-- 7. Abrir turno numa área
create or replace function fuelflow.open_shift(p_side_id bigint)
returns bigint language plpgsql security definer set search_path = fuelflow as $$
declare
  v_shift bigint;
  v_side  fuelflow.sides;
  v_who   text;
begin
  if not fuelflow.is_active() then raise exception 'Utilizador inactivo'; end if;
  select * into v_side from fuelflow.sides where id = p_side_id and activo for update;
  if not found then raise exception 'Área não encontrada'; end if;
  if not fuelflow.can_use_area(p_side_id) then raise exception 'Não tens autorização para trabalhar em %', v_side.nome; end if;
  if exists (select 1 from fuelflow.shifts where operador_id = auth.uid() and estado = 'aberto') then
    raise exception 'Já tens um turno aberto';
  end if;
  select p.nome into v_who from fuelflow.shifts s join fuelflow.profiles p on p.id = s.operador_id
  where s.side_id = p_side_id and s.estado = 'aberto';
  if found then raise exception '% já tem um turno aberto (%)', v_side.nome, v_who; end if;
  if v_side.tipo = 'combustivel' and not exists (select 1 from fuelflow.hoses where side_id = p_side_id and activo) then
    raise exception '% não tem mangueiras activas', v_side.nome;
  end if;

  insert into fuelflow.shifts (operador_id, side_id) values (auth.uid(), p_side_id) returning id into v_shift;

  if v_side.tipo = 'combustivel' then
    insert into fuelflow.shift_readings (shift_id, hose_id, product_id, preco, leitura_inicial)
    select v_shift, h.id, h.product_id, p.preco, h.leitura_actual
    from fuelflow.hoses h join fuelflow.products p on p.id = h.product_id
    where h.side_id = p_side_id and h.activo
    order by h.ordem, h.codigo;
  end if;
  return v_shift;
end $$;

-- 8. Estado das áreas para o ecrã do operador (só as que ele pode usar)
drop function if exists fuelflow.side_status();
create or replace function fuelflow.side_status()
returns table (side_id bigint, nome text, tipo text, mangueiras bigint, turno_id bigint, operador text, aberto_em timestamptz, meu boolean)
language sql stable security definer set search_path = fuelflow as $$
  select s.id, s.nome, s.tipo,
         (select count(*) from fuelflow.hoses h where h.side_id = s.id and h.activo),
         sh.id, p.nome, sh.aberto_em, sh.operador_id = auth.uid()
  from fuelflow.sides s
  left join fuelflow.shifts sh on sh.side_id = s.id and sh.estado = 'aberto'
  left join fuelflow.profiles p on p.id = sh.operador_id
  where s.activo and fuelflow.is_active() and fuelflow.can_use_area(s.id)
  order by s.ordem, s.nome;
$$;

-- 9. Segurança
alter table fuelflow.service_types enable row level security;
alter table fuelflow.area_services enable row level security;
drop policy if exists service_types_read on fuelflow.service_types;
drop policy if exists service_types_admin on fuelflow.service_types;
drop policy if exists area_services_select on fuelflow.area_services;
drop policy if exists area_services_write on fuelflow.area_services;
create policy service_types_read  on fuelflow.service_types for select using (fuelflow.is_active());
create policy service_types_admin on fuelflow.service_types for all using (fuelflow.is_admin()) with check (fuelflow.is_admin());
create policy area_services_select on fuelflow.area_services for select using (fuelflow.can_see_shift(shift_id));
create policy area_services_write  on fuelflow.area_services for all
  using (fuelflow.is_admin() or fuelflow.own_open_shift(shift_id))
  with check (fuelflow.is_admin() or fuelflow.own_open_shift(shift_id));

grant select, insert, update, delete on fuelflow.service_types, fuelflow.area_services to authenticated;
revoke all on fuelflow.service_types, fuelflow.area_services from anon;
revoke execute on function fuelflow.open_shift(bigint), fuelflow.side_status(), fuelflow.can_use_area(bigint),
  fuelflow.enforce_service_price(), fuelflow.shift_totals(bigint) from public, anon;
grant execute on function fuelflow.open_shift(bigint), fuelflow.side_status(), fuelflow.can_use_area(bigint),
  fuelflow.shift_totals(bigint) to authenticated;

-- 10. Operadores que já existem: ficam autorizados só nas áreas de bombas (o admin ajusta depois)
update fuelflow.profiles set areas = (select array_agg(id order by ordem) from fuelflow.sides where tipo = 'combustivel' and nome <> 'Posto AMAD')
where role = 'operador' and areas is null;

notify pgrst, 'reload schema';
