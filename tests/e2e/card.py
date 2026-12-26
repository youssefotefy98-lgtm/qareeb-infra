"""Paying by card, from the family's page to the refund, with a local stand-in for PayTabs (never the real one):
turn cards on -> price -> refused card -> first part paid -> the rest paid -> repeated callback -> forged callback -> nurse sees no client amounts
-> management gives the money back. Needs the app started with PAYTABS_URL=http://127.0.0.1:8099, PAYTABS_PROFILE_ID=1
and PAYTABS_SERVER_KEY=test-key. Leaves cards off."""
import os, sys, json, hmac, hashlib, re, threading, time, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
OUT = os.environ.get("E2E_OUT", "/tmp/qareeb-e2e")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from crawl import cookie_for, BASE, q
from playwright.sync_api import sync_playwright, expect
KEY, STAMP = "test-key", time.time_ns(); os.makedirs(OUT + "/card", exist_ok=True)
trans, sent = [], []          # what "PayTabs" holds, and everything we sent it

class PayTabs(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def out(self, code, body, ctype="application/json"):
        b = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):         # the hosted page: two buttons
        if not self.path.startswith("/page"): return self.out(404, {})
        o = parse_qs(urlparse(self.path).query)["order"][0]
        r = next(x for x in sent if x.get("cart_id") == o)
        self.out(200, f'<meta charset=utf-8><h1>صفحة دفع تجريبية</h1><p>{r["cart_amount"]} {r["cart_currency"]}</p><form method=post action="/pay?order={o}"><button name=s value=D>ارفض</button><button name=s value=A>ادفع</button></form>'.encode(), "text/html")
    def do_POST(self):
        raw = self.rfile.read(int(self.headers.get("Content-Length") or 0)); path = urlparse(self.path)
        if path.path == "/pay":
            o = parse_qs(path.query)["order"][0]; s = parse_qs(raw.decode())["s"][0]
            r = next(x for x in sent if x.get("cart_id") == o)
            trans.append(dict(tran_ref=f"TST{STAMP}{len(trans)+1}", tran_type="Sale", cart_id=o, cart_amount=f'{r["cart_amount"]:.2f}', cart_currency="EGP", payment_result=dict(response_status=s, response_message="Test")))
            return self.out(200, f'<form id=f method=post action="{r["return"]}"><input name=cartId value="{o}"></form><script>f.submit()</script>'.encode(), "text/html")
        if self.headers.get("authorization") != KEY: return self.out(401, {"message": "bad key"})
        b = json.loads(raw)
        if path.path == "/payment/query": return self.out(200, [t for t in trans if t["cart_id"] == b["cart_id"]])
        sent.append(b)
        if b["tran_type"] == "refund":
            t = dict(tran_ref=f"RF{STAMP}{len(trans)+1}", tran_type="Refund", cart_id=b["cart_id"], cart_amount=str(b["cart_amount"]), cart_currency="EGP", payment_result=dict(response_status="A"))
            trans.append(t); return self.out(200, t)
        self.out(200, {"tran_ref": "NEW", "redirect_url": f'http://127.0.0.1:8099/page?order={b["cart_id"]}'})

srv = ThreadingHTTPServer(("127.0.0.1", 8099), PayTabs); threading.Thread(target=srv.serve_forever, daemon=True).start()

def callback(t, key=KEY):
    raw = json.dumps(t).encode()
    r = urllib.request.Request(BASE + "/api/card/callback", data=raw, headers={"signature": hmac.new(key.encode(), raw, hashlib.sha256).hexdigest(), "Content-Type": "application/json"})
    try: return urllib.request.urlopen(r).status
    except urllib.error.HTTPError as e: return e.code

