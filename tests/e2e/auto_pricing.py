"""The final price without management: a quick visit priced at booking, a shift priced from the patient's confirmed answers, a request from
the chat finished on the tracking page, and the table on the prices page. Same setup as flows.py. Screenshots: $E2E_OUT/pricing."""
import os, re, subprocess, sys, time
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, os.path.dirname(__file__))
from crawl import cookie_for, choose_for_me, BASE, BAD_TEXT

OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e") + "/pricing"; os.makedirs(OUT, exist_ok=True)
q = lambda sql: subprocess.check_output(["psql", "-X", "-tAq", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()
STAMP = str(int(time.time()))[-5:]
ADMIN = "00000000-0000-0000-0000-00000000000d"
q("""update settings set value='false' where key='price_review_required';
     update settings set value='{"help":0,"wheelchair":10,"bed":15,"heavy":10,"heavy_kg":90,"dementia":10}' where key='case_pricing'""")

try:
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
        errors = []
        def page(user=None, w=390, h=844):
            ctx = b.new_context(viewport={"width": w, "height": h}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=2)
            if user: ctx.add_cookies(cookie_for(user, "admin@test"))
            pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e))); return pg
        def shot(pg, n):
            pg.wait_for_timeout(300); m = BAD_TEXT.search(pg.inner_text("body")); assert not m, (n, m)
            assert not pg.evaluate("document.documentElement.scrollWidth > innerWidth + 2"), n + ": sideways scroll"
            pg.screenshot(path=f"{OUT}/{n}.png", full_page=True)
        press = lambda pg, n: pg.get_by_role("button", name=n, exact=True).click()
        money = lambda n: f"{int(float(n)):,}"
        fam, adm = page(), page(ADMIN, 1280, 900)

        def book(service, phone, answers):
            nxt = fam.get_by_role("button", name="التالي"); field = lambda label: fam.locator(f".field:has(> label:text-is('{label}')) input").first
            fam.goto(BASE + "/book", wait_until="networkidle"); fam.get_by_text(service, exact=True).first.click(); nxt.click()
            press(fam, "القاهرة"); fam.get_by_placeholder("مثلاً: مدينة نصر، المعادي، الدقي").fill("مدينة نصر")
            fam.get_by_placeholder("الحي، رقم العمارة", exact=False).fill("شارع عباس العقاد، عمارة 5، الدور 3"); nxt.click()
            field("اسم المريض").fill("الحاج فتحي"); press(fam, "لا"); answers(); nxt.click(); nxt.click(); choose_for_me(fam)
            field("اسمك").fill("سلوى"); fam.get_by_placeholder("01xxxxxxxxx").fill(phone); nxt.click()
            send = fam.get_by_role("button", name="ابعت الطلب", exact=True)
            fam.get_by_label("موافق على", exact=False).check(); expect(send).to_be_disabled()      # not before the details are confirmed
            fam.get_by_label("راجعت بيانات المريض", exact=False).check(); expect(send).to_be_enabled()
            shot(fam, "1-review-" + phone[-1]); send.click(); fam.wait_for_url("**/t/**", timeout=20000); fam.wait_for_load_state("networkidle")
            return fam.url.split("/t/")[1].split("?")[0]

        # a quick visit
        tok = book("غيار جروح", "0107" + STAMP + "71", lambda: None)
        total = q(f"select total from requests where track_token='{tok}' and price_auto and price_confirmed_at is not null"); assert total
        expect(fam.get_by_text(money(total), exact=False).first).to_be_visible(); expect(fam.get_by_text("حوّلت؟", exact=False).first).to_be_visible()
        shot(fam, "2-quick-price"); print("PASS a quick visit has its final price and can be paid at once")

        # a shift: in bed, 95 kg
        svc = q("select name_ar from services where kind='shift_12' and category='aide' and active order by id limit 1")
        def ill():
            press(fam, "ملازم السرير"); fam.get_by_label("الوزن التقريبي", exact=False).fill("95")
        tok = book(svc, "0107" + STAMP + "72", ill)
        base, total = q(f"select estimate_total||'|'||total from requests where track_token='{tok}'").split("|"); assert float(total) >= float(base) * 1.25
        expect(fam.get_by_text("السعر شامل: ملازم السرير (+15%)، الوزن ومحتاج حد يحركه (+10%)")).to_be_visible(); expect(fam.get_by_text(money(total), exact=False).first).to_be_visible()
        shot(fam, "3-shift-price"); print("PASS a shift is priced from the patient's details")

        # booked in the chat: no answers yet
        tok = q(f"""select public_book('سلوى','0107{STAMP}73','الحاجة نادية',70::smallint,'female','شارع مصدق عمارة 9',(select id from zones where name_ar='الجيزة'),
            (select id from services where kind='shift_12' and category='aide' and active order by id limit 1),now()+interval '20 days',false,null,null,null,null,null,true,'الدقي',null,null,null,null)->>'token'""")
        fam.goto(f"{BASE}/t/{tok}", wait_until="networkidle"); expect(fam.get_by_role("heading", name="كمّل بيانات المريض")).to_be_visible(); shot(fam, "4-waiting-for-details")
        press(fam, "ابدأ"); press(fam, "لا"); press(fam, "على كرسي متحرك"); fam.get_by_label("الوزن التقريبي", exact=False).fill("70")
        save = fam.get_by_role("button", name="احفظ", exact=True); expect(save).to_be_disabled(); fam.get_by_label("راجعت بيانات المريض", exact=False).check(); save.click()
        expect(fam.get_by_text("السعر شامل: على كرسي متحرك (+10%)")).to_be_visible(timeout=15000); shot(fam, "5-chat-priced"); print("PASS the link finishes a chat booking and shows the price")

        # the family lowers the price after seeing it
        before = q(f"select total from requests where track_token='{tok}'")
        press(fam, "عدّل"); press(fam, "بيمشي لوحده"); fam.get_by_label("راجعت بيانات المريض", exact=False).check(); save.click()
        expect(fam.get_by_text("بيانات المريض اتحفظت ✓")).to_be_visible(); assert q(f"select total from requests where track_token='{tok}'") == before
        print("PASS a change that lowers the price does not apply by itself")

        # the prices page
        adm.goto(BASE + "/admin/pricing", wait_until="networkidle"); box = adm.locator(".card", has=adm.get_by_text("التسعير الأوتوماتيك", exact=True)).last
        expect(box.get_by_text("شغال", exact=True)).to_be_visible(); box.get_by_label("ملازم السرير").fill("١٥٠"); press(adm, "احفظ الزيادات"); expect(box.get_by_text("من 0 لـ100", exact=False)).to_be_visible()
        box.get_by_label("ملازم السرير").fill("٢٠"); press(adm, "احفظ الزيادات"); expect(box.get_by_text("الزيادات اتحفظت", exact=False)).to_be_visible()
        assert q("select value->>'bed' from settings where key='case_pricing'") == "20"
        box.screenshot(path=f"{OUT}/6-prices-page.png")
        press(adm, "اقفل التسعير الأوتوماتيك"); expect(box.get_by_text("مقفول", exact=True)).to_be_visible(); assert q("select value from settings where key='price_review_required'") == "true"
        press(adm, "شغّل التسعير الأوتوماتيك"); expect(box.get_by_text("شغال", exact=True)).to_be_visible(); assert q("select value from settings where key='price_review_required'") == "false"
        print("PASS management changes the extras and turns it off and on")
        assert not errors, errors
finally:
    q("update settings set value='true' where key='price_review_required'")
