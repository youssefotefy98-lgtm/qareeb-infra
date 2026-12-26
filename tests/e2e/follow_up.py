"""The follow-up chart, the reading alert, the guarantee when a nurse drops out, booking from abroad and the Google link.
Same local setup as flows.py. Screenshots: $E2E_OUT/follow-up."""
import os, re, subprocess, sys, time
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, os.path.dirname(__file__))
from crawl import cookie_for, choose_for_me, BASE

OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e") + "/follow-up"; os.makedirs(OUT, exist_ok=True)
q = lambda sql: subprocess.check_output(["psql", "-X", "-tAq", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()
STAMP = str(int(time.time()))[-6:]
NURSE, ADMIN = "00000000-0000-0000-0000-0000000000b1", "00000000-0000-0000-0000-00000000000d"
nurse = q(f"select id from nurses where profile_id='{NURSE}'")
q("""update visits set urgent_closed_at=now() where urgent_at is not null; update visits set reading_closed_at=now() where reading_alert_at is not null;
  update visits set status='cancelled' where status not in ('completed','cancelled');
  update settings set value='{}' where key='vital_limits'; update settings set value='""' where key='google_review_url'""")

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"]); expect.set_options(timeout=8000)
    phone = dict(viewport={"width": 390, "height": 844}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=2)
    errors = []
    def page(user=None, **kw):
        ctx = b.new_context(**(kw or phone))
        if user: ctx.add_cookies(cookie_for(user, "x@test"))
        pg = ctx.new_page(); pg.set_default_timeout(10000); pg.on("pageerror", lambda e: errors.append(str(e))); return pg
    def shot(pg, n, at=None):
        if at is not None: at.scroll_into_view_if_needed(); at.screenshot(path=f"{OUT}/{n}.png")
        else: pg.screenshot(path=f"{OUT}/{n}.png")
    fam, nur = page(), page(NURSE)
    adm = page(ADMIN, viewport={"width": 1366, "height": 900}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=2)

    # ---- the pages ----
    fam.goto(BASE + "/abroad", wait_until="networkidle"); shot(fam, "1-abroad")
    expect(fam.get_by_role("heading", name=re.compile("^ضمان"))).to_be_visible()
    fam.goto(BASE + "/standards", wait_until="networkidle"); shot(fam, "2-guarantee", fam.locator(".st-guar"))
    assert "الفيش" not in fam.locator(".st-guar").inner_text()

    # ---- booking from abroad ----
    fam.goto(BASE + "/abroad", wait_until="networkidle")
    fam.get_by_role("link", name=re.compile("مساعد تمريض كل يوم")).click(); fam.wait_for_url(re.compile("abroad=1&package="))
    nxt = fam.get_by_role("button", name="التالي")
    expect(nxt).to_be_enabled(timeout=15000); nxt.click()
    fam.get_by_role("button", name="القاهرة", exact=True).click(); fam.get_by_placeholder(re.compile("مدينة نصر")).fill("الدقي"); fam.get_by_placeholder(re.compile("رقم العمارة")).fill("شارع مصدق عمارة 9")
    assert fam.get_by_role("button", name=re.compile("حدد مكاني")).count() == 0      # their location is not the patient's
    nxt.click()
    fam.locator("input.input:visible").first.fill("الحاجة سعاد"); fam.get_by_role("button", name="لا", exact=True).click(); nxt.click(); nxt.click(); choose_for_me(fam)
    expect(fam.get_by_label("أنا برّه مصر")).to_be_checked()
    ins = fam.locator("input.input:visible"); ins.nth(0).fill("سمير"); ins.nth(1).fill("0501234567")
    expect(fam.get_by_text("ابدأ الرقم بعلامة", exact=False)).to_be_visible(); expect(nxt).to_be_disabled()
    ins.nth(1).fill(f"+966 50 1{STAMP}"); expect(nxt).to_be_disabled()
    ins.nth(2).fill("خالد"); ins.nth(3).fill("01011112222"); expect(nxt).to_be_enabled(); shot(fam, "3-book-abroad"); nxt.click()
    fam.get_by_role("checkbox").check(); fam.get_by_role("button", name=re.compile("ابعت|اطلب|أكد")).last.click()
    fam.wait_for_url(re.compile("/t/")); tok = re.search(r"/t/([0-9a-f-]+)", fam.url).group(1)
    req = q(f"select id from requests where track_token='{tok}'")
    assert q(f"select c.phone||'|'||r.local_phone from requests r join customers c on c.id=r.customer_id where r.id='{req}'") == f"+966501{STAMP}|01011112222"
    print("PASS a son abroad books with a foreign number and a contact in Egypt")

    # ---- readings over the package ----
    q(f"delete from offers where request_id='{req}'; update requests set price_confirmed_at=now(), status='in_progress', total=1400, unit_price=200, payment_status='waived' where id='{req}'")
    R = [("130/80", 160), ("14/9", 190), ("145/90", 210), ("138/85", 175), ("135/85", 150)]
    for i, (bp, sugar) in enumerate(R):
        v = q(f"insert into visits (request_id,nurse_id,starts_at,ends_at,status,session_no) values ('{req}','{nurse}',now()-interval '{6 - i} days',now()-interval '{6 - i} days'+interval '1 hour','completed',{i + 1}) returning id")
        q(f"insert into shift_reports (visit_id,nurse_id,vitals,medications,notes,condition,photo_paths) values ('{v}','{nurse}','{{\"bp\":\"{bp}\",\"sugar\":{sugar}}}','[]','الحالة كويسة','stable','{{}}')")
        if i == 0: fam.reload(wait_until="networkidle"); assert fam.locator(".vc").count() == 0      # one reading is not a chart
    fam.reload(wait_until="networkidle"); vc = fam.locator(".vc"); expect(vc).to_be_visible()
    expect(vc.locator("svg")).to_have_count(2); expect(vc.locator(".vc-now").first).to_have_text("135/85")
    shot(fam, "4-family-chart", vc)
    box = vc.locator("svg").first.bounding_box(); fam.mouse.move(box["x"] + box["width"] * .1, box["y"] + 40)
    expect(vc.locator(".vc-now").first).to_have_text("130/80")
    vc.locator("summary").first.click(); expect(vc.get_by_text("140/90")).to_be_visible()                 # 14/9 is 140/90
    print("PASS the family sees the chart, touches a point, and reads the table")

    # ---- management: limits, alert ----
    adm.goto(BASE + "/admin/pricing", wait_until="networkidle")
    adm.get_by_label("السكر أعلى من").fill("300"); adm.get_by_label("السكر أقل من").fill("70")
    adm.get_by_role("button", name="احفظ وشغّل التنبيه").click(); expect(adm.get_by_text("اكتب اسم الدكتور", exact=False)).to_be_visible()
    assert q("select value::text from settings where key='vital_limits'") == "{}"
    adm.get_by_label("الدكتور اللي اعتمد الحدود").fill("د. تجربة"); adm.get_by_role("button", name="احفظ وشغّل التنبيه").click()
    expect(adm.get_by_text("شغال، اعتمده", exact=False)).to_be_visible()
    adm.get_by_label("لينك تقييم رفيق هوم كير على جوجل").fill("https://example.com/x"); adm.get_by_role("button", name="حفظ اللينك").click()
    expect(adm.get_by_text("لينك تقييم من جوجل ويبدأ", exact=False)).to_be_visible()
    adm.get_by_label("لينك تقييم رفيق هوم كير على جوجل").fill("https://g.page/r/test/review"); adm.get_by_role("button", name="حفظ اللينك").click()
    expect(adm.get_by_text("زرار جوجل هيظهر", exact=False)).to_be_visible()
    shot(adm, "5-limits", adm.locator(".card", has_text="تنبيه القراءات الخارجة"))
    print("PASS the alert stays off until a doctor's name is written")

    q(f"insert into visits (request_id,nurse_id,starts_at,ends_at,status,session_no) values ('{req}','{nurse}',now()-interval '1 hour',now(),'started',6)")
    nur.goto(BASE + "/nurse/visits", wait_until="networkidle"); nur.get_by_role("button", name="اكتب التقرير وقفّل الزيارة").click()
    nur.get_by_placeholder("120/80").fill("150/95"); nur.get_by_placeholder("140", exact=True).fill("340"); nur.get_by_placeholder(re.compile("^عملت إيه")).fill("السكر عالي النهارده")
    nur.get_by_role("button", name="محتاجة متابعة", exact=True).click(); nur.get_by_role("button", name="احفظ التقرير وقفّل الزيارة").click()
    expect(nur.get_by_text("التقرير اتحفظ", exact=False)).to_be_visible(timeout=15000)
    adm.goto(BASE + "/admin", wait_until="networkidle"); row = adm.locator(".a-q-row", has_text="قراءة برّه الحدود"); expect(row).to_contain_text("السكر 340"); shot(adm, "6-queue")
    row.get_by_role("link", name="اقرا التقرير").click(); expect(adm.locator(".a-drawer .vc svg")).to_have_count(2); adm.wait_for_timeout(500); shot(adm, "7-drawer")
    adm.get_by_role("tab", name="الحالة").click(); expect(adm.get_by_text("نكلمه يوم الزيارة", exact=False)).to_be_visible(); shot(adm, "8-local-contact")
    adm.get_by_role("button", name="اتابعت").click(); expect(adm.get_by_text("اتسجل إنك تابعت القراءة", exact=False)).to_be_visible()
    print("PASS an out-of-range reading reaches management and leaves after follow-up")

    # ---- the nurse drops out ----
    q(f"insert into visits (request_id,nurse_id,starts_at,ends_at,status,session_no) values ('{req}','{nurse}',now()+interval '1 hour',now()+interval '2 hours','confirmed',7); update requests set status='in_progress' where id='{req}'")
    nur.goto(BASE + "/nurse/visits", wait_until="networkidle"); nur.get_by_role("button", name="عندي مشكلة").click()
    nur.get_by_role("button", name="حصل ظرف ومش هقدر أروح").click(); nur.get_by_role("button", name="بلّغ الإدارة").click(); expect(nur.get_by_text("الإدارة اتبلغت", exact=False)).to_be_visible()
    fam.reload(wait_until="networkidle"); expect(fam.get_by_role("heading", name=re.compile("الممرض اعتذر"))).to_be_visible(); expect(fam.get_by_text("من غير أي رسوم إلغاء", exact=False)).to_be_visible(); shot(fam, "9-nurse-out")
    adm.goto(f"{BASE}/admin/requests?r={req}", wait_until="networkidle"); expect(adm.get_by_text("الممرض اعتذر، والأسرة اتبلغت").first).to_be_visible()
    print("PASS the family knows at once that the nurse dropped out")

    # ---- google ----
    q(f"update visits set status='completed' where request_id='{req}' and status='confirmed'; update requests set status='completed' where id='{req}'")
    fam.reload(wait_until="networkidle"); assert fam.get_by_text("اكتب رأيك على جوجل").count() == 0
    fam.get_by_role("button", name="2 نجوم").click(); fam.get_by_role("button", name="ابعت التقييم").click()
    g = fam.get_by_role("link", name="اكتب رأيك على جوجل"); expect(g).to_be_visible(); assert g.get_attribute("href") == "https://g.page/r/test/review"
    shot(fam, "10-google", fam.locator(".m-card", has_text="على جوجل كمان"))
    print("PASS the Google link shows after any rating, even a low one")
    q("update settings set value='{}' where key='vital_limits'; update settings set value='\"\"' where key='google_review_url'")
    assert not errors, errors
    b.close()
