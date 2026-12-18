"""Compare two waterfront captures. Run with Python 3, Pillow and NumPy."""
from pathlib import Path
import argparse
import html
import json
import os
from urllib.parse import quote

import numpy as np
from PIL import Image, ImageFilter

def link(path, root):
    return quote(os.path.relpath(path, root), safe='/.')

def compare(reference, current, output):
    old, new = [json.loads((p / 'capture.json').read_text()) for p in (reference, current)]
    for key in ('recipe', 'browser', 'viewport'):
        if old[key] != new[key]:
            raise ValueError(f'Different {key}. Capture both builds with the same settings.')
    if not old['views'] or set(old['views']) != set(new['views']):
        raise ValueError('Incomplete capture')
    output.mkdir(exist_ok=False, parents=True)
    results, cards = {}, []
    for name, view in old['views'].items():
        counterpart = new['views'][name]
        if any(view[k] != counterpart[k] for k in ('camera','regions','weather','gpu')):
            raise ValueError(f'{name} capture settings differ')
        files = [folder / (name+'.png') for folder in (reference, current)]
        images = [Image.open(p).convert('RGB') for p in files]
        width, height = images[0].size
        if any(im.size != (old['viewport']['width'], old['viewport']['height']) for im in images):
            raise ValueError('Mismatched image dimensions')
        diff = np.max(np.abs(np.asarray(images[0].filter(ImageFilter.GaussianBlur(.75)), dtype=float)
                           - np.asarray(images[1].filter(ImageFilter.GaussianBlur(.75)), dtype=float)), axis=2)
        measures = {}
        for region, box in view['regions'].items():
            x0,y0,x1,y1 = np.rint(np.asarray(box)*[width,height,width,height]).astype(int)
            area = diff[y0:y1,x0:x1]
            if not area.size: raise ValueError('Empty comparison region')
            # A change in hue, exposure, texture or silhouette can all warrant inspection.
            threshold = 9 if view['weather']=='night' else 16
            changed = float(np.mean(area > threshold))
            mean = float(area.mean())
            measures[region] = {'fractionChanged':round(changed,4),'meanDifference':round(mean,2),
                                'review':changed>.055 or mean>4.5}
        results[name] = measures
        highlighted = np.zeros((height,width,3),dtype=np.uint8)
        highlighted[:,:,0] = np.minimum(255,diff*5)
        heat = output / (name+'-difference.webp')
        Image.fromarray(highlighted).save(heat,quality=85)
        labels=' · '.join(f'{html.escape(k)} {v["fractionChanged"]:.1%}' for k,v in measures.items())
        state='Review' if any(v['review'] for v in measures.values()) else 'Within tolerance'
        pictures=''.join(f'<figure><a href="{link(p,output)}"><img src="{link(p,output)}" loading="lazy"></a><figcaption>{caption}</figcaption></figure>' for p,caption in zip([*files,heat],['Reference','Candidate','Difference']))
        cards.append(f'<h2>{html.escape(name)} · {state}</h2><p>{labels}</p><section>{pictures}</section>')
    flagged=[k for k,v in results.items() if any(m['review'] for m in v.values())]
    (output/'results.json').write_text(json.dumps({'reference':old['entry'],'candidate':new['entry'],'review':flagged,'regions':results},indent=2))
    (output/'index.html').write_text('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fog City visual review</title><style>body{font:16px system-ui;color:#eee;background:#111;max-width:1450px;margin:auto;padding:1em}section{display:flex;gap:6px}figure{flex:1;margin:0;min-width:0}img{width:100%}figcaption{color:#bbb}@media(max-width:600px){section{flex-wrap:wrap}figure{min-width:44%}}</style><h1>Fog City visual review</h1><p>Highlighted pixels show changes. Inspect the scene before adopting a new reference.</p>'+''.join(cards))
    print(f'{len(results)} cameras, {len(flagged)} for review: '+', '.join(flagged))
    return bool(flagged)

if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    for arg in ('reference','current','output'): parser.add_argument(arg,type=Path)
    args=parser.parse_args()
    raise SystemExit(1 if compare(args.reference,args.current,args.output) else 0)
