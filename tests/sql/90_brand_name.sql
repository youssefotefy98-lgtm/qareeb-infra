-- the new name reaches the refund rule and the drafts, and everyday uses of the old word stay
select t.ok(pg_get_functiondef('refund_quote(uuid,text)'::regprocedure) !~ 'من قريب', 'قاعدة الاسترداد بالاسم الجديد');
select t.eq((select count(*)::int from marketing_posts where body ~ '(مع|اسمها|أنا من|\] من) قريب' or body ~ '(^|\n)قريب'), 0, 'المسودات من غير الاسم القديم');
select t.eq((select count(*)::int from marketing_posts where body ~ 'وافية'), 7, 'الاسم الجديد في السبع مسودات اللي فيها اسم الشركة');
select t.ok(exists (select 1 from marketing_posts where body ~ 'حد قريب منهم'), 'كلمة "قريب" العادية زي ما هي');
