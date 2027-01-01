#!/bin/bash
# Base de dados local limpa: esquema + todas as migrações + tanques/preços como em produção
cd /home/claude/fuelflow-v2/supabase
P="psql -q -X -d ffstack -v ON_ERROR_STOP=1"
su postgres -c "$P" 2>/dev/null <<'SQL' >/dev/null
drop schema if exists fuelflow cascade;
delete from auth.users;
SQL
for f in /home/claude/stack/mock_storage.sql schema.sql migrations/0*.sql /home/claude/stack/prodlike.sql; do su postgres -c "$P -f $f" >/dev/null 2>&1 || { echo "FALHOU $f"; su postgres -c "$P -f $f" 2>&1 | grep ERROR | head -3; }; done
pkill -USR1 -x postgrest
echo "base limpa"
