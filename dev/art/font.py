# Packs a font into a stylesheet, cut down to the characters the games use, because a page opened
# from disk can't load web fonts. Development only.
#
#   pip install fonttools brotli
#   npm pack @fontsource/shrikhand && tar xzf fontsource-shrikhand-*.tgz
#   python3 dev/art/font.py package/files/shrikhand-latin-400-normal.woff2 "Poster" 400
#
# It prints an @font-face rule. Put the font's licence file beside the stylesheet that uses it.
# A fourth argument keeps only those characters, to mix two fonts under one name ("0123456789").
import base64
import io
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

path, family, weight = sys.argv[1:4]
only = sys.argv[4] if len(sys.argv) > 4 else ''
font = TTFont(path)
options = subset.Options(layout_features=['kern', 'liga', 'tnum'], flavor='woff2')
cut = subset.Subsetter(options)
EVERYTHING = [*range(0x20, 0x7F), 0xB7, 0xD7, 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2026]
cut.populate(unicodes=[ord(c) for c in only] or EVERYTHING)
cut.subset(font)
out = io.BytesIO()
font.flavor = 'woff2'
font.save(out)
span = f'  unicode-range: {", ".join(f"U+{ord(c):X}" for c in only)};\n' if only else ''
data = base64.b64encode(out.getvalue()).decode()
print(f'@font-face {{\n  font-family: "{family}";\n  font-weight: {weight};\n  font-display: block;\n{span}  src: url(data:font/woff2;base64,{data}) format("woff2");\n}}')
