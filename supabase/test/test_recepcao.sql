\set ON_ERROR_STOP on
\set QUIET on
set search_path = fuelflow, public;
-- Teste da migração 010 (corre depois de test_areas.sql na mesma base)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
\set ON_ERROR_STOP off
\echo '--- esperado ERRO: operador não pode registar recepção'
select register_delivery((select id from tanks order by id limit 1), 1000);
\echo '--- esperado ERRO: operador não pode mudar a própria função'
update profiles set role = 'subgerente' where username = 'joao';
select 'joao continua' t, role from profiles where username = 'joao';
\set ON_ERROR_STOP on

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update profiles set role = 'subgerente' where username = 'joao';
select 'tanque antes' t, id, nome, nivel_actual from tanks order by id limit 1 \gset t_

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select 'joao (subgerente) pode' t, can_receive();
select 'recepção' t, tank_id, quantidade, guia, fornecedor, nivel_antes, nivel_depois, created_by from register_delivery(:t_id, 5000, 'G-123', '', 1200, 6150);
select 'nível depois (+5000)' t, nivel_actual, nivel_actual - :t_nivel_actual as subiu from tanks where id = :t_id;
select 'subgerente vê as recepções' t, count(*) from tank_deliveries;
\set ON_ERROR_STOP off
\echo '--- esperado ERRO: depois menor que antes'
select register_delivery(:t_id, 100, null, null, 500, 400);
\echo '--- esperado ERRO: subgerente não apaga recepções (0 linhas apagadas)'
delete from tank_deliveries;
\set ON_ERROR_STOP on
select 'recepções ainda lá' t, count(*) from tank_deliveries;
select 'joao ainda não é admin' t, is_admin();
\echo FIM
