"""Visits every page of the three apps as each role, on phone and desktop, against the real local API.
Reports: JS errors, console errors, failed API calls, broken text, sideways scrolling, empty pages."""
import os
OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e")
os.makedirs(OUT + "/shots", exist_ok=True); os.makedirs(OUT + "/flow", exist_ok=True)
import sys, json, base64, time, re, subprocess
from playwright.sync_api import sync_playwright

BASE = "http://localhost:3100"
JWT = lambda *a: subprocess.check_output(["python3", os.path.join(os.path.dirname(os.path.abspath(__file__)), "jwt.py"), *a]).decode().strip()
q = lambda sql: subprocess.check_output(["psql", "-X", "-tA", "-h", "/tmp/pg", "-p", "5544", "-U", "postgres", "-d", "qareeb_e2e", "-c", sql]).decode().strip()

def cookie_for(uid, email):
    tok = JWT("authenticated", uid, email)
    sess = {"access_token": tok, "token_type": "bearer", "expires_in": 604800, "expires_at": int(time.time()) + 604800, "refresh_token": "r",
            "user": {"id": uid, "aud": "authenticated", "role": "authenticated", "email": email, "app_metadata": {}, "user_metadata": {}, "created_at": "2026-01-01T00:00:00Z"}}
    val = "base64-" + base64.b64encode(json.dumps(sess).encode()).decode().replace("+", "-").replace("/", "_").rstrip("=")
    return [{"name": "sb-localhost-auth-token", "value": val, "domain": "localhost", "path": "/"}]

def choose_for_me(pg):
    """The booking step where the family picks a provider: leave it to us, or go on when nobody is free"""
    pg.get_by_text("بنشوف مين متاح", exact=False).wait_for(state="hidden")
    me = pg.get_by_role("radio", name=re.compile("اختاروا لي إنتم")); none = pg.get_by_text("محدش مأكد إنه متاح", exact=False)
    me.or_(none).first.wait_for()
    if me.count(): me.click()
    pg.get_by_role("button", name="التالي").click()

track_open = q("select track_token from requests where price_confirmed_at is null and status <> 'cancelled' order by created_at desc limit 1")
track_pkg = q("select track_token from requests where package_id is not null and status in ('confirmed','in_progress') limit 1")
track_cancel = q("select track_token from requests where status = 'cancelled' limit 1")
track_done = q("select track_token from requests where status = 'completed' limit 1") or track_pkg
apply_tok = q("select token from applicants where stage = 'screening' order by created_at desc limit 1")
areas = ["nasr-city", "haram", "sheikh-zayed"]
services = ["injections-iv", "wound-care", "patient-care-aide", "icu-at-home", "nebulizer", "ryle-tube"]

ROLES = {
    "visitor": (None, ["/", "/book", "/packages", "/after-hospital", "/abroad", "/standards", "/guides", "/guides/home-nursing-cost", "/guides/nurse-or-aide", "/join", "/terms", "/privacy", "/login", "/llms.txt", "/sitemap.xml",
                       *[f"/services/{s}" for s in services], *[f"/areas/{a}" for a in areas],
                       f"/t/{track_open}", f"/t/{track_pkg}", f"/t/{track_cancel}", f"/t/{track_done}", f"/join/{apply_tok}",
                       "/admin", "/nurse", "/nurse/login", "/admin/login"]),
    "nurse": (("00000000-0000-0000-0000-0000000000b1", "n1@test"),
              ["/nurse", "/nurse/visits", "/nurse/availability", "/nurse/account", "/nurse/points", "/nurse/contract", "/admin"]),
    "admin": (("00000000-0000-0000-0000-00000000000d", "admin@test"),
              ["/admin", "/admin/requests", "/admin/roster", "/admin/live", "/admin/customers", "/admin/reports", "/admin/availability", "/admin/nurses", "/admin/reviews",
               "/admin/hiring", "/admin/partners", "/admin/supplies", "/admin/marketing", "/admin/marketing?tab=sources", "/admin/marketing?tab=steps", "/admin/finance", "/admin/pricing", "/admin/promos", "/admin/team", "/admin/team-care", "/admin/activity", "/nurse"]),
    "owner": (("00000000-0000-0000-0000-00000000000a", "owner@test"), ["/admin/team", "/admin/activity"]),
}
BAD_TEXT = re.compile(r"\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date|\bnull\b(?! *ج)|Application error|\{\w+\}|Unhandled Runtime Error")
IGNORE = re.compile(r"realtime|websocket|favicon|Download the React DevTools|serviceWorker|push|/storage/v1/object/public")

