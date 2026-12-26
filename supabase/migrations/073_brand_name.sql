-- The company's name is now وافية: in the refund rule management reads, and in the marketing drafts that are not published yet.
-- قريب is also an everyday word ("a relative", "near"), so in the drafts it changes only where it stands as the name.
do $$
declare d text := pg_get_functiondef('refund_quote(uuid,text)'::regprocedure);
begin
  if position('الإلغاء من قريب' in d) = 0 then raise exception 'refund_quote: the old name was not found'; end if;
  execute replace(d, 'الإلغاء من قريب', 'الإلغاء من وافية');
end $$;

create function pg_temp.renamed(s text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(regexp_replace(s,
    '(^|\n)قريب بيدو', '\1وافية بتدو', 'g'),
    '((?:^|[^ء-ي])(?:و?مع|و?في|اسمها|شركة|تطبيق|فريق|و?أنا من|\[اسمك\] من)) قريب(?![ء-ي])', '\1 وافية', 'g'),
    '(^|[^ء-ي])لقريب(?![ء-ي])', '\1لوافية', 'g');
$$;
update marketing_posts set title = pg_temp.renamed(title), body = pg_temp.renamed(body), visual = pg_temp.renamed(visual), updated_at = now()
where status in ('idea', 'ready')
  and (title, body, coalesce(visual, '')) is distinct from (pg_temp.renamed(title), pg_temp.renamed(body), coalesce(pg_temp.renamed(visual), ''));
