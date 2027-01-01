-- ============================================================================
-- FuelFlow v2 — Migração 006
--   1. PREPARAR LADO: níveis dos tanques, tanque a trabalhar e contadores num só passo
--   2. "Faturas" passam a RESUMOS DE CONSUMO (documento não fiscal), numeração RC AAAA/NNNN
-- Pode ser corrida mais do que uma vez.
-- ============================================================================

-- Ciclos reiniciados (ex.: preparação do lado) não contam para as perdas
alter table fuelflow.tank_cycles add column if not exists excluido boolean not null default false;
alter table fuelflow.tank_cycles add column if not exists nota text;

drop view if exists fuelflow.tank_cycle_status;
create view fuelflow.tank_cycle_status with (security_invoker = true) as
select c.*, t.nome tank_nome, t.side_id, t.product_id, t.nivel_actual, t.lastro, t.capacidade,
       (select coalesce(sum(greatest(0, h.leitura_actual - (c.contadores_inicio->>h.id::text)::numeric)), 0)
          from fuelflow.hoses h where c.contadores_inicio ? h.id::text) as vendido_ate_agora
from fuelflow.tank_cycles c join fuelflow.tanks t on t.id = c.tank_id;
grant select on fuelflow.tank_cycle_status to authenticated;
revoke all on fuelflow.tank_cycle_status from anon;

-- ----------------------------------------------------------------------------
-- PREPARAR LADO (só admin, sem turno aberto nesse lado)
--   p_levels:   [{"tank_id": 1, "nivel": 8000}, ...]      nível medido na vareta
--   p_counters: [{"id": 3, "leitura": 125430.5}, ...]     contador actual das mangueiras
--   p_active:   [{"product_id": 2, "tank_id": 4}, ...]    tanque que fica a trabalhar por produto
-- Os ciclos abertos do lado são reiniciados a partir destes valores (o ciclo antigo fica
-- guardado mas não conta para as perdas).
-- ----------------------------------------------------------------------------
create or replace function fuelflow.prepare_side(p_side_id bigint, p_levels jsonb, p_counters jsonb, p_active jsonb)
returns void language plpgsql security definer set search_path = fuelflow as $$
declare
  v_item   jsonb;
  v_prod   record;
  v_choice bigint;
  v_t      fuelflow.tanks;
