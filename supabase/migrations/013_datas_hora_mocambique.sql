-- ============================================================================
-- FuelFlow v2 — Migração 013: datas pela hora de Moçambique + segurança do acesso anónimo
--   O servidor do Supabase trabalha em UTC (2 horas atrás de Maputo). Entre as
--   00:00 e as 02:00 as datas automáticas ficavam com o dia anterior, e a
--   numeração dos resumos no dia 1 de Janeiro ainda usava o ano anterior.
-- Pode ser corrida mais do que uma vez.
-- ============================================================================
create or replace function fuelflow.hoje()
returns date language sql stable set search_path = fuelflow as $$
  select (now() at time zone 'Africa/Maputo')::date;
$$;
grant execute on function fuelflow.hoje() to anon, authenticated;

alter table fuelflow.tank_deliveries alter column data set default fuelflow.hoje();
alter table fuelflow.credit_sales    alter column data set default fuelflow.hoje();
alter table fuelflow.payments        alter column data set default fuelflow.hoje();
alter table fuelflow.invoices        alter column emitida_em set default fuelflow.hoje();

-- Dentro destas funções, current_date passa a ser o dia em Maputo
alter function fuelflow.create_invoice(bigint, date, date, text) set timezone = 'Africa/Maputo';
alter function fuelflow.register_delivery(bigint, numeric, text, text, numeric, numeric, text, date, numeric) set timezone = 'Africa/Maputo';

-- ----------------------------------------------------------------------------
-- Segurança extra: quem não entrou (anon) não tem acesso directo a nenhuma tabela
-- nem função, excepto as três do ecrã de login. As regras por linha (RLS) já
-- bloqueavam tudo; isto fecha também a porta de fora.
-- ----------------------------------------------------------------------------
revoke all on all tables in schema fuelflow from anon;
revoke execute on all functions in schema fuelflow from anon, public;
grant execute on all functions in schema fuelflow to authenticated;
grant execute on function fuelflow.has_users(), fuelflow.login_email(text), fuelflow.public_areas(), fuelflow.hoje() to anon;
alter default privileges in schema fuelflow revoke all on tables from anon;
alter default privileges in schema fuelflow revoke execute on functions from anon, public;
alter default privileges in schema fuelflow grant execute on functions to authenticated;

notify pgrst, 'reload schema';
