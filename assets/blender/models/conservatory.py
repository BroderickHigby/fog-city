"""Build the Golden Gate Park glasshouse in its surveyed model frame (+x west, -z south).

USDA NAIP gives the plan, the city LiDAR record gives the height, and the exterior
photo study (21005410, 21005447, 148673353) gives the stepped timber/glass sections.
Run with Python and numpy (headless Blender's Python works:
`blender -b --factory-startup -noaudio --python-exit-code 1 --python assets/blender/models/conservatory.py`).
No photographed facade pixels are embedded; the textures are drawn here and in ggp_kit.

Depth pass (asset pass, 2026-11-28): every glazed face carries raised white sash bars at its
bay spacing, the wall sashes are translucent so the palms, tree ferns and banana leaves of the
lowland tropics show through, and the vertex colour darkens the low walls and the eaves so the
dome, the drum and the two wings read as volumes.

Walk-in pass (2026-12-24): the rooms are one open house. Each room's shell is cut where another
room stands (`joined`), the front door is an opening with two leaves of its own (nodes
"door-leaf-0" and "door-leaf-1", hinged by the game), and a landing with steps leads up to it.
The plan is waterfront/conservatory/plan.json, which the game's floor and walls read too. The
inside itself (floor, beds, plants, the bright side of the whitewash) is a second file,
public/models/conservatory-inside.glb (assets/blender/lib/conservatory_inside.py), which the
game fetches only near the building.
"""
from collections import defaultdict
from pathlib import Path
import json
import math
import sys

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'assets/blender/lib'))
from glbwrite import GlbWriter, FLOAT, UBYTE, ARRAY_BUFFER
import ggp_kit as K
import conservatory_inside

PLAN = json.loads((ROOT / 'waterfront/conservatory/plan.json').read_text())

writer = GlbWriter()
def paint(name, color, roughness=.78):
    return writer.material(name, tuple(((v/255+.055)/1.055)**2.4 for v in color)+(1,), roughness, double_sided=True)

