-- ============================================================================
-- FuelFlow v2 — Migração 011: área Óleos
--   Venda de óleos e lubrificantes por produto e quantidade (preço da tabela),
--   com turno e fecho de caixa próprios. Usa other_sales, que já conta no fecho.
-- Pode ser corrida mais do que uma vez.
-- ============================================================================
alter table fuelflow.sides drop constraint if exists sides_tipo_chk;
alter table fuelflow.sides add constraint sides_tipo_chk check (tipo in ('combustivel','loja','oleos','lavagem','recauchutagem'));

do $$
begin
  if not exists (select 1 from fuelflow.sides where tipo = 'oleos') then
    -- fica logo a seguir à Loja
    update fuelflow.sides set ordem = ordem + 1
     where ordem > coalesce((select ordem from fuelflow.sides where tipo = 'loja' order by ordem limit 1), 4);
    insert into fuelflow.sides (nome, ordem, tipo)
    values ('Óleos', coalesce((select ordem from fuelflow.sides where tipo = 'loja' order by ordem limit 1), 4) + 1, 'oleos');
  end if;
end $$;

notify pgrst, 'reload schema';
