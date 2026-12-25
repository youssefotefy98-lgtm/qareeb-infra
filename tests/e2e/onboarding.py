"""The whole provider onboarding in the browser: apply -> interview -> orientation -> account, papers, criminal record,
contract -> activated by itself. Checks the applicant's link, the nurse app and the hiring board at every step.
Same setup as flows.py. Screenshots go to $E2E_OUT/onboarding."""
import os, re, sys, time, subprocess
OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e") + "/onboarding"
os.makedirs(OUT, exist_ok=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright, expect
from crawl import cookie_for, BASE

q = lambda sql: subprocess.check_output(["psql", "-X", "-tA", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()
STAMP = str(int(time.time()))[-5:]
NAME, PHONE = f"سلمى تجربة {STAMP}", "0115" + STAMP + "77"
stage = lambda: q(f"select stage from applicants where phone='{PHONE}'")
n = 0

def step(name, fn):
    global n
    fn(); n += 1; print("PASS", name, flush=True)

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
    phone = dict(viewport={"width": 390, "height": 844}, locale="ar-EG", timezone_id="Africa/Cairo")
    pg = b.new_context(**phone).new_page()
    actx = b.new_context(viewport={"width": 1366, "height": 900}, locale="ar-EG", timezone_id="Africa/Cairo")
    actx.add_cookies(cookie_for("00000000-0000-0000-0000-00000000000d", "admin@test")); adm = actx.new_page()
    errors = []
    for x in (pg, adm): x.on("pageerror", lambda e: errors.append(str(e)))
    shot = lambda x, name: x.screenshot(path=f"{OUT}/{name}.png", full_page=True)
    S = {}
    def nowhere_wide(x):
        assert x.evaluate("document.documentElement.scrollWidth - innerWidth") <= 1, "page scrolls sideways"
    def board(tab):
        adm.goto(BASE + "/admin/hiring", wait_until="networkidle")
        adm.locator(".hr-step", has_text=tab).click()
        adm.locator(".req-item", has_text=NAME).first.click()

    def apply():
        pg.goto(BASE + "/join", wait_until="networkidle"); shot(pg, "1-join"); nowhere_wide(pg)
        pg.locator(".field:has(> label:text-is('اسمك بالكامل')) input").fill(NAME)
        pg.get_by_placeholder("01xxxxxxxxx").fill(PHONE)
        pg.get_by_role("button", name="أنثى").click()
        pg.get_by_role("button", name=re.compile("مساعد.ة تمريض")).click()
        pg.locator(".field:has(label:text-is('سنين الخبرة')) input").fill("3")
        pg.get_by_role("button", name="القاهرة").click()
        pg.get_by_role("button", name="قدّم").click()
        pg.wait_for_url(re.compile(r"/join/[0-9a-f-]{36}"), timeout=30000)
        S["link"] = pg.url
        pg.locator(".slot-grid button").first.click(); shot(pg, "2-pick-interview"); nowhere_wide(pg)
        pg.get_by_role("button", name="احجز الميعاد ده").click()
        expect(pg.get_by_text("الإنترفيو بتاعك محدد")).to_be_visible(timeout=15000)
        assert stage() == "interview"
    step("تقدّم وتحجز الإنترفيو من لينكها", apply)

    def interview():
        q(f"update applicants set interview_at = now() - interval '30 minutes', meet_link='https://meet.google.com/x' where phone='{PHONE}'")
        board("عليك دلوقتي")
        for i in range(6): adm.locator(".hr-q").nth(i).get_by_role("button", name="تمام").click()
        expect(adm.get_by_text("100 من 100.")).to_be_visible(); shot(adm, "3-admin-interview")
        adm.locator(".hr-q").nth(1).get_by_role("button", name="لأ", exact=True).click()
        expect(adm.get_by_text("غلط في سؤال أساسي", exact=False)).to_be_visible()
        adm.locator(".hr-q").nth(1).get_by_role("button", name="تمام").click()
        adm.get_by_role("button", name="اتقبل", exact=True).click()
        expect(adm.get_by_text("اتقبل في الإنترفيو", exact=False)).to_be_visible(timeout=15000)
        assert stage() == "orientation" and q(f"select score from applicants where phone='{PHONE}'") == "100"
    step("محمد يقيّمها ويقبلها في الإنترفيو", interview)

    def orientation():
        pg.goto(S["link"], wait_until="networkidle")
        expect(pg.get_by_text("مفيش مواعيد مفتوحة دلوقتي", exact=False)).to_be_visible()
        adm.get_by_role("button", name="مواعيد الأورينتيشن").first.click()
        adm.locator("#o-day").fill(q("select (current_date + 3)::text"))
        adm.locator("#o-place").fill("https://meet.google.com/ori-test")
        adm.get_by_role("button", name="افتح الميعاد").click()
        expect(adm.get_by_text("الميعاد اتفتح", exact=False)).to_be_visible(timeout=15000)
        assert q("select to_char(starts_at at time zone 'Africa/Cairo','HH24:MI') from orientation_sessions order by created_at desc limit 1") == "19:00"
        pg.reload(wait_until="networkidle")
        pg.locator(".ob-pick").first.click(); shot(pg, "4-pick-orientation"); nowhere_wide(pg)
        pg.get_by_role("button", name="احجز الميعاد ده").click()
        expect(pg.get_by_text("الأورينتيشن بتاعك محدد")).to_be_visible(timeout=15000); shot(pg, "5-orientation-booked")
        adm.reload(wait_until="networkidle"); adm.get_by_role("button", name="مواعيد الأورينتيشن").first.click()
        expect(adm.get_by_role("button", name=NAME)).to_be_visible(); shot(adm, "6-admin-sessions")
    step("الإدارة تفتح ميعاد أورينتيشن وهي تحجزه", orientation)

    def passed():
        q(f"update orientation_sessions set starts_at = now() - interval '3 hours' where id = (select orientation_id from applicants where phone='{PHONE}')")
        board("عليك دلوقتي"); shot(adm, "7-admin-orientation-result")
        adm.get_by_role("button", name="اتقبل، واعمله حساب").click()
        expect(adm.get_by_text("الباسورد:", exact=False).first).to_be_visible(timeout=20000)
        shot(adm, "8-admin-account")
        assert q(f"select status from nurses where phone='{PHONE}'") == "onboarding"
        pg.goto(S["link"], wait_until="networkidle"); expect(pg.get_by_text("وافق على عقد العمل الحر")).to_be_visible(); shot(pg, "9-link-papers")
    step("تتقبل في الأورينتيشن ويتعملها حساب", passed)

    def papers():
        uid = q(f"select profile_id from nurses where phone='{PHONE}'")
        c = b.new_context(**phone); c.add_cookies(cookie_for(uid, "s@test")); app = c.new_page(); S["app"] = app
        app.on("pageerror", lambda e: errors.append(str(e)))
        app.goto(BASE + "/nurse", wait_until="networkidle")
        expect(app.get_by_text("مفيش طلبات جديدة دلوقتي")).to_have_count(0); shot(app, "10-app-steps"); nowhere_wide(app)
        app.get_by_role("link", name="ارفع").click(); app.wait_for_url(re.compile("account"))
        img = {"name": "a.jpg", "mimeType": "image/jpeg", "buffer": b"x"}
        for label in ("البطاقة", "الفيش"):
            app.locator("#docs .row-between", has_text=label).locator("input[type=file]").set_input_files(img)
            expect(app.locator("#docs .row-between", has_text=label).get_by_text("✓ اترفعت")).to_be_visible(timeout=15000)
        app.get_by_role("button", name="ابعت ورقي للمراجعة").click()
        expect(app.get_by_text("اتبعت للمراجعة", exact=False)).to_be_visible(timeout=15000)
        app.goto(BASE + "/nurse/contract", wait_until="networkidle")
        app.locator("input[type=checkbox]").check(); app.get_by_role("button", name="أوافق").click()
        expect(app.get_by_text("كله تمام من ناحيتك")).to_be_visible(timeout=15000); shot(app, "11-app-waiting")
        assert stage() == "documents"
    step("ترفع ورقها والفيش وتوافق على العقد من التطبيق", papers)

    def activate():
        board("عليك دلوقتي"); shot(adm, "12-admin-papers")
        adm.get_by_role("button", name="راجع الورق").click()
        adm.get_by_role("button", name="الورق تمام ✓").click()
        expect(adm.locator(".modal")).to_have_count(0, timeout=15000)
        assert stage() == "accepted" and q(f"select status from nurses where phone='{PHONE}'") == "approved"
        board("5. اتفعلوا"); shot(adm, "13-admin-activated")
        S["app"].goto(BASE + "/nurse", wait_until="networkidle"); expect(S["app"].get_by_text("مفيش طلبات جديدة دلوقتي")).to_be_visible(); shot(S["app"], "14-app-active")
        pg.goto(S["link"], wait_until="networkidle"); expect(pg.get_by_text("إنت شغال معانا", exact=False)).to_be_visible(); shot(pg, "15-link-done")
    step("الإدارة تقبل الورق والحساب يتفعل لوحده", activate)

    def small():
        m = b.new_context(**phone); m.add_cookies(cookie_for("00000000-0000-0000-0000-00000000000d", "admin@test")); x = m.new_page()
        x.goto(BASE + "/admin/hiring", wait_until="networkidle"); nowhere_wide(x); shot(x, "16-admin-phone")
        assert not errors, errors
    step("شاشة التوظيف على الموبايل، ومفيش أخطاء في الصفحات", small)
    b.close()
print(f"{n}/7 onboarding steps passed")
