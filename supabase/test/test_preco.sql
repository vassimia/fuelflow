\set ON_ERROR_STOP on
\set QUIET on
set search_path = fuelflow, public;
-- Teste da migração 014 (corre depois de test_prepago.sql: o joão tem um turno aberto no Lado A)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'leituras abertas gasóleo' t, reading_id, area, codigo, minimo, preco_actual from open_readings_for_product((select id from products where nome='Gasóleo'));
select reading_id as rid, minimo as m0 from open_readings_for_product((select id from products where nome='Gasóleo')) limit 1 \gset
\set ON_ERROR_STOP off
\echo '--- esperado ERRO: mudar preço directamente com turno aberto'
update products set preco = 130 where nome = 'Gasóleo';
\echo '--- esperado ERRO: falta o contador'
select change_product_price((select id from products where nome='Gasóleo'), 130, '[]');
\echo '--- esperado ERRO: contador menor que o inicial'
select change_product_price((select id from products where nome='Gasóleo'), 130,
  (select jsonb_agg(jsonb_build_object('reading_id', reading_id, 'leitura', minimo - 1)) from open_readings_for_product((select id from products where nome='Gasóleo'))));
\set ON_ERROR_STOP on
-- contador no momento da mudança: inicial + 100 L
select 'mudanças' t, change_product_price((select id from products where nome='Gasóleo'), 130,
  (select jsonb_agg(jsonb_build_object('reading_id', reading_id, 'leitura', minimo + 100)) from open_readings_for_product((select id from products where nome='Gasóleo'))));
select 'preço novo' t, preco from products where nome = 'Gasóleo';
-- operador fecha com +150 L: 100 ao preço antigo (100) e 50 ao novo (130) = 10000 + 6500 = 16500
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
\set ON_ERROR_STOP off
\echo '--- esperado ERRO: final menor que o contador da mudança'
update shift_readings set leitura_final = :m0 + 50 where id = :rid;
\set ON_ERROR_STOP on
update shift_readings set leitura_final = :m0 + 150 where id = :rid;
select 'valor da mangueira' t, litros, preco, ajuste_preco, valor from shift_readings where id = :rid;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
\echo FIM
