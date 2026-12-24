# Turns Blackseam's 5 x 7 letters (FONT_5X7 in games/blackseam/art.js) into a web font for its menus, and puts it into the
# game's stylesheet. Development only: run it again after changing a letter.
#
#   pip install fonttools brotli
#   python3 dev/art/blackseam-font.py
import base64
import io
import json
import os
import re
import subprocess

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
CSS = os.path.join(ROOT, 'games/blackseam/style.css')
js = f"globalThis.window=globalThis;globalThis.WorkGames={{}};require({json.dumps(os.path.join(ROOT, 'games/blackseam/art.js'))});console.log(JSON.stringify(WorkGames.blackseam.art.FONT_5X7))"
font = json.loads(subprocess.run(['node', '-e', js], capture_output=True, text=True, check=True).stdout)
# Column bytes, bit 0 = top row: the letters the menus need and the game does not
font.update({
    '\u2019': font["'"], '\u2018': font["'"], '\u00b7': [0, 0, 8, 0, 0], '\u2013': [0, 8, 8, 8, 0], '\u2014': [8, 8, 8, 8, 8], '\u00d7': [0x22, 0x14, 8, 0x14, 0x22],
    '&': [0x36, 0x49, 0x55, 0x22, 0x50], ';': [0, 0x56, 0x36, 0, 0], '\u2191': [4, 2, 0x7F, 2, 4], '\u2193': [0x10, 0x20, 0x7F, 0x20, 0x10],
    '\u2190': [8, 0x1C, 0x2A, 8, 8], '\u2192': [8, 8, 0x2A, 0x1C, 8],
})
for a in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ':
    font[a.lower()] = font[a]

# The game sets its letters on a grid; here a narrow one takes less room, except digits, so times stay in line
for ch, cols in list(font.items()):
    used = [i for i, col in enumerate(cols) if col]
    if used and not ch.isdigit():
        font[ch] = cols[used[0]:used[-1] + 1]

PX = 100  # a pixel of the letter; eight of them are the height of a line
order, cmap, shapes, widths = ['.notdef'], {}, {'.notdef': TTGlyphPen(None).glyph()}, {'.notdef': (600, 0)}
for ch, cols in font.items():
    name = f'u{ord(ch):04X}'
    pen = TTGlyphPen(None)
    for y in range(7):
        x = 0
        while x < len(cols):
            if not cols[x] >> y & 1:
                x += 1
                continue
            end = x
            while end < len(cols) and cols[end] >> y & 1:
                end += 1
            top, bottom = (7 - y) * PX, (6 - y) * PX
            pen.moveTo((x * PX, bottom))
            for p in ((x * PX, top), (end * PX, top), (end * PX, bottom)):
                pen.lineTo(p)
            pen.closePath()
            x = end
    order.append(name)
    cmap[ord(ch)] = name
    shapes[name] = pen.glyph()
    widths[name] = ((4 if ch == ' ' else len(cols) + 1) * PX, 0)
fb = FontBuilder(8 * PX, isTTF=True)
fb.setupGlyphOrder(order)
fb.setupCharacterMap(cmap)
fb.setupGlyf(shapes)
fb.setupHorizontalMetrics(widths)
fb.setupHorizontalHeader(ascent=700, descent=-100)
fb.setupNameTable({'familyName': 'Blackseam', 'styleName': 'Regular'})
fb.setupOS2(sTypoAscender=700, sTypoDescender=-100, usWinAscent=700, usWinDescent=100)
fb.setupPost()
fb.font.flavor = 'woff2'
out = io.BytesIO()
fb.save(out)
rule = f"@font-face {{\n  font-family: 'Blackseam';\n  src: url(data:font/woff2;base64,{base64.b64encode(out.getvalue()).decode()}) format('woff2');\n}}"
css = open(CSS).read()
css = re.sub(r"@font-face \{\n  font-family: 'Blackseam'.*?\n\}", lambda m: rule, css, flags=re.S)
if rule not in css:
    raise SystemExit("style.css has no @font-face rule for 'Blackseam' to fill in")
open(CSS, 'w').write(css)
print(len(out.getvalue()), 'bytes,', len(font), 'characters')
