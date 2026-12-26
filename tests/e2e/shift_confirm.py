"""Making sure the nurse shows up, in the browser: tomorrow's question, saying no with a reason, management's list, replacing a nurse
who broke down on the way, deciding on an excuse, and what the nurse sees after. Same local setup as flows.py. Screenshots: $E2E_OUT/confirm."""
import os, re, subprocess, sys, time
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, os.path.dirname(__file__))
from crawl import cookie_for, BASE, BAD_TEXT

OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e") + "/confirm"; os.makedirs(OUT, exist_ok=True)
q = lambda sql: subprocess.check_output(["psql", "-X", "-tAq", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()
STAMP = str(int(time.time()))[-5:]
NURSE, ADMIN = "00000000-0000-0000-0000-0000000000b1", "00000000-0000-0000-0000-00000000000d"
nurse = q(f"select id from nurses where profile_id='{NURSE}'")
q("update visits set status='cancelled' where status not in ('completed','cancelled'); delete from shift_dropouts; delete from offers where status='sent'")
q(f"update nurses set points=120, paused_hold=false, paused_until=null, penalty_terms_at=null where id='{nurse}'; update settings set value='false' where key='penalty_terms_live'")

def book(n, name, starts, status="confirmed"):
    tok = q(f"""select public_book('أم أحمد','010{n}{STAMP}','{name}',70::smallint,'male','شارع فيصل، عمارة 2',(select id from zones where name_ar='القاهرة'),
        8::smallint,now()+interval '2 hours',false,'بعد عملية',null,null,null,null,true,'الدقي',30.05,31.24,null,null)->>'token'""")
    req = q(f"select id from requests where track_token='{tok}'")
    q(f"delete from offers where request_id='{req}'; update requests set price_confirmed_at=now(), status='confirmed', payment_status='waived', scheduled_at={starts} where id='{req}'")
    return req, q(f"insert into visits (request_id,nurse_id,starts_at,ends_at,status,session_no,nurse_amount,nurse_since) values ('{req}','{nurse}',{starts},{starts}+interval '12 hours','{status}',1,700,now()-interval '1 day') returning id")

TOMORROW = "(((now() at time zone 'Africa/Cairo')::date + 1 + time '08:00') at time zone 'Africa/Cairo')"
req1, v1 = book("661", "الحاج محمود", TOMORROW)
req2, v2 = book("662", "الحاجة سعاد", TOMORROW + "+interval '1 day'")
q(f"update visits set confirm_asked_at=now() where id in ('{v1}','{v2}')")

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
    phone = dict(viewport={"width": 390, "height": 844}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=2)
    desk = dict(viewport={"width": 1366, "height": 900}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=1.5)
    errors = []
    def page(user, kw):
        ctx = b.new_context(**kw); ctx.add_cookies(cookie_for(user, "x@test"))
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e))); pg.on("dialog", lambda d: d.accept()); return pg
    def shot(pg, n):
        pg.wait_for_timeout(400); m = BAD_TEXT.search(pg.inner_text("body")); assert not m, (n, m)
        assert not pg.evaluate("document.documentElement.scrollWidth > innerWidth + 2"), n + ": sideways scroll"
        pg.screenshot(path=f"{OUT}/{n}.png")
    nur, adm = page(NURSE, phone), page(ADMIN, desk)

    nur.goto(BASE + "/nurse", wait_until="networkidle")
    expect(nur.get_by_text("شيفت بكرة الساعة 8:00 ص؟", exact=False)).to_be_visible()
    expect(nur.get_by_text("لازم تبلّغينا قبل", exact=False).first).to_be_visible(); shot(nur, "1-nurse-question")
    nur.get_by_text("قواعد الرجوع في الشيفت").first.click(); expect(nur.get_by_text("قبل ما الإدارة تأكد عليك").first).to_be_visible(); shot(nur, "1b-nurse-rules")
    nur.get_by_text("قواعد الرجوع في الشيفت").first.click()
    nur.get_by_role("button", name=re.compile("^أيوه")).first.click(); expect(nur.get_by_text("هنفكرك قبلها بساعتين", exact=False)).to_be_visible()
    assert q(f"select nurse_confirmed_at is not null from visits where id='{v1}'") == "t"
    print("PASS the nurse confirms tomorrow in one tap")

    nur.get_by_role("button", name="مش هقدر").first.click(); nur.get_by_role("button", name="تعب أو مرض").click(); shot(nur, "2-nurse-cannot")
    expect(nur.locator(".sheet").get_by_text("ناقص 10 نقط", exact=False)).to_be_visible()
    nur.get_by_role("button", name="ابعت الاعتذار").click(); expect(nur.get_by_text("اتسجل اعتذارك", exact=False)).to_be_visible()
    assert q(f"select kind||reason from shift_dropouts where visit_id='{v2}'") == "backed_outsick"
    print("PASS saying no asks why, says what it costs, and is recorded")
    nur.goto(BASE + "/nurse/visits", wait_until="networkidle"); nur.get_by_role("button", name="عندي مشكلة").first.click(); nur.get_by_role("button", name="حصل ظرف ومش هقدر أروح").click()
    expect(nur.get_by_text("لو الإدارة شافت إنه من غير عذر", exact=False)).to_be_visible(); shot(nur, "2b-nurse-problem")
    print("PASS the same cost shows under I have a problem")

    # never answered, then a phone call
    q(f"update visits set nurse_confirmed_at=null, confirm_alert_at=now() where id='{v1}'")
    adm.goto(BASE + "/admin", wait_until="networkidle"); more = adm.get_by_role("button", name=re.compile("^اعرض الباقي")); more.count() and more.first.click(); expect(adm.get_by_text("الممرض ماأكدش إنه جاي").first).to_be_visible(); shot(adm, "3-admin-list")
    adm.goto(f"{BASE}/admin/requests?r={req1}", wait_until="networkidle"); adm.get_by_role("button", name="بدّل الممرض").first.click()
    adm.get_by_role("button", name="أكد بالتليفون").click(); expect(adm.get_by_text("اتسجل إنه أكد بالتليفون")).to_be_visible()
    print("PASS management sees who did not answer and records a phone confirmation")

    # broke down on the way
    q(f"update visits set starts_at=now()+interval '30 minutes', ends_at=now()+interval '12 hours 30 minutes', status='on_the_way' where id='{v1}'; update requests set status='in_progress' where id='{req1}'")
    adm.goto(f"{BASE}/admin/requests?r={req1}", wait_until="networkidle"); adm.get_by_role("button", name="بدّل الممرض").first.click()
    expect(adm.get_by_text("لو عطل ومش هيكمل", exact=False)).to_be_visible(); shot(adm, "4-admin-replace")
    other = q(f"select n.id from nurses n join requests r on r.id='{req1}' where n.id<>'{nurse}' and nurse_can_take(n.id, r.service_id) limit 1"); assert other
    adm.locator(".modal select").select_option(other); adm.get_by_role("button", name="حطه").click(); expect(adm.get_by_text("اتسجل على", exact=False)).to_be_visible()
    assert q(f"select status::text||(nurse_id='{other}')::text from visits where id='{v1}'") == "confirmedtrue"
    print("PASS a nurse who broke down on the way is replaced")

    # the decision, with the clause accepted
    q(f"update nurses set penalty_terms_at=now()-interval '1 day' where id='{nurse}'")
    adm.goto(BASE + "/admin/team-care", wait_until="networkidle"); adm.get_by_role("button", name="رجعوا في شيفت").click()
    row = adm.locator(".a-row").filter(has_text="الحاج محمود"); expect(row).to_be_visible(); shot(adm, "5-admin-decide")
    row.get_by_role("button", name="من غير عذر").click(); expect(row.get_by_text("خصم", exact=False)).to_be_visible()
    adm.locator(".a-row").filter(has_text="الحاجة سعاد").get_by_role("button", name="بعذر", exact=True).click(); expect(adm.locator(".a-row").filter(has_text="الحاجة سعاد").get_by_text("بعذر", exact=True)).to_be_visible()
    expect(adm.get_by_text("موقوف عن الطلبات الجديدة", exact=False)).to_be_visible(); shot(adm, "6-admin-decided")
    assert q(f"select points from nurses where id='{nurse}'") == "95"
    nur.goto(BASE + "/nurse", wait_until="networkidle"); expect(nur.get_by_text("الطلبات الجديدة واقفة عندك")).to_be_visible(); shot(nur, "7-nurse-paused")
    nur.goto(BASE + "/nurse/account", wait_until="networkidle"); expect(nur.get_by_text("رجوع في شيفت", exact=False).first).to_be_visible(); expect(nur.locator("#rules").get_by_text("خصم 20%", exact=False)).to_be_visible(); nur.locator("#rules").scroll_into_view_if_needed(); shot(nur, "8-nurse-account")
    adm.get_by_role("button", name="ارفع الإيقاف").click(); expect(adm.get_by_text("موقوف عن الطلبات الجديدة", exact=False)).to_have_count(0)
    print("PASS the policy: points, pause, the share of the pay, and lifting the pause")

    # the clause: hidden until it is switched on
    q(f"update nurses set penalty_terms_at=null where id='{nurse}'")
    nur.goto(BASE + "/nurse/contract", wait_until="networkidle"); expect(nur.get_by_text("الرجوع في شيفت مؤكد", exact=False)).to_have_count(0)
    q("update settings set value='true' where key='penalty_terms_live'")
    nur.reload(wait_until="networkidle"); expect(nur.get_by_text("9. الرجوع في شيفت مؤكد")).to_be_visible(); shot(nur, "9-nurse-clause")
    nur.get_by_role("checkbox").check(); nur.get_by_role("button", name="أوافق").click(); nur.wait_for_url("**/nurse")
    assert q(f"select penalty_terms_at is not null from nurses where id='{nurse}'") == "t"
    q("update settings set value='false' where key='penalty_terms_live'")
    print("PASS the clause shows only when it is switched on, and is accepted in the app")
    assert not errors, errors
    b.close()
