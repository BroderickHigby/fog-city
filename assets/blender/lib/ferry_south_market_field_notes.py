"""Draw ten original archival-style farm prints for the public arcade gallery."""
import math
import os
from pathlib import Path
import random
from PIL import Image, ImageDraw, ImageFont

def exhibit_font(filename, size, fallback):
    # Use the original system faces when available. The open substitutes on Linux
    # preserve readability when the optional Microsoft-compatible faces are absent.
    directory = Path(os.environ.get("FOG_FERRY_FONT_DIR", "/System/Library/Fonts/Supplemental"))
    font = directory / filename
    if font.is_file():
        return ImageFont.truetype(str(font), size)
    try:
        return ImageFont.truetype(fallback, size)
    except OSError:
        return ImageFont.load_default(size=size)

serif = exhibit_font("Georgia.ttf", 44, "DejaVuSerif.ttf")
body = exhibit_font("Arial Narrow.ttf", 14, "DejaVuSansCondensed.ttf")
head = exhibit_font("Arial Narrow Bold.ttf", 12, "DejaVuSansCondensed-Bold.ttf")
palette = [
    ('#9c9987','#494e3e','#5c4b37','#aa895f','#35493a'), # soil
    ('#667c79','#364c47','#776348','#a78f59','#4d6250'), # field
    ('#b1a88c','#86624a','#57553c','#ac704f','#4b5a49'), # crate
    ('#919989','#374d4a','#475b48','#ad9266','#596e56'), # stems
    ('#747f78','#3f524c','#61503d','#b49151','#555d49'), # pollinator
    ('#9f9b83','#565c4b','#816b53','#9d6b53','#5a705e'), # water
    ('#a9a48f','#474f3c','#64543f','#a17750','#4d6047'), # seeds
    ('#86897d','#445545','#6c5946','#a88455','#58725a'), # orchard
    ('#9c9580','#4b4d3f','#75624d','#a06050','#486049'), # roots
    ('#757e79','#41564e','#695a46','#987952','#59735c'), # terraces
]
titles = [
    ('Living soil','Under the surface','Fine roots run between grains of soil.'),
    ('Field rows','Patterns of cultivation','Long rows follow the grade of a field.'),
    ('The harvest','From orchard to crate','Fruit gathers in shallow wooden boxes.'),
    ('Leaf & stem','A botanical study','Branching veins carry water through a leaf.'),
    ('Pollinators','In the flowering field','Pollen travels from flower to flower.'),
    ('Moving water','Across the growing ground','Water enters a field through channels.'),
    ('A seed library','Forms of a harvest','Pods open to reveal the seeds within.'),
    ('The orchard','A cultivated landscape','Rows of trees cast overlapping shade.'),
    ('Below ground','Roots and storage','Roots anchor plants in the garden bed.'),
    ('On the land','Rows on a hillside','Stepped fields follow the hill contours.'),
]
inks = ('#393c31','#514633','#8a694a','#a68b61','#747a60','#adb09c','#6d5144')
def rgb(hexcolor):
    return tuple(bytes.fromhex(hexcolor.lstrip('#')))
def mix(a,b,t):
    if isinstance(a,str): a=rgb(a)
    if isinstance(b,str): b=rgb(b)
    return tuple(round(x*(1-t)+y*t) for x,y in zip(a,b))
def leaf(d,x,y,scale,angle,base,shadow):
    c,s=math.cos(angle), math.sin(angle)
    def pt(dx,dy):
        return (x+scale*(c*dx-s*dy), y+scale*(s*dx+c*dy))
    rim=[pt(0,0),pt(-6,-6),pt(-10,-16),pt(-7,-27),pt(-1,-38),pt(5,-31),pt(10,-19),pt(7,-8)]
    d.polygon(rim,fill=base)
    d.line([pt(0,0),pt(0,-32)],fill=shadow,width=max(1,int(scale)))
    for k in (8,16,23):
        d.line([pt(0,-k),pt(-4,-k-4)],fill=shadow,width=1)
        d.line([pt(0,-k-1),pt(5,-k-6)],fill=shadow,width=1)
