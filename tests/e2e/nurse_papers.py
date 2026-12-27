"""The papers that prove a nurse is licensed: she uploads them, management covers the private details, the family opens the covered copy.
Same local setup as flows.py. Screenshots: $E2E_OUT/papers."""
import io, os, re, subprocess, sys, time, urllib.error, urllib.request
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, os.path.dirname(__file__))
from crawl import cookie_for, BASE, BAD_TEXT

OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e") + "/papers"; os.makedirs(OUT, exist_ok=True)
q = lambda sql: subprocess.check_output(["psql", "-X", "-tAq", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()
STAMP = str(int(time.time()))[-5:]
MONA, ADMIN = "00000000-0000-0000-0000-0000000000b1", "00000000-0000-0000-0000-00000000000d"
nid = q(f"select id from nurses where profile_id='{MONA}'")
q("update offers set status='withdrawn' where status in ('sent','accepted'); update visits set status='cancelled' where status not in ('completed','cancelled'); delete from public_form_hits; delete from availability; delete from nurse_presence")
q(f"delete from nurse_documents where nurse_id='{nid}'; update nurses set status='approved', docs_status='approved', category='specialist', full_name='منى السيد', license_expires_on=current_date+400, criminal_waived_until=null where id='{nid}'")
q(f"insert into availability (nurse_id, day, quick, quick_slots) select '{nid}', d::date, true, '{{morning,evening,night}}' from generate_series(current_date, current_date+3, interval '1 day') d; insert into nurse_presence (nurse_id, confirmed_at) values ('{nid}', now())")

def paper(title):
    im = Image.new("RGB", (1200, 760), "#F4EFE2"); d = ImageDraw.Draw(im)
    d.rectangle((30, 30, 1170, 730), outline="#8A6D3B", width=6); d.text((80, 90), title, fill="#333", font_size=60)
    d.text((80, 300), "Name: TEST NURSE", fill="#333", font_size=44); d.rectangle((60, 480, 1140, 640), fill="#D00000"); d.text((90, 530), "ID 29001010000000", fill="white", font_size=60)
    b = io.BytesIO(); im.save(b, "JPEG", quality=92); return {"name": "p.jpg", "mimeType": "image/jpeg", "buffer": b.getvalue()}

def status(url):
    try: return urllib.request.urlopen(url).status
    except urllib.error.HTTPError as e: return e.code

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"]); errors = []
    phone = dict(viewport={"width": 390, "height": 844}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=2)
    def page(user=None, **kw):
        c = b.new_context(**{**phone, **kw})
        if user: c.add_cookies(cookie_for(user, "x@test"))
        g = c.new_page(); g.on("pageerror", lambda e: errors.append(str(e))); return g
    def shot(g, n, full=False):
        g.wait_for_timeout(400); m = BAD_TEXT.search(g.inner_text("body")); assert not m, (n, m)
        assert not g.evaluate("document.documentElement.scrollWidth > innerWidth + 2"), n + ": sideways scroll"
        g.screenshot(path=f"{OUT}/{n}.png", full_page=full)
    mona, adm, fam = page(MONA), page(ADMIN, viewport={"width": 1366, "height": 900}), page()

    # already approved, and asked for the photos families see
    mona.goto(BASE + "/nurse", wait_until="networkidle"); mona.get_by_role("link", name=re.compile("ارفع: .*ترخيص مزاولة المهنة")).click(); mona.wait_for_url(re.compile("account"))
    for label, title in (("ترخيص مزاولة المهنة", "PRACTICE LICENCE"), ("كارنيه النقابة", "SYNDICATE CARD"), ("المؤهل الدراسي", "QUALIFICATION")):
        row = mona.locator("#docs .row-between", has_text=label); row.locator("input[type=file]").set_input_files(paper(title)); expect(row.get_by_text("✓ اترفعت")).to_be_visible()
    mona.locator("#docs").scroll_into_view_if_needed(); shot(mona, "1-nurse")
    mona.goto(BASE + "/nurse", wait_until="networkidle"); expect(mona.get_by_text("ارفع: ", exact=False)).to_have_count(0)
    print("PASS an approved nurse is asked for the missing papers and uploads them")

    # management covers the number, then shows it
    adm.goto(BASE + "/admin", wait_until="networkidle"); expect(adm.get_by_text("ورق ممرض محتاج يتجهز للعميل").first).to_be_visible()
    adm.goto(BASE + f"/admin/nurses?docs={nid}", wait_until="networkidle"); rows = adm.locator(".paper-row"); expect(rows).to_have_count(3)
    for i in range(2):
        adm.locator(".paper-row").nth(i).get_by_role("button", name="جهّزها واعرضها").click(); c = adm.locator(".cover canvas"); expect(c).to_be_visible(); c.scroll_into_view_if_needed(); adm.wait_for_timeout(300)
        save = adm.get_by_role("button", name="اعرضها للعميل"); expect(save).to_be_disabled(); r = c.bounding_box()
        adm.mouse.move(r["x"] + r["width"] * .03, r["y"] + r["height"] * .6); adm.mouse.down(); adm.mouse.move(r["x"] + r["width"] * .5, r["y"] + r["height"] * .7); adm.mouse.move(r["x"] + r["width"] * .97, r["y"] + r["height"] * .87); adm.mouse.up()
        if not i: shot(adm, "2-admin-cover")
        adm.get_by_text("راجعت الصورة", exact=False).click(); save.click(); expect(adm.get_by_text("ظاهرة للعميل")).to_have_count(i + 1)
    adm.get_by_label("ملاحظة للممرض", exact=False).or_(adm.get_by_placeholder(re.compile("صورة الكارنيه مش واضحة"))).first.fill("الصورة مقصوصة"); adm.get_by_role("button", name="اطلب صورة تانية").click()
    expect(adm.get_by_text("مستنيين صورة جديدة")).to_be_visible(); shot(adm, "3-admin-list")
    mona.reload(wait_until="networkidle"); expect(mona.get_by_text("ارفع: المؤهل الدراسي")).to_be_visible()
    print("PASS management covers, shows, and asks for another photo")

    # the family: marks while choosing, the papers after the yes
    fam.goto(BASE + "/book", wait_until="networkidle"); nxt = fam.get_by_role("button", name="التالي")
    fam.get_by_role("button", name=re.compile("^غيار جروح")).click(); nxt.click()
    fam.get_by_role("button", name="القاهرة").click(); fam.get_by_placeholder("مثلاً: مدينة نصر، المعادي، الدقي").fill("الدقي"); fam.get_by_placeholder(re.compile("الحي، رقم العمارة")).fill("شارع التحرير، عمارة 5"); nxt.click()
    fam.locator(".field", has_text="اسم المريض").locator("input").first.fill("الحاج محمود"); fam.get_by_role("button", name="لا", exact=True).click(); nxt.click(); nxt.click()
    card = fam.get_by_role("radio", name=re.compile("منى")); expect(card).to_contain_text("✓ راجعنا: ترخيص مزاولة المهنة، كارنيه النقابة"); card.click(); shot(fam, "4-family-choose", True); nxt.click()
    fam.locator(".field", has_text="اسمك").locator("input").first.fill("أم أحمد"); fam.get_by_placeholder("01xxxxxxxxx").first.fill(f"010777{STAMP}"); nxt.click()
    fam.get_by_role("checkbox").last.check(); fam.get_by_role("button", name="ابعت الطلب").click(); fam.wait_for_url(re.compile("/t/")); expect(fam.get_by_text("اخترت منى")).to_be_visible()
    tok = fam.url.split("/t/")[1].split("?")[0]; doc = q(f"select id from nurse_documents where nurse_id='{nid}' and kind='license'"); url = f"{BASE}/api/paper?t={tok}&d={doc}"
    expect(fam.locator(".papers")).to_have_count(0); assert status(url) == 404
    mona.reload(wait_until="networkidle"); mona.get_by_role("button", name=re.compile("^(أيوه، )?متاحة")).first.click(); expect(mona.get_by_text("اتسجلت موافقتك", exact=False)).to_be_visible()
    fam.reload(wait_until="networkidle"); links = fam.locator(".papers a"); expect(links).to_have_count(2); shot(fam, "5-family-papers", True)
    raw = urllib.request.urlopen(BASE + links.first.get_attribute("href")).read(); open(f"{OUT}/6-paper.jpg", "wb").write(raw); im = Image.open(io.BytesIO(raw)).convert("RGB"); w, h = im.size
    red = sum(1 for x in range(0, w, 4) for y in range(0, h, 4) if im.getpixel((x, y))[0] > 170 and im.getpixel((x, y))[1] < 60); assert red == 0, red
    assert status(f"{BASE}/api/paper?t={nid}&d={doc}") == 404
    q(f"update requests set status='cancelled' where track_token='{tok}'"); assert status(url) == 404
    print("PASS only this family opens the papers, covered, and only while the request is running")
    assert not errors, errors
    b.close()
