"""Draws every brand file from the name in lib/site.ts: the logos, the three apps' icons, the browser icon,
the share picture (public/og.png) and the names inside the three app manifests and the notifications file (public/sw.js).
Run from app/ after changing BRAND:  python3 scripts/brand.py   (needs playwright pillow uharfbuzz fonttools brotli, and Chrome)

The mark is the letter waw drawn as a house with a heart inside. When the name starts with a waw, the mark IS that letter in the
logo. With any other name the mark stands beside the whole name, so a new name still works, but the mark deserves a new look then."""
import base64, io, json, pathlib, re
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent
pub = root / "public"
src = (root / "lib/site.ts").read_text()
brand = dict(re.findall(r'(\w+): "([^"]+)"', re.search(r"BRAND = \{(.*?)\};", src, re.S).group(1)))
TEAL, DEEP, HEART, ADMIN = "#0B7A6B", "#064E43", "#F28A4B", "#1E293B"

# The mark, in a 120 x 120 box: walls and roof, then the tail of the waw. The floor sits on y=80.
HOUSE = "M90 74H45Q33 74 33 62V43L64 17L95 43V64C95 92 70 107 26 107"
HEART_D = "M0 10C-7 5.4-12 1.2-12-3.8-12-7.4-9.3-10-6-10-3.5-10-1.3-8.7 0-6.5 1.3-8.7 3.5-10 6-10 9.3-10 12-7.4 12-3.8 12 1.2 7 5.4 0 10Z"


def mark(line, heart):
    return (f'<path d="{HOUSE}" fill="none" stroke="{line}" stroke-width="12" stroke-linejoin="round" stroke-linecap="round"/>'
            f'<path transform="translate(64 51.5) scale(1.2)" d="{HEART_D}" fill="{heart}"/>')


# Text as shapes, so a logo looks the same on a phone that does not have the font.
FONT = root / "node_modules/@fontsource-variable/alexandria/files/alexandria-arabic-wght-normal.woff2"
_fonts = {}


def text(s, size, weight):
    """(svg path data, width) for a line whose baseline is y=0 and whose left edge is x=0"""
    if weight not in _fonts:
        f = instantiateVariableFont(TTFont(FONT), {"wght": weight}); f.flavor = None
        out = io.BytesIO(); f.save(out); _fonts[weight] = hb.Font(hb.Face(out.getvalue()))
    font = _fonts[weight]; k = size / font.face.upem
    buf = hb.Buffer(); buf.add_str(s); buf.guess_segment_properties(); hb.shape(font, buf)
    d, x = [], 0
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        ox, oy = x + pos.x_offset, pos.y_offset
        pt = lambda a, b: f"{(a + ox) * k:.2f} {-(b + oy) * k:.2f}"
        fn = hb.DrawFuncs()
        fn.set_move_to_func(lambda a, b, _: d.append("M" + pt(a, b)))
        fn.set_line_to_func(lambda a, b, _: d.append("L" + pt(a, b)))
        fn.set_quadratic_to_func(lambda a, b, c, e, _: d.append(f"Q{pt(a, b)} {pt(c, e)}"))
        fn.set_cubic_to_func(lambda a, b, c, e, f, g, _: d.append(f"C{pt(a, b)} {pt(c, e)} {pt(f, g)}"))
        fn.set_close_path_func(lambda _: d.append("Z"))
        font.draw_glyph(info.codepoint, fn, None)
        x += pos.x_advance
    return "".join(d), x * k


def logo(ink, heart, sub=None, line=None):
    """The name, with its first letter drawn as the house; `line` is the descriptor under it"""
    joined = brand["ar"].startswith("و")
    word, w = text(brand["ar"][1:] if joined else brand["ar"], 90, 700)
    gap = -11 if joined else 4  # the tail of the waw tucks under the next letter, as in writing
    width, height = w + gap + 104, 116
    top = min(8, 78 + min(float(y) for y in re.findall(r" (-?[\d.]+)", word)))  # the dots may stand above the roof
    body = f'<path transform="translate(0 80)" d="{word}" fill="{ink}"/><g transform="translate({w + gap:.2f} 0)">{mark(ink, heart)}</g>'
    if line:
        t, tw = text(line, 30, 500); s = min(1.25, (width - 4) / tw)
        body += f'<path transform="translate({width - tw * s - 2:.2f} 152) scale({s:.3f})" d="{t}" fill="{sub}"/>'; height = 168
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 {top:.0f} {width:.0f} {height - top:.0f}" width="{width * 2:.0f}" height="{(height - top) * 2:.0f}" role="img">'
            f'<title>{brand["ar"]}</title>{body}</svg>\n')


def square(inner):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 5 112 112" width="256" height="256">{inner}</svg>\n'


PLUS = f'<circle r="78" fill="#fff"/><path d="M0-34V34M-34 0H34" stroke="{TEAL}" stroke-width="24" stroke-linecap="round"/>'
GAUGE = (f'<circle r="78" fill="#fff"/><path d="M-40 18A40 40 0 0 1 40 18" fill="none" stroke="{ADMIN}" stroke-width="18" stroke-linecap="round"/>'
         f'<path d="M0 18 20-8" stroke="{HEART}" stroke-width="18" stroke-linecap="round"/>')


