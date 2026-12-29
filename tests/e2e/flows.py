"""Clicks through the real journeys in the browser, against the real local API and database:
 1. a family books from the website and lands on tracking ("reviewing the case")
 2. management sets the final price
 3. the family sends the deposit transfer
 4. management approves the transfer
 5. the nurse accepts the offer in her app
 6. management confirms she moves
 7. the nurse taps "on my way" and "arrived" (with location), and the family sees it on tracking
 8. an applicant applies and books an interview slot; management sees them
Every step checks what the person would see. Screenshots go to $E2E_OUT/flow."""
import os
OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e")
os.makedirs(OUT + "/shots", exist_ok=True); os.makedirs(OUT + "/flow", exist_ok=True)
import re, time, subprocess, sys
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, __import__("os").path.dirname(__file__))
from crawl import cookie_for, choose_for_me, BASE

q = lambda sql: subprocess.check_output(["psql", "-X", "-tA", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()
STAMP = str(int(time.time()))[-5:]
PATIENT = f"الحاج اختبار {STAMP}"
results = []

def step(name, fn):
    try:
        fn(); results.append(("PASS", name)); print("PASS", name, flush=True)
    except Exception as e:
        results.append(("FAIL", name)); print("FAIL", name, "—", str(e).split("\n")[0][:300], flush=True)
        raise

def field(pg, label):
    return pg.locator(f".field:has(> label:text-is('{label}')) input, .field:has(> label:text-is('{label}')) textarea").first

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
    phone = dict(viewport={"width": 390, "height": 844}, locale="ar-EG", timezone_id="Africa/Cairo")
    fam = b.new_context(**phone).new_page()
    adm_ctx = b.new_context(viewport={"width": 1366, "height": 900}, locale="ar-EG", timezone_id="Africa/Cairo")
    adm_ctx.add_cookies(cookie_for("00000000-0000-0000-0000-00000000000d", "admin@test")); adm = adm_ctx.new_page()
    shot = lambda pg, n: pg.screenshot(path=f"{OUT}/flow/{n}.png", full_page=True)
    state = {}
    try:
        def book():
            fam.goto(BASE + "/book", wait_until="networkidle")
            fam.get_by_text("غيار جروح", exact=True).first.click()
            expect(fam.get_by_text("غيار جروح العمليات وقرح الفراش", exact=False).first).to_be_visible()   # the description shows
            fam.get_by_role("button", name="التالي").click()
            fam.get_by_role("button", name="القاهرة").click()
            fam.get_by_placeholder("مثلاً: مدينة نصر، المعادي، الدقي").fill("مدينة نصر")
            fam.get_by_placeholder("الحي، رقم العمارة، الدور، الشقة، علامة مميزة").fill("مدينة نصر، شارع عباس العقاد، عمارة 5، الدور 3")
            fam.get_by_role("button", name="التالي").click()
            field(fam, "اسم المريض").fill(PATIENT)
            fam.get_by_placeholder("مثلاً: جرح سكر في القدم").fill("جرح سكر في القدم اليمين")
            fam.get_by_role("button", name="لا", exact=True).click()                     # no past surgeries
            fam.get_by_role("button", name="التالي").click(); fam.get_by_role("button", name="التالي").click()   # past the wishes tab
            choose_for_me(fam)
            field(fam, "اسمك").fill("أم اختبار")
            fam.get_by_placeholder("01xxxxxxxxx").fill("0109" + STAMP + "12")
            fam.get_by_role("button", name="التالي").click()
            expect(fam.get_by_text("السعر على حسب حالة المريض.", exact=False)).to_be_visible()
            assert not re.search(r"\d{3,5} ?ج", fam.inner_text("main") if fam.locator("main").count() else fam.inner_text("body")), "price shown before booking"
            fam.get_by_label("راجعت بيانات المريض", exact=False).check(); fam.get_by_label("موافق على", exact=False).check()
            fam.get_by_role("button", name="ابعت الطلب").click()
            fam.wait_for_url(re.compile(r"/t/[0-9a-f-]{36}"), timeout=30000)
            fam.wait_for_load_state("networkidle")
            expect(fam.get_by_role("heading", name="بنراجع حالة المريض")).to_be_visible()
            expect(fam.get_by_text("حوّلت؟ ابعت لنا إثبات التحويل")).to_have_count(0)
            state["track"] = fam.url; shot(fam, "1-family-tracking-review")
        step("الأسرة تحجز من الموقع وتوصل لصفحة المتابعة (السعر بيتراجع، مفيش دفع)", book)

        def price():
            adm.goto(BASE + "/admin/requests", wait_until="networkidle")
            adm.locator(".req-item", has_text=PATIENT).first.click()
            expect(adm.get_by_text("السعر ده مبدئي", exact=False)).to_be_visible()
            field(adm, "السعر النهائي").fill("520")
            adm.get_by_placeholder("مثلاً: جرحين سكر، الغيار بياخد وقت أطول").fill("جرح سكر عميق محتاج وقت أطول")
            adm.get_by_role("button", name="ابعت السعر النهائي للعميل").click()
            expect(adm.get_by_text("السعر النهائي اتسجل", exact=False)).to_be_visible(timeout=15000)
            shot(adm, "2-admin-price-set")
            assert q(f"select total from requests r join patients p on p.id=r.patient_id where p.full_name='{PATIENT}'") == "520.00"
        step("الإدارة تحدد السعر النهائي (520) من لوحة الطلبات", price)

        def pay():
            fam.goto(state["track"], wait_until="networkidle")
            expect(fam.get_by_text("520", exact=False).first).to_be_visible()
            expect(fam.get_by_text("بنراجع حالة المريض")).to_have_count(0)
            assert "جرح سكر عميق" in fam.inner_text("body"), "price reason not shown to family"
            fam.get_by_placeholder("مثلاً 01012345678").fill("01011112222 عملية 99881")
            fam.get_by_role("button", name="ابعت", exact=True).click()
            expect(fam.get_by_text("بنراجع تحويل", exact=False)).to_be_visible(timeout=15000)
            shot(fam, "3-family-paid")
        step("الأسرة تشوف السعر النهائي وسببه وتبعت رقم التحويل", pay)

        def approve():
            adm.goto(BASE + "/admin/requests", wait_until="networkidle")
            adm.get_by_role("button", name=re.compile("تحويلات واسترداد")).click()
            adm.locator(".req-item", has_text=PATIENT).first.click()
            adm.get_by_role("button", name="✓ وصل").first.click()
            expect(adm.get_by_text("اتأكد ووصل العميل رسالة", exact=False)).to_be_visible(timeout=15000)
            assert q(f"select payment_status from requests r join patients p on p.id=r.patient_id where p.full_name='{PATIENT}'") == "deposit_paid"
        step("الإدارة تأكد التحويل", approve)

        def nurse_accept():
            nid = q(f"select n.profile_id from offers o join nurses n on n.id=o.nurse_id join requests r on r.id=o.request_id join patients p on p.id=r.patient_id where p.full_name='{PATIENT}' and o.status='sent' order by n.full_name limit 1")
            assert nid, "no nurse got the offer"
            state["nurse"] = nid
            ctx = b.new_context(**phone, geolocation={"latitude": 30.0512, "longitude": 31.3410}, permissions=["geolocation"])
            ctx.add_cookies(cookie_for(nid, "n@test")); state["nctx"] = ctx
            pg = ctx.new_page(); state["npg"] = pg
            pg.goto(BASE + "/nurse", wait_until="networkidle")
            code = q(f"select r.code from requests r join patients p on p.id=r.patient_id where p.full_name='{PATIENT}'")
            card = pg.locator(".m-card", has_text=f"طلب #{code}").filter(has=pg.get_by_role("button", name=re.compile("أقدر أروح"))).first
            shot(pg, "4a-nurse-new-offer")
            card.get_by_role("button", name=re.compile("أقدر أروح")).click()
            pg.wait_for_timeout(1500)
            expect(pg.locator(".m-card", has_text=f"طلب #{code}").get_by_text("العميل يأكّد الحجز")).to_be_visible()   # the waiting steps
            shot(pg, "4-nurse-accepted")
            assert q(f"select count(*) from offers o join requests r on r.id=o.request_id join patients p on p.id=r.patient_id where p.full_name='{PATIENT}' and o.status='accepted'") == "1"
        step("الممرضة توافق على العرض من تطبيقها", nurse_accept)

        def confirm():
            adm.goto(BASE + "/admin/requests", wait_until="networkidle")
            adm.locator(".req-item", has_text=PATIENT).first.click()
            adm.get_by_role("button", name=re.compile("أكّد (عليها تتحرك|عليه يتحرك)")).click()
            expect(adm.get_by_text("اتأكد. الممرض وصله العنوان", exact=False)).to_be_visible(timeout=15000)
            shot(adm, "5-admin-confirmed")
        step("الإدارة تأكد على الممرضة تتحرك", confirm)

        def move():
            # put the visit at the patient's address so the arrival check passes
            q(f"update patients set lat=30.0512, lng=31.3410 where full_name='{PATIENT}'")
            # ... and today, because "on my way" opens 4 hours before the visit; other visits step aside
            q(f"update visits set status='cancelled' where nurse_id=(select id from nurses where profile_id='{state['nurse']}') and status not in ('completed','cancelled') and request_id<>(select r.id from requests r join patients p on p.id=r.patient_id where p.full_name='{PATIENT}')")
            q(f"update visits v set starts_at=now()+interval '90 minutes', ends_at=now()+interval '150 minutes' from requests r join patients p on p.id=r.patient_id where r.id=v.request_id and p.full_name='{PATIENT}'")
            code = q(f"select v.door_code from visits v join requests r on r.id=v.request_id join patients p on p.id=r.patient_id where p.full_name='{PATIENT}'")
            pg = state["npg"]
            pg.goto(BASE + "/nurse/visits", wait_until="networkidle")
            card = pg.locator(".m-card", has_text=PATIENT).first
            shot(pg, "6a-nurse-before-leaving")
            state["nctx"].set_geolocation({"latitude": 30.1000, "longitude": 31.3410})   # about 5 km away
            card.get_by_role("button", name=re.compile("اتحركت")).click()
            expect(card.get_by_role("button", name=re.compile("وصلت"))).to_be_visible(timeout=15000)
            card.get_by_role("button", name="هتأخر").click(); shot(pg, "6b-nurse-late-choices")
            pg.get_by_role("button", name="20 دقيقة").click()
            expect(card.get_by_text("العميل والإدارة عرفوا", exact=False)).to_be_visible(timeout=15000)
            card.get_by_role("button", name="عندي مشكلة").click()
            pg.get_by_role("button", name="مش لاقي العنوان").click(); shot(pg, "6c-nurse-problem-choices")
            pg.get_by_role("button", name="بلّغ الإدارة").click()
            expect(card.get_by_text("الإدارة اتبلغت (مش لاقي العنوان)", exact=False)).to_be_visible(timeout=15000)
            shot(pg, "6d-nurse-on-the-way")
            fam.goto(state["track"], wait_until="networkidle")
            expect(fam.get_by_role("heading", name=re.compile("في الطريق ليك"))).to_be_visible()
            expect(fam.get_by_text("المتوقع", exact=False).first).to_be_visible()
            expect(fam.get_by_label(f"كود الأمان {code}")).to_be_visible()
            shot(fam, "6e-family-on-the-way")
            state["nctx"].set_geolocation({"latitude": 30.0512, "longitude": 31.3410})
            card.get_by_role("button", name=re.compile("وصلت")).click()
            pg.wait_for_timeout(2000); shot(pg, "6-nurse-arrived")
            st = q(f"select v.status from visits v join requests r on r.id=v.request_id join patients p on p.id=r.patient_id where p.full_name='{PATIENT}'")
            assert st == "arrived", f"visit status is {st}"
            expect(card.get_by_label(f"كود الأمان {code}")).to_be_visible()   # the same code on both phones
            fam.goto(state["track"], wait_until="networkidle")
            expect(fam.get_by_role("heading", name=re.compile("عند الباب"))).to_be_visible()
            expect(fam.get_by_label(f"كود الأمان {code}")).to_be_visible()
            shot(fam, "7-family-sees-arrival")
        step("الممرضة: اتحركت، هتتأخر، بلّغت مشكلة، ثم وصلت، والأسرة شايفة الوقت وكود الأمان", move)

        def hire():
            pg = b.new_context(**phone).new_page()
            pg.goto(BASE + "/join", wait_until="networkidle")
            field(pg, "اسمك بالكامل").fill(f"سلمى اختبار {STAMP}")
            pg.get_by_placeholder("01xxxxxxxxx").fill("0115" + STAMP + "34")
            pg.get_by_role("button", name="أنثى").click()
            pg.get_by_role("button", name=re.compile("مساعد.ة تمريض")).click()
            pg.get_by_role("checkbox", name=re.compile("فيش")).check()
            pg.locator(".field:has(label:text-is('سنين الخبرة')) input").fill("3")
            pg.get_by_role("button", name="رعاية مسنين").click()
            pg.get_by_role("button", name="القاهرة").click()
            pg.get_by_placeholder("مثلاً: شبرا، فيصل، مدينة نصر").fill("المعادي")
            pg.get_by_role("button", name="قدّم").click()
            pg.wait_for_url(re.compile(r"/join/[0-9a-f-]{36}"), timeout=30000); pg.wait_for_load_state("networkidle")
            slot = pg.locator("button", has_text=re.compile(r"^\d\d:\d\d")).first
            slot.click()
            pg.get_by_role("button", name="احجز الميعاد ده").click()
            pg.wait_for_timeout(2500); shot(pg, "8-applicant-booked")
            assert q(f"select stage from applicants where full_name='سلمى اختبار {STAMP}'") == "interview"
            adm.goto(BASE + "/admin/hiring", wait_until="networkidle")
            adm.locator(".hr-step", has_text="الإنترفيو").click()
            expect(adm.get_by_text(f"سلمى اختبار {STAMP}")).to_be_visible()
        step("متقدمة تقدّم من صفحة التوظيف وتحجز ميعاد، والإدارة شايفاها", hire)
    except Exception:
        pass
    b.close()
print(f"\n{sum(1 for r in results if r[0] == 'PASS')}/{len(results)} journeys passed")
