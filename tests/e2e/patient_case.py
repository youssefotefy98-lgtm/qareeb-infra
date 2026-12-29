"""The patient's file in the browser: a 24-hour shift booked with medical history, a report and wishes, the ID photo from the tracking
page, what the nurse reads before and after confirming, and management checking the ID. Same setup as flows.py. Screenshots: $E2E_OUT/case."""
import os, re, subprocess, sys, time
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, os.path.dirname(__file__))
from crawl import cookie_for, choose_for_me, BASE, BAD_TEXT

OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e") + "/case"; os.makedirs(OUT, exist_ok=True)
q = lambda sql: subprocess.check_output(["psql", "-X", "-tAq", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()
STAMP = str(int(time.time()))[-5:]
NURSE, ADMIN = "00000000-0000-0000-0000-0000000000b1", "00000000-0000-0000-0000-00000000000d"
nurse = q(f"select id from nurses where profile_id='{NURSE}'")
q("update visits set status='cancelled' where status not in ('completed','cancelled'); update offers set status='expired' where status in ('sent','accepted')")

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
    phone = dict(viewport={"width": 390, "height": 844}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=2)
    desk = dict(viewport={"width": 1366, "height": 900}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=1.5)
    errors = []
    maker = b.new_page(viewport={"width": 500, "height": 310})   # a made-up card, clearly not a real one
    maker.set_content("<body style='margin:0;background:#dfe7ea;font:700 34px sans-serif;display:grid;place-items:center;height:310px'>صورة للتجربة</body>")
    card = f"{OUT}/sample.png"; maker.screenshot(path=card); maker.close()
    def page(user=None, kw=phone):
        ctx = b.new_context(**kw)
        if user: ctx.add_cookies(cookie_for(user, "x@test"))
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e))); pg.on("dialog", lambda d: d.accept())
        pg.route("**/storage/v1/object/public/**", lambda r: r.fulfill(path=card)); return pg
    def shot(pg, n, full=True):
        pg.wait_for_timeout(300); m = BAD_TEXT.search(pg.inner_text("body")); assert not m, (n, m)
        assert not pg.evaluate("document.documentElement.scrollWidth > innerWidth + 2"), n + ": sideways scroll"
        pg.screenshot(path=f"{OUT}/{n}.png", full_page=full)
    fam, nur, adm = page(), page(NURSE), page(ADMIN, desk)
    nxt = fam.get_by_role("button", name="التالي"); press = lambda pg, n: pg.get_by_role("button", name=n, exact=True).click()
    field = lambda label: fam.locator(f".field:has(> label:text-is('{label}')) input").first

    # booking
    svc = q("select name_ar from services where kind='shift_24' and active order by id limit 1")
    fam.goto(BASE + "/book", wait_until="networkidle"); fam.get_by_text(svc, exact=True).first.click(); nxt.click()
    press(fam, "القاهرة"); fam.get_by_placeholder("مثلاً: مدينة نصر، المعادي، الدقي").fill("مدينة نصر")
    fam.get_by_placeholder("الحي، رقم العمارة", exact=False).fill("شارع عباس العقاد، عمارة 5، الدور 3"); nxt.click()
    field("اسم المريض").fill("الحاج فتحي"); field("السن").fill("74"); expect(nxt).to_be_disabled()
    press(fam, "سكر"); press(fam, "قلب"); press(fam, "نعم"); fam.get_by_label("تفاصيل العمليات").fill("قلب مفتوح سنة 2019"); expect(nxt).to_be_disabled()
    fam.get_by_label("تفاصيل التاريخ المرضي").fill("بياخد أنسولين مرتين في اليوم")
    press(fam, "ملازم السرير"); weight = fam.get_by_label("الوزن التقريبي", exact=False); weight.fill("٧٥٠"); expect(fam.get_by_text("الوزن بيتكتب بالكيلو", exact=False)).to_be_visible(); expect(nxt).to_be_disabled(); weight.fill("٨٢")
    fam.locator(".case-file input").set_input_files({"name": "تقرير خروج.pdf", "mimeType": "application/pdf", "buffer": b"%PDF-1.4 test"})
    expect(nxt).to_be_enabled(); shot(fam, "1-booking-case"); nxt.click()
    expect(fam.get_by_role("tab", name="مواصفات مقدم الخدمة")).to_have_attribute("aria-selected", "true")
    press(fam, "ممرض"); press(fam, "صبور"); press(fam, "يقدر يشيل المريض ويحركه"); shot(fam, "2-booking-wishes"); nxt.click(); choose_for_me(fam)
    field("اسمك").fill("سلوى"); fam.get_by_placeholder("01xxxxxxxxx").fill("0106" + STAMP + "77"); nxt.click()
    fam.get_by_label("راجعت بيانات المريض", exact=False).check(); fam.get_by_label("موافق على", exact=False).check(); press(fam, "ابعت الطلب"); fam.wait_for_url("**/t/**", timeout=20000)
    tok = fam.url.split("/t/")[1].split("?")[0]; req = q(f"select id from requests where track_token='{tok}'")
    row = q(f"select array_to_string(conditions,'+')||'|'||mobility||'|'||weight_kg||'|'||surgeries_note||'|'||(wishes->>'gender')||'|'||cardinality(report_paths) from request_case where request_id='{req}'")
    assert row == "diabetes+heart|bed|82|قلب مفتوح سنة 2019|male|1", row
    print("PASS the whole file is saved with the booking")

    # tracking page: ID after consent only, and corrections
    expect(fam.get_by_text("بيانات المريض وصلت ✓")).to_be_visible(); up = fam.locator(".case-file", has_text="صوّر وش البطاقة").locator("input")
    expect(up).to_be_disabled(); shot(fam, "3-tracking-id")
    fam.get_by_text("موافق إن رفيق هوم كير يحفظ صورة بطاقتي", exact=False).click(position={"x": 200, "y": 8}); expect(up).to_be_enabled(); up.set_input_files(card)
    expect(fam.get_by_text("صورة البطاقة وصلت ✓")).to_be_visible(); press(fam, "عدّل"); press(fam, "بيمشي بمساعدة"); fam.get_by_label("راجعت بيانات المريض", exact=False).check(); press(fam, "احفظ")
    expect(fam.get_by_text("بيانات المريض اتحفظت ✓")).to_be_visible(); assert q(f"select mobility||cardinality(report_paths) from request_case where request_id='{req}'") == "help1"
    print("PASS the ID needs consent, and the family can correct the file")

    # refused by the server, whatever the page does
    post = lambda **kw: fam.request.post(BASE + "/api/case", multipart={"token": tok, "consent": "", "file": {"name": "x.png", "mimeType": "image/png", "buffer": b"x"}, **kw}).status
    assert post(kind="id") == 400 and post(kind="report", file={"name": "x.html", "mimeType": "text/html", "buffer": b"x"}) == 400 and post(kind="report", token=req) == 404
    assert fam.request.post(BASE + "/api/admin/customer-id", data={"id": req, "action": "open"}).status in (400, 401, 403)
    print("PASS no consent, a wrong type, a wrong link and a visitor asking for the ID are refused")

    # nurse, before and after confirming
    q(f"delete from offers where request_id='{req}'; insert into offers (request_id,nurse_id,status,expires_at) values ('{req}','{nurse}','sent',now()+interval '1 hour'); update requests set status='offered' where id='{req}'")
    nur.goto(BASE + "/nurse", wait_until="networkidle"); expect(nur.get_by_text("82 كيلو")).to_be_visible(); expect(nur.get_by_text("قلب مفتوح", exact=False)).to_have_count(0); shot(nur, "4-nurse-offer")
    q(f"update offers set status='confirmed' where request_id='{req}'; update requests set status='in_progress', price_confirmed_at=now(), payment_status='waived' where id='{req}'; insert into visits (request_id,nurse_id,starts_at,ends_at,status) values ('{req}','{nurse}',now()+interval '1 hour',now()+interval '25 hours','confirmed')")
    nur.goto(BASE + "/nurse/visits", wait_until="networkidle"); expect(nur.get_by_text("قلب مفتوح سنة 2019")).to_be_visible(); expect(nur.get_by_role("link", name="افتح التقرير")).to_be_visible()
    expect(nur.get_by_text("بطاقة العميل")).to_have_count(0); shot(nur, "5-nurse-visit")
    print("PASS the nurse sees what she needs at each point, and never the ID")

    # management
    adm.goto(f"{BASE}/admin/requests?r={req}", wait_until="networkidle")
    adm.get_by_role("tab", name="الحالة").click(); panel = adm.locator(".case-admin"); expect(panel.get_by_text("محتاجة مراجعة")).to_be_visible()
    expect(panel.get_by_role("button", name="مطابقة للعميل")).to_be_disabled(); panel.get_by_role("button", name="افتح الصورة").click(); expect(panel.locator("img")).to_be_visible()
    panel.scroll_into_view_if_needed(); shot(adm, "6-admin-case", False)
    panel.get_by_role("button", name="مطابقة للعميل").click(); expect(panel.get_by_text("اتراجعت", exact=True)).to_be_visible()
    assert q(f"select string_agg(action,',' order by id) from activity_log where target='{req}' and action like 'customer_id%'") == "customer_id.open,customer_id.check"
    adm.get_by_role("tab", name="الممرض").click(); expect(adm.get_by_text("اللي الأسرة عايزاه في مقدم الخدمة")).to_be_visible(); shot(adm, "7-admin-wishes", False)
    fam.reload(wait_until="networkidle"); expect(fam.get_by_text("اتراجعت ✓")).to_be_visible()
    print("PASS management reads the file, checks the ID, and every opening is recorded")

    # the owner's switch, seen by the family at once
    own = page("00000000-0000-0000-0000-00000000000a", desk); own.goto(BASE + "/admin/customers", wait_until="networkidle"); box = own.get_by_label("طلب صورة البطاقة", exact=True)
    expect(box.get_by_role("button", name="شغال")).to_have_attribute("aria-pressed", "true"); shot(own, "8-owner-switch", False)
    box.get_by_role("button", name="متوقف").click(); expect(box.get_by_text("مش بتتطلب من أي عميل", exact=False)).to_be_visible()
    fam.reload(wait_until="networkidle"); expect(fam.get_by_text("بيانات المريض وصلت ✓")).to_be_visible(); expect(fam.get_by_text("صورة بطاقة صاحب الطلب")).to_have_count(0)
    box.get_by_role("button", name="شغال").click(); expect(box.get_by_text("شيفتات 12 و24 ساعة", exact=False)).to_be_visible()
    adm.goto(BASE + "/admin/customers", wait_until="networkidle"); expect(adm.get_by_label("طلب صورة البطاقة", exact=True).get_by_role("button", name="متوقف")).to_be_disabled()
    print("PASS the owner turns the ID request off and on, and nobody else can")
    assert not errors, errors
