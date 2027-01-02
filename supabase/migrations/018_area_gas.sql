-- ============================================================================
-- FuelFlow v2 — Migração 018: área Gás (botijas)
--   * Produtos do tipo 'gas' (uma linha por tamanho de botija), com:
--       preco              = preço da recarga (troca: o cliente traz a vazia)
--       preco_vasilhame    = preço da botija vazia (vasilhame)
--       preco_compra_vazia = quanto pagamos por uma botija vazia comprada a um cliente
--     O preço de compra da recarga ao fornecedor fica em product_costs (só o admin).
--   * gas_movements: cada entrada e saída de botijas (cheias e vazias).
--       No turno (caixa):  troca, venda_cheia (gás + vasilhame), venda_vazia, compra_vazia
--       Fornecedor:        entrada_troca (cheias entram, vazias saem), entrada_nova
--       Admin:             ajuste (contagem / correcção)
--     Os preços e as quantidades de cheias/vazias são calculados pela base de dados.
--   * Stock de botijas = soma dos movimentos (gas_stock()).
--   * Fecho do gás: o caixa conta as cheias e as vazias (sem ver o sistema).
--   * O mesmo caixa pode ter a Loja e o Gás abertos ao mesmo tempo
--     (no máximo um turno de bombas por pessoa).
-- Pode ser corrida mais do que uma vez.
-- ============================================================================

-- 1) Área e tipo de produto
alter table fuelflow.sides drop constraint if exists sides_tipo_chk;
alter table fuelflow.sides add constraint sides_tipo_chk check (tipo in ('combustivel','loja','oleos','gas','lavagem','recauchutagem'));

alter table fuelflow.products drop constraint if exists products_tipo_check;
alter table fuelflow.products add constraint products_tipo_check check (tipo in ('combustivel','lubrificante','gas','outro'));
alter table fuelflow.products add column if not exists preco_vasilhame numeric(12,2) not null default 0 check (preco_vasilhame >= 0);
alter table fuelflow.products add column if not exists preco_compra_vazia numeric(12,2) not null default 0 check (preco_compra_vazia >= 0);

do $$
begin
  if not exists (select 1 from fuelflow.sides where tipo = 'gas') then
    -- fica logo a seguir à Loja
    update fuelflow.sides set ordem = ordem + 1
     where ordem > coalesce((select ordem from fuelflow.sides where tipo = 'loja' order by ordem limit 1), 4);
    insert into fuelflow.sides (nome, ordem, tipo)
    values ('Gás', coalesce((select ordem from fuelflow.sides where tipo = 'loja' order by ordem limit 1), 4) + 1, 'gas');
  end if;
end $$;

-- 2) Vários turnos abertos por pessoa (Loja + Gás), no máximo um de bombas
drop index if exists fuelflow.shifts_one_open_per_operator;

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
  if v_side.tipo = 'combustivel' and exists (
    select 1 from fuelflow.shifts s join fuelflow.sides x on x.id = s.side_id
    where s.operador_id = auth.uid() and s.estado = 'aberto' and x.tipo = 'combustivel') then
    raise exception 'Já tens um turno aberto nas bombas. Fecha-o primeiro.';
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

-- Reabrir: a mesma regra (só bloqueia se já houver outro turno de bombas da pessoa)
create or replace function fuelflow.reopen_guard()
returns trigger language plpgsql security definer set search_path = fuelflow as $$
begin
  if new.estado = 'aberto' and old.estado <> 'aberto'
     and (select tipo from fuelflow.sides where id = new.side_id) = 'combustivel'
     and exists (select 1 from fuelflow.shifts s join fuelflow.sides x on x.id = s.side_id
                 where s.operador_id = new.operador_id and s.estado = 'aberto' and x.tipo = 'combustivel' and s.id <> new.id) then
    raise exception 'O operador já tem outro turno aberto nas bombas';
  end if;
  return new;
end $$;
drop trigger if exists shifts_reopen_guard on fuelflow.shifts;
create trigger shifts_reopen_guard before update of estado on fuelflow.shifts
  for each row execute function fuelflow.reopen_guard();

