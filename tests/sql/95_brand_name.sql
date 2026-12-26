-- the new name reaches the refund rule and the drafts, and everyday uses of the old word stay
select t.eq((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosrc ~ '(الإلغاء من|كله|الدفع) ل?قريب'), 0, 'رسايل قاعدة البيانات بالاسم الجديد');
select t.eq((select count(*)::int from marketing_posts where body ~ '(مع|اسمها|أنا من|\] من) قريب' or body ~ '(^|\n)قريب'), 0, 'المسودات من غير الاسم القديم');
select t.eq((select count(*)::int from marketing_posts where body ~ 'رفيق هوم كير'), 7, 'الاسم الجديد في السبع مسودات اللي فيها اسم الشركة');
select t.ok(exists (select 1 from marketing_posts where body ~ 'حد قريب منهم'), 'كلمة "قريب" العادية زي ما هي');
