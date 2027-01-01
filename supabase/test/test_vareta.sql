\set ON_ERROR_STOP on
\set QUIET on
set search_path = fuelflow, public;
-- Teste da migração 015 (corre depois de test_preco.sql: turno do joão aberto no Lado A)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select id as sid from shifts where estado = 'aberto' and operador_id = '00000000-0000-0000-0000-00000000000b' \gset
select 'tanques a medir (sem nível do sistema)' t, * from tanks_to_dip(:sid);
-- leituras finais iguais ao mínimo (sem vendas extra) para poder fechar
update shift_readings r set leitura_final = greatest(leitura_inicial, coalesce(leitura_final, 0),
  coalesce((select max(leitura) from shift_price_changes c where c.shift_id = r.shift_id and c.hose_id = r.hose_id), 0),
  fuelflow.hose_checkpoint(r.shift_id, r.hose_id)) where shift_id = :sid;
-- leitura manual (migração 016): igual à inicial
update shift_readings set manual_final = coalesce(manual_inicial, 0) where shift_id = :sid;
\set ON_ERROR_STOP off
\echo '--- esperado ERRO: falta a vareta dos tanques a trabalhar'
select close_shift_with_dips(:sid, '[]');
\echo '--- esperado ERRO: vareta acima da capacidade'
select close_shift_with_dips(:sid, (select jsonb_agg(jsonb_build_object('tank_id', tank_id, 'nivel', coalesce(capacidade, 0) + 1)) from tanks_to_dip(:sid) where obrigatorio));
\echo '--- esperado: operador não lê os níveis do sistema nas medições (0 linhas)'
select count(*) as medicoes_visiveis_ao_operador from tank_dips;
\set ON_ERROR_STOP on
select close_shift_with_dips(:sid, (select jsonb_agg(jsonb_build_object('tank_id', tank_id, 'nivel', 1000)) from tanks_to_dip(:sid) where obrigatorio));
select 'turno' t, estado from shifts where id = :sid;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'medições do fecho' t, d.tank_id, d.nivel_medido, d.nivel_sistema, d.diferenca, d.origem, d.shift_id = :sid as do_turno from tank_dips d where origem = 'fecho';
select 'tolerância' t, tolerancia_vareta from app_settings;
\echo FIM
