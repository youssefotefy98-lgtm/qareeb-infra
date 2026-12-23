-- Tiny assertion kit: every check writes one row; run.sh prints the summary.
create schema t;
create table t.results (id serial, file text, name text, ok boolean, detail text);
grant usage on schema t to public; grant all on t.results to public; grant all on sequence t.results_id_seq to public;
create function t.rec(p_ok boolean, p_name text, p_detail text) returns text language plpgsql as $$
begin
  insert into t.results(file, name, ok, detail) values (current_setting('t.file', true), p_name, coalesce(p_ok,false), p_detail);
  return case when coalesce(p_ok,false) then 'PASS ' else 'FAIL ' end || p_name || coalesce(' — ' || p_detail, '');
end $$;
create function t.ok(p_cond boolean, p_name text) returns text language sql as $$ select t.rec(p_cond, p_name, case when p_cond is not true then 'كان ' || coalesce(p_cond::text,'null') end) $$;
create function t.eq(p_got anyelement, p_want anyelement, p_name text) returns text language sql as $$
  select t.rec(p_got is not distinct from p_want, p_name, case when p_got is distinct from p_want then 'got ' || coalesce(p_got::text,'null') || ' want ' || coalesce(p_want::text,'null') end) $$;
-- the statement must fail, with a message matching the pattern
create function t.throws(p_sql text, p_pattern text, p_name text) returns text language plpgsql as $$
declare m text;
begin
  begin execute p_sql; exception when others then m := sqlerrm; end;
  if m is null then return t.rec(false, p_name, 'ما رفضش'); end if;
  return t.rec(m ~* p_pattern, p_name, case when m !~* p_pattern then 'رسالة: ' || m end);
end $$;
-- the statement must succeed
create function t.lives(p_sql text, p_name text) returns text language plpgsql as $$
begin
  begin execute p_sql; exception when others then return t.rec(false, p_name, sqlerrm); end;
  return t.rec(true, p_name, null);
end $$;
create function t.login(p_user uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(p_user::text,''), false) $$;
create function t.anon() returns void language sql as $$ select set_config('request.jwt.claim.sub', '', false) $$;
grant execute on all functions in schema t to public;
