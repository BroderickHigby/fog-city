"""The public-facing dining room and its open terrace, beyond the west passage.

The fitted six-window restaurant is one room. Its two doors enclose the
restaurant. Both ends of the outdoor dining enclosure open onto the plaza.
"""
import json
import math
import struct
import tempfile
import zlib
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix

import fc
import ferry_north_market as finishes
import ferry_south_market as market

DATA = Path(__file__).resolve().parents[1] / "data"
PATIO = json.loads((DATA / "north-dining-patio.json").read_text())
GROUND = json.loads((DATA / "north-dining-patio-grade.json").read_text())


def terrace_grade(x,d):
    return finishes.grade(x,-d,GROUND,start=0)


def low_reflection_glass():
    """A finely screened specular layer over the open view into the restaurant.

    The asset renderer uses masked or opaque surfaces. Each light has an
    actual closed pane, with sparse specular coverage through the middle and
    stronger streaks at the edge. No sorted transparency pass is required.
    """
    name="ferry_dining_clear_glass"
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    length=256
    y,x=np.mgrid[:length,:length]/length
    # Broad double reflections gathered on the side lights at oblique angles.
    # Leave the central pane optically clear. Isolated opaque flecks would
    # scintillate as the player walks past a 5 m high sheet.
    left=(x < .022+.024*y)
    diagonal=x-(.022+.18*y)
    side_reflection=(y<.62)&(diagonal>.005)&(diagonal<.022+.025*(.62-y))
    upper_return=(x>.92+.08*y)&(y<.31)
    rgba=np.empty((length,length,4),dtype=np.uint8)
    rgba[:,:,:3]=np.clip(np.array([97,104,100])[None,None,:]+13*y[:,:,None],0,255)
    rgba[:,:,3]=np.where(left|side_reflection|upper_return,255,0)
    def chunk(kind,data):
        return struct.pack(">I",len(data))+kind+data+struct.pack(">I",zlib.crc32(kind+data))
    raw=b"".join(bytes([0])+row.tobytes() for row in rgba)
    png=(b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",length,length,8,6,0,0,0))
         +chunk(b"IDAT",zlib.compress(raw,9))+chunk(b"IEND",b""))
    with tempfile.TemporaryDirectory() as directory:
        image=Path(directory)/"dining-glass-screen.png"
        image.write_bytes(png)
        mat=fc.material(name,rough=.10,metal=.28,image=str(image),alpha_clip=.46)
        mat.node_tree.nodes.get("Image Texture").image.pack()
    return mat


def glazing(mb,cx,r,depth,low,spring,pane,bay):
    """Clear lights have dark meeting rails and glass-edge highlights.

    Upper pieces retain more sky reflection; the eye can see past the jambs
    to the separate room. Do not obscure the dining room with an office plate.
    """
    y=-depth+.046
    door = bay in (0,5)
    bottom=low if door else low+.69
    # Bronze-framed opaque spandrels meet the window stool. The end doors
    # instead meet a threshold at floor level, with a kickplate and pull.
    if not door:
        mb.box(cx-r,-depth,low,cx+r,y,bottom,finishes.FRAME,skip=("-z","-x","+x","-y"))
        mb.boxc(cx,y+.035,bottom,2*r,.145,.064,market.STEEL,skip=("-y","-x","+x"))
    # Close the entire arched opening at the same plane as its pedestrian
    # blocker. The fanlight follows the arch all the way to its crown.
    edge=[(cx-r,-depth,low),(cx+r,-depth,low)]
    edge.extend((cx+r*math.cos(math.pi*i/12),-depth,spring+r*math.sin(math.pi*i/12))
                for i in range(13))
    uv=[((x-cx+r)/(2*r),(z-low)/(spring+r-low)) for x,_,z in edge]
    mb.poly_n(edge,low_reflection_glass(),(0,1,0),uv=uv)
    h=2.70+market_floor_at(cx)
    for x in (cx-r/3,cx+r/3):
        high=spring+math.sqrt(r*r-(x-cx)**2)
        mb.boxc(x,y,(bottom+high)/2,.065,.095,high-bottom,finishes.FRAME,
                skip=("-y","-z","+z"))
    for z,width in ((h,2*r),(spring,2*r)):
        mb.boxc(cx,y,z,width,.11,.065,finishes.FRAME,skip=("-y","-x","+x"))
    if door:
        mb.boxc(cx,y,low+.115,2*r/3-.04,.07,.14,finishes.FRAME,skip=("-y","-x","+x"))
        mb.boxc(cx-r*.23,y+.057,low+1.17,.034,.094,.38,market.STEEL,skip=("-y",))
        mb.boxc(cx,y,low+.046,2*r/3,.12,.048,market.STEEL,skip=("-z","-x","+x"))


