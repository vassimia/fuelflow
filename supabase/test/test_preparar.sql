\set ON_ERROR_STOP on
\set QUIET on
set search_path = fuelflow, public;
-- Teste da migração 006: preparar o Lado A com 2 tanques de cada produto
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'admin@test.mz', '{"nome":"Vassim"}'),
 ('00000000-0000-0000-0000-00000000000b', 'admin+joao@test.mz', '{"nome":"João","username":"joao"}');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update profiles set activo = true;
update products set preco = 100;
-- Como em produção: hoses a 0/1 e 4 tanques a 0 no Lado A
insert into hoses (codigo, bomba, product_id, side_id, leitura_actual, ordem)
  select 'B1 - D', 'BOMBA 1', p.id, 1, 1, 11 from products p where p.nome='Gasóleo';
insert into hoses (codigo, bomba, product_id, side_id, leitura_actual, ordem)
  select 'B1 - S', 'BOMBA 1', p.id, 1, 1, 12 from products p where p.nome='Gasolina';
insert into tanks (nome, product_id, side_id, capacidade) select 'T1 Diesel', id, 1, 20000 from products where nome='Gasóleo';
insert into tanks (nome, product_id, side_id, capacidade) select 'T2 Diesel', id, 1, 20000 from products where nome='Gasóleo';
insert into tanks (nome, product_id, side_id, capacidade) select 'T3 Gasolina', id, 1, 20000 from products where nome='Gasolina';
insert into tanks (nome, product_id, side_id, capacidade) select 'T4 Gasolina', id, 1, 20000 from products where nome='Gasolina';
select 'antes' t, nome, estado, nivel_actual from tanks order by id;

-- Preparar: escolher T2 (diesel) e T3 (gasolina), níveis e contadores
select 'preparar' t, prepare_side(1,
  '[{"tank_id":1,"nivel":5000},{"tank_id":2,"nivel":12000},{"tank_id":3,"nivel":9000},{"tank_id":4,"nivel":300}]',
  '[{"id":1,"leitura":125000},{"id":2,"leitura":98000.5}]',
  '[{"product_id":2,"tank_id":2},{"product_id":1,"tank_id":3}]');
select 'depois (T2 e T3 activos)' t, nome, estado, nivel_actual from tanks order by id;
select 'contadores' t, codigo, leitura_actual from hoses order by id;
select 'ciclos abertos' t, tank_id, nivel_inicial, contadores_inicio, excluido from tank_cycles where terminado_em is null order by tank_id;
select 'ciclos reiniciados' t, tank_id, excluido, nota from tank_cycles where terminado_em is not null order by id;
select 'medições' t, count(*) from tank_dips where notas = 'Preparação do lado';

-- Preparar outra vez só a mudar o tanque de diesel (T1) — T3 mantém-se
select 'preparar 2' t, prepare_side(1, '[]', '[]', '[{"product_id":2,"tank_id":1}]');
select 'depois 2 (T1 e T3)' t, nome, estado from tanks where estado = 'activo' order by id;

-- Turno aberto impede
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select 'abrir' t, open_shift(1);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
\set ON_ERROR_STOP off
\echo '--- esperado ERRO: turno aberto'
select prepare_side(1, '[]', '[]', '[]');
\echo '--- esperado ERRO: operador não pode'
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select prepare_side(2, '[]', '[]', '[]');
\set ON_ERROR_STOP on
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
-- Resumo de consumo com numeração RC
insert into clients (nome) values ('Cliente X');
insert into credit_sales (client_id, product_id, quantidade) select 1, id, 10 from products where nome='Gasóleo';
select 'resumo' t, create_invoice(1, current_date - 1, current_date);
select 'numero' t, numero from invoices;
\echo FIM
