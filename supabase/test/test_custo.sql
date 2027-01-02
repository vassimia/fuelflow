\set ON_ERROR_STOP on
\set QUIET on
set search_path = fuelflow, public;
-- Teste da migração 017 (corre depois de test_manual.sql)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
\set ON_ERROR_STOP off
\echo '--- esperado ERRO: subgerente/operador não define preço de compra'
insert into product_costs (product_id, preco) select id, 90 from products where nome = 'Gasóleo';
\echo '--- esperado: subgerente não vê preços de compra (0)'
select count(*) as precos_visiveis from product_costs;
\set ON_ERROR_STOP on
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into product_costs (product_id, preco, desde) select id, 95, now() - interval '1 day' from products where nome = 'Gasóleo';
insert into product_costs (product_id, preco) select id, 97.5 from products where nome = 'Gasóleo';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select 'recepção do subgerente sem preço' t, quantidade, preco_custo, guia from register_delivery(
  (select t.id from tanks t join products p on p.id = t.product_id where p.nome = 'Gasóleo' order by t.id limit 1), 1000, 'FT-PM 2027/001');
\echo FIM