def market_floor_at(x):
    # The room has a continuous dimensioned threshold along the building.
    # In the interior the native terrain falls away from these elevations.
    return finishes.grade(x,-.82,ROOM_GRADE,start=0)+.024


ROOM_GRADE=json.loads((DATA/"north-gotts-grade.json").read_text())


def tabletop(mb,cx,d,top,width,length,material):
    # A real timber edge, with a recessed joint down the middle.
    for side in (-1,1):
        x=cx+side*(width/4+.002)
        half=width/4-.004;ends=(d-length/2,d+length/2)
        ring=[(x-half,-ends[0]),(x+half,-ends[0]),(x+half,-ends[1]),(x-half,-ends[1])]
        mb.poly_n([(*q,top) for q in ring],material,(0,0,1),
                  uv=[(.02,.02),(.98,.02),(.98,.98),(.02,.98)])
        for i,(a,b) in enumerate(zip(ring,ring[1:]+ring[:1])):
            normal=((0,1,0),(1,0,0),(0,-1,0),(-1,0,0))[i]
            mb.poly_n([(*a,top-.055),(*b,top-.055),(*b,top),(*a,top)],
                      material,normal,uv=[(.13,.02),(.13,.98),(.19,.98),(.19,.02)])


def dining_table(mb,cx,d,ground,width,length,height,wood):
    top=ground(cx,d)+height
    tabletop(mb,cx,d,top,width,length,wood)
    for dd in (-.31*length,.31*length):
        f=ground(cx,d+dd)
        mb.boxc(cx,-d-dd,(top-.055+f)/2,.085,.12,top-.055-f,finishes.FRAME,skip=("+z","-z"))
        mb.boxc(cx,-d-dd,f+.044,width*.80,.13,.072,finishes.FRAME,skip=("-z",))


def terrace_chair(mb,cx,d,side,red):
    cfg=PATIO["chairs"]
    floor=terrace_grade(cx,d)
    seat=floor+cfg["seatHeight"]
    half_w,half_d=cfg["width"]/2,cfg["depth"]/2
    def point(u,v,z):
        return (cx+side*u,-d-v,z)
    # A bent pressed-steel seat with a small front lip, a pierced back,
    # and four tapered legs. The back stands at the side away from its table.
    for profile in (((-half_w,seat-.032),(-half_w+.015,seat)),
                    ((-half_w+.015,seat),(half_w-.055,seat+.012)),
                    ((half_w-.055,seat+.012),(half_w-.024,seat+.060))):
        (a,z0),(b,z1)=profile
        mb.poly_n([point(a,-half_d,z0),point(a,half_d,z0),
                   point(b,half_d,z1),point(b,-half_d,z1)],red,(-side*.3,0,1))
    lo,hi=floor+cfg["backLower"],floor+cfg["height"]
    # Slightly rounded back, two readable faces. The opening above the seat
    # distinguishes these chairs from the heavy solid benches in the market.
    u0,u1=half_w-.035,half_w
    for a,b,ua,ub in ((-half_d,-half_d*.68,u0,u1),(-half_d*.68,half_d*.68,u1,u1),
                       (half_d*.68,half_d,u1,u0)):
        pts=[point(ua,a,lo),point(ub,b,lo),point(ub,b,hi),point(ua,a,hi)]
        mb.poly_n(pts,red,(-side,0,0))
        mb.poly_n(pts,red,(side,0,0))
    for foot in (-1,1):
        for face in (-1,1):
            u=face*(half_w-.045)
            v=foot*(half_d-.047)
            a=point(u+face*.040,v+foot*.030,terrace_grade(cx+side*(u+face*.040),d+v+foot*.030))
            b=point(u,v,lo+.02 if face==1 else seat)
            mb.cyl_between(a,b,.018,3,red,caps=False)


