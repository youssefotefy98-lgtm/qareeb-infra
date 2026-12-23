#!/bin/sh
# Qareeb database test suite.
# Builds an empty database, applies every migration in order (as production does: one transaction each),
# loads test data, runs every tests/sql/[1-9]*.sql file and prints a pass/fail summary.
# Usage: PGHOST=... PGPORT=... PGUSER=postgres tests/run.sh      (exit code 1 when anything fails)
set -u
cd "$(dirname "$0")/.."
DB=${QAREEB_TEST_DB:-qareeb_test}
P="psql -X -q -v ON_ERROR_STOP=1"
$P -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1 || exit 2
$P -d $DB -f tests/sql/00_supabase_stubs.sql >/dev/null 2>&1 || { echo "stubs failed"; exit 2; }
$P -d $DB -f tests/sql/01_helpers.sql >/dev/null || exit 2
fail=0
for f in supabase/migrations/*.sql; do
  # pg_net and pg_cron come from the stubs here; everything else runs exactly as written
  if ! sed -E '/create extension if not exists pg_(net|cron)/d' "$f" | $P -d $DB -v webhook_secret=test-secret -1 -f - >/tmp/qareeb-mig.log 2>&1; then
    echo "MIGRATION FAILED: $(basename $f)"; grep -m3 ERROR /tmp/qareeb-mig.log; exit 1
  fi
done
echo "migrations: $(ls supabase/migrations/*.sql | wc -l) applied on an empty database"
$P -d $DB -f tests/sql/02_fixture.sql >/tmp/qareeb-fix.log 2>&1 || { echo "fixture failed"; grep ERROR /tmp/qareeb-fix.log; exit 1; }
for f in tests/sql/[1-9]*.sql; do
  name=$(basename "$f" .sql)
  out=$(psql -X -q -t -A -d $DB -v ON_ERROR_STOP=0 -c "select set_config('t.file','$name',false)" -f "$f" 2>&1)
  # an error outside t.throws/t.lives is a crash: the step itself broke
  echo "$out" | grep -E "ERROR:" | sed "s/^/CRASH [$name] /"
  echo "$out" | grep -qE "ERROR:" && fail=1
done
psql -X -t -A -d $DB -F ' | ' -c "select case when ok then 'PASS' else 'FAIL' end, file, name, coalesce(detail,'') from t.results order by id" | grep -v '^PASS' 
psql -X -t -A -d $DB -c "select file || ': ' || count(*) filter (where ok) || '/' || count(*) from t.results group by file order by file"
total=$(psql -X -t -A -d $DB -c "select count(*) filter (where not ok) from t.results")
# the n8n message builders, fed with every webhook the database sent during the run
if command -v node >/dev/null; then
  psql -X -t -A -d $DB -c "select json_agg(json_build_object('url', url, 'body', body) order by id) from net.sent" > /tmp/qareeb-payloads.json
  node tests/n8n/messages.test.mjs /tmp/qareeb-payloads.json | grep -v '^  ' || fail=1
fi
echo "-----"
psql -X -t -A -d $DB -c "select 'TOTAL: ' || count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' from t.results"
[ "$total" = "0" ] && [ $fail = 0 ] && exit 0 || exit 1