def ok(name): print("PASS", name, flush=True)
ADMIN, MONA = ("00000000-0000-0000-0000-00000000000d", "admin@test"), ("00000000-0000-0000-0000-0000000000b1", "n1@test")
q("update settings set value='false' where key='card_on'")
q("insert into availability (nurse_id, day, quick, quick_slots) values ('10000000-0000-0000-0000-000000000001', ((now() + interval '25 days') at time zone 'Africa/Cairo')::date, true, '{morning,evening,night}') on conflict (nurse_id, day) do update set quick = true, quick_slots = excluded.quick_slots")   # she is asked by herself
if __name__ == "__main__":
  try:
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
        phone = dict(viewport={"width": 390, "height": 844}, locale="ar-EG", timezone_id="Africa/Cairo")
        actx = b.new_context(viewport={"width": 1366, "height": 900}, locale="ar-EG", timezone_id="Africa/Cairo"); actx.add_cookies(cookie_for(*ADMIN)); adm = actx.new_page()
        adm.goto(BASE + "/admin/pricing", wait_until="networkidle")
        adm.get_by_role("button", name="شغّل الفيزا").click(); expect(adm.get_by_text("الفيزا اشتغلت", exact=False)).to_be_visible()
        adm.get_by_text("الدفع قبل الخدمة").scroll_into_view_if_needed(); adm.screenshot(path=OUT + "/card/1-admin-switch.png")
        ok("الإدارة تشغّل الفيزا من صفحة الأسعار")

        tok = q("select public_book('أسرة تجربة','01066660001','مريض تجربة الفيزا',70::smallint,'female','شارع التحرير',(select id from zones where name_ar='القاهرة'),3::smallint,now()+interval '25 days',false,null,null,null,null,null,true,'الدقي',30.05,31.24,null,null)->>'token'")
        rid = q(f"select id from requests where track_token='{tok}'")
        q(f"select set_config('request.jwt.claim.sub','{ADMIN[0]}',false); select set_request_price('{rid}', 450, null)")
        fam = b.new_context(**phone).new_page()
        fam.goto(f"{BASE}/t/{tok}", wait_until="networkidle")
        expect(fam.get_by_role("button", name=re.compile("100.*بالفيزا"))).to_be_visible()
        body = fam.inner_text("body"); assert "عربون" not in body and "إنستاباي" not in body and "لو لغيت، فلوسك بترجع إزاي؟" in body, body
        fam.screenshot(path=OUT + "/card/2-family-pay.png", full_page=True)
        fam.get_by_role("button", name=re.compile("بالفيزا")).click(); fam.get_by_role("button", name="ارفض", exact=True).click()
        expect(fam.get_by_text("الدفع ماتمش", exact=False)).to_be_visible(timeout=15000); assert q(f"select paid_amount from requests where id='{rid}'") == "0.00"
        fam.screenshot(path=OUT + "/card/3-family-refused.png", full_page=True); ok("كارت مرفوض: رسالة واضحة ومفيش حاجة اتسجلت")
        fam.get_by_role("button", name=re.compile("بالفيزا")).click(); fam.get_by_role("button", name="ادفع", exact=True).click(); fam.wait_for_url(re.compile("card=done"), timeout=15000)
        expect(fam.get_by_text("✓ الدفع تم", exact=False)).to_be_visible(timeout=15000); assert q(f"select payment_status from requests where id='{rid}'") == "deposit_paid"
        fam.screenshot(path=OUT + "/card/4-family-paid.png", full_page=True); ok("الأسرة تدفع دفعة التأكيد بالفيزا")
        assert not re.search("مريض|تجربة|01066660001|غيار", json.dumps(sent, ensure_ascii=False)), sent; ok("شركة الدفع بيوصلها رقم الطلب والمبلغ بس")
        done = trans[-1]
        assert callback(done) == 200 and callback(done) == 200 and q(f"select count(*) from payments where request_id='{rid}'") == "1"; ok("نفس الإشعار مرتين: دفعة واحدة")
        assert callback(done, "wrong") == 401; ok("إشعار مزوّر مرفوض")

        # the nurse: everything her app downloads, not only what it shows
        q(f"select set_config('request.jwt.claim.sub','{MONA[0]}',false); select respond_offer((select id from offers where request_id='{rid}' and nurse_id='10000000-0000-0000-0000-000000000001'), true)")
        q(f"select set_config('request.jwt.claim.sub','{ADMIN[0]}',false); select confirm_move((select id from offers where request_id='{rid}' and status='accepted'))")
        q(f"update visits set starts_at=now()+interval '26 hours', ends_at=now()+interval '27 hours' where request_id='{rid}'")
        nctx = b.new_context(**phone); nctx.add_cookies(cookie_for(*MONA)); nur = nctx.new_page(); got = []
        nur.on("response", lambda r: got.append(r) if "/rest/v1/" in r.url else None)
        nur.goto(BASE + "/nurse/visits", wait_until="networkidle")
        mine = next(v for r in got if "my_visits" in r.url for v in r.json() if v["request_code"] == int(q(f"select code from requests where id='{rid}'")))
        assert not [k for k in mine if re.search("left|total|paid|deposit|price", k)] and not {450, 350} & set(v for v in mine.values() if isinstance(v, (int, float))), mine
        assert not re.search(r"\b450\b", nur.inner_text("body"))
        nur.screenshot(path=OUT + "/card/5-nurse-visit.png", full_page=True); ok("تطبيق الممرضة مابيوصلوش حساب العميل")
        fam.goto(f"{BASE}/t/{tok}", wait_until="networkidle"); fam.get_by_role("button", name=re.compile("350.*بالفيزا")).click(); fam.get_by_role("button", name="ادفع", exact=True).click(); fam.wait_for_url(re.compile("card=done"), timeout=15000)
        assert q(f"select payment_status from requests where id='{rid}'") == "paid"; done = trans[-1]; ok("الأسرة تدفع الباقي بالفيزا")

        # management gives it back
        q(f"select set_config('request.jwt.claim.sub','{ADMIN[0]}',false); select cancel_request('{rid}', 'customer', 'تجربة')")
        adm.goto(BASE + "/admin/requests", wait_until="networkidle")
        r = adm.evaluate("""async (a) => { const r = await fetch('/api/admin/card', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(a)}); return [r.status, await r.json()] }""", {"request": rid, "amount": 350})
        assert r[0] == 200, r; assert sent[-1]["tran_type"] == "refund" and sent[-1]["tran_ref"] == done["tran_ref"]
        assert q(f"select sum(amount) from payments where request_id='{rid}' and kind='refund'") == "350.00"; ok("الإدارة ترجّع المبلغ على نفس الكارت")
        r = nur.evaluate("""async (a) => (await fetch('/api/admin/card', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(a)})).status""", {"request": rid, "amount": 1})
        assert r in (401, 403, 404), r; ok("الممرضة ماتقدرش ترجّع فلوس")
        b.close()
  finally:
    q("update settings set value='false' where key='card_on'")
