-- ============================================================================
-- FuelFlow v2 — Migração 007: forma de pagamento "Go Fuel" no fecho do turno
-- Pode ser corrida mais do que uma vez.
-- ============================================================================
alter table fuelflow.cash_entries drop constraint if exists cash_entries_metodo_check;
alter table fuelflow.cash_entries add constraint cash_entries_metodo_check
  check (metodo in ('numerario','mpesa','emola','pos','gofuel','cheque','outro'));
notify pgrst, 'reload schema';
