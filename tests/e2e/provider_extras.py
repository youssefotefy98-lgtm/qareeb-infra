"""The provider app extras in the browser: declining with a reason, the patient's last visits, the report draft that
survives a closed page, and earnings visit by visit. Needs the same local setup as flows.py. Screenshots: $E2E_OUT/extras."""
import os, re, subprocess, sys, time
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, os.path.dirname(__file__))
from crawl import cookie_for, BASE

OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e") + "/extras"; os.makedirs(OUT, exist_ok=True)
q = lambda sql: subprocess.check_output(["psql", "-X", "-tAq", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()
STAMP = str(int(time.time()))[-5:]   # a new patient each run
MONA, SARA = "00000000-0000-0000-0000-0000000000b1", "00000000-0000-0000-0000-0000000000b4"
nid = lambda p: q(f"select id from nurses where profile_id='{p}'")
mona, sara = nid(MONA), nid(SARA)
q("update visits set status='cancelled' where status not in ('completed','cancelled'); update offers set status='expired' where status='sent'")
def book(name, hours):
    tok = q(f"""select public_book('أم اختبار','010666{STAMP}','{name}',70::smallint,'male','شارع فيصل، عمارة 2',(select id from zones where name_ar='القاهرة'),
        3::smallint,date_trunc('hour', now())+interval '{hours} hours',false,null,null,null,null,null,true,'الدقي',30.05,31.24,null,null)->>'token'""")
    return q(f"select id from requests where track_token='{tok}'")

offer_req = book(f"الحاج عرض {STAMP}", 50)
q(f"delete from offers where request_id='{offer_req}'; update requests set status='offered' where id='{offer_req}'")
day = q(f"select (scheduled_at at time zone 'Africa/Cairo')::date from requests where id='{offer_req}'")
q(f"insert into availability (nurse_id, day, quick, quick_slots) values ('{mona}','{day}',true,'{{morning,evening,night}}') on conflict (nurse_id, day) do update set quick=true")
q(f"insert into offers (request_id, nurse_id, expires_at) values ('{offer_req}','{mona}', now()+interval '1 hour')")
visit_req = book(f"الحاج سيد {STAMP}", 30)
q(f"delete from offers where request_id='{visit_req}'; update requests set status='confirmed' where id='{visit_req}'")
old = q(f"insert into visits (request_id,nurse_id,starts_at,ends_at,status,nurse_amount) values ('{visit_req}','{sara}',now()-interval '26 hours',now()-interval '25 hours','completed',100) returning id")
q(f"insert into shift_reports (visit_id,nurse_id,vitals,medications,notes) values ('{old}','{sara}','{{\"bp\":\"130/80\",\"sugar\":180}}','[{{\"name\":\"سيفترياكسون 1 جم\"}}]','الجرح أحسن من امبارح')")
q(f"insert into handovers (visit_id,nurse_id,condition,next_nurse_todo,supplies_low) values ('{old}','{sara}','stable','قياس السكر قبل الغيار','{{شاش,بلاستر}}')")
now = q(f"insert into visits (request_id,nurse_id,starts_at,ends_at,status,nurse_amount) values ('{visit_req}','{mona}',now()-interval '5 minutes',now()+interval '55 minutes','started',150) returning id")

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 390, "height": 844}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=2)
    ctx.add_cookies(cookie_for(MONA, "n@test")); pg = ctx.new_page()
    errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
    shot = lambda n: pg.screenshot(path=f"{OUT}/{n}.png", full_page=True)

    pg.goto(BASE + "/nurse", wait_until="networkidle")
    pg.get_by_role("button", name=re.compile("^مش متاح")).first.click(); shot("1-decline-reasons")
    pg.get_by_role("button", name=re.compile("مش فاضي")).click()
    expect(pg.get_by_text("من إتاحتك.", exact=False)).to_be_visible(timeout=15000)
    assert q(f"select decline_reason from offers where request_id='{offer_req}' and nurse_id='{mona}'") == "day"
    assert q(f"select count(*) from availability where nurse_id='{mona}' and day='{day}'") == "0"
    print("PASS decline with a reason")

    pg.goto(BASE + "/nurse/visits", wait_until="networkidle")
    expect(pg.get_by_text("قياس السكر قبل الغيار")).to_be_visible()
    pg.get_by_text(re.compile("آخر زيارات المريض")).click()
    expect(pg.get_by_text("الجرح أحسن من امبارح")).to_be_visible(); shot("2-patient-history")
    print("PASS patient history")

    notes = pg.get_by_placeholder("عملت إيه، وحالة المريض، وإيه اللي ياخدوا بالهم منه")
    pg.get_by_role("button", name="اكتب التقرير وقفّل الزيارة").click()
    pg.get_by_placeholder("120/80").fill("125/80"); notes.fill("الجرح نضيف")
    pg.reload(wait_until="networkidle")
    pg.get_by_role("button", name="اكتب التقرير وقفّل الزيارة").click()
    expect(notes).to_have_value("الجرح نضيف"); expect(pg.get_by_placeholder("120/80")).to_have_value("125/80")
    pg.get_by_role("button", name="مستقرة", exact=True).click()
    pg.get_by_role("button", name="احفظ التقرير وقفّل الزيارة").click()
    expect(pg.get_by_text("التقرير اتحفظ", exact=False)).to_be_visible(timeout=15000)
    assert q(f"select status from visits where id='{now}'") == "completed"
    assert pg.evaluate("Object.keys(localStorage).filter(k => k.startsWith('qareeb-report-')).length") == 0
    print("PASS report draft survives a closed page and is removed after saving")

    pg.goto(BASE + "/nurse/account", wait_until="networkidle")
    pg.get_by_text(re.compile("تفاصيل الزيارات")).click(); shot("3-earnings")
    expect(pg.locator(".j-more .item", has_text="150 ج").first).to_be_visible()
    print("PASS earnings")
    assert not errors, errors
    b.close()