def earth(d,r,top,col):
    d.rectangle((0,top,512,512),fill=col)
    for i in range(1650):
        x=r.randrange(512); y=r.randrange(top,512)
        d.line((x,y,x+r.randrange(1,6),y+r.randrange(2)),fill=mix(col,r.choice(inks),.42))
def hills(d,r,p,y):
    for layer in range(3):
        base=y+layer*20
        pts=[(x,base+13*math.sin(x*.014+layer*2.7)+10*math.sin(x*.026+.4*layer)) for x in range(-5,530,9)]
        d.polygon(pts+[(530,525),(-5,525)], fill=mix(p[1],p[4],layer*.32))
        for j in range(130):
            x=r.randrange(512); yy=base+13*math.sin(x*.014+layer*2.7)+10*math.sin(x*.026+.4*layer)
            d.line((x,yy,x+r.randint(2,8),yy+r.randint(2,5)),fill=mix(p[1],p[0],.18))
def branch(d,r,x,y,dx,dy,depth,col,green):
    tip=(x+dx,y+dy)
    d.line((x,y,*tip),fill=col,width=max(1,depth*2-1))
    if depth>1:
        for k in (-1,1):
            branch(d,r,*tip,dx*.5+k*r.uniform(.17,.67)*abs(dy),dy*r.uniform(.48,.72),depth-1,col,green)
    else:
        for k in range(8):
            xx=tip[0]+r.uniform(-9,9); yy=tip[1]+r.uniform(-6,7)
            d.ellipse((xx-5,yy-3,xx+4,yy+3),fill=mix(green,col,r.random()*.45))