def railing(mb):
    cfg=PATIO["rails"]
    a,b=cfg["south"],cfg["north"]
    d,end=cfg["streetDepth"],cfg["endDepth"]
    count=cfg["streetSections"]
    points=[(a,end)]+[(a+(b-a)*i/count,d) for i in range(count+1)]+[(b,end)]
    for i,(x,y) in enumerate(points):
        f=terrace_grade(x,y)
        lit=i in (0,len(points)-1) or (i-1)%cfg["litPostEvery"]==0 or i==count+1
        half=cfg["postHalf"] if lit else cfg["plainPostHalf"]
        mb.boxc(x,-y,f+.51,half*2,half*2,1.02,market.STEEL,skip=("-z",))
        if lit:
            mb.boxc(x,-y,f+1.074,half*1.49,half*1.49,.11,market.LAMP,skip=("-z",))
            cap_width=2*half*cfg["capHalfFactor"]
            mb.boxc(x,-y,f+cfg["capHeight"]-.013,cap_width,cap_width,.026,finishes.FRAME,skip=("-z",))
    for (xa,da),(xb,db) in zip(points,points[1:]):
        za,zb=terrace_grade(xa,da),terrace_grade(xb,db)
        for h in cfg["barCenters"]:
            # Rectangular steel rail follows the plane between two real post bases.
            width=cfg["barHalf"]
            lateral=(0,width) if da==db else (width,0)
            ax,ay=lateral
            core=[(xa-ax,-da-ay,za+h),(xb-ax,-db-ay,zb+h),
                  (xb+ax,-db+ay,zb+h),(xa+ax,-da+ay,za+h)]
            for j,k in ((0,1),(2,3)):
                p,q=core[j],core[k]
                mb.poly([(*p[:2],p[2]-width/2),(*q[:2],q[2]-width/2),
                         (*q[:2],q[2]+width/2),(*p[:2],p[2]+width/2)],market.STEEL)
            mb.poly_n([(x,y,z+width/2) for x,y,z in core],market.STEEL,(0,0,1))


def planter(mb,x,d,num,leaf,zinc):
    f=terrace_grade(x,d)
    r,h=PATIO["planters"]["radius"],PATIO["planters"]["height"]
    low=min(terrace_grade(x+r*math.cos(i*math.pi/4),d+r*math.sin(i*math.pi/4)) for i in range(8))
    mb.push(Matrix.Translation((x,-d,f)))
    # Rolled tub rim and galvanized sides have separate base, dirt line and a
    # warm rim highlight. The UV runs around the tub and down to its foot.
    count=12
    def ring(rad,lev):
        return [(rad*math.cos(math.tau*i/count),rad*math.sin(math.tau*i/count),lev)
                for i in range(count)]
    rows=[ring(rad,z) for rad,z in ((.84*r,low-f),(.99*r,h-.05),(r+.018,h-.04),(r+.018,h))]
    for j,(lower,upper) in enumerate(zip(rows,rows[1:])):
        for i in range(count):
            k=(i+1)%count
            u=i/count;v=(i+1)/count
            t0,t1=((.01,.90),(.90,.93),(.93,.99))[j]
            mb.poly_n([lower[i],lower[k],upper[k],upper[i]],zinc,(upper[i][0],upper[i][1],0),
                      uv=[(u,t0),(v,t0),(v,t1),(u,t1)])
    mb.poly_n(rows[-1],finishes.FRAME,(0,0,1))
    # A continuous mesh gives the clipped crown smooth normals. Each ring
    # shares its actual vertices with the next, including the texture seam.
    count=11
    levels=((.20,.60),(.43,.89),(.46,1.18),(.43,1.43),(.32,1.57),(.16,1.62))
    ids=[]
    for j,(radius,level) in enumerate(levels):
        current=[]
        for i in range(count):
            ang=math.tau*(i+.18*(j%2))/count+num*.37
            # Vary the clipped outline gently through the whole height.
            rad=radius*(1+.068*math.sin(3*ang+num)+.075*math.cos(5*ang-j*.42))
            z=level+.052*math.sin(4*ang+num+j*.25)
            current.append(mb.v((rad*math.cos(ang),rad*math.sin(ang),z)))
        if ids:
            for i in range(count):
                k=(i+1)%count
                u,v=i/count,(i+1)/count
                v0,v1=(j-1)/(len(levels)-1),j/(len(levels)-1)
                mb.face([ids[i],ids[k],current[k],current[i]],leaf,True,
                        uv=[(u,v0),(v,v0),(v,v1),(u,v1)])
        ids=current
    crown=mb.v((.019,-.02,levels[-1][1]+.045))
    for i in range(count):
        k=(i+1)%count
        mb.face([ids[i],ids[k],crown],leaf,True,
                uv=[(i/count,.9),(k/count,.9),((i+.5)/count,.99)])
    mb.pop()