def icon(bg, badge="", rounded=True, scale=3.3):
    """512 px app icon. Not rounded = the phone cuts the shape itself, so everything stays in the middle 80%."""
    at = 410 if rounded else 356
    b = f'<g transform="translate({at} {at}) scale({1 if rounded else .7})">{badge}</g>' if badge else ""
    dx, dy = (-22, -18) if badge else (0, 0)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><rect width="512" height="512" rx="{120 if rounded else 0}" fill="{bg}"/>'
            f'<g transform="translate({256 + dx} {256 + dy}) scale({scale}) translate(-60.5 -61.5)">{mark("#FFFFFF", HEART)}</g>{b}</svg>\n')


for name, svg in {
    "logo-mark.svg": square(mark(TEAL, HEART)),
    "logo-mark-white.svg": square(mark("#FFFFFF", HEART)),
    "logo.svg": logo(TEAL, HEART),
    "logo-white.svg": logo("#FFFFFF", HEART),
    "logo-full.svg": logo(TEAL, HEART, "#4F5F5C", brand["descriptor"]),
    "logo-full-white.svg": logo("#FFFFFF", HEART, "#FFFFFF", brand["descriptor"]),
    "logo-full-mono.svg": logo("#0E1A18", "#0E1A18", "#0E1A18", brand["descriptor"]),
    "icon.svg": icon(TEAL),
}.items():
    (pub / name).write_text(svg)

b64 = lambda p: base64.b64encode(p.read_bytes()).decode()
fonts = "".join(f"@font-face{{font-family:A;font-weight:100 900;src:url(data:font/woff2;base64,{b64(FONT.with_name(f'alexandria-{n}-wght-normal.woff2'))});unicode-range:{r}}}"
                for n, r in (("arabic", "U+0600-06FF,U+200C-200E"), ("latin", "U+0000-00FF")))
share = f"""<style>{fonts}html{{overflow:hidden}}body{{margin:0;width:1200px;height:630px;background:#FBF7F1;font-family:A;direction:rtl;color:{DEEP};position:relative;overflow:hidden}}
.in{{padding:92px 80px 0;width:700px}}.in img{{height:176px;display:block}}h1{{font-size:56px;line-height:1.35;margin:58px 0 18px;font-weight:800}}
p{{font-size:28px;margin:0;color:#4F5F5C}}.s{{position:absolute;left:0;top:0;width:340px;height:630px;background:{TEAL};border-radius:0 200px 200px 0;display:grid;place-items:center}}</style>
<div class="in"><img src="data:image/svg+xml;base64,{b64(pub / 'logo-full.svg')}"><h1>تمريض منزلي تطمّن له</h1><p>القاهرة والجيزة · السعر قبل الدفع · تقرير بعد كل زيارة</p></div>
<div class="s"><img width="230" src="data:image/svg+xml;base64,{b64(pub / 'logo-mark-white.svg')}"></div>"""

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])

    def png(svg, size):
        g = b.new_page(viewport={"width": size, "height": size})
        g.set_content(f"<style>body{{margin:0}}svg{{display:block;width:{size}px;height:{size}px}}</style>{svg}")
        out = g.screenshot(omit_background=True); g.close()
        return out

    for app, bg, badge in (("customer", TEAL, ""), ("nurse", DEEP, PLUS), ("admin", ADMIN, GAUGE)):
        for size in (192, 512):
            (pub / f"icons/{app}-any-{size}.png").write_bytes(png(icon(bg, badge), size))
        (pub / f"icons/{app}-maskable-512.png").write_bytes(png(icon(bg, badge, False, 2.55), 512))
        (pub / f"icons/{app}-apple-180.png").write_bytes(png(icon(bg, badge, False, 2.55 if badge else 2.9), 180))
    ico = [Image.open(io.BytesIO(png(icon(TEAL, scale=3.9), s))).convert("RGBA") for s in (256, 48, 32, 16)]
    ico[0].save(root / "app/favicon.ico", append_images=ico[1:], sizes=[i.size for i in ico])
    g = b.new_page(viewport={"width": 1200, "height": 630}); g.set_content(share)
    g.evaluate("document.fonts.ready"); g.wait_for_timeout(400); g.screenshot(path=str(pub / "og.png")); b.close()

ar = brand["ar"]
for file, name, short, about, color in (("manifest", f"{ar}: {brand['descriptor']}", ar, None, TEAL),
                                        ("nurse", f"{ar} للممرضين", f"{ar} ممرض", None, DEEP),
                                        ("admin", f"إدارة {ar}", f"إدارة {ar}", f"لوحة إدارة {ar}", None)):
    path = pub / f"{file}.webmanifest"
    m = json.loads(path.read_text()); m["name"], m["short_name"] = name, short
    if about: m["description"] = about
    if color: m["theme_color"] = color
    path.write_text(json.dumps(m, ensure_ascii=False, indent=2) + "\n")
sw = pub / "sw.js"
sw.write_text(re.sub(r'const NAME = "[^"]*"', f'const NAME = "{ar}"', sw.read_text()))
print("brand files drawn for", ar)
