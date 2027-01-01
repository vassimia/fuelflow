-- ============================================================================
-- FuelFlow v2 — Migração 009: áreas no ecrã de login (antes de entrar)
--   Lista pública das áreas activas e se estão livres/ocupadas (sem nomes de pessoas).
-- Pode ser corrida mais do que uma vez.
-- ============================================================================
create or replace function fuelflow.public_areas()
returns table (id bigint, nome text, tipo text, ocupado boolean)
language sql stable security definer set search_path = fuelflow as $$
  select s.id, s.nome, s.tipo,
         exists (select 1 from fuelflow.shifts sh where sh.side_id = s.id and sh.estado = 'aberto')
  from fuelflow.sides s where s.activo
  order by s.ordem, s.nome;
$$;
revoke execute on function fuelflow.public_areas() from public;
grant execute on function fuelflow.public_areas() to anon, authenticated;
notify pgrst, 'reload schema';
