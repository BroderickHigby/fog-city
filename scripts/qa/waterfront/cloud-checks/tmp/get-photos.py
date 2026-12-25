#!/usr/bin/env python3
"""Real photos of the Palace of Fine Arts, for reference. Only Python's own library; writes only into the folder given.
  python3 get-photos.py OUT          the 16 photos below and a SOURCES.md, nothing else
One file at a time, with a pause. A photo whose license is not free, or cannot be read, is left out and named."""
import html, json, os, re, sys, time, urllib.parse, urllib.request
API = 'https://commons.wikimedia.org/w/api.php'
PHOTOS = [  # (what it is wanted for, from its title only: nobody has looked at these photos yet)
    ('rotunda-lagoon', 'File:Palace of Fine Arts and the Lagoon.JPG'),
    ('rotunda-day', 'File:San Francisco (CA, USA), Palace of Fine Arts -- 2022 -- 0916.jpg'),
    ('rotunda-day', 'File:Palace of Fine Arts (16794p).jpg'),
    ('rotunda-near', 'File:Rotunda - Palace of Fine Arts - San Francisco, CA - DSC02420.jpg'),
    ('rotunda-near', 'File:The rotunda of the Palace of Fine Arts, San Francisco, CA, USA (9479180947) (2).jpg'),
    ('rotunda-near', 'File:Rotunda, San Francisco, CA, USA (9479188459) (2).jpg'),
    ('capitals', 'File:Corinthian columns and rotunda, Palace of Fine Arts, SF.jpg'),
    ('colonnade', 'File:Pergola - Palace of Fine Arts - San Francisco, CA - DSC02432.jpg'),
    ('colonnade', 'File:Palace of Fine Arts Columade-MG 4352.jpg'),
    ('planter-figures-1915', 'File:Ellerhusen figures 1915 Palace of Fine Arts San Francisco.jpg'),
    ('night', 'File:Palace of Fine Arts in San Francisco, night.jpg'),
    ('night', 'File:Illuminated Palace of Fine Arts at night.jpg'),
    ('night', 'File:Palace of Fine Arts at Night.jpg'),
]
LOC = ['2013630005', '2013630006', '2013630007']  # Carol M. Highsmith, Library of Congress
FREE = re.compile(r'^(cc0|cc[ -]by([ -]sa)?[ -]\d|public domain|pd\b)', re.I)
MOST = 25_000_000

def get(url, pause=2.5):
    time.sleep(pause)
    req = urllib.request.Request(url, headers={'User-Agent': 'reference-photo-fetch/1.0 (python-urllib)'})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read(MOST + 1)
    if len(data) > MOST: raise ValueError('larger than 25 MB')
    return data
def api(**q): return json.loads(get(API + '?' + urllib.parse.urlencode({'action': 'query', 'format': 'json', 'formatversion': 2, **q}), 1))
def plain(s): return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', s or ''))).strip().replace('|', '/')
def facts(page):
    i = (page.get('imageinfo') or [None])[0]
    if not i: return None
    m = {k: plain(str(v.get('value', ''))) for k, v in i.get('extmetadata', {}).items()}
    return {'title': page['title'], 'author': m.get('Artist') or m.get('Credit') or 'unknown', 'license': m.get('LicenseShortName', ''), 'license_url': m.get('LicenseUrl', ''),
            'date': m.get('DateTimeOriginal', ''), 'text': m.get('ImageDescription', '')[:300], 'size': [i.get('width'), i.get('height')], 'page': i.get('descriptionurl', ''), 'url': i.get('thumburl') or i['url']}
INFO = dict(prop='imageinfo', iiprop='url|size|extmetadata', iiurlwidth=1920)
def is_picture(d): return d[:2] == b'\xff\xd8' or d[:4] == b'\x89PNG'

def main(out, only):
    os.makedirs(out, exist_ok=True); rows, left = [], []
    for n, (kind, title) in enumerate([('extra', t) for t in only] or PHOTOS, 1):
        try:
            f = facts(api(titles=title, redirects=1, **INFO)['query']['pages'][0])
            if not f: raise ValueError('no such file')
            if not FREE.match(f['license']): raise ValueError('license not free: ' + (f['license'] or 'none given'))
            data = get(f['url'])
            if not is_picture(data): raise ValueError('not a picture')
            tag = re.sub(r'\W+', '-', title[5:].rsplit('.', 1)[0]).strip('-').lower()[:40] if only else kind
            name = f"{tag}-{n:02d}.{'png' if data[1:4] == b'PNG' else 'jpg'}"
            open(os.path.join(out, name), 'wb').write(data); rows.append((name, f)); print('ok  ', name, len(data))
        except Exception as e: left.append((title, str(e))); print('left', title, e)
    if not only:
        for lccn in LOC:
            page = f'https://www.loc.gov/item/{lccn}/'
            try:
                j = json.loads(get(page + '?fo=json')); it = j['item']
                files = [x for r in j.get('resources', []) for g in r.get('files', []) for x in (g if isinstance(g, list) else [g]) if x.get('mimetype') == 'image/jpeg' and x.get('url')]
                best = max(files, key=lambda x: x.get('width') or 0); data = get(best['url'])
                if not is_picture(data): raise ValueError('not a picture')
                rights = plain(' '.join(map(str, it.get('rights_advisory') or [it.get('rights') or ''])))
                name = f'highsmith-{lccn}.jpg'; open(os.path.join(out, name), 'wb').write(data)
                rows.append((name, {'title': plain(str(it.get('title', j['item'].get('id')))), 'author': 'Carol M. Highsmith, Library of Congress', 'license': rights or 'rights text not found: check the page', 'license_url': '', 'date': plain(str(it.get('date', ''))), 'text': '', 'page': page})); print('ok  ', name, len(data))
            except Exception as e: left.append((page, str(e))); print('left', page, e)
    with open(os.path.join(out, 'SOURCES-extra.md' if only else 'SOURCES.md'), 'w') as s:
        s.write('# Sources and licenses\n\nFor reference only; keep the files out of the public repository. If a photo, or a picture made from it, is published: credit the author, link the license, say what changed. CC BY-SA pictures keep that license.\n\n| File | Title | Author | License | Date | Source |\n|---|---|---|---|---|---|\n')
        for name, f in rows: s.write(f"| {name} | {f['title']} | {f['author']} | {'[%s](%s)' % (f['license'], f['license_url']) if f['license_url'] else f['license']} | {f['date']} | [page]({f['page'].replace('(', '%28').replace(')', '%29')}) |\n")
        if left: s.write('\nNot taken:\n' + ''.join(f'- {a}: {b}\n' for a, b in left))
if __name__ == '__main__':
    if len(sys.argv) != 2: sys.exit(__doc__)
    main(sys.argv[1], [])
