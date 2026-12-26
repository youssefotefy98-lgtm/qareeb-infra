"""Draws every brand file from the name in lib/site.ts: the logos, the three apps' icons, the browser icon,
the share picture (public/og.png) and the names inside the three app manifests and the notifications file (public/sw.js).
Run from app/ after changing BRAND:  python3 scripts/brand.py   (needs playwright pillow uharfbuzz fonttools brotli, and Chrome)

The mark is two companions under one roof: the family and the one who comes to help. Their bodies meet as one heart."""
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
INK, DEEP, HEART, ADMIN = "#11566A", "#0A3542", "#F2785C", "#1E293B"

# The mark, in a 120 x 120 box: the roof, two heads, and the heart in two halves.
ROOF = "M15 58L60 18L105 58"
LEFT, RIGHT = "M60 108C38 95 27 88 27 81C27 71 45 69 60 84Z", "M60 108C82 95 93 88 93 81C93 71 75 69 60 84Z"


def mark(line, heart):
    return (f'<path d="{ROOF}" fill="none" stroke="{line}" stroke-width="12" stroke-linejoin="round" stroke-linecap="round"/>'
            f'<circle cx="43" cy="60" r="10.5" fill="{line}"/><circle cx="77" cy="60" r="10.5" fill="{heart}"/>'
            f'<path d="{LEFT}" fill="{line}" stroke="{line}" stroke-width="3" stroke-linejoin="round"/>'
            f'<path d="{RIGHT}" fill="{heart}" stroke="{heart}" stroke-width="3" stroke-linejoin="round"/>')


# Text as shapes, so a logo looks the same on a phone that does not have the font.
FONT = root / "node_modules/@fontsource-variable/alexandria/files/alexandria-arabic-wght-normal.woff2"
_fonts = {}


def text(s, size, weight):
    """(svg path data, width) for a line whose baseline is y=0 and whose left edge is x=0"""
    key = (s.isascii(), weight)
    if key not in _fonts:
        f = instantiateVariableFont(TTFont(FONT.with_name(FONT.name.replace("arabic", "latin")) if s.isascii() else FONT), {"wght": weight}); f.flavor = None
        out = io.BytesIO(); f.save(out); _fonts[key] = hb.Font(hb.Face(out.getvalue()))
    font = _fonts[key]; k = size / font.face.upem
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


def logo(ink, heart, sub=None, line=None, lang="ar"):
    """The mark, then the first word of the name large with the rest under it; `line` is the descriptor below both.
    Arabic has the mark on the right, English on the left."""
    name = brand[lang]; first, _, rest = name.partition(" "); ltr = lang == "en"
    word, w = text(first, 72, 750)
    small, sw = text(rest or " ", 36, 550)
    k = min(1.2, w / sw) if rest else 1  # the second line is as wide as the first
    width, col = max(w, sw * k) + 128, max(w, sw * k)
    at = lambda one: 124 if ltr else 4 + col - one
    y1, y2 = (68, 120) if rest else (92, 0)
    body = (f'<path transform="translate({at(w):.2f} {y1})" d="{word}" fill="{ink}"/>'
            + (f'<path transform="translate({at(sw * k):.2f} {y2}) scale({k:.3f})" d="{small}" fill="{ink}"/>' if rest else "")
            + f'<g transform="translate({0 if ltr else col + 10:.2f} 6)">{mark(ink, heart)}</g>')
    height = 136
    if line:
        t, tw = text(line, 30, 450); s = (width - 8) / tw
        body += f'<path transform="translate(4 {140 + 28 * s:.2f}) scale({s:.3f})" d="{t}" fill="{sub}"/>'; height = 140 + 42 * s
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width:.0f} {height:.0f}" width="{width * 2:.0f}" height="{height * 2:.0f}" role="img">'
            f'<title>{name}</title>{body}</svg>\n')


def square(inner):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 6 112 112" width="256" height="256">{inner}</svg>\n'


PLUS = f'<circle r="78" fill="#fff"/><path d="M0-34V34M-34 0H34" stroke="{INK}" stroke-width="24" stroke-linecap="round"/>'
GAUGE = (f'<circle r="78" fill="#fff"/><path d="M-40 18A40 40 0 0 1 40 18" fill="none" stroke="{ADMIN}" stroke-width="18" stroke-linecap="round"/>'
         f'<path d="M0 18 20-8" stroke="{HEART}" stroke-width="18" stroke-linecap="round"/>')


def icon(bg, badge="", rounded=True, scale=3.3):
    """512 px app icon. Not rounded = the phone cuts the shape itself, so everything stays in the middle 80%."""
    at = 410 if rounded else 356
    b = f'<g transform="translate({at} {at}) scale({1 if rounded else .7})">{badge}</g>' if badge else ""
    dx, dy = (-22, -18) if badge else (0, 0)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><rect width="512" height="512" rx="{120 if rounded else 0}" fill="{bg}"/>'
            f'<g transform="translate({256 + dx} {256 + dy}) scale({scale}) translate(-60 -62)">{mark("#FFFFFF", HEART)}</g>{b}</svg>\n')


