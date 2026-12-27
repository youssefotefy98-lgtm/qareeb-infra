"""The marketing page, tracked links, and where a customer came from. Same local setup as flows.py; PUSH_SECRET=test-secret.
Screenshots: $E2E_OUT/marketing."""
import json, os, re, subprocess, sys, time, urllib.request, urllib.error
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, os.path.dirname(__file__))
from crawl import cookie_for, choose_for_me, BASE

OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e") + "/marketing"; os.makedirs(OUT, exist_ok=True)
CHROME = {"executable_path": os.environ["E2E_CHROME"]} if os.environ.get("E2E_CHROME") else {"channel": "chrome"}
q = lambda sql: subprocess.check_output(["psql", "-X", "-tAq", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()
STAMP = str(int(time.time()))[-6:]
ADMIN, NURSE = "00000000-0000-0000-0000-00000000000d", "00000000-0000-0000-0000-0000000000b1"
UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36"
q("""delete from marketing_clicks; delete from marketing_spend; delete from marketing_chats; update requests set came_channel=null, came_code=null, came_said=null, came_by=null;
  update marketing_posts set status='idea', checked_at=null, planned_on=null; delete from marketing_posts where source_key is null or source_key like 'e2e-%'; delete from marketing_actions; delete from marketing_links where code='e2e-group'""")

class Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a): return None
def http(path, body=None, method=None, **h):
    r = urllib.request.Request(BASE + path, data=json.dumps(body).encode() if body is not None else None, method=method, headers={"User-Agent": UA, "Content-Type": "application/json", **{k.replace("_", "-"): v for k, v in h.items()}})
    try: x = urllib.request.build_opener(Stay).open(r, timeout=30)
    except urllib.error.HTTPError as e: x = e
    return x.status, x.headers.get("Location"), x.read().decode()
clicks = lambda c: int(q(f"select coalesce(sum(n),0) from marketing_clicks where code='{c}'"))

# ---- links ----
assert http("/go/fb")[:2] == (302, "/?s=fb") and clicks("fb") == 1
assert http("/go/FB")[1] == "/?s=fb" and clicks("fb") == 2
assert http("/go/abroad")[1] == "/abroad?s=abroad"
for bot in ["facebookexternalhit/1.1", "WhatsApp/2.24 A", "TelegramBot (like TwitterBot)"]: assert http("/go/fb", User_Agent=bot)[1] == "/"
http("/go/fb", method="HEAD"); assert clicks("fb") == 2, "previews are not visitors"
assert http("/go/nothing-here")[:2] == (302, "/")
wa = http("/go/ad-hospital")[1]; print("  whatsapp link:", wa[:60])
assert (wa.startswith("https://wa.me/") and "ad-hospital" in wa) or wa == "/?s=ad-hospital"
print("PASS links count visitors only, and never leave our pages or our WhatsApp")

# ---- n8n saves the week ----
week = {"posts": [{"key": "e2e-1", "kind": "post", "title": "فكرة من الأداة", "body": "كلام الفكرة", "medical": False}],
        "actions": [{"key": "e2e-a", "title": "اطلب تقييمات من أول العملاء", "action": "ابعت لينك التقييم لكل عميل بعد أول زيارة ناجحة.", "evidence": "تقييمات منافس على جوجل زادت من 16 لـ 26.", "url": "https://maps.google.com/"}]}
assert http("/api/marketing/week", week)[0] == 403
s, _, b = http("/api/marketing/week", week, x_qareeb_secret="test-secret"); assert s == 200 and json.loads(b)["posts"] == 1, b
print("PASS the weekly tool saves drafts and steps, with the secret only")

# ---- WhatsApp: the code is remembered and never reaches the bot ----
http("/api/bot", {"channel": "whatsapp", "session": f"2010{STAMP}77", "phone": f"2010{STAMP}77", "text": "السلام عليكم (كود ad-hospital)"}, x_qareeb_secret="test-secret")
assert q(f"select code from marketing_chats where phone='010{STAMP}77'") == "ad-hospital"
assert q("select count(*) from bot_sessions where data::text like '%ad-hospital%'") == "0"
print("PASS a WhatsApp chat from an ad is remembered")

with sync_playwright() as p:
    b = p.chromium.launch(args=["--no-sandbox"], **CHROME); expect.set_options(timeout=8000)
    phone = dict(viewport={"width": 390, "height": 844}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=2, user_agent=UA)
    desk = dict(viewport={"width": 1366, "height": 900}, locale="ar-EG", timezone_id="Africa/Cairo", device_scale_factor=2, permissions=["clipboard-read", "clipboard-write"])
    errors = []
    def page(user=None, kw=phone):
        ctx = b.new_context(**kw)
        if user: ctx.add_cookies(cookie_for(user, "x@test"))
        pg = ctx.new_page(); pg.set_default_timeout(10000); pg.on("pageerror", lambda e: errors.append(str(e))); return pg
    def shot(pg, n, full=False): pg.wait_for_timeout(300); pg.screenshot(path=f"{OUT}/{n}.png", full_page=full)

    def book(pg, num, said=None, asked=True):
        nxt = pg.get_by_role("button", name="التالي")
        pg.get_by_role("button", name=re.compile("^غيار")).first.click(); nxt.click()
        pg.get_by_role("button", name="القاهرة", exact=True).click(); pg.get_by_placeholder(re.compile("مدينة نصر")).fill("المعادي"); pg.get_by_placeholder(re.compile("رقم العمارة")).fill("شارع 9 عمارة 12 الدور 3"); nxt.click()
        pg.locator("input.input:visible").first.fill("الحاج أحمد"); pg.get_by_role("button", name="لا", exact=True).click(); nxt.click(); nxt.click(); choose_for_me(pg)
        ins = pg.locator("input.input:visible"); ins.nth(0).fill("عميل تجربة"); ins.nth(1).fill(num)
        ask = pg.get_by_label("عرفتنا منين؟ (اختياري)"); assert (ask.count() == 1) == asked
        if said: ask.scroll_into_view_if_needed(); ask.select_option(label=said); shot(pg, "1-ask")
        nxt.click(); pg.get_by_role("checkbox").check(); pg.get_by_role("button", name="ابعت الطلب").click(); pg.wait_for_url(re.compile("/t/"))
        tok = re.search(r"/t/([0-9a-f-]+)", pg.url).group(1); pg.wait_for_timeout(800)
        return q(f"select coalesce(came_channel,'-')||'/'||coalesce(came_code,'-')||'/'||coalesce(came_by,'-') from requests where track_token='{tok}'"), tok

    # ---- a visitor from a link books later from another page ----
    v = page(); v.goto(BASE + "/go/groups", wait_until="networkidle"); assert "s=" not in v.url, v.url
    v.goto(BASE + "/book", wait_until="networkidle")
    got, linked = book(v, f"011{STAMP}01", asked=False); assert got == "group/groups/link", got
    v = page(); v.goto(BASE + "/book", wait_until="networkidle")
    got, _ = book(v, f"011{STAMP}02", "من حد أعرفه"); assert got == "friend/-/said", got
    v = page(); v.goto(BASE + "/book?fbclid=x", wait_until="networkidle")
    got, _ = book(v, f"011{STAMP}03"); assert got == "facebook/-/auto", got
    v = page(); v.goto(BASE + "/book", wait_until="networkidle")
    got, none = book(v, f"011{STAMP}04"); assert got == "-/-/-", got
    v = page(); v.goto(BASE + "/book", wait_until="networkidle")
    got, _ = book(v, f"010{STAMP}77"); assert got == "fb_ads/ad-hospital/link", got
    print("PASS every booking keeps where it came from: link, answer, page, WhatsApp ad, or unknown")

    # ---- the management page ----
    a = page(ADMIN, desk); a.goto(BASE + "/admin/marketing", wait_until="networkidle")
    expect(a.get_by_role("heading", name="الأسبوع 1: الثقة")).to_be_visible(); expect(a.get_by_text("فكرة من الأداة")).to_be_visible(); shot(a, "2-content"); shot(a, "2-content-full", True)
    a.get_by_role("button", name=re.compile("قرح الفراش")).click(); d = a.get_by_role("dialog")
    expect(d.get_by_role("button", name="جاهز للنشر")).to_have_count(0); shot(a, "3-medical")
    d.get_by_role("button", name=re.compile("راجعت المعلومة")).click(); d.get_by_role("button", name="جاهز للنشر").click()
    expect(d.get_by_role("button", name="أنا نزّلته")).to_be_visible()
    d.get_by_label("الكلام", exact=True).fill("كلام طبي جديد " + STAMP); d.get_by_role("button", name="احفظ").click()
    expect(d.get_by_role("button", name=re.compile("راجعت المعلومة"))).to_be_visible()
    a.keyboard.press("Escape"); expect(d).to_have_count(0)
    a.get_by_role("button", name=re.compile("4 حاجات تعملهم")).click(); d.get_by_role("button", name="انسخ الكلام").click()
    assert "كارنيه النقابة" in a.evaluate("navigator.clipboard.readText()")
    d.get_by_role("button", name="انسخ اللينك").click(); a.wait_for_timeout(200); assert a.evaluate("navigator.clipboard.readText()").endswith("/go/fb")
    d.get_by_role("button", name="جاهز للنشر").click(); shot(a, "4-ready"); d.get_by_role("button", name="أنا نزّلته").click(); expect(d.get_by_role("heading", name="اتنشر", exact=True)).to_be_visible()
    a.keyboard.press("Escape")
    a.get_by_role("button", name=re.compile("رسالة لدكتور")).click(); d.get_by_role("button", name="جاهز للنشر").click()
    expect(d.get_by_role("alert")).to_contain_text("قوسين"); a.keyboard.press("Escape")
    a.get_by_label(re.compile("اختار أول سبت")).fill("2031-01-05"); a.get_by_role("button", name="حط المواعيد").click(); expect(a.get_by_text("اختار سبت", exact=False).last).to_be_visible()
    a.get_by_label(re.compile("اختار أول سبت")).fill("2031-01-04"); a.get_by_role("button", name="حط المواعيد").click(); expect(a.get_by_role("button", name="شيل المواعيد")).to_be_visible(); shot(a, "5-dates")
    a.get_by_role("button", name="شيل المواعيد").click(); expect(a.get_by_role("button", name="شيل المواعيد")).to_have_count(0)
    a.get_by_role("button", name="بوست جديد").click(); d.get_by_label("العنوان (ليك إنت)").fill("بوست بإيدي"); d.get_by_label("الكلام", exact=True).fill("كلام"); d.get_by_role("button", name="احفظ").click()
    expect(d.get_by_role("button", name="جاهز للنشر")).to_be_visible(); a.keyboard.press("Escape")
    print("PASS content: medical check, edit, copy, ready, published by hand, dates, new post")

    q(f"update requests set status='completed', company_amount=120 where track_token='{linked}' or came_code='ad-hospital'")
    a.get_by_role("tab", name="العملاء منين").click(); expect(a.get_by_role("heading", name="العملاء عرفونا منين")).to_be_visible()
    a.get_by_role("button", name="سجّل صرف").click(); a.get_by_label("اتصرف على إيه؟").select_option("link:ad-hospital"); a.get_by_label("المبلغ بالجنيه").fill("250"); a.get_by_role("button", name="احفظ الصرف").click()
    row = a.get_by_role("row", name=re.compile("ad-hospital")); expect(row).to_contain_text("كمّل فيه")
    a.get_by_role("button", name="سجّل صرف").click(); a.get_by_label("اتصرف على إيه؟").select_option("link:ad-elder"); a.get_by_label("المبلغ بالجنيه").fill("1000"); a.get_by_role("button", name="احفظ الصرف").click()
    expect(a.get_by_role("row", name=re.compile("ad-elder"))).to_contain_text("وقّفه: صرف كتير")
    a.get_by_role("button", name="لينك جديد").click(); a.get_by_label("هتحطه فين؟").fill("جروب التجربة"); a.get_by_label("اسم قصير بالإنجليزي").fill("e2e-group"); a.get_by_role("button", name="اعمل اللينك").click()
    expect(a.get_by_role("row", name=re.compile("e2e-group"))).to_be_visible()
    code = q(f"select code from requests where track_token='{none}'")
    more = a.get_by_role("button", name=re.compile("اعرض الباقي"))
    if more.count(): more.click()
    a.get_by_label(f"مصدر طلب {code}").select_option("maps"); expect(a.get_by_label(f"مصدر طلب {code}")).to_have_count(0)
    assert q(f"select came_channel||'/'||came_by from requests where code={code}") == "maps/staff"
    shot(a, "6-sources", True)
    print("PASS sources: spend, verdicts, a new link, and naming an unknown request")
    a.get_by_role("tab", name="خطوات من المنافسين").click(); expect(a.get_by_text("16 لـ 26")).to_be_visible(); shot(a, "7-steps")
    a.get_by_role("button", name="اتعملت").click(); expect(a.get_by_text("مفيش خطوات مفتوحة", exact=False)).to_be_visible()

    m = page(ADMIN)
    for i, t in enumerate(["posts", "sources", "steps"]):
        m.goto(BASE + "/admin/marketing?tab=" + t, wait_until="networkidle"); shot(m, f"8-phone-{t}")
        assert m.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "sideways scrolling on " + t
    m.goto(BASE + "/admin/marketing", wait_until="networkidle"); m.get_by_role("button", name=re.compile("خارجين من المستشفى بكرة")).click(); shot(m, "9-phone-post")
    n = page(NURSE); n.goto(BASE + "/admin/marketing", wait_until="networkidle"); assert "/admin/marketing" not in n.url
    print("PASS phone screens fit, and a nurse cannot open the page")
    b.close()
    assert not errors, errors
print("ALL PASS")