def glazing(name, glass, trim, bars, roughness, see_through=None, laps=0, sub=0):
    # One square maps to one bay. The baked wooden sash and overlapping glass
    # keep their true spacing as the renderer mipmaps them into the whitewash.
    # see_through: alpha of the panes (the bars stay opaque); the material blends.
    # park-polish (2026-11-30, closer look): 256 px a bay; `sub` thin glazing bars between the sash
    # bars and `laps` horizontal lap lines where the small panes overlap, each pane its own tone of
    # whitewash, so the roofs read as thousands of small panes close up.
    N = 256
    image = np.zeros((N, N, 4), np.float64)
    image[..., :3] = glass
    image[..., 3] = 255 if see_through is None else see_through
    if laps or sub:
        cols = bars * (sub + 1)
        yy, xx = np.mgrid[0:N, 0:N]
        cell = np.floor(xx / (N / cols)) * 7.0 + np.floor(yy / (N / max(1, laps))) * 13.0
        tone = (np.abs(np.sin(cell * 12.9898) * 43758.5453) % 1.0) - 0.5
        image[..., :3] = np.clip(np.array(glass, float)[None, None] * (1 + 0.07 * tone[..., None]), 0, 255)
        for k in range(1, max(1, laps)):
            y = int(k * N / laps)
            image[y:y+1, :, :3] *= .86
            image[y+1:y+2, :, :3] = np.minimum(255, image[y+1:y+2, :, :3] * 1.08)
            if see_through is not None:
                image[y:y+2, :, 3] = min(255, see_through + 60)
        for k in range(cols):
            if k % (sub + 1) == 0:
                continue
            x = int(k * N / cols)
            image[:, x:x+3, :3] = [int(v*.85) for v in glass]
            image[:, x+1:x+3, :3] = [min(255, int(v*.97)) for v in trim]
            image[:, x:x+3, 3] = 255
    for x in range(0, N, N//bars):
        image[:, x:x+6, :3] = [int(v*.68) for v in glass]
        image[:, x+6:x+14, :3] = trim
        image[:, x:x+14, 3] = 255
    for y in [0,N//2]:
        image[y:y+4, :, :3] = [int(v*.82) for v in glass]
        image[y+4:y+8, :, :3] = trim
        image[y:y+8, :, 3] = 255
    data = K.png(image if see_through is not None else image[..., :3])
    index=len(writer.gltf.setdefault('images',[]))
    writer.gltf['images'].append({'name':name,'bufferView':writer._view(data,None),'mimeType':'image/png'})
    writer.gltf.setdefault('textures',[]).append({'source':index})
    mat=paint(name,(255,255,255),roughness)
    writer.gltf['materials'][mat]['pbrMetallicRoughness']['baseColorTexture']={'index':index}
    if see_through is not None:
        writer.gltf['materials'][mat]['alphaMode']='BLEND'
    return mat

wash=glazing('Whitewashed glass roof',(186,200,198),(250,248,235),3,.5,laps=10,sub=2)
window=glazing('light_office_glass',(150,168,160),(245,243,230),4,.2,see_through=120,laps=6,sub=1)
# the sashes glow at night (the house is lit for evening openings); by day the renderer sets 0
writer.gltf['materials'][window]['emissiveFactor']=[.62,.56,.40]
writer.gltf['materials'][window]['emissiveTexture']={'index':len(writer.gltf['textures'])-1}
white=paint('Painted redwood',(246,244,230))
reveal=paint('Sash recess shadow',(150,161,149))
metal=paint('Eaves flashing',(166,177,170))
lattice=glazing('Gingerbread clerestory',(144,148,133),(249,246,231),4,.75)
# The narrow diagonal fretwork lies between the prominent white cornices.
tv, tu = np.mgrid[0:64, 0:96]
trellis = np.zeros((64, 96, 3)); trellis[:] = (149, 154, 144)
for u0 in range(-64, 161, 32):
    for sgn, col in ((1, (242, 240, 222)), (-1, (239, 238, 223))):
        # a 4 px line from (u0, 0) to (u0 + sgn*64, 64)
        dist = np.abs((tu - u0) - sgn * tv) / math.sqrt(2)
        trellis[dist < 2.0] = col
writer.gltf['images'][-1]['bufferView']=writer._view(K.png(trellis),None)
stone=paint('Brick and masonry sill',(133,111,93))

# Geometry is collected by material. Each architectural face has its own
# normal and locally scaled UV, so the timber frames stay continuous on curves.
batches=defaultdict(lambda:[[],[],[],[]])
# Solids (lists of planes n.p <= d) cut out of whatever is drawn while they stand in `openings`.
openings=[]
lining=[]   # the whitewashed panes that are left, for the bright side seen from inside
def outside(pieces, solid):
    """The parts of convex polygons [(points, uvs)] that lie outside one convex solid (or on its surface)."""
    kept=[]
    for pts,uv in pieces:
        d=pts@solid[0].T-solid[1]
        if (d>=-1e-4).all(0).any():
            kept.append((pts,uv)); continue
        rest=(pts,uv); cut=[]
        for n,limit in zip(*solid):
            q,t=rest; e=q@n-limit; inn=[];out=[]
            for i in range(len(q)):
                j=(i+1)%len(q)
                (out if e[i]>0 else inn).append((q[i],t[i]))
                if (e[i]>0)!=(e[j]>0):
                    k=e[i]/(e[i]-e[j]); m=(q[i]+(q[j]-q[i])*k,t[i]+(t[j]-t[i])*k); inn.append(m);out.append(m)
            if len(out)>2: cut.append(tuple(np.array(v) for v in zip(*out)))
            if len(inn)<3: rest=None;break
            rest=tuple(np.array(v) for v in zip(*inn))
        kept.extend(cut if rest is not None else [(pts,uv)])
    return kept
def face(points, mat, uv=None):
    pieces=[(np.array(points,dtype=float),np.array(uv if uv is not None else [(0,0)]*len(points),dtype=float))]
    for solid in openings: pieces=outside(pieces,solid)
    for pts,tex in pieces: put(pts,mat,tex)
def put(pts, mat, uv):
    n=np.cross(pts[1]-pts[0],pts[2]-pts[0]); ln=np.linalg.norm(n)
    if ln < 1e-8: return
    pos,norm,tex,ids=batches[mat]; start=len(pos)
    pos.extend(pts); norm.extend([n/ln]*len(pts))
    tex.extend(uv)
    if (mat==wash or mat==white and abs(n[1])>.99*ln) and room_centre is not None: lining.append((pts,uv,n/ln,room_centre))
    for k in range(1,len(pts)-1): ids.extend([start,start+k,start+k+1])

room_centre=None   # the middle of the room that is being drawn, for the lining
def slab(a,y0,b,y1):
    """The convex solid between two rings of a room."""
    cx=sum(p[0] for p in a)/len(a); cz=sum(p[1] for p in a)/len(a); mid=np.array([cx,(y0+y1)/2,cz])
    ns=[np.array([0,1.,0]),np.array([0,-1.,0])]; ds=[y1,-y0]
    for i in range(len(a)):
        j=(i+1)%len(a); p0=np.array([a[i][0],y0,a[i][1]]);p1=np.array([a[j][0],y0,a[j][1]]);q=np.array([(b[i][0]+b[j][0])/2,y1,(b[i][1]+b[j][1])/2])
        n=np.cross(p1-p0,q-p0); n/=np.linalg.norm(n)
        if n@(mid-p0)>0: n=-n
        ns.append(n); ds.append(n@p0)
    return np.array(ns),np.array(ds)
def room_rings(cx,cz,hx,hz,clip,profile):
    return [(chamfer(cx,cz,hx*s,hz*s,min(clip*s,hx*s*.96,hz*s*.96)),h,m) for h,s,m in profile]
def room_solid(*args):
    rings=room_rings(*args)
    return [slab(a,y0,b,y1) for (a,y0,_),(b,y1,_) in zip(rings,rings[1:])]
def barrel_solid(x0,x1,z,r,h):
    ring=[(-r,-.8),(-r,2.5)]+[(-r*math.cos(math.pi*k/14),2.5+h*math.sin(math.pi*k/14)) for k in range(1,14)]+[(r,2.5),(r,-.8)]
    ns=[np.array([1.,0,0]),np.array([-1.,0,0])]; ds=[x1,-x0]
    for (z0,y0),(z1,y1) in zip(ring,ring[1:]+ring[:1]):
        n=np.array([0,z1-z0,-(y1-y0)]); n/=np.linalg.norm(n); p=np.array([0,y0,z+z0])
        if n@(np.array([0,1.5,z])-p)>0: n=-n
        ns.append(n); ds.append(n@p)
    return [(np.array(ns),np.array(ds))]
def box_solid(x0,x1,y0,y1,z0,z1):
    return [(np.array([[1.,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]),np.array([x1,-x0,y1,-y0,z1,-z0]))]

def chamfer(cx,cz,hx,hz,c):
    return [(cx+x,cz+z) for x,z in [(-hx+c,-hz),(-hx,-hz+c),(-hx,hz-c),(-hx+c,hz),(hx-c,hz),(hx,hz-c),(hx,-hz+c),(hx-c,-hz)]]

def levels(rings):
    # (footprint, elevation, material above). UV axes follow each facade and
    # its roof pitch; even on an octagon the individual panes remain rectangular.
    # Glazed faces get raised sash bars on the bay lines (the texture keeps the fine bars).
    for (a,y0,mat),(b,y1,_) in zip(rings,rings[1:]):
        cx=sum(p[0] for p in a)/len(a); cz=sum(p[1] for p in a)/len(a)
        for i in range(len(a)):
            j=(i+1)%len(a)
            p0=(a[i][0],y0,a[i][1]);p1=(a[j][0],y0,a[j][1]);q0=(b[i][0],y1,b[i][1]);q1=(b[j][0],y1,b[j][1])
            L=math.dist(a[i],a[j]); u=L/1.35; v=math.dist(p0,q0)/1.25
            # one face a bay: on a roof that narrows upward the panes lean with the raised bars (one big quad breaks
            # them into zigzags where its two triangles meet)
            cuts=[0]+[k for k in range(1,math.ceil(u)) if u-k>.15]+[u] if mat in (wash,window,lattice) else [0,u]
            low=lambda t:tuple(p0[k]+(p1[k]-p0[k])*t/u for k in range(3)); high=lambda t:tuple(q0[k]+(q1[k]-q0[k])*t/u for k in range(3))
            if u<1e-6: continue
            for t0,t1 in zip(cuts,cuts[1:]): face([low(t0),high(t0),high(t1),low(t1)],mat,[(t0,0),(t0,v),(t1,v),(t1,0)])
            if mat in (wash,window,lattice) and L>0.3 and abs(y1-y0)>0.2:
                mx,mz=(a[i][0]+a[j][0])/2-cx,(a[i][1]+a[j][1])/2-cz
                ml=math.hypot(mx,mz) or 1.0
                out=np.array([mx/ml,0,mz/ml])*.045
                P0,P1,Q0,Q1=map(np.array,(p0,p1,q0,q1))
                k=1
                while k*1.35<L-.15:
                    t=k*1.35/L
                    beam(P0+(P1-P0)*t+out,Q0+(Q1-Q0)*t+out,.075 if mat is window else .06,white)
                    k+=1
                if mat is window:
                    beam(P0+out*1.2,P1+out*1.2,.09,white)
    ring,y,mat=rings[-1];face([(x,y,z) for x,z in ring],mat,[(x/1.35,z/1.25) for x,z in ring])

def room(cx,cz,hx,hz,clip,profile):
    global room_centre
    room_centre=(cx,1.5,cz)
    levels(room_rings(cx,cz,hx,hz,clip,profile))
    room_centre=None

def barrel(x0,x1,z,r,h,along_z=False):
    # Full-width curved wings with a narrow raised ridge and solid end sashes.
    def p(u,y,v): return (v,y,u) if along_z else (u,y,v)
    global room_centre
    room_centre=(None,1.5,z)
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
    room_centre=None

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
PAVILION=[(-.85,1,stone),(.55,1,window),(2.8,1,white),(3.05,1.02,wash),(4.5,.83,wash),(5.6,.53,wash),(6.1,.24,white)]
ROTUNDA=(-2,-2,9.2,8.3,4.4,[(-.8,1,stone),(.6,1,window),(3.9,1,lattice),(4.3,1,white),(4.53,1.015,wash),(5.7,.94,wash),(7.3,.77,wash),(8.3,.65,white)])
DRUM=(-2,-2,6.35,6.35,3.72,[(8.0,1,white),(8.45,1.01,lattice),(9.75,.98,white),(10.05,1,white),(10.4,1.05,wash),(11.6,1.01,wash),(13.1,.87,wash),(14.3,.66,wash),(15.25,.35,wash),(15.9,.11,white)])
VESTIBULE=(-2,-13.05,4.05,5.3,.7,[(-.7,1,stone),(.5,1,window),(3.45,1,white),(3.7,1.02,wash),(4.95,.91,wash),(5.6,.61,white)])
pavilions=[(x,-6.6,5.7,10.8,2.0,PAVILION) for x in (-33.5,29.3)]
wings=barrel_solid(-34,29,-2.4,5.25,2.15); ends=[s for p in pavilions for s in room_solid(*p)]
centre=room_solid(*ROTUNDA); tower=room_solid(*DRUM); hall=room_solid(*VESTIBULE)
gate=PLAN['door']; FLOOR=PLAN['floor']
doorway=box_solid(gate['x']-1.36,gate['x']+1.36,FLOOR,3.40,-19,-18.2)
def joined(draw,*args,through):
    """Draw a room with the parts that stand inside other rooms left out."""
    openings[:]=through
    draw(*args)
    openings.clear()
joined(barrel,-34,29,-2.4,5.25,2.15,through=ends+centre)
for p in pavilions:
    joined(room,*p,through=wings)
    for sign in (-1,1): spire(p[0],-6.6+sign*7.1,5.68,.85)
joined(room,*ROTUNDA,through=wings+hall+tower)
cx,cz=-2,-2
joined(room,*DRUM,through=centre)
spire(cx,cz,15.9,2.65)
# Projecting south vestibule: a double door under a round-arched fanlight, between two pilasters.
joined(room,*VESTIBULE,through=centre+doorway)
joined(room,cx,-9.45,1.69,.94,.18,[(5.4,1,window),(7.76,1,white),(8.31,.38,white)],through=centre+hall)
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
def arch_sash(x,z,y,w,h,spring):
    # a fixed fan of glass from `spring` up; below it the frame stands open for the leaves
    rise=y+h-spring
    edge=lambda t:(x+w/2*math.cos(t),spring+rise*math.sin(t),z)
    for i in range(12):
        a=math.pi*i/12;b=math.pi*(i+1)/12
        face([(x,spring,z),edge(a),edge(b)],window,[(.03,.6),(.21,.6),(.21,.9)])
        beam(edge(a),edge(b),.12,white)
        # the wall's flat piece between the round arch and the square opening behind it
        out=lambda t:(x+(w/2 if math.cos(t)>=0 else -w/2),max(edge(t)[1],spring),z+.01)
        face([edge(a),out(a),out(b),edge(b)],white)
        if (i==5): face([(x+w/2,spring+rise,z+.01),(x-w/2,spring+rise,z+.01),edge(b)],white)
    for k in range(1,6):
        t=math.pi*k/6; beam((x,spring,z-.03),(edge(t)[0],edge(t)[1],z-.03),.05,white)
    beam((x-w/2,spring,z-.03),(x+w/2,spring,z-.03),.13,white)
    for side in (-1,1): beam((x+side*w/2,y,z),(x+side*w/2,spring,z),.15,white)
# Front glass lantern over the entrance is visible from the foot of the stair.
arch_sash(cx,-10.42,5.55,2.64,2.34,5.62)
for dx in [-1.85,1.85]:
    box(cx+dx,-18.42,.46,.62,-.5,3.5,white)
    box(cx+dx,-18.44,.62,.74,-.5,FLOOR+.24,white)
    box(cx+dx,-18.44,.62,.74,3.28,3.46,white)
box(cx,-18.5,4.7,.78,3.46,3.74,white)
box(cx,-18.52,4.95,.92,3.74,3.84,white)
arch_sash(cx,-18.4,FLOOR,2.56,3.0,FLOOR+gate['height']+.05)
# The two leaves: a kick panel, a middle rail and small panes, each a node of its own at its hinge.
def leaf(side):
    w=gate['half']-.015; h=gate['height']-.02; x=lambda t:-side*t
    def bar(a,b,y0,y1,d=.05):
        lo,hi=sorted((x(a),x(b))); box((lo+hi)/2,0,hi-lo,d,y0,y1,white)
    bar(0,.1,.01,h);bar(w-.1,w,.01,h);bar(.1,w-.1,.01,.2);bar(.1,w-.1,.2,.72,.03);bar(.1,w-.1,.72,.84);bar(.1,w-.1,h-.11,h)
    face([(x(.1),.84,0),(x(w-.1),.84,0),(x(w-.1),h-.11,0),(x(.1),h-.11,0)],window,[(.06,.1),(.2,.1),(.2,.4),(.06,.4)])
    for k in (1,2): bar(.1+(w-.2)*k/3-.014,.1+(w-.2)*k/3+.014,.84,h-.11,.035)
    for k in (1,2,3): bar(.1,w-.1,.84+(h-.95)*k/4-.014,.84+(h-.95)*k/4+.014,.035)
    for z in (-.06,.06): beam((x(w-.05),.92,z),(x(w-.05),1.16,z),.028,brass)
brass=paint('Door brass',(176,140,74),.35)
whole=batches; leaves=[]
for i,side in enumerate((-1,1)):
    batches=defaultdict(lambda:[[],[],[],[]]); leaf(side)
    leaves.append((i,(gate['x']+side*gate['half'],FLOOR,gate['z']-.02),batches))
batches=whole
# A stone landing and two steps, between low cheek walls with a planted urn on each.
half=PLAN['stepsHalf']; back=gate['z']+.12
tread=paint('Entrance stone',(196,188,172),.85)
for end,h in PLAN['steps']:
    box(cx,(back+end)/2,2*half,back-end,-.6,h,tread)
front=PLAN['steps'][-1][0]
for side in (-1,1):
    box(cx+side*(half+.2),(gate['z']+front)/2,.4,gate['z']-front,-.6,FLOOR+.22,stone)
    box(cx+side*(half+.2),(gate['z']+front)/2,.52,gate['z']-front+.1,FLOOR+.22,FLOOR+.32,tread)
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
        joined(room,x,z,1.13,.38,.09,[(3.2,1,window),(4.85,1,white),(5.35,.24,white)],through=ends)  # (nothing hangs into the room)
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
# Lowland tropics behind the translucent sashes: a palm under the dome, tree ferns, banana
# leaves and dark planting masses along both wings (seen through the glass, not from inside).
atlas=K.foliage_atlas(seed=41)
index=len(writer.gltf['images'])
writer.gltf['images'].append({'name':'Tropical foliage','bufferView':writer._view(K.png(atlas),None),'mimeType':'image/png'})
writer.gltf['textures'].append({'source':index})
fronds=paint('Tropical foliage',(255,255,255),.8)
writer.gltf['materials'][fronds]['pbrMetallicRoughness']['baseColorTexture']={'index':len(writer.gltf['textures'])-1}
writer.gltf['materials'][fronds]['alphaMode']='MASK'
writer.gltf['materials'][fronds]['alphaCutoff']=.5
mass=paint('Tropical planting mass',(52,78,44),.9)
trunk=paint('Palm trunk',(112,98,78),.95)
rng=np.random.default_rng(1879)
def frond_card(base,az,length,width,droop,cell=0):
    bx,by,bz=base; dx,dz=math.cos(az),math.sin(az); sx,sz=-dz,dx
    u0,u1=(0,.5) if cell==0 else (.5,1)
    pts=[]
    for t in (0,.5,1):
        r=length*t; y=by+length*.5*math.sin(t*1.4)-droop*t*t
        pts.append(((bx+dx*r-sx*width/2,y,bz+dz*r-sz*width/2),(bx+dx*r+sx*width/2,y,bz+dz*r+sz*width/2),1-t))
    for (a0,a1,v0),(b0,b1,v1) in zip(pts,pts[1:]):
        face([a0,a1,b1,b0],fronds,[(u0,v0),(u1,v0),(u1,v1),(u0,v1)])
def blob(cx,cy,cz,rx,ry,rz):
    seg,rings=8,4
    for i in range(seg):
        for j in range(rings):
            def P(ii,jj):
                th=2*math.pi*ii/seg; ph=-math.pi/2+math.pi*jj/rings
                return (cx+rx*math.cos(ph)*math.cos(th),cy+ry*math.sin(ph),cz+rz*math.cos(ph)*math.sin(th))
            face([P(i,j),P(i+1,j),P(i+1,j+1),P(i,j+1)],mass)
def palm(x,z,h):
    beam((x,-.2,z),(x+.25,h,z+.1),.42,trunk)
    for k in range(14):
        frond_card((x+.25,h,z+.1),k*2.39996,3.6,1.3,1.8)
def tree_fern(x,z,h):
    beam((x,-.2,z),(x,h,z),.26,trunk)
    for k in range(10):
        frond_card((x,h,z),k*2.39996+rng.random(),2.2,1.0,1.3)
palm(-2.6,-1.4,11.5); palm(0.8,-3.6,8.5)
for a_ in range(6):
    t=a_*math.pi/3+.3; tree_fern(-2+5.2*math.cos(t),-2+5.0*math.sin(t),2.2+rng.random()*1.6)
for x0,x1 in [(-31,-9),(7,27)]:
    for x in np.arange(x0,x1,2.6):
        blob(x+rng.random(),1.1,-2.4+(rng.random()-.5)*4,1.3,1.4+rng.random()*.8,1.2)
        frond_card((x,1.6,-2.4+(rng.random()-.5)*3),rng.random()*6.28,1.9,1.0,.8)
        if rng.random()<.45: tree_fern(x+1.3,-2.4+(rng.random()-.5)*3,1.6+rng.random())
for x in (-33.5,29.3):
    for k in range(5):
        tree_fern(x+(rng.random()-.5)*6,-6.6+(rng.random()-.5)*12,1.4+rng.random()*1.4)
        blob(x+(rng.random()-.5)*7,1.0,-6.6+(rng.random()-.5)*14,1.4,1.5,1.4)

def shade(pos, mat):
    y=pos[:,1]
    k=.74+.26*np.clip((y+.9)/3.2,0,1)
    if mat in (wash,lattice):
        k=k*(.9+.1*np.clip((y-3)/12,0,1))
    if mat in (fronds,mass,trunk):
        k=np.full_like(y,.8)
    rgba=np.stack([k,k,k*.99,np.ones_like(k)],1)
    return (rgba*255+.5).astype(np.uint8)
def write_batch(mat,batch,parent=None):
    pos,norm,uv,ids=batch
    P=np.asarray(pos)
    mesh=writer.mesh(writer.gltf['materials'][mat]['name'],P,np.asarray(norm),np.asarray(ids),mat,
                     extra_attributes={'COLOR_0':(shade(P,mat),UBYTE,True)})
    prim=writer.gltf['meshes'][mesh]['primitives'][0]
    if mat in (wash,window,lattice,fronds):
        prim['attributes']['TEXCOORD_0']=writer.accessor(np.asarray(uv),FLOAT,ARRAY_BUFFER)
    return writer.node(writer.gltf['materials'][mat]['name'],mesh=mesh,root=parent is None)
for mat,batch in batches.items(): write_batch(mat,batch)
for i,at,parts in leaves:
    writer.node(f'door-leaf-{i}',children=[write_batch(m,b,parent=i) for m,b in parts.items()],translation=at,root=True)
writer.write(str(ROOT/'public/models/conservatory-valley.glb'))
conservatory_inside.build(PLAN,lining,wings+ends+centre+tower+hall,str(ROOT/'public/models/conservatory-inside.glb'))
