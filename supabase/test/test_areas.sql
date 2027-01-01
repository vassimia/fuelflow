\set ON_ERROR_STOP on
\set QUIET on
set search_path = fuelflow, public;
-- Teste da migração 008 (corre depois de test_preparar.sql na mesma base)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'áreas' t, id, nome, tipo from sides order by ordem;
select 'joao áreas (migração: Lado A e B)' t, areas from profiles where username = 'joao';
-- fechar o turno de teste do joão no Lado A
update shift_readings set leitura_final = leitura_inicial where shift_id = 1;
select close_shift(1);

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select 'joao vê' t, nome, tipo from side_status();
\set ON_ERROR_STOP off
\echo '--- esperado ERRO: sem autorização na Lavagem'
select open_shift((select id from sides where nome = 'Lavagem'));
\set ON_ERROR_STOP on

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update profiles set areas = array[(select id from sides where nome = 'Lavagem'), (select id from sides where nome = 'Loja')] where username = 'joao';
update service_types set preco = 250 where nome = 'Lavagem simples';

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select 'joao vê agora' t, nome from side_status();
select 'abrir lavagem (sem mangueiras)' t, open_shift((select id from sides where nome = 'Lavagem')) as sid \gset
-- tenta cobrar 10 numa lavagem simples: tem de ficar 250 × 2
insert into area_services (shift_id, service_type_id, matricula, feito_por, quantidade, valor)
values (:sid, (select id from service_types where nome = 'Lavagem simples'), 'AAA-111-MC', 'Carlos', 2, 10);
-- serviço sem preço na tabela: o valor escrito fica
insert into area_services (shift_id, service_type_id, matricula, feito_por, valor)
values (:sid, (select id from service_types where nome = 'Aspiração'), 'BBB-222-MC', 'Carlos', 100);
select 'serviços' t, matricula, quantidade, valor from area_services order by id;
insert into cash_entries (shift_id, metodo, valor) values (:sid, 'numerario', 550), (:sid, 'gofuel', 50);
select 'totais (outras 600, entregue 600, dif 0)' t, total_bomba, total_outras, total_esperado, total_declarado, diferenca from shift_totals(:sid);
select 'fechar' t, close_shift(:sid);
select 'turno' t, estado, total_outras, diferenca from shifts where id = :sid;
\echo FIM
