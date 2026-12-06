import sys, json
from PIL import Image, ImageDraw, ImageFont, ImageFilter
W,H=1080,1920
import os
VERT=os.environ.get('VERT')=='1'
FY0,FY1=(656,1264) if VERT else (600,1208)
F='/usr/share/fonts/opentype/inter/'
def font(n,s): return ImageFont.truetype(F+n,s)
FILL=(246,239,255,255); INK=(19,16,42,255)
def shadowed(im, draw_fn):
    sh=Image.new('RGBA',im.size,(0,0,0,0)); draw_fn(ImageDraw.Draw(sh),(0,0,0,200))
    sh=sh.filter(ImageFilter.GaussianBlur(10)); im.alpha_composite(sh); draw_fn(ImageDraw.Draw(im),None)
def ctext(d,y,s,f,fill,stroke=0):
    w=d.textlength(s,font=f); d.text(((W-w)/2,y),s,font=f,fill=fill,stroke_width=stroke,stroke_fill=INK)
def pill(im,y,s,f):
    d=ImageDraw.Draw(im); tw=d.textlength(s,font=f); h=int(f.size*1.6); pw=int(tw+f.size*1.6); x0=(W-pw)//2
    g=Image.new('RGBA',(pw,h))
    gd=ImageDraw.Draw(g)
    for x in range(pw):
        t=x/pw; gd.line([(x,0),(x,h)],fill=(255,int(158-88*t),int(64+110*t),255))
    m=Image.new('L',(pw,h),0); ImageDraw.Draw(m).rounded_rectangle([0,0,pw-1,h-1],radius=h//2,fill=255)
    im.paste(g,(x0,y),m)
    d.text((x0+(pw-tw)/2,y+(h-f.size*1.2)/2),s,font=f,fill=INK)
def section(name,l1,l2,sub,bottom=True):
    im=Image.new('RGBA',(W,H),(0,0,0,0))
    if VERT:
        sc=Image.new('RGBA',(W,H),(0,0,0,0)); sd=ImageDraw.Draw(sc)
        for y in range(0,700): sd.line([(0,y),(W,y)],fill=(12,8,28,int(170*(1-y/700)**1.2)))
        if bottom:
            for y in range(1300,1720): t=(y-1300)/420; sd.line([(0,y),(W,y)],fill=(12,8,28,int(160*min(1,t*2)*(1-max(0,t-0.7)/0.3))))
        im.alpha_composite(sc)
    if S.get('pill','FOG CITY UPDATE'): pill(im,150,S.get('pill','FOG CITY UPDATE'),font('Inter-Black.otf',38))
    big=font('Inter-Black.otf',92 if max(len(l1),len(l2))<=14 else 78)
    def draw(d,sc):
        c=sc or FILL; 
        ctext(d,262,l1,big,c,0 if sc else 5)
        if l2: ctext(d,262+int(big.size*1.08),l2,big,(255,196,120,255) if not sc else c,0 if sc else 5)
        if sub: ctext(d,FY0-78,sub,font('Inter-ExtraBold.otf',38),(220,205,245,255) if not sc else c, 0 if sc else 3)
        if not bottom: return
        ctext(d,FY1+170,'fogcity.fun',font('Inter-Black.otf',96),c,0 if sc else 6)
        ctext(d,FY1+290,'PLAY FREE IN YOUR BROWSER',font('Inter-ExtraBold.otf',36),(220,205,245,255) if not sc else c,0 if sc else 3)
    shadowed(im,draw)
    im.save(f"{OUT}/sec-{name}.png")
def label(key,text):
    im=Image.new('RGBA',(W,140),(0,0,0,0)); d=ImageDraw.Draw(im)
    f=font('Inter-Black.otf',44); tw=d.textlength(text,font=f)
    x0=int((W-tw-56)/2); y=40
    d.rounded_rectangle([x0-22,y-14,x0+tw+56+22,y+66],radius=40,fill=(19,16,42,215))
    # pin
    cx,cy=x0+16,y+22; d.ellipse([cx-15,cy-15,cx+15,cy+15],fill=(255,110,140,255)); d.polygon([(cx-12,cy+8),(cx+12,cy+8),(cx,cy+34)],fill=(255,110,140,255)); d.ellipse([cx-6,cy-6,cx+6,cy+6],fill=(19,16,42,255))
    d.text((x0+56,y),text,font=f,fill=FILL)
    im.save(f"{OUT}/lab-{key}.png")
S=json.load(open(sys.argv[1]))
OUT=sys.argv[2] if len(sys.argv)>2 else ('/tmp/reel/ovv' if VERT else '/tmp/reel/ov')
os.makedirs(OUT,exist_ok=True)
for s in S['sections']: section(s['name'],s['l1'],s.get('l2',''),s.get('sub',''),s.get('bottom',True))
for k,v in S.get('labels',{}).items(): label(k,v)
