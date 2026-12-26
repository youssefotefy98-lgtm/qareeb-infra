-- Numbers that cannot be true are refused wherever they come from; high but possible ones are saved
\set admin '00000000-0000-0000-0000-00000000000d'
select t.login(:'admin');
create or replace function pg_temp.v(j text) returns text language sql as $$ select format('select check_vitals(%L::jsonb)', j) $$;

-- the readings
select t.throws(pg_temp.v('{"bp":"600/300"}'), '600 مش ممكن', 'ضغط 600/300 مايتسجلش');
select t.throws(pg_temp.v('{"bp":"٦٠٠/٣٠٠"}'), '600 مش ممكن', 'ولا بالأرقام العربي');
select t.throws(pg_temp.v('{"bp":"80/120"}'), 'الكبير بيتكتب الأول', 'ولا الرقمين معكوسين');
select t.throws(pg_temp.v('{"bp":"عالي"}'), 'مش واضح', 'ولا كلام مكان الضغط');
select t.throws(pg_temp.v('{"temp":390}'), 'الحرارة', 'ولا حرارة 390');
select t.throws(pg_temp.v('{"spo2":101}'), 'الأكسجين', 'ولا أكسجين 101');
select t.throws(pg_temp.v('{"sugar":1400}'), 'السكر', 'ولا سكر 1400');
select t.throws(pg_temp.v('{"pulse":"8"}'), 'النبض', 'ولا نبض 8');
select t.lives(pg_temp.v('{"bp":"230/130","pulse":35,"temp":"٤١٫٥","sugar":600,"spo2":65}'), 'العالي والواطي الممكن بيتقبل');
select t.lives(pg_temp.v('{"bp":"","pulse":null}'), 'الفاضي مش شغلها');

-- through the tables: a report, whoever writes it
select id as sr from shift_reports order by recorded_at limit 1 \gset
select t.throws(format($$update shift_reports set vitals = '{"bp":"600/300"}' where id = %L$$, :'sr'), 'مش ممكن', 'التقرير نفسه بيترفض');
select t.lives(format($$update shift_reports set vitals = '{"bp":"230/130"}' where id = %L$$, :'sr'), 'وضغط 230/130 بيتحفظ');

-- booking, as a visitor
select t.anon();
create or replace function pg_temp.book(age int) returns text language sql as $$
  select format('select public_book(''أم علي'', ''01077700079'', ''الحاج علي'', %s::smallint, ''male'', ''شارع الهرم'', (select id from zones where name_ar = ''الجيزة''), 1::smallint, now() + interval ''2 days'', false,
    null, null, null, null, null, true, ''الهرم'')', age) $$;
select t.throws(pg_temp.book(555), 'السن 555 مش ممكن', 'حجز بسن 555 بيترفض');
select t.eq((select count(*)::int from customers where phone = '01077700079'), 0, 'ومابيسيبش عميل وراه');
select t.lives(pg_temp.book(104), 'وسن 104 بيتقبل');
select t.throws($$insert into applicants (full_name, phone, category, experience_years) values ('س', '01077700078', 'aide', 300)$$, 'سنين الخبرة 300', 'خبرة 300 سنة بتترفض');

-- an old wrong row stays, and does not stop other changes
select t.login(:'admin');
select id as pt from patients where full_name = 'الحاج علي' order by created_at desc limit 1 \gset
alter table patients disable trigger zz_sane_numbers; update patients set age = 555 where id = :'pt'; alter table patients enable trigger zz_sane_numbers;
select t.lives(format('update patients set diagnosis = ''ضغط'' where id = %L', :'pt'), 'سن غلط قديم مايوقفش تعديل تاني');
select t.throws(format('update patients set age = 556 where id = %L', :'pt'), 'السن', 'بس مايتغيرش لرقم غلط');
select t.lives(format('update patients set age = 75 where id = %L', :'pt'), 'وبيتصلح عادي');

-- management: dates and money
select id as rq from requests where patient_id = :'pt' \gset
select t.throws(format('update requests set scheduled_at = ''2062-01-01'' where id = %L', :'rq'), 'راجع السنة', 'ميعاد سنة 2062 بيترفض');
select t.throws(format('select set_request_price(%L, 4000000)', :'rq'), 'السعر', 'سعر 4 مليون بيترفض');
select t.lives(format('select set_request_price(%L, 400)', :'rq'), 'وسعر 400 عادي');
select t.throws(format('select record_payment(%L, 40000, ''cash'')', :'rq'), 'أكبر بكتير', 'دفعة 40000 على طلب بـ 400 بتترفض');
select t.lives(format('select record_payment(%L, 450, ''instapay'')', :'rq'), 'والعميل اللي حوّل زيادة شوية بيتسجل');
select t.throws('update partners set commission_rate = 5 where id = (select id from partners limit 1)', 'العمولة', 'عمولة 500% بتترفض');
select t.throws('insert into price_rules (service_id, base_price, nurse_share) values (1, 300, 7.5)', 'نسبة الممرض 750% مش ممكن', 'ونسبة ممرض 750%');
select t.throws('insert into price_rules (service_id, base_price, nurse_share) values (1, 300000, 0.75)', 'السعر', 'وسعر خدمة 300 ألف');
select t.throws('insert into promo_codes (code, kind, value) values (''BAD90'', ''percent'', 90)', 'نسبة الخصم', 'وكود خصم 90%');
select t.throws('update nurses set license_expires_on = ''2205-01-01'' where id = (select id from nurses limit 1)', 'راجع السنة', 'وترخيص لحد سنة 2205');
select t.throws('update nurses set home_lat = 31.2, home_lng = 300 where id = (select id from nurses limit 1)', 'برّه مصر', 'ومكان برّه مصر');
select t.throws('update settings set value = ''5'' where key = ''tax_rate''', 'الضريبة', 'وضريبة 500%');
select t.throws('update settings set value = ''null'' where key = ''interview_minutes''', 'لازم تبقى رقم', 'والمدة مش رقم');
select t.lives('update settings set value = ''0.14'' where key = ''tax_rate''', 'وضريبة 14% عادي');
update settings set value = '0' where key = 'tax_rate';
