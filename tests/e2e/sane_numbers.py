"""Numbers that cannot be true, on screen: the age while booking, years of experience, the nurse's readings and the alert limits.
High but possible values are saved, typed with Arabic digits too. Same local setup as flows.py. Screenshots: $E2E_OUT/numbers."""
import os, re, subprocess, sys, time
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, os.path.dirname(__file__))
from crawl import cookie_for, choose_for_me, BASE

OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e") + "/numbers"; os.makedirs(OUT, exist_ok=True)
q = lambda sql: subprocess.check_output(["psql", "-X", "-tAq", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()
STAMP = str(int(time.time()))[-5:]
NURSE, ADMIN = "00000000-0000-0000-0000-0000000000b1", "00000000-0000-0000-0000-00000000000d"
nurse = q(f"select id from nurses where profile_id='{NURSE}'")
q("update visits set status='cancelled' where status not in ('completed','cancelled')")
tok = q(f"""select public_book('أم أحمد','010777{STAMP}','الحاج محمود',70::smallint,'male','شارع فيصل، عمارة 2',(select id from zones where name_ar='القاهرة'),
    1::smallint,now()+interval '2 hours',false,'بعد عملية',null,null,null,null,true,'الدقي',30.05,31.24)->>'token'""")
req = q(f"select id from requests where track_token='{tok}'")
q(f"delete from offers where request_id='{req}'; update requests set price_confirmed_at=now(), status='in_progress', payment_status='waived' where id='{req}'")
visit = q(f"insert into visits (request_id,nurse_id,starts_at,ends_at,status,started_at,nurse_amount) values ('{req}','{nurse}',now()-interval '1 hour',now(),'started',now()-interval '1 hour',200) returning id")

with sync_playwright() as p:
    b = p.chromium.launch(**({"executable_path": os.environ["CHROME"]} if os.environ.get("CHROME") else {"channel": "chrome"}), args=["--no-sandbox"])
    phone = dict(viewport={"width": 390, "height": 844}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=2)
    errors = []
    def page(user=None, kw=phone):
        ctx = b.new_context(**kw)
        if user: ctx.add_cookies(cookie_for(user, "x@test"))
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e))); return pg
    def shot(pg, n):
        pg.wait_for_timeout(300)
        assert not pg.evaluate("document.documentElement.scrollWidth > innerWidth + 2"), n + ": sideways scroll"
        pg.screenshot(path=f"{OUT}/{n}.png")

    fam = page(); fam.goto(BASE + "/book", wait_until="networkidle"); nxt = fam.get_by_role("button", name="التالي")
    fam.locator("button.m-card, .m-card button, button:has(b)").first.click(); nxt.click()
    fam.get_by_role("button", name="القاهرة", exact=True).click(); fam.get_by_placeholder(re.compile("مدينة نصر")).fill("المعادي")
    fam.get_by_placeholder(re.compile("رقم العمارة")).fill("شارع 9 عمارة 12 الدور 3"); nxt.click()
    field = lambda pg, label: pg.locator(f".field:has(label:text-is('{label}')) input")
    field(fam, "اسم المريض").fill("الحاجة سعاد"); fam.get_by_role("button", name="لا", exact=True).click()
    for bad in ("555", "٥٥٥"):
        field(fam, "السن").fill(bad); expect(fam.get_by_text("السن بيتكتب بالسنين", exact=False)).to_be_visible(); expect(nxt).to_be_disabled()
    shot(fam, "1-age")
    field(fam, "السن").fill("٨٢"); expect(fam.get_by_text("السن بيتكتب بالسنين", exact=False)).to_have_count(0); expect(nxt).to_be_enabled()
    # finish the booking: the Arabic digits must reach the database
    nxt.click(); nxt.click(); choose_for_me(fam); field(fam, "اسمك").fill("منى"); fam.get_by_placeholder("01xxxxxxxxx").first.fill("011777" + STAMP); nxt.click()
    fam.get_by_role("checkbox").last.check(); fam.get_by_role("button", name="ابعت الطلب").click(); fam.wait_for_url(re.compile("/t/"))
    assert q(f"select age from patients p join customers c on c.id=p.customer_id where c.phone='011777{STAMP}'") == "82"
    print("PASS age 555 is refused, ٨٢ is saved as 82")

    job = page(); job.goto(BASE + "/join", wait_until="networkidle"); exp = field(job, "سنين الخبرة").first
    exp.fill("٣٠٠"); expect(job.get_by_text("سنين الخبرة بتتكتب", exact=False)).to_be_visible()
    exp.fill("٣"); expect(job.get_by_text("سنين الخبرة بتتكتب", exact=False)).to_have_count(0)
    print("PASS 300 years of experience are refused")

    nur = page(NURSE); nur.goto(BASE + "/nurse/visits", wait_until="networkidle"); nur.get_by_role("button", name="اكتب التقرير وقفّل الزيارة").click()
    save = nur.get_by_role("button", name="احفظ التقرير وقفّل الزيارة"); bp = nur.locator("#vital-bp")
    bp.fill("600/300"); nur.locator("#vital-pulse").click(); expect(nur.get_by_text("الضغط 600/300 مش ممكن", exact=False)).to_be_visible()
    nur.locator("#vital-sugar").fill("HI"); nur.locator("#vital-pulse").click(); expect(nur.get_by_text("HI أو LO", exact=False)).to_be_visible()
    bp.scroll_into_view_if_needed(); shot(nur, "2-readings")
    nur.get_by_role("button", name="مستقرة", exact=True).click(); save.click(); nur.wait_for_timeout(500)
    assert q(f"select count(*) from shift_reports where visit_id='{visit}'") == "0"
    bp.fill("٢٣٠/١٣٠"); nur.locator("#vital-sugar").fill("٤٨٠"); nur.locator("#vital-temp").fill("٣٩٫٥"); save.click(); expect(bp).to_have_count(0)
    assert q(f"select vitals->>'bp', vitals->>'sugar', vitals->>'temp' from shift_reports where visit_id='{visit}'") == "230/130|480|39.5"
    print("PASS 600/300 is refused, 230/130 typed in Arabic digits is saved")

    adm = page(ADMIN, dict(viewport={"width": 1366, "height": 900}, locale="ar-EG", timezone_id="Africa/Cairo")); adm.goto(BASE + "/admin/pricing", wait_until="networkidle")
    top = adm.get_by_label("الضغط، الرقم الكبير أعلى من"); top.fill("١٨٠٠"); adm.get_by_label("الدكتور اللي اعتمد الحدود").fill("دكتور تجربة")
    adm.get_by_role("button", name="احفظ وشغّل التنبيه").click(); expect(adm.get_by_text("الحد لازم يبقى بين 40 و300", exact=False)).to_be_visible()
    top.fill("١٨٠"); adm.get_by_role("button", name="احفظ وشغّل التنبيه").click(); expect(adm.get_by_text("التنبيه شغال", exact=False).first).to_be_visible()
    assert q("select value->>'sys_max' from settings where key='vital_limits'") == "180"; q("update settings set value='{}' where key='vital_limits'")
    adm.goto(BASE + "/admin/pricing", wait_until="networkidle"); adm.locator("table input[max='95']").first.fill("750"); adm.get_by_role("button", name="حفظ", exact=True).first.click()
    expect(adm.get_by_text("نسبة الممرض 750% مش ممكن", exact=False)).to_be_visible(); adm.evaluate("scrollTo(0,0)"); shot(adm, "3-price")
    print("PASS alert limits and prices outside the range are refused")
    assert not errors, errors
