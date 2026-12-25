"""Make the fonts of the districts' names (waterfront/district-name/).

    python3 -m venv /tmp/fonts-venv && /tmp/fonts-venv/bin/pip install fonttools==4.69.1 brotli==1.2.1
    /tmp/fonts-venv/bin/python scripts/assets/district-fonts.py [folder for the downloads]

Reads district-name/lettering.json (which font each district has), takes the fonts from github.com/google/fonts at one
fixed commit, keeps only the letters of that one name and writes:
    waterfront/fonts/districts/<slug>.woff2    a few KB each
    waterfront/fonts/districts/LICENSES.txt    every font's own copyright line and the two license texts
    waterfront/district-name/lettering.css     the @font-face rules
    waterfront/district-name/fits.json         the sizes of each name, so that it fits the screen (index.js)
The cut fonts have names of their own, as the SIL Open Font License asks of a changed font.
"""
import json, re, subprocess, sys, urllib.parse
from pathlib import Path
from fontTools import subset
from fontTools.pens.boundsPen import BoundsPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

COMMIT = 'ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9'
ROOT = Path(__file__).resolve().parents[2]
GAME, OUT = ROOT / 'waterfront/district-name', ROOT / 'waterfront/fonts/districts'
CACHE = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/district-fonts')


def fetch(path):
    to = CACHE / path.replace('/', '__')
    if not to.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        url = f'https://raw.githubusercontent.com/google/fonts/{COMMIT}/{urllib.parse.quote(path)}'
        subprocess.run(['curl', '-sSf', '--retry', '3', '-o', str(to), url], check=True)
    return to


def folder(font):
    for license_, text in (('ofl', 'OFL.txt'), ('apache', 'LICENSE.txt')):
        try:
            return license_, fetch(f'{license_}/{font}/METADATA.pb').read_text(), fetch(f'{license_}/{font}/{text}').read_text()
        except subprocess.CalledProcessError:
            continue
    raise SystemExit(f'No font {font}')


def slug(name):
    return re.sub('[^a-z0-9]+', '-', name.lower()).strip('-')


def names():
    code = "import('./waterfront/district-name/rules.mjs').then((m) => console.log(JSON.stringify(Object.fromEntries(JSON.parse(process.argv[1]).map((n) => [n, m.localName(n)])))))"
    keys = [k for k in json.loads((GAME / 'lettering.json').read_text()) if k != '//']
    return json.loads(subprocess.run(['node', '-e', code, json.dumps(keys)], cwd=ROOT, check=True, capture_output=True, text=True).stdout)


def heights(font, letters):
    """The mean height of the capitals and the small letters without a tail or a stem, in em."""
    glyphs, cmap, em = font.getGlyphSet(), font.getBestCmap(), font['head'].unitsPerEm
    def top(chars):
        tops = []
        for c in chars:
            pen = BoundsPen(glyphs)
            glyphs[cmap[ord(c)]].draw(pen)
            tops.append(pen.bounds[3] / em)
        return sum(tops) / len(tops)
    return top([c for c in letters if c.isupper()]), top([c for c in letters if c in 'aceimnorsuvwxz'])


def width(font, text):
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    return sum(glyphs[cmap[ord(c)]].width for c in text) / font['head'].unitsPerEm


def main():
    table, shown = json.loads((GAME / 'lettering.json').read_text()), names()
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob('*.woff2'):
        old.unlink()
    css, fits, lines, texts = [], {}, [], {}
    for name, text in shown.items():
        look, id_ = table[name], slug(name)
        license_, meta, legal = folder(look['font'])
        file = look.get('file') or re.search(r'filename: "(.+)"', meta).group(1)
        font = TTFont(fetch(f'{license_}/{look["font"]}/{file}'))
        if 'fvar' in font:
            font = instantiateVariableFont(font, {a.axisTag: look.get('axes', {}).get(a.axisTag, a.defaultValue) for a in font['fvar'].axes})
        missing = set(text) - {chr(c) for c in font.getBestCmap()}
        if missing:
            raise SystemExit(f'{look["font"]} has no {missing} for {text}')
        options = subset.Options(flavor='woff2', hinting=False, desubroutinize=True, name_IDs=[], notdef_outline=False)
        cut = subset.Subsetter(options)
        cut.populate(text=text)
        cut.subset(font)
        for i, value in ((1, 'Fog City ' + id_), (2, 'Regular'), (4, 'Fog City ' + id_), (6, 'FogCity-' + id_)):
            font['name'].setName(value, i, 3, 1, 0x409)
        cap, small = heights(font, text)
        fits[name] = {'width': round(width(font, text), 3), 'cap': round(cap, 3), 'small': round(small, 3)}
        font.flavor = 'woff2'
        font.save(OUT / f'{id_}.woff2')
        css.append(f'@font-face {{ font-family: "district {id_}"; src: url("../fonts/districts/{id_}.woff2") format("woff2"); font-display: block; }}')
        copyright_ = next(l.strip() for l in legal.splitlines() if 'opyright' in l) if license_ == 'ofl' else re.search(r'copyright: "(.+)"', meta).group(1)
        lines.append(f'{id_}.woff2: {re.search(chr(34) + "(.+)" + chr(34), meta).group(1)}. {copyright_} {"SIL Open Font License 1.1" if license_ == "ofl" else "Apache License 2.0"}.')
        texts.setdefault(license_, legal[legal.index('-----'):] if license_ == 'ofl' else legal)
        print(f'{id_:32}{(OUT / (id_ + ".woff2")).stat().st_size:7}  {fits[name]}')
    (GAME / 'lettering.css').write_text('/* Made by scripts/assets/district-fonts.py. A font loads when its name shows, not before. */\n' + '\n'.join(css) + '\n')
    (GAME / 'fits.json').write_text(json.dumps(fits, indent=1) + '\n')
    (OUT / 'LICENSES.txt').write_text('The letters of the districts\' names, cut from fonts of github.com/google/fonts (scripts/assets/district-fonts.py).\nEach file holds only the letters of one name and has a name of its own.\n\n'
        + '\n'.join(lines) + '\n\n\n' + '\n\n\n'.join(texts[k].strip() for k in sorted(texts, reverse=True)) + '\n')


main()