-- reopen_shift (004) recusava qualquer outro turno aberto da pessoa: passa a deixar a guarda acima decidir
do $$
declare v_src text;
begin
  select pg_get_functiondef('fuelflow.reopen_shift(bigint)'::regprocedure) into v_src;
  if position('O operador já tem outro turno aberto''' in v_src) > 0 then
    v_src := replace(v_src,
      'if exists (select 1 from fuelflow.shifts where operador_id = v_s.operador_id and estado = ''aberto'') then
    raise exception ''O operador já tem outro turno aberto'';
  end if;', '');
    execute v_src;
  end if;
end $$;

-- 3) Movimentos de botijas
create table if not exists fuelflow.gas_movements (
  id          bigint generated always as identity primary key,
  product_id  bigint not null references fuelflow.products(id),
  tipo        text not null check (tipo in ('troca','venda_cheia','venda_vazia','compra_vazia','entrada_troca','entrada_nova','ajuste')),
  quantidade  int not null default 0,
  cheias      int not null default 0,          -- variação de botijas cheias (+ entra, − sai)
  vazias      int not null default 0,          -- variação de botijas vazias
  preco_unit  numeric(12,2) not null default 0,
  valor       numeric(14,2) not null default 0, -- efeito na caixa do turno (+ recebido, − pago)
  custo_unit  numeric(12,2),                    -- entradas do fornecedor: preço de compra da recarga
  shift_id    bigint references fuelflow.shifts(id) on delete cascade,
  factura     text,
  notas       text,
  data        date not null default fuelflow.hoje(),
  created_by  uuid references fuelflow.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists gas_movements_shift on fuelflow.gas_movements (shift_id);
create index if not exists gas_movements_prod  on fuelflow.gas_movements (product_id, created_at);

-- Calcula preços, valor e cheias/vazias a partir do tipo (o telemóvel não escolhe preços)
create or replace function fuelflow.gas_movement_fill()
returns trigger language plpgsql security definer set search_path = fuelflow as $$
declare
  p fuelflow.products;
  v_area text;
begin
  select * into p from fuelflow.products where id = new.product_id;
  if not found or p.tipo <> 'gas' then raise exception 'Escolhe uma botija de gás'; end if;

  if new.tipo in ('troca','venda_cheia','venda_vazia','compra_vazia') then
    if new.shift_id is null then raise exception 'As vendas de gás são registadas num turno'; end if;
    select x.tipo into v_area from fuelflow.shifts s join fuelflow.sides x on x.id = s.side_id
     where s.id = new.shift_id and s.estado = 'aberto';
    if v_area is distinct from 'gas' then raise exception 'Este turno não é da área Gás ou já está fechado'; end if;
  else
    new.shift_id := null;
  end if;

  if new.tipo = 'ajuste' then
    if coalesce(new.cheias, 0) = 0 and coalesce(new.vazias, 0) = 0 then raise exception 'O ajuste não muda nada'; end if;
    new.quantidade := 0; new.preco_unit := 0; new.valor := 0;
    return new;
  end if;

  if coalesce(new.quantidade, 0) <= 0 then raise exception 'A quantidade tem de ser maior que zero'; end if;
  new.custo_unit := null;
  case new.tipo
    when 'troca' then
      new.cheias := -new.quantidade; new.vazias := new.quantidade; new.preco_unit := p.preco;
    when 'venda_cheia' then
      new.cheias := -new.quantidade; new.vazias := 0; new.preco_unit := p.preco + p.preco_vasilhame;
    when 'venda_vazia' then
      new.cheias := 0; new.vazias := -new.quantidade; new.preco_unit := p.preco_vasilhame;
    when 'compra_vazia' then
      new.cheias := 0; new.vazias := new.quantidade; new.preco_unit := p.preco_compra_vazia;
    when 'entrada_troca' then
      new.cheias := new.quantidade; new.vazias := -new.quantidade; new.preco_unit := 0;
      new.custo_unit := fuelflow.current_cost(p.id);
    when 'entrada_nova' then
      new.cheias := new.quantidade; new.vazias := 0; new.preco_unit := 0;
      new.custo_unit := fuelflow.current_cost(p.id);
  end case;
  if new.tipo in ('troca','venda_cheia','venda_vazia','compra_vazia')
     and (new.preco_unit <= 0 or (new.tipo = 'venda_cheia' and (p.preco_vasilhame <= 0 or p.preco <= 0))) then
    raise exception 'O preço de % (%) ainda não está na tabela. Pede ao administrador.',
      p.nome, case new.tipo when 'compra_vazia' then 'compra de vazia' when 'venda_vazia' then 'vasilhame' else 'venda' end;
  end if;
  new.valor := case when new.tipo = 'compra_vazia' then -new.quantidade * new.preco_unit
                    when new.tipo in ('troca','venda_cheia','venda_vazia') then new.quantidade * new.preco_unit
                    else 0 end;
  return new;
end $$;
drop trigger if exists gas_movements_fill on fuelflow.gas_movements;
create trigger gas_movements_fill before insert on fuelflow.gas_movements
  for each row execute function fuelflow.gas_movement_fill();

alter table fuelflow.gas_movements enable row level security;
drop policy if exists gas_select on fuelflow.gas_movements;
create policy gas_select on fuelflow.gas_movements for select
  using (fuelflow.can_receive() or (shift_id is not null and fuelflow.can_see_shift(shift_id)));
drop policy if exists gas_insert on fuelflow.gas_movements;
create policy gas_insert on fuelflow.gas_movements for insert with check (
     (tipo in ('troca','venda_cheia','venda_vazia','compra_vazia') and fuelflow.own_open_shift(shift_id))
  or (tipo in ('troca','venda_cheia','venda_vazia','compra_vazia') and fuelflow.is_admin())
  or (tipo in ('entrada_troca','entrada_nova') and fuelflow.can_receive())
  or (tipo = 'ajuste' and fuelflow.is_admin()));
drop policy if exists gas_delete on fuelflow.gas_movements;
create policy gas_delete on fuelflow.gas_movements for delete using (
     fuelflow.is_admin()
  or (shift_id is not null and fuelflow.own_open_shift(shift_id)));
grant select, insert, delete on fuelflow.gas_movements to authenticated;

-- 4) Stock de botijas (cheias e vazias por tamanho) — admin e subgerente
create or replace function fuelflow.gas_stock()
returns table (product_id bigint, nome text, cheias bigint, vazias bigint)
language sql stable security definer set search_path = fuelflow as $$
  select p.id, p.nome, coalesce(sum(m.cheias), 0), coalesce(sum(m.vazias), 0)
  from fuelflow.products p left join fuelflow.gas_movements m on m.product_id = p.id
  where p.tipo = 'gas' and fuelflow.can_receive()
  group by p.id, p.nome, p.ordem order by p.ordem, p.nome;
