"""The visit report in the browser: the nurse writes it, the family reads it on tracking (no photos, no note for management),
and an urgent patient shows first on management's page until followed up. Same local setup as flows.py. Screenshots: $E2E_OUT/report."""
import os, re, subprocess, sys, time
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, os.path.dirname(__file__))
from crawl import cookie_for, BASE

OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e") + "/report"; os.makedirs(OUT, exist_ok=True)
q = lambda sql: subprocess.check_output(["psql", "-X", "-tAq", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()
STAMP = str(int(time.time()))[-5:]
NURSE, ADMIN = "00000000-0000-0000-0000-0000000000b1", "00000000-0000-0000-0000-00000000000d"
NOTE = "ابن المريض بيوقف المضاد الحيوي من نفسه"
nurse = q(f"select id from nurses where profile_id='{NURSE}'")
q("update visits set urgent_closed_at=now() where urgent_at is not null; update visits set status='cancelled' where status not in ('completed','cancelled')")
tok = q(f"""select public_book('أم أحمد','010555{STAMP}','الحاج محمود',70::smallint,'male','شارع فيصل، عمارة 2',(select id from zones where name_ar='القاهرة'),
    3::smallint,now()+interval '2 hours',false,'جرح سكر في القدم',null,null,null,null,true,'الدقي',30.05,31.24,null,null)->>'token'""")
req = q(f"select id from requests where track_token='{tok}'")
q(f"delete from offers where request_id='{req}'; update requests set price_confirmed_at=now(), sessions=3, status='in_progress', total=900, payment_status='waived' where id='{req}'")
def visit(no, hours):
    return q(f"insert into visits (request_id,nurse_id,starts_at,ends_at,status,session_no,nurse_amount) values ('{req}','{nurse}',now()-interval '{hours} hours',now()-interval '{hours - 1} hours','started',{no},150) returning id")
first = visit(1, 26)

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
    phone = dict(viewport={"width": 390, "height": 844}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=2)
    errors = []
    def page(user=None, **kw):
        ctx = b.new_context(**(kw or phone))
        if user: ctx.add_cookies(cookie_for(user, "x@test"))
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e))); return pg
    shot = lambda pg, n: pg.screenshot(path=f"{OUT}/{n}.png")
    nur, fam = page(NURSE), page()
    adm = page(ADMIN, viewport={"width": 1366, "height": 900}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=1.5)

    def report(bp, sugar, meds, notes, condition, private="", photo=False, name=None):
        nur.goto(BASE + "/nurse/visits", wait_until="networkidle")
        nur.get_by_role("button", name="اكتب التقرير وقفّل الزيارة").click()
        save = nur.get_by_role("button", name="احفظ التقرير وقفّل الزيارة")
        nur.get_by_placeholder("120/80").fill(bp); nur.get_by_placeholder("140", exact=True).fill(sugar); nur.get_by_placeholder("80", exact=True).fill("82")
        nur.get_by_placeholder(re.compile("محلول ملح")).fill(meds); nur.get_by_placeholder(re.compile("^عملت إيه")).fill(notes)
        save.click(); expect(nur.get_by_text("اختار حالة المريض دلوقتي")).to_be_visible()     # never a ready answer
        nur.get_by_role("button", name=condition, exact=True).click()
        if private: nur.get_by_placeholder(re.compile("^أي حاجة تخص الشغل")).fill(private)
        if photo: nur.locator("input[type=file][multiple]").set_input_files({"name": "w.jpg", "mimeType": "image/jpeg", "buffer": b"x"})
        if name:
            nur.locator(".modal").evaluate("e => e.scrollTo(0, 0)"); shot(nur, name + "-top")
            nur.get_by_role("button", name=condition, exact=True).scroll_into_view_if_needed()
            nur.locator(".modal").evaluate("e => e.scrollTo(0, e.scrollHeight)"); shot(nur, name + "-bottom")
        save.click(); expect(nur.get_by_text("التقرير اتحفظ", exact=False)).to_be_visible(timeout=15000)

    report("130/80", "180", "سيفترياكسون 1 جم", "الجرح نضيف ومفيش التهاب. الغيار الجاي بعد يومين.", "مستقرة", private=NOTE, photo=True, name="1-nurse")
    fam.goto(f"{BASE}/t/{tok}", wait_until="networkidle")
    expect(fam.get_by_text("الجرح نضيف", exact=False)).to_be_visible(); expect(fam.get_by_text("الحالة مستقرة")).to_be_visible()
    assert NOTE not in fam.content() and fam.locator(".report-photos").count() == 0
    print("PASS the family reads the report, without the photo or the note for management")

    second = visit(2, 1)
    report("150/90", "290", "محلول ملح 500 مل", "السكر عالي والجرح بدأ يحمر. محتاج يتعرض على الدكتور النهارده.", "عاجلة", name="2-nurse-urgent")
    fam.reload(wait_until="networkidle")
    expect(fam.get_by_text("فريق رفيق هوم كير عنده خبر", exact=False)).to_be_visible(); expect(fam.get_by_text("تقارير الجلسات اللي فاتت (1)")).to_be_visible()
    fam.get_by_text("تقارير الجلسات اللي فاتت (1)").click(); fam.screenshot(path=f"{OUT}/3-family.png", full_page=True)
    print("PASS a package shows the last report and the earlier ones")

    adm.goto(BASE + "/admin", wait_until="networkidle")
    row = adm.locator(".a-q-row").first
    expect(row).to_contain_text("حالة المريض عاجلة"); expect(row).to_contain_text("الحاج محمود"); shot(adm, "4-admin-home")
    row.get_by_role("link", name="اقرا التقرير").click(); adm.wait_for_url(re.compile("r=")); adm.wait_for_load_state("networkidle")
    expect(adm.get_by_text(NOTE)).to_be_visible(); expect(adm.locator(".report-photos > *")).to_have_count(1); adm.wait_for_timeout(600); shot(adm, "5-admin-report")
    adm.locator(".a-next").get_by_role("button", name="اتابعت").click()
    expect(adm.get_by_text("اتسجل إنك تابعت الحالة", exact=False)).to_be_visible(timeout=15000)
    adm.get_by_role("tab", name="السجل").click(); expect(adm.get_by_text("الإدارة تابعت الحالة العاجلة")).to_be_visible(); shot(adm, "6-admin-log")
    adm.goto(BASE + "/admin", wait_until="networkidle"); expect(adm.get_by_text("حالة المريض عاجلة")).to_have_count(0)
    print("PASS the urgent patient is first on the list until followed up")
    mob = page(ADMIN); mob.goto(f"{BASE}/admin/requests?r={req}", wait_until="networkidle"); mob.get_by_role("tab", name="التقرير").click(); mob.wait_for_timeout(800); shot(mob, "7-admin-phone")
    assert not mob.evaluate("document.documentElement.scrollWidth > innerWidth")
    assert not errors, errors
    b.close()
