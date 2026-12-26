"""The three installable apps (customer, nurse, admin): manifest, install card on each kind of phone, and picking up a new version."""
import json, os, sys
from playwright.sync_api import sync_playwright
BASE = os.environ.get("E2E_BASE", "http://localhost:3100")
OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e"); os.makedirs(OUT, exist_ok=True)
APPS = {"customer": ("/", "/", "رفيق هوم كير"), "nurse": ("/nurse/login", "/nurse", "رفيق ممرض"), "admin": ("/admin/login", "/admin", "إدارة رفيق")}
# Chrome's offer, fired before React is up, which is when the real one usually comes
OFFER = """document.addEventListener('DOMContentLoaded', () => { const e = new Event('beforeinstallprompt', {cancelable: true});
  e.prompt = async () => { window.__prompted = true }; e.userChoice = Promise.resolve({outcome: 'accepted'}); window.dispatchEvent(e) })"""
bad = 0
gone = lambda page: page.locator(".install-card").count() == 0
def ok(c, name):
    global bad
    print("PASS" if c else "FAIL", name); bad += not c

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"]); android = {k: v for k, v in p.devices["Pixel 7"].items() if k != "default_browser_type"}; iphone = {k: v for k, v in p.devices["iPhone 13"].items() if k != "default_browser_type"}
    for app, (path, scope, name) in APPS.items():
        c = b.new_context(**android); g = c.new_page(); g.goto(BASE + path, wait_until="networkidle")
        cdp = c.new_cdp_session(g); m = cdp.send("Page.getAppManifest"); d = json.loads(m["data"])
        errs = [e["errorId"] for e in cdp.send("Page.getInstallabilityErrors")["installabilityErrors"] if e["errorId"] != "in-incognito"]
        ok(not m["errors"] and not errs and d["short_name"] == name and d["scope"] == scope and d["start_url"].startswith(scope), f"{app}: ملف التطبيق سليم وقابل للتثبيت {errs or ''}")
        ok(all(c.request.get(BASE + i["src"]).status == 200 for i in d["icons"]) and c.request.get(BASE + g.locator("link[rel=apple-touch-icon]").first.get_attribute("href")).status == 200, f"{app}: الأيقونات موجودة")
        ok(g.locator("meta[name=theme-color]").get_attribute("content") == d["theme_color"], f"{app}: لون الصفحة نفس لون التطبيق")
        card = g.locator(".install-card"); card.wait_for(timeout=6000)
        ok("⋮" in card.inner_text(), f"{app}: أندرويد من غير عرض من كروم: خطوات القايمة"); c.close()
        c = b.new_context(**android); c.add_init_script(OFFER); g = c.new_page(); g.goto(BASE + path, wait_until="networkidle")
        btn = g.locator(".install-card .btn-primary"); btn.wait_for(timeout=6000); g.screenshot(path=f"{OUT}/app-{app}.png")
        btn.scroll_into_view_if_needed(); g.screenshot(path=f"{OUT}/app-{app}-card.png"); btn.click(); g.wait_for_timeout(300)
        ok(g.evaluate("window.__prompted") is True and gone(g), f"{app}: زرار التثبيت بيفتح نافذة كروم ويختفي")
        g.reload(wait_until="networkidle"); g.wait_for_timeout(3500); ok(gone(g), f"{app}: الكارت مش بيرجع بعد التثبيت"); c.close()
        c = b.new_context(**iphone); g = c.new_page(); g.goto(BASE + path, wait_until="networkidle"); g.locator(".install-card").wait_for(timeout=6000)
        ok("المشاركة" in g.locator(".install-card").inner_text(), f"{app}: آيفون: خطوات المشاركة"); c.close()
    # a newer version comes out while the app sits in the background
    for typed in (False, True):
        c = b.new_context(**android); g = c.new_page(); v = {"v": "old"}
        g.route("**/api/version", lambda r: r.fulfill(json=v)); g.goto(BASE + "/nurse/login", wait_until="networkidle"); g.evaluate("window.__same = 1")
        if typed: g.fill("#email", "0100")
        g.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); g.wait_for_timeout(600); ok(g.evaluate("window.__same") == 1, "نفس النسخة: مفيش تحديث")
        v["v"] = "new"; g.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); g.wait_for_timeout(1500)
        ok((g.evaluate("window.__same") == 1) == typed, "نسخة جديدة: " + ("حد بيكتب، مش بنضيّع كلامه" if typed else "التطبيق حدّث نفسه")); c.close()
    b.close()
print(f"{bad} failed"); sys.exit(bool(bad))
