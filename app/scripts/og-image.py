"""Draws public/og.png (1200x630), the picture shown when a page is shared on WhatsApp or Facebook.
Run from app/ after changing the name: python3 scripts/og-image.py   (needs playwright and Chrome)"""
import base64, pathlib, re
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
brand = re.search(r'BRAND = \{ ar: "([^"]+)"', (root / "lib/site.ts").read_text()).group(1)
b64 = lambda p: base64.b64encode(p.read_bytes()).decode()
fonts = "".join(f"@font-face{{font-family:A;font-weight:100 900;src:url(data:font/woff2;base64,{b64(f)});unicode-range:{r}}}"
                for f, r in ((root / "node_modules/@fontsource-variable/alexandria/files/alexandria-arabic-wght-normal.woff2", "U+0600-06FF,U+200C-200E"),
                             (root / "node_modules/@fontsource-variable/alexandria/files/alexandria-latin-wght-normal.woff2", "U+0000-00FF")))
html = f"""<style>{fonts}html{{overflow:hidden}}body{{margin:0;width:1200px;height:630px;background:#FBF7F1;font-family:A;direction:rtl;color:#064E43;position:relative;overflow:hidden}}
.in{{padding:145px 80px 0;width:700px}}.b{{display:flex;align-items:center;gap:18px;font-size:46px;font-weight:800}}h1{{font-size:58px;line-height:1.35;margin:56px 0 22px;font-weight:800}}
p{{font-size:28px;margin:0;color:#4F5F5C}}.s{{position:absolute;left:0;top:0;width:340px;height:630px;background:#087F6B;border-radius:0 200px 200px 0;display:grid;place-items:center}}
.s div{{background:#fff;width:230px;height:230px;border-radius:64px;display:grid;place-items:center;}}</style>
<div class="in"><div class="b">{brand}</div><h1>تمريض منزلي تطمّن له</h1><p>القاهرة والجيزة · السعر قبل الدفع · تقرير بعد كل زيارة</p></div>
<div class="s"><div><img width="170" src="data:image/svg+xml;base64,{b64(root / 'public/logo-mark.svg')}"></div></div>"""
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"]); g = b.new_page(viewport={"width": 1200, "height": 630})
    g.set_content(html); g.evaluate("document.fonts.ready"); g.wait_for_timeout(400); g.screenshot(path=str(root / "public/og.png")); b.close()
