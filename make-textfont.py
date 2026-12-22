"""Makes textfont.js, the font for the invisible words in Paid's PDFs (22 Dec 2026).

Every page of a Paid PDF is a picture, so it looks exactly the same on every device. Over the picture each line is
written once more in invisible ink, so a customer can copy the amount or the invoice number, search for a word and
have the page read aloud. Western letters (English, Spanish, French...) use Helvetica, which every PDF reader
knows. This font is for the other letters (Vietnamese, Greek, Russian...): it needs every letter's code, but
nothing is ever drawn with it, so its letters have no shapes at all. That keeps it tiny (about 20 KB).

Run once after changing RANGES:   python3 make-textfont.py   (needs fontTools: pip install fonttools)
Then: node build.mjs
A line with a letter outside RANGES stays picture only in the PDF, exactly as before. Left out on purpose:
Hebrew and Arabic (written right to left, so a copied line could come out backwards), Chinese, Japanese and
Korean characters and emoji (tens of thousands of codes; the app would grow by about 200 KB).
"""
import base64, io, json, pathlib
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

RANGES = [
    (0x0020, 0x007E),  # Basic Latin
    (0x00A0, 0x024F),  # Latin-1, Latin Extended A and B (Spanish, French, German, Polish, Danish ...)
    (0x0250, 0x02FF),  # IPA, spacing modifiers
    (0x0300, 0x036F),  # combining accents
    (0x0370, 0x03FF),  # Greek
    (0x0400, 0x052F),  # Cyrillic
    (0x0530, 0x058F),  # Armenian
    (0x0E00, 0x0E7F),  # Thai
    (0x1E00, 0x1EFF),  # Latin Extended Additional (Vietnamese)
    (0x1F00, 0x1FFF),  # Greek Extended
    (0x2000, 0x206F),  # punctuation: dashes, quotes, bullets, thin spaces
    (0x20A0, 0x20CF),  # currency signs
    (0x2100, 0x218F),  # letterlike symbols, fractions
    (0x2190, 0x22FF),  # arrows, math (the minus sign U+2212)
    (0x2460, 0x27BF),  # circled numbers, shapes, symbols, check marks
    (0xFB00, 0xFB06),  # ligatures fi fl
    (0xFE0F, 0xFE0F),  # variation selector after a symbol
]


def build():
    codes = [c for a, b in RANGES for c in range(a, b + 1)]
    names = ['.notdef'] + ['u%04X' % c for c in codes]
    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(names)
    fb.setupCharacterMap({c: 'u%04X' % c for c in codes})
    empty = TTGlyphPen(None).glyph()
    fb.setupGlyf({n: empty for n in names})
    fb.setupHorizontalMetrics({n: (500, 0) for n in names})
    fb.setupHorizontalHeader(ascent=800, descent=-200)
    fb.setupNameTable({'familyName': 'PaidText', 'styleName': 'Regular', 'uniqueFontIdentifier': 'PaidText-Regular',
                       'fullName': 'PaidText', 'psName': 'PaidText', 'version': 'Version 1.000',
                       'copyright': 'Made for Paid, unfunded.ai, 2026. No shapes: used only for invisible words in PDFs.'})
    fb.setupOS2(sTypoAscender=800, sTypoDescender=-200, sTypoLineGap=0, usWinAscent=800, usWinDescent=200)
    fb.setupPost(keepGlyphNames=False)   # no glyph names: smaller
    out = io.BytesIO(); fb.save(out)
    return out.getvalue()


if __name__ == '__main__':
    data = build()
    here = pathlib.Path(__file__).parent
    js = ('/* Made by make-textfont.py. The font for the invisible words in Paid\'s PDFs: no shapes, only the letters\' codes. */\n'
          'window.PaidTextFont = {ranges: ' + json.dumps(RANGES, separators=(',', ':')) + ',\n'
          'data: "' + base64.b64encode(data).decode() + '"};\n')
    (here / 'textfont.js').write_text(js, encoding='utf-8')
    print('textfont.js:', len(data), 'bytes of font,', len(js), 'bytes of script')
