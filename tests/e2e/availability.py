"""The nurse writes a time of their own for their own services, the family finds it, and everyone is told why somebody is hidden.
Same local setup as flows.py. Screenshots: $E2E_OUT/availability."""
import os, re, subprocess, sys, time
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, os.path.dirname(__file__))
from crawl import cookie_for, BASE, BAD_TEXT

OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e") + "/availability"; os.makedirs(OUT, exist_ok=True)
q = lambda sql: subprocess.check_output(["psql", "-X", "-tAq", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()
MONA, SARA, ADMIN = "00000000-0000-0000-0000-0000000000b1", "00000000-0000-0000-0000-0000000000b4", "00000000-0000-0000-0000-00000000000d"
nm, ns = (q(f"select id from nurses where profile_id='{x}'") for x in (MONA, SARA))
day = q("select (now() at time zone 'Africa/Cairo')::date + 1")
was = q("select string_agg(format('update nurses set status=%L, category=%L, license_expires_on=%L where id=%L', status, category, license_expires_on, id), ';') from nurses")
q("update offers set status='withdrawn' where status in ('sent','accepted'); update visits set status='cancelled' where status not in ('completed','cancelled'); delete from public_form_hits; delete from availability; delete from availability_weekly; delete from nurse_presence")
q(f"update nurses set status='onboarding' where id not in ('{nm}','{ns}') and status='approved'")
q(f"update nurses set status='approved', docs_status='approved', category='specialist', paused_hold=false, paused_until=null, license_expires_on=current_date+400 where id='{nm}'; update nurses set status='approved', docs_status='approved', category='aide', license_expires_on=null where id='{ns}'")

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"]); errors = []
    phone = dict(viewport={"width": 390, "height": 844}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=2)
    def page(user=None, **kw):
        c = b.new_context(**{**phone, **kw})
        if user: c.add_cookies(cookie_for(user, "x@test"))
        g = c.new_page(); g.on("pageerror", lambda e: errors.append(str(e))); return g
    def shot(g, n, full=False):
        g.wait_for_timeout(400); m = BAD_TEXT.search(g.inner_text("body")); assert not m, (n, m)
        assert not g.evaluate("document.documentElement.scrollWidth > innerWidth + 2"), n + ": sideways scroll"
        g.screenshot(path=f"{OUT}/{n}.png", full_page=full)
    mona, sara, adm, fam = page(MONA), page(SARA), page(ADMIN, viewport={"width": 1366, "height": 900}), page()
    open_day = lambda g: (g.goto(BASE + "/nurse/availability", wait_until="networkidle"),
                          g.get_by_role("tab").nth(1).click() if day[8:] == "01" else None, g.locator(".cal-day:not(.past):not(.today)").first.click())

    open_day(sara); sheet = sara.get_by_role("dialog"); expect(sheet.get_by_text("مساعد تمريض", exact=True)).to_be_visible(); expect(sheet.get_by_text("حقن", exact=False)).to_have_count(0); shot(sara, "1-assistant")
    sheet.get_by_role("button", name=re.compile("مسائي")).click(); sheet.get_by_role("button", name="احفظ").click(); expect(sara.get_by_text("اتحفظ", exact=False)).to_be_visible()
    open_day(mona); sheet = mona.get_by_role("dialog"); expect(sheet.get_by_text("حقن ومحاليل", exact=False)).to_be_visible(); expect(sheet.get_by_text("مساعد تمريض", exact=False)).to_have_count(0)
    print("PASS each one sees their own services")

    sheet.get_by_role("button", name="+ وقت معين").click(); sheet.get_by_label("من الساعة").fill("16:30"); sheet.get_by_label("لحد الساعة").fill("17:00")
    expect(sheet.get_by_text("أقصر خدمة عندك", exact=False)).to_be_visible(); expect(sheet.get_by_role("button", name="ضيف الوقت")).to_be_disabled()
    sheet.get_by_label("لحد الساعة").fill("19:00"); shot(mona, "2-own-time"); sheet.get_by_role("button", name="ضيف الوقت").click()
    sheet.get_by_role("button", name="12 ساعة").click(); sheet.get_by_role("button", name="نهاري بس").click(); shot(mona, "3-own-time-added")
    sheet.get_by_role("button", name="احفظ").click(); expect(mona.get_by_text("اتحفظ", exact=False)).to_be_visible()
    assert q(f"select custom::text || shift_12_part || quick from availability where nurse_id='{nm}' and day='{day}'") == "{16:30-19:00}daytrue"
    mona.get_by_label("قسطرة").uncheck(); expect(mona.get_by_label("قسطرة")).to_be_enabled(); expect(mona.get_by_label("قسطرة")).not_to_be_checked(); shot(mona, "4-services", True)
    print("PASS a time of their own, a day shift, and a service switched off")

    def to_providers(service, at):
        fam.goto(BASE + "/book", wait_until="networkidle"); nxt = fam.get_by_role("button", name="التالي")
        fam.get_by_role("button", name=re.compile(service)).click(); nxt.click()
        fam.get_by_role("button", name="القاهرة").click(); fam.get_by_placeholder("مثلاً: مدينة نصر، المعادي، الدقي").fill("الدقي"); fam.get_by_placeholder(re.compile("الحي، رقم العمارة")).fill("شارع التحرير، عمارة 5")
        fam.get_by_role("button", name=re.compile("ميعاد|بعدين")).first.click(); fam.locator("input[type=datetime-local]").fill(at); nxt.click()
        fam.locator(".field", has_text="اسم المريض").locator("input").first.fill("الحاج محمود"); fam.get_by_role("button", name="لا", exact=True).click(); nxt.click(); nxt.click()
    to_providers("^غيار جروح", f"{day}T11:00"); expect(fam.get_by_text("أقرب مواعيد فيها حد متاح")).to_be_visible(); shot(fam, "5-nearest-times")
    fam.get_by_role("button", name=re.compile("4:30")).first.click(); card = fam.get_by_role("radio", name=re.compile("منى")); expect(card).to_be_visible(); expect(fam.get_by_role("radio", name=re.compile("سارة"))).to_have_count(0); shot(fam, "6-found")
    to_providers("^قسطرة", f"{day}T17:00"); expect(fam.get_by_text("محدش مأكد")).to_be_visible()
    print("PASS the family finds that time, and not the service that is off")

    q(f"update nurses set license_expires_on=current_date-1 where id='{nm}'")
    mona.goto(BASE + "/nurse", wait_until="networkidle"); expect(mona.get_by_text("ترخيصك المسجل انتهى", exact=False)).to_be_visible(); expect(mona.get_by_text("فاضية تنزلي زيارة دلوقتي؟")).to_have_count(0); shot(mona, "7-hidden-nurse")
    adm.goto(BASE + "/admin/availability", wait_until="networkidle"); expect(adm.get_by_text("ترخيصه انتهى", exact=False)).to_be_visible(); shot(adm, "8-hidden-admin")
    print("PASS the nurse and management are told why families do not see her")

    q(f"update nurses set license_expires_on=current_date+400 where id='{nm}'")
    en = page(MONA); en.goto(BASE + "/en/nurse/availability", wait_until="networkidle")
    if day[8:] == "01": en.get_by_role("tab").nth(1).click()
    en.locator(".cal-day:not(.past):not(.today)").first.click(); expect(en.get_by_text("16:30 to 19:00", exact=False).first).to_be_visible(); shot(en, "9-english")
    assert not re.search("[\u0621-\u064a]{3,}", en.get_by_role("dialog").inner_text()), en.get_by_role("dialog").inner_text()
    print("PASS English")
    assert not errors, errors
    b.close()
q(was + "; insert into availability (nurse_id, day, quick, quick_slots, shift_12, shift_24) select n.id, d::date, true, '{morning,evening,night}', true, true from nurses n, generate_series(current_date, current_date + 20, interval '1 day') d where n.status = 'approved' on conflict do nothing")      # the other suites need these people as they were