def terrace(mb):
    red=fc.material("dining_enamel_vermilion","#cf342c",.42,.26)
    wood=fc.material("dining_oiled_oak","#f1e6d4",.46)
    leaf=fc.material("dining_myrtle","#f5f5ef",.63)
    zinc=fc.material("dining_galvanized_tub","#e4e4da",.42,.46)
    railing(mb)
    cfg=PATIO["tables"]
    chair=PATIO["chairs"]
    for x,d in cfg["centers"]:
        dining_table(mb,x,d,terrace_grade,cfg["width"],cfg["depth"],cfg["height"],wood)
        for s in (-1,1):
            for dd in (-chair["depthOffset"],chair["depthOffset"]):
                terrace_chair(mb,x+s*chair["sideOffset"],d+dd,s,red)
    for i,(x,d) in enumerate(PATIO["planters"]["centers"]):
        planter(mb,x,d,i,leaf,zinc)


def room(mb,axes,paint,floor_rect,wall_rect):
    near,far=.82,7.60
    left,right=axes[0],axes[-1]
    ceiling=5.53
    # Stone follows the six surveyed thresholds. Inside this grade the native
    # terrain falls away; the tables stand level on a continuous finished floor.
    for a,b in zip(axes,axes[1:]):
        ga,gb=market_floor_at(a),market_floor_at(b)
        paint(mb,[(a,-near,ga),(b,-near,gb),(b,-far,gb),(a,-far,ga)],
              (0,0,1),floor_rect,[(0,.17),(1,.17),(1,.77),(0,.77)])
        paint(mb,[(a,-far,ga-.15),(b,-far,gb-.15),(b,-far,ceiling),(a,-far,ceiling)],
              (0,1,0),wall_rect,[(.24,0),(.54,0),(.54,.98),(.24,.98)])
        paint(mb,[(a,-near,ceiling),(b,-near,ceiling),(b,-far,ceiling),(a,-far,ceiling)],
              (0,0,-1),wall_rect,[(.35,.20),(.48,.20),(.48,.94),(.35,.94)])
    for x,n in ((left,1),(right,-1)):
        paint(mb,[(x,-near,market_floor_at(x)-.15),(x,-far,market_floor_at(x)-.15),
                  (x,-far,ceiling),(x,-near,ceiling)],(n,0,0),
              wall_rect,[(.12,0),(.58,0),(.58,.98),(.12,.98)])

    # The long serving line sits opposite the windows. Trim, brushed counter,
    # white facing and a divided stainless backsplash create separate depths.
    a,b=axes[1]-.60,axes[-2]+.70
    for start,end in zip(axes[1:5],axes[2:6]):
        ga,gb=market_floor_at(start),market_floor_at(end)
        paint(mb,[(start,-4.95,ga),(end,-4.95,gb),(end,-4.95,1.35),(start,-4.95,1.35)],
              (0,1,0),wall_rect,[(.55,.07),(.88,.07),(.88,.32),(.55,.32)])
    mb.box(a,-6.0,1.32,b,-4.86,1.42,market.STEEL,skip=("-z",))
    mb.box(a,-6.98,3.52,b,-6.08,3.85,finishes.INSET,skip=("+z",))
    # Warm projected pass light under the pick-up hood; avoid lighting walls.
    mb.box(a+.13,-6.35,3.50,b-.13,-6.19,3.54,market.LAMP,skip=("-y","+z"))
    # Four set-back pick-up stations have a softly lit tile backsplash and a
    # warm field below the hood rather than one grey wall. The case fronts,
    # plates and bottles sit at their own depths, behind the counter edge.
    for i in range(4):
        x=axes[i+1]+.5
        paint(mb,[(x,-7.02,1.94),(x+2.81,-7.02,1.94),(x+2.81,-7.02,3.52),(x,-7.02,3.52)],
              (0,1,0),wall_rect,[(.66,.06),(.89,.06),(.89,.65),(.66,.65)])
        mb.box(x+.02,-6.76,3.42,x+2.78,-6.65,3.49,market.LAMP,skip=("-y","+z","-x","+x"))
        for k in (0,1,2):
            xx=x+.28+k*.40
            tint=(finishes.GOODS[0],finishes.GOODS[1],finishes.GOODS[2])[k]
            mb.box(xx,-6.84,2.56,xx+.137,-6.63,2.78+.05*(k%2),tint,skip=("-z","-y"))
        # The raised, brand-free counter symbols occupy the transoms in
        # perspective as in the architect's view: cup, steam and service tray.
        icon=fc.material("dining_enamel_vermilion","#cf342c",.42,.26)
        sign_x=x+1.16
        sy=-5.45
        if i in (0,3):
            mb.poly_n([(sign_x-.31,sy,3.88),(sign_x+.24,sy,3.88),
                       (sign_x+.33,sy,4.38),(sign_x-.39,sy,4.38)],icon,(0,1,0))
            mb.boxc(sign_x+.37,sy+.007,4.18,.125,.05,.16,icon,skip=("-y","-z","+z"))
            mb.boxc(sign_x,sy,3.84,.83,.07,.046,market.LAMP,skip=("-y","-x","+x"))
        else:
            mb.poly_n([(sign_x-.46,sy,4.02),(sign_x+.46,sy,4.02),
                       (sign_x+.37,sy,4.21),(sign_x+.12,sy,4.34),
                       (sign_x-.12,sy,4.34),(sign_x-.37,sy,4.21)],icon,(0,1,0))
            mb.boxc(sign_x,sy,3.94,.94,.064,.065,market.LAMP,skip=("-y","-x","+x"))
            mb.boxc(sign_x,sy,3.84,.83,.064,.083,icon,skip=("-y","-x","+x"))
        mb.box(x,-7.04,1.4,x+2.65,-6.47,2.03,market.STEEL,skip=("-z","-y"))
        mb.box(x+.13,-7.1,2.52,x+2.46,-6.87,2.57,finishes.SHELF,skip=("-y",))
        mb.box(x+.19,-6.99,2.57,x+.38,-6.86,2.83,finishes.GOODS[0],skip=("-z",))
    # Communal tables and facing timber benches perpendicular to the windows.
    for i,(a,b) in enumerate(zip(axes,axes[1:])):
        center=(a+b)/2
        if i in (0,5):
            continue
        x=center-.18
        ground=lambda u,d:market_floor_at(u)
        d=2.38
        dining_table(mb,x,d,ground,.80,2.06,.77,finishes.SHELF)
        for side in (-1,1):
            xx=x+side*.73
            mb.boxc(xx,-d,ground(xx,d)+.45,.30,1.78,.065,finishes.SHELF,skip=("-z",))
            for dd in (-.53,.53):
                base=ground(xx,d+dd)
                mb.boxc(xx,-d-dd,base+.22,.18,.12,.44,finishes.FRAME,skip=("-z","+z"))
    # Cylindrical opal pendant lamps hang well above the seats, sited behind the
    # glazing so their parallax against the food counter reads from the street.
    for i,(a,b) in enumerate(zip(axes,axes[1:])):
        x=(a+b)/2+.42
        d=2.40 if i%2 else 3.02
        mb.push(Matrix.Translation((x,-d,0)))
        mb.cylinder(.023,4.24,ceiling,4,finishes.FRAME,caps=False)
        mb.cylinder(.145,3.64,4.23,8,market.LAMP,caps=False)
        for z in (3.62,4.21):
            mb.cylinder(.164,z,z+.041,8,finishes.FRAME,caps=False)
        mb.pop()


def build(mb,axes,paint,floor_rect,wall_rect):
    room(mb,axes,paint,floor_rect,wall_rect)
    terrace(mb)
