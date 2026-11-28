"""Build the Golden Gate Park glasshouse in its surveyed model frame (+x west, -z south).

USDA NAIP gives the plan, the city LiDAR record gives the height, and the exterior
photo study (21005410, 21005447, 148673353) gives the stepped timber/glass sections.
Run with Python, numpy and Pillow. No photographed facade pixels are embedded.
"""
from collections import defaultdict
from io import BytesIO
from pathlib import Path
import math
import sys

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'assets/blender/lib'))
from glbwrite import GlbWriter, FLOAT, ARRAY_BUFFER

writer = GlbWriter()
def paint(name, color, roughness=.78):
    return writer.material(name, tuple(((v/255+.055)/1.055)**2.4 for v in color)+(1,), roughness, double_sided=True)

def glazing(name, glass, trim, bars, roughness):
    # One square maps to one bay. The baked wooden sash and overlapping glass
    # keep their true spacing as the renderer mipmaps them into the whitewash.
    image = Image.new('RGB', (128,128), glass)
    d = ImageDraw.Draw(image)
    for x in range(0, 128, 128//bars):
        d.rectangle((x, 0, x+3, 127), fill=tuple(int(v*.68) for v in glass))
        d.rectangle((x+4,0,x+7,127),fill=trim)
    for y in [0,64]:
        d.line((0,y,127,y),fill=tuple(int(v*.82) for v in glass),width=2)
        d.line((0,y+2,127,y+2),fill=trim,width=2)
    stream=BytesIO()
    image.save(stream, format='PNG')
    index=len(writer.gltf.setdefault('images',[]))
    writer.gltf['images'].append({'name':name,'bufferView':writer._view(stream.getvalue(),None),'mimeType':'image/png'})
    writer.gltf.setdefault('textures',[]).append({'source':index})
    mat=paint(name,(255,255,255),roughness)
    writer.gltf['materials'][mat]['pbrMetallicRoughness']['baseColorTexture']={'index':index}
    return mat

wash=glazing('Whitewashed glass roof',(186,200,198),(250,248,235),3,.5)
window=glazing('Translucent wall sashes',(133,155,147),(245,243,230),4,.48)
white=paint('Painted redwood',(246,244,230))
reveal=paint('Sash recess shadow',(150,161,149))
metal=paint('Eaves flashing',(166,177,170))
lattice=glazing('Gingerbread clerestory',(144,148,133),(249,246,231),4,.75)
# The narrow diagonal fretwork lies between the prominent white cornices.
trellis=Image.new('RGB',(96,64),(149,154,144))
ink=ImageDraw.Draw(trellis)
for u in range(-64,161,32):
    ink.line([(u,0),(u+64,64)],fill=(242,240,222),width=4)
    ink.line([(u,0),(u-64,64)],fill=(239,238,223),width=4)
buf=BytesIO();trellis.save(buf,format='PNG')
writer.gltf['images'][-1]['bufferView']=writer._view(buf.getvalue(),None)
stone=paint('Brick and masonry sill',(133,111,93))
door=paint('Recessed entrance glass',(66,87,77),.4)

# Geometry is collected by material. Each architectural face has its own
# normal and locally scaled UV, so the timber frames stay continuous on curves.
batches=defaultdict(lambda:[[],[],[],[]])
def face(points, mat, uv=None):
    pts=np.array(points,dtype=float)
    n=np.cross(pts[1]-pts[0],pts[2]-pts[0]); ln=np.linalg.norm(n)
    if ln < 1e-8: return
    pos,norm,tex,ids=batches[mat]; start=len(pos)
    pos.extend(pts); norm.extend([n/ln]*len(pts))
    tex.extend(uv if uv is not None else [(0,0)]*len(pts))
    for k in range(1,len(pts)-1): ids.extend([start,start+k,start+k+1])

def chamfer(cx,cz,hx,hz,c):
    return [(cx+x,cz+z) for x,z in [(-hx+c,-hz),(-hx,-hz+c),(-hx,hz-c),(-hx+c,hz),(hx-c,hz),(hx,hz-c),(hx,-hz+c),(hx-c,-hz)]]

def levels(rings):
    # (footprint, elevation, material above). UV axes follow each facade and
    # its roof pitch; even on an octagon the individual panes remain rectangular.
    for (a,y0,mat),(b,y1,_) in zip(rings,rings[1:]):
        for i in range(len(a)):
            j=(i+1)%len(a)
            p0=(a[i][0],y0,a[i][1]);p1=(a[j][0],y0,a[j][1]);q0=(b[i][0],y1,b[i][1]);q1=(b[j][0],y1,b[j][1])
            u=math.dist(a[i],a[j])/1.35; v=math.dist(p0,q0)/1.25
            face([p0,q0,q1,p1],mat,[(0,0),(0,v),(u,v),(u,0)])
    ring,y,mat=rings[-1];face([(x,y,z) for x,z in ring],mat)

def room(cx,cz,hx,hz,clip,profile):
    levels([(chamfer(cx,cz,hx*s,hz*s,min(clip*s,hx*s*.96,hz*s*.96)),h,m) for h,s,m in profile])

def barrel(x0,x1,z,r,h,along_z=False):
    # Full-width curved wings with a narrow raised ridge and solid end sashes.
    def p(u,y,v): return (v,y,u) if along_z else (u,y,v)
    profile=[(-r,-.8),(-r,.48),(-r,2.5)]
    for k in range(1,15):
        a=math.pi*k/14
        profile.append((-r*math.cos(a),2.5+h*math.sin(a)))
    profile.extend([(r,.48),(r,-.8)])
    for i,((a,b),(c,d)) in enumerate(zip(profile,profile[1:])):
        mat=stone if i in (0,len(profile)-2) else window if i in (1,len(profile)-3) else wash
        side=[p(x0,b,z+a),p(x0,d,z+c),p(x1,d,z+c),p(x1,b,z+a)]
        u=(x1-x0)/1.35;v=math.hypot(c-a,d-b)/1.25
        face(side,mat,[(0,0),(0,v),(u,v),(u,0)])
    for x in (x0,x1):
        for (v0,y0),(v1,y1) in zip(profile[2:-3],profile[3:-2]):
            face([p(x,0,z+v0),p(x,y0,z+v0),p(x,y1,z+v1),p(x,0,z+v1)],window,[(v0/1.35,0),(v0/1.35,y0/1.25),(v1/1.35,y1/1.25),(v1/1.35,0)])

def box(x,z,w,d,b,t,mat):
    ring=[(x-w/2,z-d/2),(x-w/2,z+d/2),(x+w/2,z+d/2),(x+w/2,z-d/2)]
    levels([(ring,b,mat),(ring,t,mat)])

def beam(p,q,width,material):
    # Square section timber has a projecting edge and casts a legible shadow.
    a=np.array(p);b=np.array(q);delta=b-a;axis=delta/np.linalg.norm(delta)
    perp=np.cross(axis,[0,1,0])
    if np.linalg.norm(perp)<.001:perp=np.cross(axis,[1,0,0])
    u=perp/np.linalg.norm(perp)*width*.5;v=np.cross(axis,u)
    ends=[u+v,u-v,-u-v,-u+v]
    for i,off in enumerate(ends):
        nxt=ends[(i+1)%4];face([a+off,b+off,b+nxt,a+nxt],material)

def spire(x,z,y,size):
    def ring(r): return [(x+math.cos(j*math.pi/4)*r,z+math.sin(j*math.pi/4)*r) for j in range(8)]
    levels([(ring(r*size),y+h*size,white) for r,h in [(.18,0),(.22,.09),(.08,.25),(.12,.42),(.018,.68)]])

# Wings follow the city footprint: two long east/west galleries with
# perpendicular end pavilions, and the raised, cut-corner lowland tropics dome.
barrel(-34,29,-2.4,5.25,2.15)
for x in (-33.5,29.3):
    room(x,-6.6,5.7,10.8,2.0,[(-.85,1,stone),(.55,1,window),(2.8,1,white),(3.05,1.02,wash),(4.5,.83,wash),(5.6,.53,wash),(6.1,.24,white)])
    for sign in (-1,1): spire(x,-6.6+sign*7.1,5.68,.85)
room(-2,-2,9.2,8.3,4.4,[(-.8,1,stone),(.6,1,window),(3.9,1,lattice),(4.3,1,white),(4.53,1.015,wash),(5.7,.94,wash),(7.3,.77,wash),(8.3,.65,white)])
cx,cz=-2,-2
room(cx,cz,6.35,6.35,3.72,[(8.0,1,white),(8.45,1.01,lattice),(9.75,.98,white),(10.05,1,white),(10.4,1.05,wash),(11.6,1.01,wash),(13.1,.87,wash),(14.3,.66,wash),(15.25,.35,wash),(15.9,.11,white)])
spire(cx,cz,15.9,2.65)
# Projecting south vestibule with a high window above the double entrance.
room(cx,-13.05,4.05,5.3,.7,[(-.7,1,stone),(.28,1,window),(3.45,1,white),(3.7,1.02,wash),(4.95,.91,wash),(5.6,.61,white)])
box(cx,-18.43,2.7,.14,.25,3.05,door)
box(cx,-18.54,.085,.1,.25,3.05,white)
for x in (-1.42,1.42):box(cx+x,-18.5,.16,.18,.25,3.2,white)
box(cx,-18.55,3.3,.65,3.05,3.25,white)
room(cx,-9.45,1.69,.94,.18,[(5.4,1,window),(7.76,1,white),(8.31,.38,white)])
for x in (-33.5,29.3):
    for i in range(11): spire(x-4+i*.8,-6.6,6.13,.78)
for a,b in [(-28,-10),(6.5,24.5)]:
    for i in range(math.ceil(b-a)):spire(a+i,-2.4,4.66,.78)
# Prominent curved redwood ribs are raised above the whitewash. The narrow
# shadow bead to one side lets a timber rib read even in overcast daylight.
dome_profile=[(10.38,1.05),(11.6,1.01),(13.1,.87),(14.3,.66),(15.25,.35),(15.9,.11)]
octagon=chamfer(0,0,6.35,6.35,3.72)
for k,(ax,az) in enumerate(octagon):
    bx,bz=octagon[(k+1)%8]
    for fraction,width in [(0,.15),(.5,.084)]:
        x=ax+(bx-ax)*fraction;z=az+(bz-az)*fraction
        for (lo,sl),(hi,sh) in zip(dome_profile,dome_profile[1:]):
            start=(cx+x*sl*1.011,lo+.022,cz+z*sl*1.011);end=(cx+x*sh*1.011,hi+.022,cz+z*sh*1.011)
            beam(start,end,width*1.6,metal)
            beam((start[0],start[1]+.07,start[2]),(end[0],end[1]+.07,end[2]),width,white)
    for y,scale,thickness in [(8.46,1.014,.12),(9.9,1.026,.13),(10.4,1.065,.17),(11.75,1.006,.065),(13.1,.878,.06),(14.35,.65,.055)]:
        beam((cx+ax*scale,y,cz+az*scale),(cx+bx*scale,y,cz+bz*scale),thickness,white)
# South-facing parlour in front of the rotunda. Two glazed double doors sit
# behind a timber portal with pilasters, transom, and a tall round-arched sash.
def arch_sash(x,z,y,w,h):
    rise=w*.30;eave=y+h-rise
    face([(x-w/2,y,z),(x+w/2,y,z),(x+w/2,eave,z),(x-w/2,eave,z)],door)
    for i in range(12):
        a=math.pi*i/12;b=math.pi*(i+1)/12
        edge=lambda angle:(x+w/2*math.cos(angle),eave+rise*math.sin(angle),z)
        face([(x,eave,z),edge(a),edge(b)],door)
        beam(edge(a),edge(b),.105,white)
    for k in range(5):
        t=k/4;u=x+w*(t-.5)
        beam((u,y,z-.045),(u,eave+rise*math.sqrt(max(0,1-(2*t-1)**2)),z-.045),.065 if k in (1,2,3) else .12,white)
    for v in (y+.5,eave-.04):
        beam((x-w/2,v,z-.05),(x+w/2,v,z-.05),.075,white)
# Front glass lantern over the entrance is visible from the foot of the stair.
arch_sash(cx,-10.42,5.55,2.64,2.34)
for dx in [-1.85,1.85]:
    box(cx+dx,-18.34,.42,.55,-.05,3.36,white)
    box(cx+dx,-18.48,.62,.55,3.0,3.32,white)
arch_sash(cx,-18.64,.25,2.72,3.25)
for x0,x1 in [(-28.25,-9.5),(6.3,23.45)]:
    for n in range(1,int((x1-x0)/1.5)+1):
        x=x0+n*1.5
        # Half-barrel ridge slopes down to both of the long eaves.
        curve=[(x,2.51+2.17*math.sin(math.pi*k/10),-2.4-5.27*math.cos(math.pi*k/10)) for k in range(11)]
        for a,b in zip(curve,curve[1:]): beam(a,b,.078,white)
        for edge in (-7.69,2.89):
            beam((x,.56,edge),(x,2.55,edge),.09,white)
    for edge in (-7.70,2.90):
        beam((x0,2.5,edge),(x1,2.5,edge),.13,white)
        beam((x0,.59,edge),(x1,.59,edge),.135,white)
# Back-of-house glass range visible from the air.
barrel(-5.4,24.2,11,5.0,1.5)
# East and west parlour dormers are framed white timber with a peak.
for side in [-1,1]:
    for x in [-33.5,29.3]:
        z=-15.95 if side<0 else 0.7
        room(x,z,1.13,.38,.09,[(3.2,1,window),(4.85,1,white),(5.35,.24,white)])
# Separate service ranges to the north recorded in the city footprint.
# Coordinates converted to this same local mesh frame (angle about 175°).
def as_local(px,pz):
    a=math.radians(175.24)
    dx=px+5862.2;dz=pz-2538.01
    return (math.cos(a)*dx+math.sin(a)*dz,-math.sin(a)*dx+math.cos(a)*dz)
for x,z,w,d,h in [(-5808.6,2522.4,19.4,10.4,5.5),(-5833.6,2526.9,15,4.2,3.8),
                    (-5841.7,2514.5,13.5,4.5,3.7),(-5831,2516,9.8,4.4,3.7),
                    (-5850,2513.3,13.9,5,3.8),(-5878,2516.3,22,6.4,5.4)]:
    u,v=as_local(x,z)
    room(u,v,w/2,d/2,.24,[(-.4,1,stone),(.7,1,window),(h*.75,1,white),(h*.78,1.01,wash),(h,.76,white)])
for px,pz,wx,wz in [(-5894,2519,8.5,8.3),(-5898,2525,6.9,7.5),(-5903,2531.7,9.4,7.1)]:
    x,z=as_local(px,pz);room(x,z,wx/2,wz/2,.4,[(.5,1,stone),(1.4,1,window),(5.2,1,white),(5.4,1.02,wash),(5.9,.76,white)])
for mat,(pos,norm,uv,ids) in batches.items():
    mesh=writer.mesh(writer.gltf['materials'][mat]['name'],np.asarray(pos),np.asarray(norm),np.asarray(ids),mat)
    prim=writer.gltf['meshes'][mesh]['primitives'][0]
    if mat in (wash,window,lattice):
        prim['attributes']['TEXCOORD_0']=writer.accessor(np.asarray(uv),FLOAT,ARRAY_BUFFER)
    writer.node(writer.gltf['materials'][mat]['name'],mesh=mesh,root=True)
writer.write(str(ROOT/'public/models/conservatory-valley.glb'))
