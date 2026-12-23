-- Service catalogue matched to what home-nursing companies in Cairo and Giza offer.
-- 1. "مساعد تمريض (كير للمريض)" is simply "مساعد تمريض".
-- 2. Every service carries a one-line description of what it includes (shown in booking and the chat).
-- 3. Nursing services others offer that were missing: blood sample at home, Ryle tube, nebulizer session,
--    vital-signs follow-up (the old sugar/pressure visit, back on), mother and newborn care.
--    Starting prices below are estimates; management adjusts them on the pricing page, and the final price
--    of each request is set after reviewing the case anyway.

alter table services add column if not exists description text;

update services set name_ar = 'مساعد تمريض' where name_ar = 'مساعد تمريض (كير للمريض)';
update services set name_ar = 'متابعة ضغط وسكر وعلامات حيوية', active = true where name_ar = 'قياس سكر وضغط';

insert into services (name_ar, kind, category, hours, report_form)
select v.name_ar, v.kind::service_kind, v.category::nurse_category, v.hours, 'general'
from (values
  ('سحب عينة تحاليل في البيت', 'quick', 'technician', 1.0),
  ('تركيب أو تغيير الرايل', 'quick', 'technician', 1.0),
  ('جلسة بخار (نيبولايزر)', 'quick', 'technician', 1.0),
  ('رعاية الأم والمولود بعد الولادة', 'quick', 'specialist', 2.0)
) v(name_ar, kind, category, hours)
where not exists (select 1 from services s where s.name_ar = v.name_ar);

insert into price_rules (service_id, base_price, nurse_share, urgent_markup)
select s.id, v.price, 0.75, 0.30
from (values
  ('سحب عينة تحاليل في البيت', 300),
  ('تركيب أو تغيير الرايل', 450),
  ('جلسة بخار (نيبولايزر)', 250),
  ('رعاية الأم والمولود بعد الولادة', 500)
) v(name_ar, price)
join services s on s.name_ar = v.name_ar
where not exists (select 1 from price_rules r where r.service_id = s.id);

update services s set description = v.d
from (values
  ('حقن ومحاليل', 'حقن عضل أو وريد أو تحت الجلد، أو تعليق محلول، بروشتة الطبيب، مع قياس الضغط والنبض.'),
  ('تركيب كانيولا', 'تركيب كانيولا وريدية معقّمة للعلاج الوريدي، ومتابعة مكانها.'),
  ('غيار جروح', 'غيار جروح العمليات وقرح الفراش والقدم السكري والحروق البسيطة، مع متابعة الالتهاب.'),
  ('قسطرة', 'تركيب أو تغيير القسطرة البولية بأدوات معقّمة، والعناية بيها.'),
  ('متابعة ضغط وسكر وعلامات حيوية', 'قياس الضغط والسكر والحرارة والنبض والأكسجين، وتقرير مكتوب للعيلة والطبيب.'),
  ('مساعد تمريض شيفت 12 ساعة (رعاية مسنين)', 'مساعد يفضل مع المريض 12 ساعة: نظافة شخصية، أكل، أدوية في مواعيدها، حركة، ومتابعة.'),
  ('مساعد تمريض شيفت 24 ساعة (رعاية مسنين)', 'مساعد مع المريض على مدار اليوم: نظافة شخصية، أكل، أدوية في مواعيدها، حركة، ومتابعة.'),
  ('شيفت تمريض 12 ساعة', 'ممرض مرخّص 12 ساعة: علاج بخطة الطبيب، قياسات، محاليل وغيار، وتسليم مكتوب.'),
  ('شيفت تمريض 24 ساعة', 'ممرض مرخّص على مدار اليوم: علاج بخطة الطبيب، قياسات، محاليل وغيار، وتسليم مكتوب.'),
  ('مساعد تمريض', 'زيارة للعناية الشخصية: الحمّام وتغيير الحفاضة والملايات، تغيير الوضعية لمنع قرح الفراش، والمساعدة في الأكل والحركة.'),
  ('تمريض رعاية مركزة في البيت 12 ساعة', 'ممرض رعاية مركزة 12 ساعة للحالات على أجهزة: تنفس، أكسجين، مونيتور، شفط، ورايل.'),
  ('تمريض رعاية مركزة في البيت 24 ساعة', 'ممرض رعاية مركزة على مدار اليوم للحالات على أجهزة: تنفس، أكسجين، مونيتور، شفط، ورايل.'),
  ('سحب عينة تحاليل في البيت', 'سحب عينة الدم في البيت بأدوات معقّمة، وتجهيزها متعلّمة ومقفولة عشان توصل المعمل اللي تختاره.'),
  ('تركيب أو تغيير الرايل', 'تركيب أو تغيير أنبوبة التغذية من الأنف للمعدة بطلب الطبيب، والتأكد من مكانها، وتعليم العيلة تستخدمها.'),
  ('جلسة بخار (نيبولايزر)', 'جلسة استنشاق بالدوا اللي الطبيب كاتبه، ومتابعة التنفس ونسبة الأكسجين.'),
  ('رعاية الأم والمولود بعد الولادة', 'زيارة ممرضة للأم والمولود: جرح الولادة، الرضاعة، سُرّة المولود وحمّامه، والعلامات اللي محتاجة طبيب.')
) v(name, d)
where s.name_ar = v.name;