def scene(i,d,r,p):
    if i==0: # cutaway of whole soil profile; bands, roots, small stones and grass crown
        earth(d,r,177,p[2])
        for layer,(top,shade) in enumerate(((216,'#7c654c'),(267,'#685343'),(333,'#837662'))):
            edge=[(x,top+10*math.sin(x*.024+layer)+r.randint(-3,3)) for x in range(0,530,12)]
            d.polygon(edge+[(530,513),(-5,513)],fill=shade)
            for k in range(100):
                x=r.randrange(512); y=top+r.randint(16,56); w=r.randint(2,8)
                d.ellipse((x,y,x+w,y+w*.48),fill=mix(shade,p[0],r.uniform(.1,.45)))
        for x in range(0,515,5):
            y=177+4*math.sin(x*.03); h=r.randrange(5,31)
            d.line((x,y,x+r.randrange(-6,7),y-h),fill=r.choice((p[4],p[1],'#7c805d')),width=2)
        for x in (67,114,191,283,369,429):
            path=[(x,176)]
            for j in range(10):
                xx,yy=path[-1]; q=(xx+r.randint(-9,9),yy+r.randint(9,16)); path.append(q)
                d.line([q,(q[0]+r.choice((-1,1))*r.randint(7,19),q[1]+12)],fill='#a39372',width=1)
            d.line(path,fill='#a99e7c',width=2)
    elif i in (1,5,9): # perspective rows, irrigation channel, terraced hills
        hills(d,r,p,155 if i!=9 else 128)
        if i==1:
            for k in range(-12,14):
                pts=[(249+k*(3+t*t*37)-t*t*49,195+t*254) for t in [j/35 for j in range(36)]]
                for off,shade in ((4,'#918168'),(0,'#3d4e3f')):
                    d.line([(x+off,y) for x,y in pts],fill=shade,width=7)
                for j,(x,y) in enumerate(pts):
                    if j%2==0: d.line((x,y,x-3-j/10,y-1-j/6),fill=p[4],width=2)
        elif i==5:
            for k in range(16):
                y=237+k*15; d.line((0,y,512,y+35),fill=mix(p[3],p[2],k/18),width=5)
            path=[(233,192),(255,207),(245,223),(195,236),(163,258),(185,280),(256,310),(265,328),(235,351),(149,388),(96,433)]
            for w,col in ((26,p[2]),(18,'#718584'),(5,'#a1aaa0')):
                d.line(path,fill=col,width=w,joint='curve')
        else:
            for k in range(15):
                pts=[(x,216+k*13+28*math.sin(x/140+k*.12)-.09*x) for x in range(-4,530,8)]
                d.line(pts,fill=mix(p[3],p[4],(k%4)/4),width=11)
                d.line([(x,y-5) for x,y in pts],fill='#485943',width=3)
    elif i==2: # perspective crate with visible boards, slat seams, nail holes and pears
        d.polygon([(65,260),(174,195),(457,232),(367,335)],fill='#514b3a')
        rows=[(169,227,5),(146,249,6),(118,271,7)]
        for xx,yy,n in rows:
            for j in range(n):
                x=xx+j*37; y=yy+3.7*j; col=r.choice(('#a58b58','#a97e54','#89905b','#947550'))
                d.ellipse((x-18,y-15,x+17,y+17),fill=col,outline='#6c6148',width=2)
                d.ellipse((x-9,y-9,x-4,y-5),fill=mix(col,'#c6b78b',.6))
                d.line((x+1,y-11,x+5,y-20),fill='#524d39',width=2)
        for k in range(3):
            off=k*16
            d.polygon([(62,261+off),(365,300+off),(365,313+off),(62,274+off)],fill=mix(p[3],p[2],k*.18))
            d.polygon([(365,300+off),(459,230+off),(459,245+off),(365,314+off)],fill=mix(p[2],p[3],.35))
            for j in range(10):
                x=r.randrange(68,271); y=264+off+(x-62)*.13+r.randint(0,5)
                d.line((x,y,x+r.randint(8,38),y+2),fill='#735d44')
            for x in (72,351): d.ellipse((x,267+off+(x-62)*.13,x+2,269+off+(x-62)*.13),fill='#595242')
    elif i==3:
        for k,(x,bend,h) in enumerate(((115,-.55,172),(238,.13,225),(342,.63,156))):
            start=(x,382); end=(x+bend*90,382-h); d.line([start,end],fill=p[1],width=4)
            for j in range(1,9):
                f=j/10; xx=x+(end[0]-x)*f; yy=382-h*f
                for sg in (-1,1):
                    leaf(d,xx,yy,r.uniform(.83,1.45),sg*(.69+.24*f)+bend*.2,mix(p[4],p[1],r.random()*.66),p[0])
    elif i==4:
        for x,y,s in ((104,301,.8),(199,279,1.1),(328,308,.78),(402,263,.66)):
            d.line((x,y,x+22,375),fill=p[4],width=4)
            for a in range(11):
                angle=2*math.pi*a/11; xx=x+math.cos(angle)*18*s; yy=y+math.sin(angle)*18*s
                d.ellipse((xx-12*s,yy-8*s,xx+12*s,yy+8*s),fill='#b09a73')
            d.ellipse((x-10*s,y-10*s,x+10*s,y+10*s),fill='#645945')
        cx,cy=304,219
        for x,y in ((cx-3,cy-16),(cx+9,cy-24)):
            d.ellipse((x-13,y-13,x+14,y+11),fill='#9ba39a',outline=p[1],width=2)
            d.line((x-8,y-6,cx,cy),fill=p[1],width=1)
        d.ellipse((cx-24,cy-9,cx+15,cy+10),fill=p[3],outline=p[2],width=3)
        for xx in (-14,-7,1): d.arc((cx+xx-7,cy-8,cx+xx+5,cy+10),245,90,fill=p[2],width=5)
        d.ellipse((cx+11,cy-7,cx+22,cy+4),fill=p[2])
    elif i==6:
        for xx, yy, a in ((107,298,-.42),(213,275,-.13),(301,248,.23),(373,317,.60)):
            cc,ss=math.cos(a),math.sin(a)
            def pos(dx,dy): return (xx+dx*cc-dy*ss, yy+dx*ss+dy*cc)
            pts=[pos(math.sin(t*math.pi)*13,-68+136*t) for t in (j/20 for j in range(21))]
            pts += [pos(-math.sin(t*math.pi)*14,-68+136*t) for t in (j/20 for j in range(20,-1,-1))]
            d.polygon(pts,fill=p[3],outline=p[2])
            d.line([pos(0,-57),pos(0,62)],fill=p[2],width=2)
            for j in range(6):
                x,y=pos(-1,-42+j*17); d.ellipse((x-6,y-6,x+5,y+5),fill=mix(p[4],p[2],r.random()*.4))
    elif i==7:
        hills(d,r,p,187)
        for x,y,sc in ((24,242,.4),(88,248,.55),(174,238,.46),(299,251,.60),(437,249,.61),(105,343,1),(340,369,1.24)):
            d.ellipse((x-35*sc,y-4,x+51*sc,y+7),fill='#4f5845')
            branch(d,r,x,y,1,-40*sc,4,p[2],p[4])
    else:
        for x,y,sc in ((128,268,.8),(250,234,1.1),(355,276,.84)):
            for j in range(7):
                a=-1.12+j*.36; leaf(d,x,y-12*sc,sc*r.uniform(1.2,2.2),a,p[4],p[1])
            d.polygon([(x-20*sc,y-12*sc),(x-11*sc,y-20*sc),(x+17*sc,y-15*sc),(x+17*sc,y+10*sc),(x+2*sc,y+83*sc),(x-15*sc,y+30*sc)],fill=p[3],outline=p[2])
            for j in range(5):
                yy=y+(j+1)*9*sc; d.line((x-8*sc,yy,x+2*sc,yy+2*sc),fill=p[2],width=2)