for name, svg in {
    "logo-mark.svg": square(mark(INK, HEART)),
    "logo-mark-white.svg": square(mark("#FFFFFF", HEART)),
    "logo.svg": logo(INK, HEART),
    "logo-white.svg": logo("#FFFFFF", HEART),
    "logo-full.svg": logo(INK, HEART, "#52636A", brand["descriptor"]),
    "logo-full-white.svg": logo("#FFFFFF", HEART, "#FFFFFF", brand["descriptor"]),
    "logo-full-mono.svg": logo("#10232A", "#10232A", "#10232A", brand["descriptor"]),
    "logo-en.svg": logo(INK, HEART, lang="en"),
    "logo-en-white.svg": logo("#FFFFFF", HEART, lang="en"),
    "logo-en-full.svg": logo(INK, HEART, "#4B5F67", brand["descriptorEn"], "en"),
    "logo-en-full-white.svg": logo("#FFFFFF", HEART, "#FFFFFF", brand["descriptorEn"], "en"),
    "icon.svg": icon(INK),
}.items():
    (pub / name).write_text(svg)

b64 = lambda p: base64.b64encode(p.read_bytes()).decode()
fonts = "".join(f"@font-face{{font-family:A;font-weight:100 900;src:url(data:font/woff2;base64,{b64(FONT.with_name(f'alexandria-{n}-wght-normal.woff2'))});unicode-range:{r}}}"
                for n, r in (("arabic", "U+0600-06FF,U+200C-200E"), ("latin", "U+0000-00FF")))
share = f"""<style>{fonts}html{{overflow:hidden}}body{{margin:0;width:1200px;height:630px;background:#FFF6F1;font-family:A;direction:rtl;color:{DEEP};position:relative;overflow:hidden}}
.in{{padding:92px 80px 0;width:700px}}.in img{{height:176px;display:block}}h1{{font-size:56px;line-height:1.35;margin:58px 0 18px;font-weight:800}}
p{{font-size:28px;margin:0;color:#52636A}}.s{{position:absolute;left:0;top:0;width:340px;height:630px;background:{INK};border-radius:0 200px 200px 0;display:grid;place-items:center}}</style>
<div class="in"><img src="data:image/svg+xml;base64,{b64(pub / 'logo-full.svg')}"><h1>تمريض منزلي تطمّن له</h1><p>القاهرة والجيزة · السعر قبل الدفع · تقرير بعد كل زيارة</p></div>
<div class="s"><img width="230" src="data:image/svg+xml;base64,{b64(pub / 'logo-mark-white.svg')}"></div>"""

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])

    def png(svg, size):
        g = b.new_page(viewport={"width": size, "height": size})
        g.set_content(f"<style>body{{margin:0}}svg{{display:block;width:{size}px;height:{size}px}}</style>{svg}")
        out = g.screenshot(omit_background=True); g.close()
        return out

    for app, bg, badge in (("customer", INK, ""), ("nurse", DEEP, PLUS), ("admin", ADMIN, GAUGE)):
        for size in (192, 512):
            (pub / f"icons/{app}-any-{size}.png").write_bytes(png(icon(bg, badge), size))
        (pub / f"icons/{app}-maskable-512.png").write_bytes(png(icon(bg, badge, False, 2.55), 512))
        (pub / f"icons/{app}-apple-180.png").write_bytes(png(icon(bg, badge, False, 2.55 if badge else 2.9), 180))
    ico = [Image.open(io.BytesIO(png(icon(INK, scale=3.9), s))).convert("RGBA") for s in (256, 48, 32, 16)]
    ico[0].save(root / "app/favicon.ico", append_images=ico[1:], sizes=[i.size for i in ico])
    g = b.new_page(viewport={"width": 1200, "height": 630}); g.set_content(share)
    g.evaluate("document.fonts.ready"); g.wait_for_timeout(400); g.screenshot(path=str(pub / "og.png")); b.close()

ar, short = brand["ar"], brand["short"]
for file, name, short, about, color in (("manifest", f"{ar}: {brand['descriptor']}", ar, None, INK),
                                        ("nurse", f"{ar} للممرضين", f"{short} ممرض", None, DEEP),
                                        ("admin", f"إدارة {ar}", f"إدارة {short}", f"لوحة إدارة {ar}", None)):
    path = pub / f"{file}.webmanifest"
    m = json.loads(path.read_text()); m["name"], m["short_name"] = name, short
    if about: m["description"] = about
    if color: m["theme_color"] = color
    path.write_text(json.dumps(m, ensure_ascii=False, indent=2) + "\n")
sw = pub / "sw.js"
sw.write_text(re.sub(r'const NAME = "[^"]*"', f'const NAME = "{ar}"', sw.read_text()))
print("brand files drawn for", ar)
