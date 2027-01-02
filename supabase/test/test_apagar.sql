\set ON_ERROR_STOP on
\set QUIET on
set search_path = fuelflow, public;
-- Teste da migração 019 (corre depois de test_gas.sql)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
\set ON_ERROR_STOP off
\echo '--- esperado ERRO: só o admin apaga turnos'
select delete_shift((select s.id from shifts s join sides x on x.id = s.side_id where x.tipo = 'loja' and s.estado = 'aberto'));
\set ON_ERROR_STOP on
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'apaga loja aberta' t, delete_shift((select s.id from shifts s join sides x on x.id = s.side_id where x.tipo = 'loja' and s.estado = 'aberto'));
select 'turnos da loja' t, count(*) from shifts s join sides x on x.id = s.side_id where x.tipo = 'loja';
select 'stock antes' t, nome, cheias, vazias from gas_stock();
select 'apaga gás fechado' t, delete_shift((select s.id from shifts s join sides x on x.id = s.side_id where x.tipo = 'gas'));
select 'stock depois (vendas saem)' t, nome, cheias, vazias from gas_stock();
-- Último turno de bombas fechado: contadores e tanques voltam atrás
create temp table antes as select h.id, h.codigo, h.leitura_actual, h.leitura_manual from hoses h;
create temp table tq as select id, nome, nivel_actual from tanks;
select s.id as ultimo from shifts s join sides x on x.id = s.side_id where x.tipo = 'combustivel' and s.estado <> 'aberto'
  and not exists (select 1 from tank_switches w where w.shift_id = s.id) order by s.fechado_em desc limit 1 \gset
select 'leituras do turno' t, h.codigo, r.leitura_inicial, r.leitura_final, r.manual_inicial, r.manual_final from shift_readings r join hoses h on h.id = r.hose_id where r.shift_id = :ultimo order by h.codigo limit 4;
\set ON_ERROR_STOP off
select 'apaga bombas fechado' t, delete_shift(:ultimo);
\set ON_ERROR_STOP on
select 'mangueira depois' t, h.codigo, a.leitura_actual antes, h.leitura_actual depois, a.leitura_manual manual_antes, h.leitura_manual manual_depois
  from hoses h join antes a on a.id = h.id where a.leitura_actual <> h.leitura_actual or a.leitura_manual <> h.leitura_manual order by h.codigo limit 6;
select 'tanque depois' t, t.nome, q.nivel_actual antes, t.nivel_actual depois from tanks t join tq q on q.id = t.id where q.nivel_actual <> t.nivel_actual;
\echo FIM
