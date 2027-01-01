\set ON_ERROR_STOP on
\set QUIET on
set search_path = fuelflow, public;
-- Teste da migração 016 (corre depois de test_vareta.sql; o turno do joão ficou fechado)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select set_manual_counters((select jsonb_agg(jsonb_build_object('id', id, 'leitura_manual', 5000)) from hoses h where side_id = (select id from sides where nome='Lado A')));
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select open_shift((select id from sides where nome = 'Lado A')) as sid \gset
select 'manual inicial herdado' t, count(*) filter (where manual_inicial = 5000) as com_5000, count(*) as total from shift_readings where shift_id = :sid;
select r.id as rid, r.leitura_inicial as e0 from shift_readings r join hoses h on h.id = r.hose_id where r.shift_id = :sid order by h.ordem, r.id limit 1 \gset
-- electrónico +100; manual +103
update shift_readings set leitura_final = fuelflow.hose_checkpoint(shift_id, hose_id) where shift_id = :sid;
update shift_readings set leitura_final = :e0 + 100 where id = :rid;
\set ON_ERROR_STOP off
\echo '--- esperado ERRO: manual menor que o inicial'
update shift_readings set manual_final = 4999 where id = :rid;
\echo '--- esperado ERRO: fechar sem as leituras manuais'
select close_shift_with_dips(:sid, (select jsonb_agg(jsonb_build_object('tank_id', tank_id, 'nivel', 500)) from tanks_to_dip(:sid) where obrigatorio));
\set ON_ERROR_STOP on
update shift_readings set manual_final = manual_inicial where shift_id = :sid;
update shift_readings set manual_final = 5103 where id = :rid;
select 'manual vs electrónico' t, litros, manual_litros, manual_dif from shift_readings where id = :rid;
select close_shift_with_dips(:sid, (select jsonb_agg(jsonb_build_object('tank_id', tank_id, 'nivel', 500)) from tanks_to_dip(:sid) where obrigatorio));
select 'manual da mangueira depois do fecho' t, h.leitura_manual from hoses h join shift_readings r on r.hose_id = h.id where r.id = :rid;
\echo FIM
