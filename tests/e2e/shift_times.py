"""Start and end of a shift in the browser: the running hours, closing early with a reason, carrying on to the next day of a package,
what the family sees, and management correcting the times. Same local setup as flows.py. Screenshots: $E2E_OUT/shift."""
import os, re, subprocess, sys, time
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, os.path.dirname(__file__))
from crawl import cookie_for, BASE, BAD_TEXT

OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e") + "/shift"; os.makedirs(OUT, exist_ok=True)
q = lambda sql: subprocess.check_output(["psql", "-X", "-tAq", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()
STAMP = str(int(time.time()))[-5:]
NURSE, ADMIN = "00000000-0000-0000-0000-0000000000b1", "00000000-0000-0000-0000-00000000000d"
nurse = q(f"select id from nurses where profile_id='{NURSE}'")
q("update visits set status='cancelled' where status not in ('completed','cancelled'); update visits set early_seen_at=now() where end_reason is not null; update visits set urgent_closed_at=now() where urgent_at is not null")

def book(n, name, service, package="null"):
    tok = q(f"""select public_book('أم أحمد','010{n}{STAMP}','{name}',70::smallint,'male','شارع فيصل، عمارة 2',(select id from zones where name_ar='القاهرة'),
        {service}::smallint,now()+interval '2 hours',false,'بعد عملية',null,null,null,null,true,'الدقي',30.05,31.24,null,{package}::smallint)->>'token'""")
    req = q(f"select id from requests where track_token='{tok}'")
    q(f"delete from offers where request_id='{req}'; update requests set price_confirmed_at=now(), status='in_progress', payment_status='waived' where id='{req}'")
    return tok, req
def visit(req, no, ago, hours, status):
    return q(f"insert into visits (request_id,nurse_id,starts_at,ends_at,status,session_no,nurse_amount) values ('{req}','{nurse}',now()-interval '{ago}',now()-interval '{ago}'+interval '{hours} hours','{status}',{no},700) returning id")
def ran(v, start, due): q(f"update visits set started_at=now()-interval '{start}', due_at=now()+interval '{due}' where id='{v}'")

pkg = q("select id from packages where slug='home-shift-24-week'")
tok, req = book("666", "الحاج محمود", 9, pkg)
day1 = visit(req, 1, "7 hours", 24, "arrived"); day2 = visit(req, 2, "-17 hours", 24, "confirmed"); visit(req, 3, "-41 hours", 24, "confirmed")

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
    phone = dict(viewport={"width": 390, "height": 844}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=2)
    desk = dict(viewport={"width": 1366, "height": 900}, locale="ar-EG", timezone_id="America/New_York", device_scale_factor=1.5)   # times stay in Cairo time
    errors = []
    def page(user=None, kw=phone):
        ctx = b.new_context(**kw)
        if user: ctx.add_cookies(cookie_for(user, "x@test"))
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e))); pg.on("dialog", lambda d: d.accept()); return pg
    def shot(pg, n, full=False):
        pg.wait_for_timeout(400); m = BAD_TEXT.search(pg.inner_text("body")); assert not m, (n, m)
        assert not pg.evaluate("document.documentElement.scrollWidth > innerWidth + 2"), n + ": sideways scroll"
        pg.screenshot(path=f"{OUT}/{n}.png", full_page=full)
    nur, fam, adm = page(NURSE), page(), page(ADMIN, desk)
    def fill():
        nur.get_by_placeholder("120/80").fill("130/80"); nur.get_by_placeholder(re.compile("^عملت إيه")).fill("اليوم عدّى هادي، والأدوية اتاخدت في مواعيدها.")
        nur.get_by_role("button", name="مستقرة", exact=True).click(); nur.get_by_placeholder(re.compile("جرعة الأنسولين")).fill("قياس الضغط الصبح")
    write, save = "اكتب التقرير وقفّل الزيارة", "احفظ التقرير وقفّل الزيارة"

    nur.goto(BASE + "/nurse/visits", wait_until="networkidle"); nur.get_by_role("button", name="بدأت الزيارة").click()
    expect(nur.get_by_text(re.compile("^فاضل (24|23) ساعة"))).to_be_visible()
    assert q(f"select due_at - started_at = interval '24 hours' from visits where id='{day1}'") == "t"
    print("PASS start is recorded and the 24 hours count from it")

    ran(day1, "7 hours 12 minutes", "16 hours 48 minutes"); nur.reload(wait_until="networkidle"); expect(nur.get_by_text("فاضل 16 ساعة", exact=False)).to_be_visible(); shot(nur, "1-nurse-running")
    fam.goto(f"{BASE}/t/{tok}", wait_until="networkidle"); expect(fam.get_by_text("الشيفت بدأ", exact=False).first).to_be_visible(); shot(fam, "2-family-running")
    adm.goto(BASE + "/admin/live", wait_until="networkidle"); expect(adm.get_by_text("وبيخلص", exact=False).first).to_be_visible(); shot(adm, "3-admin-live")
    print("PASS the family and management see the start and the expected end")

    # the full day, then the next one without leaving
    ran(day1, "23 hours 55 minutes", "5 minutes"); q(f"update visits set starts_at=now()+interval '5 minutes', ends_at=now()+interval '24 hours 5 minutes' where id='{day2}'")
    nur.reload(wait_until="networkidle"); nur.get_by_role("button", name=write).click(); expect(nur.get_by_text("سبب", exact=False)).to_have_count(0)
    fill(); nur.get_by_role("button", name=save).click()
    go = nur.get_by_role("button", name="كمّل الشيفت الجديد"); expect(go).to_be_visible(timeout=15000); shot(nur, "4-nurse-continue"); go.click()
    expect(nur.get_by_text("الشيفت الجديد بدأ ✓")).to_be_visible()
    assert q(f"select status from visits where id='{day2}'") == "started"
    print("PASS the next day of the package starts from the end of the one before")

    # closing early
    ran(day2, "5 hours", "19 hours"); nur.reload(wait_until="networkidle"); nur.get_by_role("button", name=write).click(); fill()
    nur.get_by_role("button", name=save).click(); expect(nur.get_by_text("اختار سبب إنهاء الشيفت بدري")).to_be_visible()
    nur.get_by_role("button", name="الأهل طلبوا كده").click(); nur.locator(".modal").evaluate("e => e.scrollTop = 0"); nur.evaluate("scrollTo(0,0)"); shot(nur, "5-nurse-early")
    nur.get_by_label("تفاصيل السبب").fill("ابنه رجع من السفر"); nur.get_by_role("button", name=save).click(); expect(nur.get_by_text("التقرير اتحفظ", exact=False)).to_be_visible(timeout=15000)
    assert q(f"select end_reason from visits where id='{day2}'") == "family"
    nur.get_by_text("خلصت الأسبوع ده").scroll_into_view_if_needed(); expect(nur.get_by_text(re.compile("من .* لحد .*5 ساعات"))).to_be_visible()
    fam.reload(wait_until="networkidle"); expect(fam.get_by_text(re.compile("من .* لحد .*5 ساعات")).first).to_be_visible(); shot(fam, "6-family-report")
    print("PASS closing early needs a reason, and the real hours show")

    adm.goto(BASE + "/admin", wait_until="networkidle")
    for more in adm.get_by_role("button", name=re.compile("اعرض الباقي")).all(): more.click()
    row = adm.locator(".a-q-row", has_text="شيفت خلص قبل وقته"); expect(row).to_be_visible(); row.scroll_into_view_if_needed(); shot(adm, "7-admin-alert")
    row.get_by_role("link", name="افتح الطلب").click(); adm.get_by_role("tab", name="الممرض").click(); shot(adm, "8-admin-sessions")
    adm.locator(".a-session", has_text="بدري").click(); panel = adm.locator(".modal"); expect(panel.get_by_text("ابنه رجع من السفر", exact=False)).to_be_visible()
    panel.get_by_role("button", name="عدّل الوقت").click(); shot(adm, "9-admin-times")
    was = q(f"select to_char(started_at at time zone 'Africa/Cairo','YYYY-MM-DD\"T\"HH24:MI') from visits where id='{day2}'"); assert panel.get_by_label("بدأ").input_value() == was
    new = q(f"select to_char((started_at - interval '1 hour') at time zone 'Africa/Cairo','YYYY-MM-DD\"T\"HH24:MI') from visits where id='{day2}'")
    panel.get_by_label("بدأ").fill(new); panel.get_by_role("button", name="احفظ الوقت").click(); expect(panel.get_by_text("الوقت اتعدّل", exact=False)).to_be_visible()
    assert q(f"select to_char(started_at at time zone 'Africa/Cairo','YYYY-MM-DD\"T\"HH24:MI') from visits where id='{day2}'") == new
    panel.get_by_role("button", name="اتابعت").click(); expect(panel.get_by_text("اتشالت من القايمة", exact=False)).to_be_visible()
    mob = page(ADMIN); mob.goto(BASE + "/admin/live", wait_until="networkidle"); shot(mob, "10-admin-phone")
    print("PASS management sees it, corrects the times and marks it followed up")
    assert not errors, errors
    b.close()