begin
  if not fuelflow.is_admin() then raise exception 'Apenas o admin pode preparar o lado'; end if;
  perform 1 from fuelflow.sides where id = p_side_id for update;
  if not found then raise exception 'Lado não encontrado'; end if;
  if exists (select 1 from fuelflow.shifts where side_id = p_side_id and estado = 'aberto') then
    raise exception 'Há um turno aberto neste lado. Fecha-o antes de preparar o lado.';
  end if;

  -- Contadores
  for v_item in select * from jsonb_array_elements(coalesce(p_counters, '[]'::jsonb)) loop
    if (v_item->>'leitura')::numeric < 0 then raise exception 'Contador inválido'; end if;
    update fuelflow.hoses set leitura_actual = (v_item->>'leitura')::numeric
    where id = (v_item->>'id')::bigint and side_id = p_side_id;
    if not found then raise exception 'Mangueira % não pertence a este lado', v_item->>'id'; end if;
  end loop;

  -- Níveis medidos (ficam registados como medições e corrigem o nível do sistema)
  for v_item in select * from jsonb_array_elements(coalesce(p_levels, '[]'::jsonb)) loop
    select * into v_t from fuelflow.tanks where id = (v_item->>'tank_id')::bigint and side_id = p_side_id;
    if not found then raise exception 'Tanque % não pertence a este lado', v_item->>'tank_id'; end if;
    if (v_item->>'nivel')::numeric < 0 then raise exception 'Nível inválido no %', v_t.nome; end if;
    insert into fuelflow.tank_dips (tank_id, nivel_medido, ajustar, notas)
    values (v_t.id, (v_item->>'nivel')::numeric, true, 'Preparação do lado');
  end loop;

  -- Reiniciar os ciclos abertos dos tanques deste lado
  update fuelflow.tank_cycles c set terminado_em = now(), excluido = true, nota = 'Reiniciado na preparação do lado'
  from fuelflow.tanks t
  where c.tank_id = t.id and t.side_id = p_side_id and c.terminado_em is null;

  -- Tanque a trabalhar por produto (o escolhido, ou o que já estava)
  for v_prod in select distinct product_id from fuelflow.tanks where side_id = p_side_id loop
    v_choice := (select (x->>'tank_id')::bigint from jsonb_array_elements(coalesce(p_active, '[]'::jsonb)) x
                 where (x->>'product_id')::bigint = v_prod.product_id limit 1);
    if v_choice is null then
      select id into v_choice from fuelflow.tanks where side_id = p_side_id and product_id = v_prod.product_id and estado = 'activo';
    end if;
    update fuelflow.tanks set estado = 'parado' where side_id = p_side_id and product_id = v_prod.product_id and estado = 'activo';
    if v_choice is not null then
      update fuelflow.tanks set estado = 'activo'
      where id = v_choice and side_id = p_side_id and product_id = v_prod.product_id and activo;
      if not found then raise exception 'Tanque escolhido inválido para este produto'; end if;
    end if;
  end loop;

  -- Novos ciclos para os tanques a trabalhar
  insert into fuelflow.tank_cycles (tank_id, nivel_inicial, contadores_inicio)
  select t.id, t.nivel_actual, fuelflow.current_counters(t.side_id, t.product_id)
  from fuelflow.tanks t where t.side_id = p_side_id and t.estado = 'activo';
end $$;

-- ----------------------------------------------------------------------------
-- RESUMOS DE CONSUMO: nova numeração RC AAAA/NNNN (os números antigos ficam como estão)
-- ----------------------------------------------------------------------------
create or replace function fuelflow.create_invoice(p_client_id bigint, p_inicio date, p_fim date, p_notas text default null)
returns bigint language plpgsql security definer set search_path = fuelflow as $$
declare
  v_id     bigint;
  v_num    text;
  v_seq    int;
  v_total  numeric;
  v_ano    text := to_char(current_date, 'YYYY');
begin
  if not fuelflow.is_admin() then raise exception 'Apenas o admin pode emitir resumos de consumo'; end if;
  perform pg_advisory_xact_lock(445566);

  select coalesce(sum(total),0) into v_total from fuelflow.credit_sales
  where client_id = p_client_id and data between p_inicio and p_fim and invoice_id is null;
  if v_total = 0 then raise exception 'Não há lançamentos por incluir neste período'; end if;

  select coalesce(max(split_part(numero, '/', 2)::int), 0) + 1 into v_seq
  from fuelflow.invoices where numero like 'RC ' || v_ano || '/%';
  v_num := 'RC ' || v_ano || '/' || lpad(v_seq::text, 4, '0');

  insert into fuelflow.invoices (numero, client_id, periodo_inicio, periodo_fim, total, notas)
  values (v_num, p_client_id, p_inicio, p_fim, v_total, p_notas) returning id into v_id;

  update fuelflow.credit_sales set invoice_id = v_id
  where client_id = p_client_id and data between p_inicio and p_fim and invoice_id is null;

  return v_id;
end $$;

update fuelflow.app_settings set rodape = 'Documento não fiscal. A fatura oficial é emitida em software certificado pela AT.'
where rodape = 'Preços com IVA incluído.';

revoke execute on function fuelflow.prepare_side(bigint, jsonb, jsonb, jsonb), fuelflow.create_invoice(bigint, date, date, text) from public, anon;
grant execute on function fuelflow.prepare_side(bigint, jsonb, jsonb, jsonb), fuelflow.create_invoice(bigint, date, date, text) to authenticated;

notify pgrst, 'reload schema';
