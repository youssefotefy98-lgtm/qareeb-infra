"""The family chooses a provider in the browser: the nurse says she is free now, the family picks her, she sees she was chosen and says no,
the family picks someone else from the tracking page, who accepts. Then the weekly schedule, its confirmation, and the experience certificate.
And before it, asking for a nurse or a nursing assistant.
Same local setup as flows.py. Screenshots: $E2E_OUT/choose."""
import os, re, subprocess, sys, time
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, os.path.dirname(__file__))
from crawl import cookie_for, BASE, BAD_TEXT

OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e") + "/choose"; os.makedirs(OUT, exist_ok=True)
q = lambda sql: subprocess.check_output(["psql", "-X", "-tAq", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()
STAMP = str(int(time.time()))[-5:]
MONA, KARIM, SARA, ADMIN = (f"00000000-0000-0000-0000-0000000000{x}" for x in ("b1", "b2", "b4", "0d"))
nid = {u: q(f"select id from nurses where profile_id='{u}'") for u in (MONA, KARIM, SARA)}
q("update offers set status='withdrawn' where status in ('sent','accepted'); update visits set status='cancelled' where status not in ('completed','cancelled'); delete from nurse_documents where kind='experience'; delete from public_form_hits; delete from availability; delete from availability_weekly; delete from nurse_presence")
q("update nurses set status='approved', docs_status='approved', home_lat=30.05, home_lng=31.24, experience_years=null, avatar_path=null, license_expires_on=current_date+400 where profile_id in ('%s','%s','%s')" % (MONA, KARIM, SARA))
for u, name in ((MONA, "منى السيد"), (KARIM, "كريم عادل"), (SARA, "سارة محمود")): q(f"update nurses set full_name='{name}' where profile_id='{u}'")
# Karim and Sara have a confirmed schedule; Sara's certificate is already checked
q(f"""insert into availability (nurse_id, day, quick, quick_slots, shift_12) select n, d::date, true, '{{morning,evening,night}}', true from unnest(array['{nid[KARIM]}','{nid[SARA]}']::uuid[]) n, generate_series(current_date, current_date+20, interval '1 day') d;
insert into nurse_presence (nurse_id, confirmed_at) values ('{nid[KARIM]}', now()), ('{nid[SARA]}', now());
insert into nurse_documents (nurse_id, kind, file_path, verified) values ('{nid[SARA]}', 'experience', 'x/y.jpg', true); update nurses set experience_years=7 where id='{nid[SARA]}'""")

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
    phone = dict(viewport={"width": 390, "height": 844}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=2)
    desk = dict(viewport={"width": 1366, "height": 900}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=1.5)
    errors = []
    def page(user=None, kw=phone):
        ctx = b.new_context(**kw)
        if user: ctx.add_cookies(cookie_for(user, "x@test"))
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e))); pg.on("dialog", lambda d: d.accept()); return pg
    def shot(pg, n, full=False):
        pg.wait_for_timeout(400); m = BAD_TEXT.search(pg.inner_text("body")); assert not m, (n, m)
        assert not pg.evaluate("document.documentElement.scrollWidth > innerWidth + 2"), n + ": sideways scroll"
        pg.screenshot(path=f"{OUT}/{n}.png", full_page=full)
    fam, mona, karim, adm = page(), page(MONA), page(KARIM), page(ADMIN, desk)

    # the nurse switches on "free now"
    mona.goto(BASE + "/nurse", wait_until="networkidle"); mona.get_by_role("button", name="4 ساعات").click()
    expect(mona.get_by_text("إنتي متاحة دلوقتي لحد", exact=False)).to_be_visible(); shot(mona, "1-nurse-free-now")
    print("PASS the nurse is free now until a set time")

    # a nurse or a nursing assistant, from the home page to the services each one does
    fam.goto(BASE + "/", wait_until="networkidle"); fam.locator(".st-who a", has_text="مساعد تمريض").click(); fam.wait_for_url(re.compile("who=aide"))
    aide, nurse = (fam.locator(".who button").nth(i) for i in (1, 0)); svc = lambda n: fam.get_by_role("button", name=re.compile("^" + n))
    expect(aide).to_have_attribute("aria-pressed", "true"); expect(svc("مساعد تمريض شيفت 12 ساعة")).to_be_visible(); expect(svc("حقن ومحاليل")).to_have_count(0)
    svc("مساعد تمريض شيفت 12 ساعة").click(); shot(fam, "0-family-aide", True)
    nurse.click(); expect(svc("حقن ومحاليل")).to_be_visible(); expect(svc("مساعد تمريض شيفت")).to_have_count(0); expect(fam.get_by_role("button", name="التالي")).to_be_disabled()
    fam.get_by_role("tab", name=re.compile("باقات")).click(); expect(fam.get_by_text("باقات مساعد تمريض")).to_have_count(0); aide.click(); expect(fam.get_by_text("باقات مساعد تمريض")).to_be_visible(); expect(fam.locator(".pk-pick")).to_have_count(6)
    print("PASS nurse or nursing assistant: only the services and packages of the one chosen")

    # booking: only the free ones, with what we checked
    fam.goto(BASE + "/book", wait_until="networkidle"); nxt = fam.get_by_role("button", name="التالي")
    fam.get_by_role("button", name=re.compile("^حقن ومحاليل")).click(); nxt.click()
    fam.get_by_role("button", name="القاهرة").click(); fam.get_by_placeholder("مثلاً: مدينة نصر، المعادي، الدقي").fill("الدقي")
    fam.get_by_placeholder(re.compile("الحي، رقم العمارة")).fill("شارع التحرير، عمارة 5"); nxt.click()
    fam.locator(".field", has_text="اسم المريض").locator("input").first.fill("الحاج محمود"); fam.get_by_role("button", name="لا", exact=True).click(); nxt.click(); nxt.click()
    cards = fam.get_by_role("radio"); expect(cards).to_have_count(4)
    expect(cards.first).to_contain_text("منى"); expect(cards.first).to_contain_text("متاحة دلوقتي"); expect(fam.get_by_text("7 سنين خبرة", exact=False)).to_be_visible()
    expect(nxt).to_be_disabled(); assert "السيد" not in fam.inner_text("body")
    fam.get_by_role("button", name="رجالة").click(); expect(cards).to_have_count(2); fam.get_by_role("button", name="الكل").click()
    cards.first.click(); shot(fam, "2-family-choose", True); nxt.click()
    fam.locator(".field", has_text="اسمك").locator("input").first.fill("أم أحمد"); fam.get_by_placeholder("01xxxxxxxxx").first.fill(f"010888{STAMP}"); nxt.click()
    expect(fam.get_by_text("منى ا.")).to_be_visible(); shot(fam, "3-family-review", True)
    fam.get_by_role("checkbox").last.check(); fam.get_by_role("button", name="ابعت الطلب").click(); fam.wait_for_url(re.compile("/t/"))
    tok = fam.url.split("/t/")[1].split("?")[0]; req = q(f"select id from requests where track_token='{tok}'")
    assert q(f"select string_agg(nurse_id::text, ',') from offers where request_id='{req}'") == nid[MONA]
    expect(fam.get_by_text("اخترت منى")).to_be_visible(); shot(fam, "4-family-waiting")
    print("PASS the family picks from the free ones, and only she is asked")

    # she sees she was chosen, and says no
    mona.reload(wait_until="networkidle"); expect(mona.get_by_text("العميل اختارك بالاسم", exact=False)).to_be_visible(); shot(mona, "5-nurse-chosen")
    q("update requests set price_confirmed_at=now() where id='%s'" % req)
    mona.get_by_role("button", name="مش متاحة").click(); mona.get_by_role("button", name="سبب تاني").click(); expect(mona.get_by_text("شكراً إنك رديت", exact=False)).to_be_visible()
    fam.reload(wait_until="networkidle"); expect(fam.get_by_text("منى مش متاحة في ميعادك")).to_be_visible()
    k = fam.get_by_role("radio", name=re.compile("كريم")); k.click(); shot(fam, "6-family-again", True)
    fam.get_by_role("button", name="ابعت له الطلب").click(); expect(fam.get_by_text("اخترت كريم")).to_be_visible()
    karim.goto(BASE + "/nurse", wait_until="networkidle"); expect(karim.get_by_text("العميل اختارك بالاسم", exact=False)).to_be_visible()
    karim.get_by_role("button", name=re.compile("^(أيوه، )?متاح$|^متاح")).first.click(); expect(karim.get_by_text("اتسجلت موافقتك", exact=False)).to_be_visible()
    fam.reload(wait_until="networkidle"); expect(fam.get_by_text("وافق ييجي لك").first).to_be_visible(); expect(fam.get_by_text("كريم ع.")).to_be_visible(); expect(fam.get_by_text("اختار حد تاني")).to_have_count(0); shot(fam, "7-family-accepted")
    adm.goto(f"{BASE}/admin/requests?r={req}", wait_until="networkidle"); adm.get_by_role("tab", name="الممرض").click(); expect(adm.get_by_text("العميل اختار", exact=False).first).to_be_visible(); shot(adm, "8-admin-request")
    print("PASS after a no the family picks again, and sees who accepted")

    # a repeating schedule, then the weekly confirmation
    mona.goto(BASE + "/nurse/availability", wait_until="networkidle"); mona.get_by_role("button", name=re.compile("جدول أسبوعي ثابت")).click()
    for d in ("سبت", "اتنين", "أربع"): mona.locator(".wd-pick").get_by_role("button", name=d).click()
    mona.locator(".slot-pick").get_by_role("button", name=re.compile("صباحي")).click(); mona.get_by_role("button", name="احفظ").click()
    expect(mona.get_by_text("جدولك الثابت")).to_be_visible(); mona.wait_for_timeout(3800); shot(mona, "9-nurse-weekly", True)
    q(f"update nurse_presence set confirmed_at=now()-interval '8 days' where nurse_id='{nid[MONA]}'")
    adm.goto(BASE + "/admin/availability", wait_until="networkidle"); expect(adm.get_by_text("محتاج تأكيد", exact=False).first).to_be_visible(); shot(adm, "10-admin-availability")
    mona.goto(BASE + "/nurse", wait_until="networkidle"); expect(mona.get_by_text("العملاء مش شايفينك دلوقتي")).to_be_visible(); shot(mona, "11-nurse-confirm", True)
    mona.get_by_role("button", name="أيوه، زي ما هو").click(); expect(mona.get_by_text("العملاء مش شايفينك دلوقتي")).to_have_count(0)
    print("PASS the schedule repeats, lapses and comes back with one tap")

    # the experience certificate, after the papers were approved
    mona.goto(BASE + "/nurse/account", wait_until="networkidle"); expect(mona.get_by_text("ملفك مكتمل", exact=False)).to_be_visible(); shot(mona, "12-nurse-profile")
    mona.locator("#experience input[type=file]").set_input_files({"name": "exp.jpg", "mimeType": "image/jpeg", "buffer": b"x"})
    mona.get_by_label("سنين الخبرة اللي في الشهادة").fill("5"); mona.get_by_label("سنين الخبرة اللي في الشهادة").blur(); mona.wait_for_timeout(800)
    mona.locator("#docs").scroll_into_view_if_needed(); shot(mona, "13-nurse-certificate")
    adm.goto(BASE + "/admin", wait_until="networkidle")
    more = adm.get_by_role("button", name=re.compile("اعرض الباقي"))
    while more.count(): more.first.click()
    adm.locator(".a-q-row", has_text="شهادة خبرة").get_by_role("link", name="راجع الشهادة").click(); expect(adm.get_by_text("شهادة خبرة جديدة مستنية مراجعتك")).to_be_visible()
    assert adm.get_by_label("سنين الخبرة").input_value() == "5"; shot(adm, "14-admin-certificate")
    adm.get_by_role("button", name="الشهادة تمام ✓").click(); adm.wait_for_timeout(800)
    mona.reload(wait_until="networkidle"); expect(mona.get_by_text("5 سنين خبرة", exact=False)).to_be_visible(); shot(mona, "15-nurse-verified")
    print("PASS the certificate counts once management checked it")
    home = page(None, desk); home.goto(BASE + "/", wait_until="networkidle"); shot(home, "16-home")
    assert not errors, errors
    b.close()