def panel(i):
    p=palette[i]; r=random.Random(1190+i)
    im=Image.new('RGB',(512,512)); d=ImageDraw.Draw(im)
    for y in range(512):
        d.line((0,y,512,y),fill=mix(p[0],p[1],.06+max(0,y-138)/880))
    scene(i,d,r,p)
    # A consistent exhibition grid ties the subjects together. The title and
    # image are original; the operator's original photographs and text are excluded.
    light = rgb('#c2bda7')
    d.rectangle((0,0,511,125),fill=mix(p[1],p[2],.22))
    d.text((25,13),'AGRICULTURAL FIELD NOTES',font=head,fill=light)
    d.line((25,36,487,36),fill=mix(p[0],p[1],.55),width=1)
    d.text((22,44),titles[i][0],font=serif,fill=light)
    d.text((26,99),titles[i][1].upper(),font=head,fill=mix(light,p[0],.3))
    d.rectangle((0,391,512,512),fill=mix(p[1],p[2],.4))
    d.rectangle((25,413,57,415),fill=p[3])
    d.text((25,433),titles[i][2],font=body,fill=mix(light,p[0],.3))
    d.line((26,476,143,476),fill=mix(light,p[1],.72))
    d.line((26,482,110,482),fill=mix(light,p[1],.76))
    # Fine print grain varies the ink without changing panel color balance.
    pixels=im.load()
    for y in range(512):
        for x in range(512):
            g=r.choice((-3,-2,-1,0,0,1,2,3))
            pixels[x,y]=tuple(max(0,min(255,c+g)) for c in pixels[x,y])
    return im

def draw_field_notes():
    atlas = Image.new("RGB", (2560, 1024))
    for i in range(10):
        atlas.paste(panel(i), (i % 5 * 512, i // 5 * 512))
    return atlas
