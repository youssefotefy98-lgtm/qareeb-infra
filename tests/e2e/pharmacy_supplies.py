"""Supplies from a partner pharmacy, in the browser: management writes the agreement and turns the trial on, the nurse picks in the report,
the family approves, the pharmacy delivers from its link, and a shortage reaches management. Same local setup as flows.py. Screenshots: $E2E_OUT/supplies."""
import os, re, subprocess, sys, time
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, os.path.dirname(__file__))
from crawl import cookie_for, BASE, BAD_TEXT

OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e") + "/supplies"; os.makedirs(OUT, exist_ok=True)
q = lambda sql: subprocess.check_output(["psql", "-X", "-tAq", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()
NURSE, OWNER = "00000000-0000-0000-0000-0000000000b1", "00000000-0000-0000-0000-00000000000a"
q("delete from supply_orders; delete from pharmacy_prices; update partners set supplies_active=false; update partners set active=false where kind='pharmacy'; update visits set urgent_closed_at=now() where urgent_at is not null;"
  "update visits set status='cancelled' where status not in ('completed','cancelled'); update settings set value='\"off\"' where key='supplies_mode'")
q("insert into partners (kind,name,code,phone) values ('pharmacy','النور (تجربة)','TESTNOOR','01211110001'),('pharmacy','الشفا (تجربة)','TESTSHIFA','01211110002') on conflict (code) do update set active=true, districts='{}'")
# booked with the owner's own number, which is what the trial allows
tok = q("""select public_book('يوسف (تجربة)',(select phone from profiles where is_owner limit 1),'الحاج محمود',74::smallint,'male','فيلا 12، شارع التسعين الشمالي',(select id from zones where name_ar='القاهرة'),
    3::smallint,now()+interval '30 hours',false,'قرحة فراش',null,null,null,null,true,'التجمع الخامس',30.02,31.47,null,null)->>'token'""")
req = q(f"select id from requests where track_token='{tok}'")
q(f"delete from offers where request_id='{req}'; update requests set price_confirmed_at=now(), status='in_progress', total=300, payment_status='waived' where id='{req}'")
q(f"insert into visits (request_id,nurse_id,starts_at,ends_at,status,nurse_amount) values ('{req}',(select id from nurses where profile_id='{NURSE}'),now(),now()+interval '1 hour','started',150)")

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
    phone = dict(viewport={"width": 390, "height": 844}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=2)
    desk = dict(viewport={"width": 1366, "height": 900}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=1.5)
    errors = []
    def page(user=None, kw=phone):
        ctx = b.new_context(**kw)
        if user: ctx.add_cookies(cookie_for(user, "x@test"))
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e))); return pg
    def shot(pg, n, full=False):
        pg.wait_for_timeout(400); m = BAD_TEXT.search(pg.inner_text("body")); assert not m, (n, m)
        assert not pg.evaluate("document.documentElement.scrollWidth > innerWidth + 2"), n + ": sideways scroll"
        pg.screenshot(path=f"{OUT}/{n}.png", full_page=full)
    adm, nur, fam, pha = page(OWNER, desk), page(NURSE), page(), page()

    # the agreement
    adm.goto(BASE + "/admin/supplies", wait_until="networkidle")
    adm.get_by_role("tab", name=re.compile("الصيدليات")).click()
    for name, sup, cus, fee, prices in [("النور (تجربة)", "15", "10", "20", {"شاش معقم": "25", "جوانتي كشف": "110", "بلاستر طبي": "30"}), ("الشفا (تجربة)", "12", "12", "0", {"شاش معقم": "28", "جوانتي كشف": "115", "بلاستر طبي": "30"})]:
        card = adm.locator("article", has=adm.get_by_text(name, exact=True)); card.get_by_role("button", name="الاتفاق والأسعار").click()
        card.get_by_label(re.compile("المناطق اللي")).fill("التجمع الخامس، الرحاب"); card.get_by_label("خصم الصيدلية لينا %").fill(cus if int(cus) > int(sup) else sup); card.get_by_label("منه للعميل %").fill("40")
        card.get_by_label("التوصيل (جنيه)").fill(fee); card.get_by_label(re.compile("بتستقبل طلبات")).check()
        for it, pr in prices.items(): card.get_by_label(re.compile("^" + it)).fill(pr)
        card.get_by_role("button", name="احفظ الاتفاق والأسعار").click(); expect(card.get_by_text("مايزيدش عن خصم الصيدلية")).to_be_visible()
        card.get_by_label("منه للعميل %").fill(cus); expect(card.get_by_text("مايزيدش عن خصم الصيدلية")).to_have_count(0)
        if "النور" in name: shot(adm, "5-admin-terms", True)
        card.get_by_role("button", name="احفظ الاتفاق والأسعار").click(); expect(adm.get_by_text(f"اتحفظ اتفاق {name}", exact=False)).to_be_visible()
        card.get_by_role("button", name="قفل").click()
    adm.get_by_role("button", name="تجربة", exact=True).click(); expect(adm.get_by_text("السيستم بقى: تجربة")).to_be_visible()
    print("PASS management saves the agreement and turns the trial on")

    # the nurse
    nur.goto(BASE + "/nurse/visits", wait_until="networkidle"); nur.get_by_role("button", name="اكتب التقرير وقفّل الزيارة").click()
    nur.get_by_placeholder("120/80").fill("130/80"); nur.get_by_placeholder(re.compile("^عملت إيه")).fill("غيّرت على الجرح ومفيش التهاب.")
    nur.get_by_role("button", name="مستقرة", exact=True).click()
    nur.get_by_role("button", name="شاش معقم", exact=True).click(); nur.get_by_role("button", name="جوانتي كشف", exact=True).click()
    for _ in range(3): nur.get_by_role("button", name="زوّد شاش معقم").click()
    nur.get_by_label("مستلزمات ناقصة").scroll_into_view_if_needed(); shot(nur, "1-nurse")
    nur.get_by_role("button", name="احفظ التقرير وقفّل الزيارة").click(); expect(nur.get_by_text("التقرير اتحفظ", exact=False)).to_be_visible(timeout=15000)
    print("PASS the nurse asks for supplies in the report")

    # the family
    q("update supply_orders set total = total + 5, delivery_fee = delivery_fee + 5"); fam.goto(f"{BASE}/t/{tok}", wait_until="networkidle"); card = fam.get_by_label("المستلزمات", exact=True)
    expect(card.get_by_text("الإجمالي عند الاستلام")).to_be_visible()
    q("update supply_orders set total = total - 5, delivery_fee = delivery_fee - 5"); card.get_by_role("button", name=re.compile("^موافق")).click()
    expect(card.get_by_text("السعر اتغيّر", exact=False)).to_be_visible()      # the screen was old: looks again first
    expect(card.get_by_role("button", name="بـ 209 ج")).to_be_visible(); fam.reload(wait_until="networkidle"); card.scroll_into_view_if_needed(); shot(fam, "2-family")
    card.get_by_role("button", name=re.compile("^موافق")).click(); expect(card.get_by_text("مستنيين رد الصيدلية")).to_be_visible()
    print("PASS the family approves the price it sees")

    # the first pharmacy apologises, the family is asked again, the second one delivers
    link = lambda: f"{BASE}/pharmacy/" + q("select pharmacy_token from supply_orders")
    first = link(); pha.goto(first, wait_until="networkidle"); expect(pha.get_by_text("طلب مستلزمات جديد")).to_be_visible()
    assert "التسعين" not in pha.content() and "محمود" not in pha.content(); shot(pha, "3-pharmacy-new")
    pha.get_by_role("button", name="مش هنقدر").click(); pha.get_by_role("button", name="صنف مش موجود").click(); expect(pha.get_by_text("اتسجل اعتذاركم")).to_be_visible()
    pha.goto(first, wait_until="networkidle"); expect(pha.get_by_text("اللينك ده مابقاش شغال")).to_be_visible()
    fam.reload(wait_until="networkidle"); card.get_by_role("button", name=re.compile("^موافق")).click(); expect(card.get_by_text("مستنيين رد الصيدلية")).to_be_visible()
    pha.goto(link(), wait_until="networkidle"); pha.get_by_role("button", name="كله موجود، نقبل الطلب").click(); expect(pha.get_by_text("فيلا 12", exact=False)).to_be_visible()
    assert "محمود" not in pha.content() and "قرحة" not in pha.content(); shot(pha, "4-pharmacy-accepted")
    pha.get_by_role("button", name="الطلب خرج للتوصيل").click(); pha.get_by_role("button", name=re.compile("^وصل والعميل دفع")).click(); expect(pha.get_by_text("الطلب اتسلّم")).to_be_visible()
    assert "التسعين" not in pha.inner_text("body")
    print("PASS the pharmacy sees the address only between accepting and delivering")

    fam.reload(wait_until="networkidle"); fam.get_by_role("button", name="فيه مشكلة").click(); fam.get_by_label("إيه المشكلة؟").fill("ناقص علبة جوانتي"); fam.get_by_role("button", name="ابعت لرفيق هوم كير").click()
    expect(fam.get_by_text("وصلتنا المشكلة", exact=False)).to_be_visible()
    adm.goto(BASE + "/admin", wait_until="networkidle")
    for more in adm.get_by_role("button", name=re.compile("اعرض الباقي")).all(): more.click()       # the test data fills the list
    row = adm.locator(".a-q-row", has_text="مشكلة في المستلزمات"); expect(row).to_be_visible(); row.get_by_role("link", name="افتحها").click()
    adm.wait_for_url("**/admin/supplies"); expect(adm.get_by_text("ناقص علبة جوانتي", exact=False)).to_be_visible(); shot(adm, "6-admin-orders", True)
    adm.get_by_role("button", name="المشكلة اتحلت").click(); expect(adm.get_by_text("اتسجل إن المشكلة اتحلت", exact=False)).to_be_visible()
    mob = page(OWNER); mob.goto(BASE + "/admin/supplies", wait_until="networkidle"); shot(mob, "7-admin-phone")
    pha.goto(BASE + "/pharmacy/not-a-token", wait_until="networkidle"); expect(pha.get_by_text("اللينك ده مابقاش شغال")).to_be_visible()
    print("PASS a shortage reaches management and is closed")
    assert not errors, errors
    b.close()