$$;
revoke execute on function fuelflow.gas_stock() from public, anon;
grant execute on function fuelflow.gas_stock() to authenticated;

-- 5) Contagem no fecho do turno do gás
create table if not exists fuelflow.gas_counts (
  id               bigint generated always as identity primary key,
  shift_id         bigint not null references fuelflow.shifts(id) on delete cascade,
  product_id       bigint not null references fuelflow.products(id),
  cheias_contadas  int not null check (cheias_contadas >= 0),
  vazias_contadas  int not null check (vazias_contadas >= 0),
  cheias_sistema   int not null,
  vazias_sistema   int not null,
  dif_cheias       int generated always as (cheias_contadas - cheias_sistema) stored,
  dif_vazias       int generated always as (vazias_contadas - vazias_sistema) stored,
  created_at       timestamptz not null default now(),
  unique (shift_id, product_id)
);
alter table fuelflow.gas_counts enable row level security;
drop policy if exists gas_counts_select on fuelflow.gas_counts;
create policy gas_counts_select on fuelflow.gas_counts for select using (fuelflow.can_receive());
grant select on fuelflow.gas_counts to authenticated;

create or replace function fuelflow.close_shift_gas(p_shift_id bigint, p_counts jsonb)
returns void language plpgsql security definer set search_path = fuelflow as $$
declare
  v_s    fuelflow.shifts;
  v_area text;
  v_falta text;
