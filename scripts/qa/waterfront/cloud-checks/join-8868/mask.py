import sys
from PIL import Image, ImageChops
base,a,b,out=[Image.open(p) for p in sys.argv[1:4]]+[sys.argv[4]]
assert base.size==a.size==b.size and base.mode==a.mode==b.mode, (base.mode,a.mode,b.mode)
d=ImageChops.difference(base,b)
bands=d.split(); m=bands[0]
for x in bands[1:]: m=ImageChops.lighter(m,x)
m=m.point(lambda v:255 if v else 0)
r=a.copy(); r.paste(b,(0,0),m); r.save(out)
