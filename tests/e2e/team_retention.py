"""Finding nurses and keeping them, in the browser: a nurse's own link -> a colleague applies -> she sees the progress; the monthly
question reaches management; management sees who needs a call, logs it, reads the sources and the shortage.
Same setup as flows.py. Screenshots go to $E2E_OUT/team."""
import os, re, sys, time, subprocess
OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e") + "/team"
os.makedirs(OUT, exist_ok=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright, expect
from crawl import cookie_for, BASE

q = lambda sql: subprocess.check_output(["psql", "-X", "-qtA", "-v", "ON_ERROR_STOP=1", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()
STAMP = str(int(time.time()))[-5:]
MONA, MONA_USER = "10000000-0000-0000-0000-000000000001", "00000000-0000-0000-0000-0000000000b1"

# a small team with one clear story each
q("delete from nurse_contacts; delete from nurse_pulse;")
def nurse(i, name, gender, cat, age):
    q(f"""insert into nurses (id, full_name, phone, gender, category, status, docs_status, zone_ids, contract_accepted_at, created_at)
      values ('20000000-0000-0000-0000-00000000000{i}', '{name}', '0127{STAMP}0{i}', '{gender}', '{cat}', 'approved', 'approved',
              (select array_agg(id) from zones where active), now(), now() - interval '{age} days')
      on conflict (id) do update set status = 'approved'""")
    q(f"delete from offers where nurse_id = '20000000-0000-0000-0000-00000000000{i}'")
    q(f"delete from visits where nurse_id = '20000000-0000-0000-0000-00000000000{i}'; delete from availability where nurse_id = '20000000-0000-0000-0000-00000000000{i}'")
def visit(i, ago, n=1):
    q(f"""insert into visits (request_id, nurse_id, starts_at, ends_at, status) select (select id from requests order by created_at limit 1),
      '20000000-0000-0000-0000-00000000000{i}', now() - interval '{ago} days' - g * interval '1 day', now() - interval '{ago} days' - g * interval '1 day' + interval '1 hour', 'completed' from generate_series(1, {n}) g""")
def day(i, n):
    q(f"insert into availability (nurse_id, day, quick) select '20000000-0000-0000-0000-00000000000{i}', (now() at time zone 'Africa/Cairo')::date + g, true from generate_series(1, {n}) g on conflict do nothing")
nurse(1, "آية محمود", "female", "technician", 60); visit(1, 18, 4); day(1, 3)
nurse(2, "كريم فتحي", "male", "aide", 70); visit(2, 21, 6)
nurse(3, "نورهان عادل", "female", "aide", 10); day(3, 4)
nurse(4, "محمود رأفت", "male", "specialist", 12); visit(4, 1, 1); day(4, 5)
q(f"insert into visits (request_id, nurse_id, starts_at, ends_at, status) select (select id from requests order by created_at limit 1), '{MONA}', now() - g * interval '1 day', now() - g * interval '1 day' + interval '1 hour', 'completed' from generate_series(3, 5) g")

def step(name, fn):
    fn(); print("PASS", name, flush=True)

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
    phone = dict(viewport={"width": 390, "height": 844}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=2)
    nctx = b.new_context(**phone); nctx.add_cookies(cookie_for(MONA_USER, "n1@test")); nurse_pg = nctx.new_page()
    visitor = b.new_context(**phone).new_page()
    actx = b.new_context(viewport={"width": 1366, "height": 900}, locale="ar-EG", timezone_id="Africa/Cairo"); actx.grant_permissions(["clipboard-read", "clipboard-write"])
    actx.add_cookies(cookie_for("00000000-0000-0000-0000-00000000000d", "admin@test")); adm = actx.new_page()
    mctx = b.new_context(**phone); mctx.add_cookies(cookie_for("00000000-0000-0000-0000-00000000000d", "admin@test")); adm_m = mctx.new_page()
    errors = []
    for x in (nurse_pg, visitor, adm, adm_m): x.on("pageerror", lambda e: errors.append(str(e)))
    def shot(x, name, el=None):
        assert x.evaluate("document.documentElement.scrollWidth - innerWidth") <= 1, name + ": page scrolls sideways"
        (el or x).screenshot(path=f"{OUT}/{name}.png", **({} if el else {"full_page": True}))

    def refer():
        nurse_pg.goto(BASE + "/nurse/account", wait_until="networkidle")
        card = nurse_pg.locator(".m-card", has_text="رشّح زميل شاطر"); expect(card).to_be_visible()
        link = re.search(r"/join\?ref=\d+", __import__("urllib.parse").parse.unquote(card.get_by_role("link").get_attribute("href"))).group(0)
        visitor.goto(BASE + link, wait_until="networkidle")
        expect(visitor.get_by_text("عرفت عننا منين")).to_have_count(0)
        visitor.locator(".field:has(> label:text-is('اسمك بالكامل')) input").fill("سلمى رشاد " + STAMP)
        visitor.get_by_placeholder("01xxxxxxxxx").fill("0115" + STAMP + "21")
        visitor.get_by_role("button", name="أنثى").click()
        visitor.get_by_role("button", name=re.compile("مساعد.ة تمريض")).click()
        visitor.get_by_role("button", name="القاهرة").click()
        visitor.get_by_role("button", name="قدّم").click()
        visitor.wait_for_url(re.compile(r"/join/[0-9a-f-]{36}"), timeout=30000)
        assert q(f"select referred_by from applicants where phone = '0115{STAMP}21'") == MONA
        nurse_pg.reload(wait_until="networkidle")
        expect(card.get_by_text("سلمى").first).to_be_visible(); expect(card.get_by_text("في خطوة الإنترفيو").first).to_be_visible()
        shot(nurse_pg, "refer", card)
    step("ممرضة ترشّح زميلة وتشوف وصلت لفين", refer)

    def heard():
        visitor.goto(BASE + "/join", wait_until="networkidle"); visitor.locator("#heard").select_option("institute"); shot(visitor, "join")
    step("اللي داخل من غير لينك بيتسأل عرفنا منين", heard)

    def pulse():
        nurse_pg.goto(BASE + "/nurse", wait_until="networkidle")
        card = nurse_pg.locator(".m-card", has_text="الشغل معانا لزميل؟")
        card.get_by_role("button", name="4", exact=True).click()
        card.locator("textarea").fill("الطلبات بعيدة عن بيتي"); shot(nurse_pg, "pulse", card)
        card.get_by_role("button", name="ابعت").click()
        expect(nurse_pg.get_by_text("وصلنا رأيك")).to_be_visible(timeout=15000)
        nurse_pg.reload(wait_until="networkidle"); expect(card).to_have_count(0)
    step("السؤال الشهري بيتبعت مرة واحدة", pulse)

    def care():
        adm.goto(BASE + "/admin/team-care", wait_until="networkidle")
        for name, why in [("منى", "مش مبسوط معانا"), ("آية محمود", "فاضي ومابنبعتلوش شغل"), ("كريم فتحي", "بطّل يشتغل معانا"), ("نورهان عادل", "اتفعل ولسه مااشتغلش"), ("محمود رأفت", "خلص أول زيارة")]:
            expect(adm.locator(".a-row", has_text=name).first).to_contain_text(why)
        assert "منى" in adm.locator(".a-row").first.inner_text(), "the unhappy nurse comes first"
        shot(adm, "care")
        adm.locator(".a-row", has_text="منى").first.click()
        expect(adm.get_by_text("«الطلبات بعيدة عن بيتي»")).to_be_visible()
        assert "wa.me/201100000001" in adm.locator(".a-drawer a.btn-primary").get_attribute("href")
        adm.locator("#tc-note").fill("هنبعتلها طلبات المعادي بس"); adm.wait_for_timeout(300); adm.screenshot(path=f"{OUT}/care-open.png")
        adm.get_by_role("button", name="سجّل إننا اتكلمنا").click()
        expect(adm.locator(".a-drawer")).to_have_count(0, timeout=15000); expect(adm.locator(".a-row", has_text="منى")).to_have_count(0)
        adm.get_by_role("button", name="كل الفريق").click(); expect(adm.locator(".a-row", has_text="منى")).to_contain_text("اتكلمنا معاه النهارده")
        adm.get_by_role("button", name="نوظّف فين").click(); expect(adm.get_by_text("طلبات آخر 30 يوم")).to_be_visible(); shot(adm, "gaps")
        adm_m.goto(BASE + "/admin/team-care", wait_until="networkidle"); shot(adm_m, "care-phone")
    step("الإدارة تشوف مين محتاج مكالمة وتسجلها", care)

    def sources():
        adm.goto(BASE + "/admin/hiring", wait_until="networkidle"); adm.get_by_role("button", name="بييجوا منين").click()
        adm.locator("#hs-detail").fill("تمريض الجيزة"); adm.get_by_role("button", name="انسخ اللينك").click()
        copied = adm.evaluate("navigator.clipboard.readText()"); assert "/join?src=fb-group%3A" in copied, copied
        expect(adm.locator("tr", has_text="ترشيح من ممرض عندنا")).to_be_visible(); shot(adm, "sources")
        expect(adm.locator(".alert-danger")).to_have_count(0)
        adm.get_by_role("button", name="المتقدمين").click(); adm.locator(".hr-step", has_text="الإنترفيو").click(); adm.locator(".req-item", has_text=STAMP).first.click()
        expect(adm.locator("#hr-detail")).to_contain_text("ترشيح من ممرض عندنا")
    step("تقرير المصادر ولينك لكل مكان", sources)
    assert not errors, errors
    b.close()
print("ALL PASS")