begin
  select * into v_s from fuelflow.shifts where id = p_shift_id;
  if not found then raise exception 'Turno não encontrado'; end if;
  select tipo into v_area from fuelflow.sides where id = v_s.side_id;
  if v_area <> 'gas' then raise exception 'Este turno não é da área Gás'; end if;
  if not (fuelflow.is_admin() or (v_s.operador_id = auth.uid() and fuelflow.is_active())) then
    raise exception 'Sem permissão para fechar este turno';
  end if;

  select string_agg(p.nome, ', ' order by p.ordem) into v_falta
  from fuelflow.products p
  where p.tipo = 'gas' and p.activo
    and not exists (select 1 from jsonb_array_elements(coalesce(p_counts, '[]'::jsonb)) c
                    where (c->>'product_id')::bigint = p.id and c->>'cheias' is not null and c->>'vazias' is not null);
  if v_falta is not null then raise exception 'Falta contar as botijas: %', v_falta; end if;

  delete from fuelflow.gas_counts where shift_id = p_shift_id;
  insert into fuelflow.gas_counts (shift_id, product_id, cheias_contadas, vazias_contadas, cheias_sistema, vazias_sistema)
  select p_shift_id, p.id, (c->>'cheias')::int, (c->>'vazias')::int,
         coalesce((select sum(m.cheias) from fuelflow.gas_movements m where m.product_id = p.id), 0),
         coalesce((select sum(m.vazias) from fuelflow.gas_movements m where m.product_id = p.id), 0)
  from jsonb_array_elements(p_counts) c join fuelflow.products p on p.id = (c->>'product_id')::bigint and p.tipo = 'gas';

  perform fuelflow.close_shift(p_shift_id);
end $$;
revoke execute on function fuelflow.close_shift_gas(bigint, jsonb) from public, anon;
grant execute on function fuelflow.close_shift_gas(bigint, jsonb) to authenticated;

-- O caixa não fecha o gás sem contar as botijas (o admin pode, para turnos esquecidos)
create or replace function fuelflow.shifts_gas_close()
returns trigger language plpgsql security definer set search_path = fuelflow as $$
begin
  if new.estado = 'fechado' and old.estado = 'aberto'
     and (select tipo from fuelflow.sides where id = new.side_id) = 'gas'
     and not fuelflow.is_admin()
     and exists (select 1 from fuelflow.products where tipo = 'gas' and activo)
     and not exists (select 1 from fuelflow.gas_counts where shift_id = new.id) then
    raise exception 'Conta as botijas antes de fechar o turno do gás';
  end if;
  return new;
end $$;
drop trigger if exists shifts_gas_close on fuelflow.shifts;
create trigger shifts_gas_close before update of estado on fuelflow.shifts
  for each row execute function fuelflow.shifts_gas_close();

-- 6) As vendas do gás contam no fecho (compra de vazias sai da caixa)
create or replace function fuelflow.shift_totals(p_shift_id bigint)
returns table (total_bomba numeric, total_outras numeric, total_credito numeric,
               total_esperado numeric, total_declarado numeric, diferenca numeric)
language sql stable security definer set search_path = fuelflow as $$
  with t as (
    select
      coalesce((select sum(valor) from fuelflow.shift_readings where shift_id = p_shift_id), 0) b,
      coalesce((select sum(total) from fuelflow.other_sales   where shift_id = p_shift_id), 0)
        + coalesce((select sum(valor) from fuelflow.area_services where shift_id = p_shift_id), 0)
        + coalesce((select sum(valor) from fuelflow.gas_movements where shift_id = p_shift_id), 0) o,
      coalesce((select sum(cs.total) from fuelflow.credit_sales cs join fuelflow.products p on p.id = cs.product_id
                where cs.shift_id = p_shift_id and p.tipo = 'combustivel'), 0) c,
      coalesce((select sum(valor) from fuelflow.cash_entries  where shift_id = p_shift_id), 0) d
  )
  select b, o, c, b + o - c, d, d - (b + o - c) from t
  where fuelflow.can_see_shift(p_shift_id);
$$;

notify pgrst, 'reload schema';
