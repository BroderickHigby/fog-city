# Makes the picture layers for pack-pictures.mjs. Reads { layers: [{ file, flip, out, px, color }], means: [{ file, flip }], grid } and
# writes for each of `means` the mean colors of a grid of cells.
import json, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

job = json.load(sys.stdin)

def opened(it, mode):
    im = Image.open(it['file']).convert(mode)
    return im.transpose(Image.FLIP_TOP_BOTTOM) if it['flip'] else im

def clear(im):
    return im.mode == 'RGBA' and im.getextrema()[3][0] < 255

def layer(it):
    im, size = opened(it, 'RGBA' if it['color'] else 'RGB'), (it['px'], it['px'])
    if im.size != size:
        if clear(im):  # a leaf's color must not mix with what lies under the clear part
            alpha = im.getchannel('A'); black = Image.new('L', im.size, 0)
            solid = Image.merge('RGB', [Image.composite(im.getchannel(c), black, alpha) for c in 'RGB']).resize(size, Image.LANCZOS); alpha = alpha.resize(size, Image.LANCZOS)
            p = np.asarray(solid).astype('float32'); a = np.asarray(alpha).astype('float32')[..., None] / 255; mean = p.sum((0, 1)) / max(1e-3, a.sum())
            im = Image.fromarray(np.dstack([np.clip(np.where(a > .02, p / np.maximum(a, .02), mean), 0, 255), np.asarray(alpha)]).astype('uint8'), 'RGBA')
        else: im = im.resize(size, Image.LANCZOS)
    if im.mode == 'RGBA' and not clear(im): im = im.convert('RGB')
    im.save(it['out'], 'WEBP', quality=82 if it['color'] else 88, method=4, exact=True)

def means(it):
    small = np.asarray(opened(it, 'RGBA').resize((job['grid'], job['grid']), Image.BOX))
    return small.reshape(-1, 4).tolist()

with ThreadPoolExecutor(4) as pool:
    list(pool.map(layer, job['layers'])); json.dump(list(pool.map(means, job['means'])), sys.stdout)
