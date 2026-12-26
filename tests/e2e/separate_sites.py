"""Customer, nurse and management open side by side in one browser: a refresh must stay on the same site.
Build with NEXT_PUBLIC_SITE_URL=http://care.localhost:3100, NEXT_PUBLIC_NURSE_URL=http://nurse.localhost:3100,
NEXT_PUBLIC_ADMIN_URL=http://admin.localhost:3100. With E2E_ONE_ADDRESS=http://localhost:3101 it runs the refresh check
on a build that serves all three from one address (that is the bug this split fixes)."""
import os, sys
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
ONE = os.environ.get("E2E_ONE_ADDRESS")
CARE, NURSE, ADMIN = [ONE] * 3 if ONE else [f"http://{s}.localhost:3100" for s in ("care", "nurse", "admin")]
OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e"); os.makedirs(OUT, exist_ok=True)
bad = 0
def ok(c, name, got=""):
    global bad
    print("PASS" if c else "FAIL", name, "" if c else got, flush=True); bad += not c
def signin(pg, base, app, email):
    pg.goto(f"{base}/{app}/login", wait_until="networkidle"); pg.fill("#email", email); pg.fill("#password", "x"); pg.click("form button")

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
    c = b.new_context(viewport={"width": 1100, "height": 800}, locale="ar-EG", timezone_id="Africa/Cairo")
    adm, nur, cus = c.new_page(), c.new_page(), c.new_page()
    signin(adm, ADMIN, "admin", "admin@test"); adm.wait_for_url("**/admin"); adm.goto(ADMIN + "/admin/requests", wait_until="networkidle")
    signin(nur, NURSE, "nurse", "n1@test"); nur.wait_for_url("**/nurse", timeout=15000)
    cus.goto(CARE + "/abroad", wait_until="networkidle")
    for n in (1, 2):
        for pg, name, want in ((adm, "الإدارة", ADMIN + "/admin/requests"), (nur, "الممرض", NURSE + "/nurse"), (cus, "العميل", CARE + "/abroad")):
            pg.reload(wait_until="networkidle"); ok(pg.url == want, f"refresh {n}: {name} فضل مكانه", f"راح على {pg.url}")
    if not ONE:
        adm.screenshot(path=f"{OUT}/sites-admin.png"); nur.screenshot(path=f"{OUT}/sites-nurse.png"); cus.screenshot(path=f"{OUT}/sites-customer.png")
        hosts = {k["domain"] for k in c.cookies() if "auth-token" in k["name"]}
        ok(hosts == {"admin.localhost", "nurse.localhost"}, "كل موقع ليه دخول لوحده، ومفيش دخول على موقع العميل", str(hosts))
        # *.localhost names resolve inside Chrome only, so plain requests go to localhost with the site's Host
        r = lambda u: c.request.get("http://localhost:3100" + u.split(":3100", 1)[1], headers={"Host": urlparse(u).netloc}, max_redirects=0)
        for path in ("/admin", "/admin/requests", "/admin/login", "/api/admin/staff"):
            ok(r(CARE + path).status == 404 and r(NURSE + path).status == 404, f"{path} مش موجودة بره عنوان الإدارة")
        for path, to in (("/t/abc?new=1", CARE), ("/join/abc", CARE), ("/go/zz", CARE), ("/?source=app", CARE), ("/nurse/visits", NURSE)):
            x = r(ADMIN + path); ok(x.status == 307 and x.headers["location"] == to + path, f"اللينك القديم {path} بيوصل", str(x.headers.get("location")))
        ok(r(ADMIN + "/admin/login").headers.get("x-robots-tag") == "noindex" and "x-robots-tag" not in r(CARE + "/").headers, "الإدارة بره البحث، والعميل جواه")
        # signing out of one leaves the other
        nur.goto(NURSE + "/nurse/account", wait_until="networkidle"); nur.get_by_role("button", name="خروج").click(); nur.wait_for_url("**/nurse/login")
        adm.reload(wait_until="networkidle"); ok(adm.url == ADMIN + "/admin/requests", "خروج الممرض مايخرّجش الإدارة", adm.url)
        # the wrong account on an address: no session is kept, and a link to the right one
        for base, app, email, right in ((ADMIN, "admin", "n1@test", NURSE + "/nurse/login"), (NURSE, "nurse", "admin@test", ADMIN + "/admin/login")):
            c2 = b.new_context(viewport={"width": 390, "height": 800}); g = c2.new_page(); signin(g, base, app, email)
            a = g.locator(".alert a"); a.wait_for(timeout=10000); g.wait_for_timeout(500)
            ok(a.get_attribute("href") == right and not [k for k in c2.cookies() if "auth-token" in k["name"] and k["value"]], f"حساب غلط على دخول {app}: بيتقاله الصح ومفيش دخول بيتسجل")
            g.screenshot(path=f"{OUT}/sites-wrong-{app}.png"); c2.close()
        # a wrong password still says so
        g = b.new_context().new_page(); g.goto(ADMIN + "/admin/login", wait_until="networkidle"); g.fill("#email", "admin@test"); g.fill("#password", "wrong"); g.click("form button")
        g.locator(".alert-danger").wait_for(timeout=10000); ok(True, "باسورد غلط: رسالة واضحة")
    b.close()
print(f"{bad} failed"); sys.exit(bool(bad))
