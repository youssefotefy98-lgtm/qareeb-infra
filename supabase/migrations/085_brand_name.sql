-- The company's name is now رفيق هوم كير: in the texts the database writes itself, and in the marketing drafts that are not published yet.
-- قريب is also an everyday word ("a relative", "near"), so it changes only where it stands as the name.
do $$
declare f record;
begin
  for f in select p.oid, pg_get_functiondef(p.oid) as d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' and p.prosrc ~ '(الإلغاء من قريب|الدفع كله لقريب|الدفع لقريب)' loop
    execute regexp_replace(f.d, '(الإلغاء من |الدفع كله ل|الدفع ل)قريب', '\1رفيق هوم كير', 'g');
  end loop;
end $$;

create function pg_temp.renamed(s text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(regexp_replace(s,
    '(^|\n)قريب بيدو', '\1رفيق هوم كير بيدو', 'g'),
    '((?:^|[^ء-ي])(?:و?مع|و?في|اسمها|شركة|تطبيق|فريق|و?أنا من|\[اسمك\] من)) قريب(?![ء-ي])', '\1 رفيق هوم كير', 'g'),
    '(^|[^ء-ي])لقريب(?![ء-ي])', '\1لرفيق هوم كير', 'g');
$$;
update marketing_posts set title = pg_temp.renamed(title), body = pg_temp.renamed(body), visual = pg_temp.renamed(visual), updated_at = now()
where status in ('idea', 'ready')
  and (title, body, coalesce(visual, '')) is distinct from (pg_temp.renamed(title), pg_temp.renamed(body), coalesce(pg_temp.renamed(visual), ''));
