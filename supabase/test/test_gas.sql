\set ON_ERROR_STOP on
\set QUIET on
set search_path = fuelflow, public;
-- Teste da migração 018 (corre depois de test_custo.sql). joao = ...0b (subgerente), admin = ...0a
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'área gás' t, nome, tipo from sides where tipo = 'gas';
insert into products (nome, tipo, unidade, preco, preco_vasilhame, preco_compra_vazia, ordem)
values ('Gás 11 kg', 'gas', 'un', 1500, 2500, 1800, 50), ('Gás 6 kg', 'gas', 'un', 900, 0, 0, 51);
insert into product_costs (product_id, preco) select id, 1200 from products where nome = 'Gás 11 kg';
-- Stock inicial por ajuste do admin: 10 cheias, 2 vazias de 11 kg; 5 cheias de 6 kg
insert into gas_movements (product_id, tipo, cheias, vazias, notas) select id, 'ajuste', 10, 2, 'contagem inicial' from products where nome = 'Gás 11 kg';
insert into gas_movements (product_id, tipo, cheias, vazias) select id, 'ajuste', 5, 0 from products where nome = 'Gás 6 kg';
update profiles set areas = array(select id from sides where tipo in ('loja','gas')) where id = '00000000-0000-0000-0000-00000000000b';

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select 'loja aberta' t, open_shift((select id from sides where tipo = 'loja')) > 0 ok;
select 'gás aberto ao mesmo tempo' t, open_shift((select id from sides where tipo = 'gas')) > 0 ok;
\set ON_ERROR_STOP off
\echo '--- esperado ERRO: segundo turno na mesma área'
select open_shift((select id from sides where tipo = 'gas'));
\echo '--- esperado ERRO: venda de gás no turno da loja'
insert into gas_movements (product_id, tipo, quantidade, shift_id)
select p.id, 'troca', 1, s.id from products p, shifts s join sides x on x.id = s.side_id where p.nome = 'Gás 11 kg' and x.tipo = 'loja' and s.estado = 'aberto';
\echo '--- esperado ERRO: vasilhame de 6 kg sem preço'
insert into gas_movements (product_id, tipo, quantidade, shift_id)
select p.id, 'venda_cheia', 1, s.id from products p, shifts s join sides x on x.id = s.side_id where p.nome = 'Gás 6 kg' and x.tipo = 'gas' and s.estado = 'aberto';
\echo '--- esperado ERRO: o caixa não faz ajustes'
insert into gas_movements (product_id, tipo, cheias) select id, 'ajuste', 3 from products where nome = 'Gás 11 kg';
\set ON_ERROR_STOP on
-- Turno do gás: 3 trocas, 1 cheia nova, 1 vazia vendida, 2 vazias compradas
insert into gas_movements (product_id, tipo, quantidade, shift_id, preco_unit, valor)
select p.id, t.tipo, t.q, s.id, 1, 1 from products p, shifts s join sides x on x.id = s.side_id,
  (values ('troca', 3), ('venda_cheia', 1), ('venda_vazia', 1), ('compra_vazia', 2)) t(tipo, q)
where p.nome = 'Gás 11 kg' and x.tipo = 'gas' and s.estado = 'aberto';
select 'movimento' t, tipo, quantidade, cheias, vazias, preco_unit, valor from gas_movements where shift_id is not null order by id;
select 'totais do gás' t, total_outras, total_esperado from shift_totals((select s.id from shifts s join sides x on x.id = s.side_id where x.tipo = 'gas' and s.estado = 'aberto'));
-- 3×1500 + 1×4000 + 1×2500 − 2×1800 = 7400
\set ON_ERROR_STOP off
\echo '--- esperado ERRO: fechar o gás sem contar'
select close_shift((select s.id from shifts s join sides x on x.id = s.side_id where x.tipo = 'gas' and s.estado = 'aberto'));
\echo '--- esperado ERRO: falta contar o 6 kg'
select close_shift_gas((select s.id from shifts s join sides x on x.id = s.side_id where x.tipo = 'gas' and s.estado = 'aberto'),
  jsonb_build_array(jsonb_build_object('product_id', (select id from products where nome = 'Gás 11 kg'), 'cheias', 6, 'vazias', 6)));
\echo '--- esperado: o caixa não vê o stock (0 linhas)'
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select count(*) as linhas_stock_operador from gas_stock();
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
\set ON_ERROR_STOP on
insert into cash_entries (shift_id, metodo, tipo, valor)
select s.id, 'numerario', 'entrada', 7400 from shifts s join sides x on x.id = s.side_id where x.tipo = 'gas' and s.estado = 'aberto';
-- sistema: cheias 10−3−1 = 6; vazias 2+3−1+2 = 6. Contou 6 cheias e 5 vazias (falta 1 vazia)
select close_shift_gas((select s.id from shifts s join sides x on x.id = s.side_id where x.tipo = 'gas' and s.estado = 'aberto'),
  jsonb_build_array(
    jsonb_build_object('product_id', (select id from products where nome = 'Gás 11 kg'), 'cheias', 6, 'vazias', 5),
    jsonb_build_object('product_id', (select id from products where nome = 'Gás 6 kg'), 'cheias', 5, 'vazias', 0)));
select 'contagem' t, p.nome, cheias_contadas, cheias_sistema, dif_cheias, vazias_contadas, vazias_sistema, dif_vazias
from gas_counts c join products p on p.id = c.product_id order by p.ordem;
select 'turno gás fechado' t, estado, total_outras, total_esperado, diferenca from shifts s join sides x on x.id = s.side_id where x.tipo = 'gas';
select 'loja continua aberta' t, estado from shifts s join sides x on x.id = s.side_id where x.tipo = 'loja';
-- Entrada do fornecedor (subgerente): troca de 4 vazias por 4 cheias
with i as (insert into gas_movements (product_id, tipo, quantidade, factura) select id, 'entrada_troca', 4, 'FT-GAS 1' from products where nome = 'Gás 11 kg' returning tipo, cheias, vazias, custo_unit)
select 'entrada' t, * from i;
select 'stock' t, * from gas_stock();
\echo FIM
