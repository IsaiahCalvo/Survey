"""Builds src/signature/fonts/kv-quick-hand.woff2, the "Quick" typed signature.

It is Mrs Saint Delafield (SIL Open Font License, see the licence beside it)
with two things put right, so any European name can be signed with it:
- its own u-acute and u-grave are drawn squashed ("Raul" and "Nunez" with
  accents came out wrong). They are the plain u with the accent over it here;
- it has no Polish, Czech, Hungarian, Turkish, Romanian or Baltic letters. A browser
  drew those in a stand-in print font in the middle of the name. They are
  built here from the hand's own letters and accents.
The licence keeps the old name for the old files, so this one has its own.

Run: pip install fonttools brotli
     python3 scripts/build-signature-quick-hand.py latin.woff2 latin-ext.woff2
(the two files Google Fonts serves for "Mrs Saint Delafield")
"""
import math
import pathlib
import sys

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

OUT = pathlib.Path(__file__).resolve().parent.parent / 'src/signature/fonts/kv-quick-hand.woff2'
NAME = 'KV Quick Hand'
LEAN = math.tan(math.radians(34))  # how far this hand leans to the right

font, more = TTFont(sys.argv[1]), TTFont(sys.argv[2])
shapes, cmap = font.getGlyphSet(), font.getBestCmap()
more_shapes, more_cmap = more.getGlyphSet(), more.getBestCmap()


def drawing(char):
    """What draws one letter, and how wide it is."""
    source, names, table = (shapes, cmap, font) if ord(char) in cmap else (more_shapes, more_cmap, more)
    pen = DecomposingRecordingPen(source)
    source[names[ord(char)]].draw(pen)
    return pen, table['hmtx'][names[ord(char)]][0]


def box(pen):
    bounds = BoundsPen(None)
    pen.replay(bounds)
    return bounds.bounds


def top_middle(pen):
    """The middle of a letter's top edge, where an accent belongs."""
    _, low, _, high = box(pen)
    points = [p for _, args in pen.value for p in args if p and p[1] > high - (high - low) * 0.12]
    xs = [p[0] for p in points]
    return (min(xs) + max(xs)) / 2, high


def add(char, parts, width):
    """parts: (drawing, a, d, dx, dy): scaled by a across and d up, then moved."""
    pen = TTGlyphPen(None)
    for part, across, up, dx, dy in parts:
        part.replay(TransformPen(pen, (across, 0, 0, up, dx, dy)))
    name = cmap.get(ord(char)) or f'uni{ord(char):04X}'
    if name not in font['glyf'].keys():
        font.setGlyphOrder(font.getGlyphOrder() + [name])
    glyph = pen.glyph()
    font['glyf'][name] = glyph
    glyph.recalcBounds(font['glyf'])
    font['hmtx'][name] = (width, glyph.xMin)
    for table in font['cmap'].tables:
        if table.isUnicode():
            table.cmap[ord(char)] = name


def over(char, base, mark, gap=None):
    letter, width = drawing(base)
    accent, _ = drawing(mark)
    x, high = top_middle(letter)
    left, low, right, _ = box(accent)
    # Small letters keep the height this hand gives its own accents.
    rise = 0 if high < 300 else high + (gap if gap is not None else 24) - low
    x += (low + rise - high) * LEAN
    add(char, [(letter, 1, 1, 0, 0), (accent, 1, 1, x - (left + right) / 2, rise)], width)


def under(char, base, flip=False):
    letter, width = drawing(base)
    tail, _ = drawing('¸')
    left, _, right, _ = box(tail)
    x0, low, x1, _ = box(letter)
    middle = x0 + (x1 - x0) * (0.62 if flip else 0.4)
    side = -1 if flip else 1
    add(char, [(letter, 1, 1, 0, 0), (tail, side, 1, middle - side * (left + right) / 2, 0)], width)


def dot(char, base):
    letter, width = drawing(base)
    point, _ = drawing('.')
    left, low, right, _ = box(point)
    x, high = top_middle(letter)
    rise = max(high + 36, 250) - low
    x += (low + rise - high) * LEAN
    add(char, [(letter, 1, 1, 0, 0), (point, 1, 1, x - (left + right) / 2, rise)], width)


# The hand's own second file, joined in.
for code, name in more_cmap.items():
    if code not in cmap and code not in (0, 0x20):
        pen, width = drawing(chr(code))
        add(chr(code), [(pen, 1, 1, 0, 0)], width)

for char, base, mark in [
    ('ú', 'u', '´'), ('ù', 'u', '`' if 0x60 in cmap else '´'),
    *zip('ćńśźŕ', 'cnszr', '´´´´´'), *zip('ĆŃŚŹŔ', 'CNSZR', '´´´´´'),
    *zip('čňřěǧ', 'cnreg', 'ˇˇˇˇˇ'), *zip('ČŇŘĚĎŤ', 'CNREDT', 'ˇˇˇˇˇˇ'),
    *zip('őű', 'ou', '˝˝'), *zip('ŐŰ', 'OU', '˝˝'),
    ('ů', 'u', '˚'), ('Ů', 'U', '˚'),
    *zip('āēīōū', 'aeıou', '¯¯¯¯¯'), *zip('ĀĒĪŌŪ', 'AEIOU', '¯¯¯¯¯'), ('ģ', 'g', '´'),
]:
    over(char, base, mark)

# A breve is the caron, wide and low: this hand's own caron is already round.
for char, base in zip('ăğĂĞ', 'agAG'):
    over(char, base, 'ˇ')
for char, base in zip('żġėŻİĖ', 'zgeZIE'):
    dot(char, base)
for char, base in zip('şţķļņŗŞŢĢĶĻŅŖ', 'stklnrSTGKLNR'):
    under(char, base)
for char, base in zip('ąęįųĄĘĮŲ', 'aeiuAEIU'):
    under(char, base, flip=True)
# Đ is drawn as Ð; đ is a d with that same bar.
for table in font['cmap'].tables:
    if table.isUnicode():
        table.cmap[ord('Đ')] = table.cmap[ord('Ð')]
stem, wide = drawing('d')
bar, _ = drawing('¯')
add('đ', [(stem, 1, 1, 0, 0), (bar, 0.8, 1, top_middle(stem)[0] - box(bar)[0] * 0.8 - 130, box(stem)[3] * 0.72 - box(bar)[1])], wide)

# The Romanian letters with a comma, as people type them.
for char, same in zip('șțȘȚ', 'şţŞŢ'):
    for table in font['cmap'].tables:
        if table.isUnicode():
            table.cmap[ord(char)] = table.cmap[ord(same)]
# A soft d and t have a small stroke beside the stem.
for char, base in zip('ďťľ', 'dtl'):
    letter, width = drawing(base)
    stroke, _ = drawing('´')
    left, low, right, high = box(stroke)
    x0, _, x1, top = box(letter)
    add(char, [(letter, 1, 1, 0, 0), (stroke, 0.7, 0.8, top_middle(letter)[0] + 60 - left * 0.7, top - high * 0.8)], width + 30)

for record in font['name'].names:
    if record.nameID in (1, 3, 4, 16):
        record.string = NAME
    elif record.nameID == 6:
        record.string = NAME.replace(' ', '')
font['maxp'].recalc(font)
font.flavor = 'woff2'
font.save(OUT)
codes = sorted(set(font.getBestCmap()) - {0})
print(OUT, OUT.stat().st_size, len(codes))
