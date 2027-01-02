#!/bin/bash
cd /home/claude/fuelflow-v2/supabase
P="psql -q -X -d fftest"
fresh() { su postgres -c "dropdb --if-exists fftest; createdb fftest"; for f in test/mock_supabase.sql /home/claude/stack/mock_storage.sql schema.sql "$@"; do su postgres -c "$P -v ON_ERROR_STOP=1 -f $f" >/dev/null 2>&1 || echo "FALHOU A APLICAR $f"; done; }
run() { echo "=== $1"; su postgres -c "$P -f test/$1.sql" 2>&1 | grep -E "ERRO|ERROR|esperado|FIM" ; }
fresh; run test_flow
fresh migrations/002_*.sql migrations/00[4-9]_*.sql migrations/01*_*.sql; run test_tanques
fresh migrations/00[2-7]_*.sql; run test_preparar
for f in migrations/00[89]_*.sql migrations/01*_*.sql; do su postgres -c "$P -v ON_ERROR_STOP=1 -f $f" >/dev/null 2>&1 || echo "FALHOU A APLICAR $f"; done
run test_areas; run test_recepcao; run test_prepago; run test_preco; run test_vareta; run test_manual; run test_custo; run test_gas; echo "=== test_apagar"; su postgres -c "$P -f test/test_apagar.sql" 2>&1