def run(only=None):
    problems = []; shots = []
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
        for role, (user, paths) in ROLES.items():
            if only and role != only: continue
            for vp, (w, h) in {"phone": (390, 844), "desktop": (1366, 900)}.items():
                ctx = b.new_context(viewport={"width": w, "height": h}, locale="ar-EG", timezone_id="Africa/Cairo")
                if user: ctx.add_cookies(cookie_for(*user))
                pg = ctx.new_page()
                for path in paths:
                    errs = []
                    pg.on("pageerror", lambda e, errs=errs: errs.append("JS: " + str(e)[:200]))
                    pg.on("console", lambda m, errs=errs: m.type == "error" and not IGNORE.search(m.text) and errs.append("console: " + m.text[:200]))
                    pg.on("response", lambda r, errs=errs: r.status >= 400 and not IGNORE.search(r.url) and errs.append(f"HTTP {r.status} {r.request.method} {r.url.replace(BASE, '')[:140]}"))
                    try:
                        resp = pg.goto(BASE + path, wait_until="networkidle", timeout=45000)
                        pg.wait_for_timeout(700)
                    except Exception as e:
                        problems.append((role, vp, path, ["load failed: " + str(e)[:150]])); print("FAIL load", path); pg.close(); pg = ctx.new_page(); continue
                    final = pg.url.replace(BASE, "")
                    body = pg.inner_text("body") if not path.endswith((".txt", ".xml")) else pg.content()
                    if path.endswith((".txt", ".xml")):
                        if re.search(r"\d{2,5} ?(ج\b|جنيه)", body): errs.append("price shown in " + path)
                    else:
                        m = BAD_TEXT.search(body)
                        if m: errs.append(f"broken text '{m.group(0)}': …{body[max(0, m.start() - 60):m.end() + 40]}…".replace("\n", " "))
                        if len(body.strip()) < 40: errs.append("page almost empty")
                        over = pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
                        if over > 2: errs.append(f"sideways scroll {over}px")
                        if role == "visitor" and re.search(r"\d{3,5} ?ج\b", body) and not path.startswith("/t/"):
                            errs.append("price visible to visitor: " + re.search(r".{30}\d{3,5} ?ج.{0,10}", body).group(0).replace("\n", " "))
                    status = resp.status if resp else 0
                    if status >= 400: errs.append(f"page HTTP {status}")
                    name = f"{role}-{vp}-{path.strip('/').replace('/', '_')[:40] or 'home'}.png"
                    if vp == "phone" and not path.endswith((".txt", ".xml")):
                        pg.screenshot(path=f"{OUT}/shots/{name}", full_page=True); shots.append(name)
                    tag = f"→ {final}" if final.split("?")[0] != path else ""
                    print(f"{'FAIL' if errs else 'ok  '} [{role}/{vp}] {path} {tag}", flush=True)
                    for e in dict.fromkeys(errs): print("      " + e, flush=True)
                    if errs: problems.append((role, vp, path, list(dict.fromkeys(errs))))
                    pg.close(); pg = ctx.new_page()
                ctx.close()
        b.close()
    print(f"\n{len(problems)} page(s) with problems")
    return problems

if __name__ == "__main__":
    run(sys.argv[1] if len(sys.argv) > 1 else None)
