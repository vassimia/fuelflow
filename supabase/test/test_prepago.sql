\set ON_ERROR_STOP on
\set QUIET on
set search_path = fuelflow, public;
-- Teste da migração 012 (corre depois de test_recepcao.sql na mesma base)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into clients (nome, modalidade) values ('ONG Pré', 'pre'), ('Empresa Pós', 'pos');
select 'clientes' t, nome, modalidade from clients order by id;
update profiles set areas = array_append(areas, (select id from sides where nome = 'Lado A')) where username = 'joao';
insert into payments (client_id, valor, metodo) select id, 1000, 'transferencia' from clients where nome = 'ONG Pré';
-- turno aberto do joão (subgerente) no Lado A para lançar
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select open_shift((select id from sides where nome = 'Lado A')) as sid \gset
select 'preço gasóleo' t, preco from products where nome = 'Gasóleo';
-- 8 L × 100 = 800: cabe nos 1000
insert into credit_sales (client_id, shift_id, product_id, quantidade) select c.id, :sid, p.id, 8 from clients c, products p where c.nome='ONG Pré' and p.nome='Gasóleo';
select 'estado ONG' t, * from client_credit_status((select id from clients where nome='ONG Pré'));
\set ON_ERROR_STOP off
\echo '--- esperado ERRO: 3 L = 300 MT, só há 200'
insert into credit_sales (client_id, shift_id, product_id, quantidade) select c.id, :sid, p.id, 3 from clients c, products p where c.nome='ONG Pré' and p.nome='Gasóleo';
\echo '--- esperado ERRO: editar o lançamento de 8 L para 11 L (1100 > 1000)'
update credit_sales set quantidade = 11 where client_id = (select id from clients where nome='ONG Pré');
\set ON_ERROR_STOP on
-- exactamente o que falta (2 L = 200) passa
insert into credit_sales (client_id, shift_id, product_id, quantidade) select c.id, :sid, p.id, 2 from clients c, products p where c.nome='ONG Pré' and p.nome='Gasóleo';
-- pós-pago abastece sem pagar
insert into credit_sales (client_id, shift_id, product_id, quantidade) select c.id, :sid, p.id, 50 from clients c, products p where c.nome='Empresa Pós' and p.nome='Gasóleo';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'saldos' t, nome, modalidade, total_credito, total_pago, saldo from client_balances order by id;
\echo FIM
