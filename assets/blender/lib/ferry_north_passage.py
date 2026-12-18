"""Measured west street face between the Ferry Building arcade and its north corner.

Distances are local metres. The survey's x increases north. Doorway depth
increases from the street toward the nave; the mesh builder's local y is -depth.
The public opening has two upper window axes and no pier in its street mouth.
"""
from bisect import bisect_right
import json
import math
from pathlib import Path

from mathutils import Matrix

from ferry_north_paving import paving_triangles
import ferry_north_market as market_bays
import ferry_south_market as market
import ferry_north_dining as dining


DATA = Path(__file__).resolve().parents[1] / "data"
STATIONS = json.loads((DATA / "north-passage-stations.json").read_text())
PASSAGE = json.loads((DATA / "north-public-passage-contact.json").read_text())
PAVEMENT = json.loads((DATA / "north-public-passage-grade.json").read_text())
DINING_PAVEMENT = json.loads((DATA / "north-gotts-grade.json").read_text())


def registered_x(old_x):
    old, measured = STATIONS["oldAxes"], STATIONS["axes"]
    i = min(len(old) - 2, max(0, bisect_right(old, old_x) - 1))
    fraction = (old_x - old[i]) / (old[i + 1] - old[i])
    return measured[i] + fraction * (measured[i + 1] - measured[i])


def register_original_vertices(mesh, count):
    # The earlier geometry already uses native heights sampled at these physical
    # stations. Only x moves; elevations, atlas UVs, and the model origin stay put.
    for i in range(count):
        vertex = mesh.vertices[i]
        vertex.co.x = registered_x(vertex.co.x)
    mesh.update()


def elevation(grid, x, depth):
    return market_bays.grade(x, -depth, grid, start=0)


def plate_uv(rect, u, v):
    x, y, w, h = rect
    u = min(.9998, max(.0002, u))
    v = min(.9998, max(.0002, v))
    return ((x + w*u) / 2048, 1 - (y + h*(1-v)) / 1344)


FLOOR = (8, 8, 640, 1280)
WALL = (672, 8, 1360, 640)
GLASS = (672, 672, 512, 384)


def covered_surface(mb, vertices, normal, rect, coords):
    mb.poly_n(vertices, market_bays.SEATING_ATLAS, normal,
              uv=[plate_uv(rect, u, v) for u, v in coords])


def front(mb, left, right, depth, bottom, top, material):
    mb.poly_n([(left,-depth,bottom),(right,-depth,bottom),
               (right,-depth,top),(left,-depth,top)], material, (0,1,0))


def pavement(mb, grid, x0, x1, d0, d1, finish):
    """Retain terrain breaks and simplify cells within a 4 mm height tolerance."""
    xs = [x0, *(v for v in grid["x"] if x0+.00001 < v < x1-.00001), x1]
    ds = [d0, *(v-2.10 for v in grid["z"] if d0+.00001 < v-2.10 < d1-.00001), d1]
    heights = [[elevation(grid,x,d)+finish for x in xs] for d in ds]
    triangles=list(paving_triangles(xs,[-d for d in ds],heights,.004))
    for corners in triangles:
        if grid is DINING_PAVEMENT:
            # These six thresholds are in the daylight end of the north atlas.
            # The south gallery material has site-specific vertex shading.
            uv=[((x-x0)/(x1-x0),(-y+.035)/11.1) for x,y,_ in corners]
            covered_surface(mb,corners,(0,0,1),FLOOR,uv)
        else:
            # Keep shelter falloff continuous into the nave. The screened throat
            # has no additional street opening to reset its floor to daylight.
            uv = [((x-x0)/(x1-x0), floor_shade_depth(-y)) for x,y,_ in corners]
            covered_surface(mb,corners,(0,0,1),FLOOR,uv)
    if grid is PAVEMENT and d0<0:
        foyer_joints(mb,triangles,x0,x1,d0,d1)


def foyer_joints(mb,triangles,x0,x1,d0,d1):
    """Narrow mortar seams follow the actual drawn pavement triangles."""
    def height(x,d):
        y=-d
        for a,b,c in triangles:
            dx,dy=x-a[0],y-a[1]
            bx,by=b[0]-a[0],b[1]-a[1]
            cx,cy=c[0]-a[0],c[1]-a[1]
            det=bx*cy-cx*by
            u,v=(dx*cy-dy*cx)/det,(bx*dy-by*dx)/det
            if min(u,v,1-u-v)>=-.00001:
                return a[2]+u*(b[2]-a[2])+v*(c[2]-a[2])
        raise ValueError("foyer joint fell outside its surveyed paving")

    def seam(a,b):
        ax,ad=a
        bx,bd=b
        ah,bh=height(ax,ad),height(bx,bd)
        mx,md=(ax+bx)/2,(ad+bd)/2
        if math.hypot(bx-ax,bd-ad)>.90 and any(
            abs(height(ax+(bx-ax)*t,ad+(bd-ad)*t)-(ah+(bh-ah)*t))>.0025
            for t in (.25,.5,.75)):
            seam(a,(mx,md))
            seam((mx,md),b)
            return
        # Only the slight surface-darkening of the thin recess is modeled.
        # Pick up the stone's own grain with a darker swatch from under cover.
        wx,wd=(.010,0) if ax==bx else (0,.010)
        corners=[(ax-wx,ad-wd),(bx-wx,bd-wd),(bx+wx,bd+wd),(ax+wx,ad+wd)]
        points=[(x,-d,height(x,d)+.003) for x,d in corners]
        uv=[((x-x0)/(x1-x0),min(.99,floor_shade_depth(d)+.40)) for x,d in corners]
        covered_surface(mb,points,(0,0,1),FLOOR,uv)

    left,right=x0+.021,x1-.021
    rows=[d0+.023,1.23,2.65,4.07,5.49,6.91,d1-.023]
    for d in rows[1:-1]:
        seam((left,d),(right,d))
    for row,(near,far) in enumerate(zip(rows,rows[1:])):
        x=left+(.78 if row%2 else 1.66)
        while x<right-.20:
            seam((x,near+.012),(x,far-.012))
            x+=1.88


def floor_shade_depth(depth):
    foyer=PASSAGE["foyer"]["depth"]
    if depth <= foyer:
        return (depth+.035)/11.135
    return (foyer+.035)/11.135+.28*(depth-foyer)/(PASSAGE["nave"]["backDepth"]-foyer)


def ceiling(mb,left,right,near,far,height):
    mb.poly_n([(left,-near,height),(right,-near,height),(right,-far,height),
               (left,-far,height)],market.SOFFIT,(0,0,-1))


def inside_wall(mb, x0,d0,x1,d1,height,normal):
    # Emit the interior face only. Its bottom follows the native grade and the
    # plinth breaks up the junction between sheltered paving and masonry.
    length=math.hypot(x1-x0,d1-d0)
    n=max(1,math.ceil(length/1.8))
    for i in range(n):
        u,v=i/n,(i+1)/n
        xa,da=x0+(x1-x0)*u,d0+(d1-d0)*u
        xb,db=x0+(x1-x0)*v,d0+(d1-d0)*v
        h0,h1=elevation(PAVEMENT,xa,da)-.018,elevation(PAVEMENT,xb,db)-.018
        base=max(h0,h1)+.17
        a,b=(xa,-da),(xb,-db)
        left=.20+.50*u
        right=.20+.50*v
        # The damp, scuffed foot of the surveyed sheltered stone replaces a
        # bright exterior plinth. Its twelve-millimetre batter meets the floor.
        dx,dy=normal[0]*.012,normal[1]*.012
        covered_surface(mb,[(xa+dx,-da+dy,h0),(xb+dx,-db+dy,h1),
                           (*b,base),(*a,base)],normal,WALL,
                        [(left,0),(right,0),(right,.035),(left,.035)])
        # The first half of the reused wall plate contains the sheltered return.
        covered_surface(mb,[(*a,base),(*b,base),(*b,height),(*a,height)],normal,
                        WALL,[(left,base/5.84),(right,base/5.84),(right,height/5.84),(left,height/5.84)])


def side_lights(mb, x, spans, direction):
    """Glazed shop lights in the passage returns. Slim bronze pieces project 3 cm."""
    for d0,d1 in spans:
        pane_x=x+direction*.015
        corners=[(pane_x,-d0,1.11),(pane_x,-d1,1.11),
                 (pane_x,-d1,3.66),(pane_x,-d0,3.66)]
        covered_surface(mb,corners,(direction,0,0),GLASS,[(.02,.03),(.98,.03),(.98,.96),(.02,.96)])
        for d in (d0,(d0+d1)/2,d1):
            mb.boxc(x+direction*.031,-d,2.38,.045,.048,2.62,market_bays.FRAME,
                    skip=("-z","+z","-x" if direction>0 else "+x"))
        for z,h in ((1.085,.105),(2.86,.062),(3.67,.085)):
            mb.boxc(x+direction*.041,-(d0+d1)/2,z,.07,d1-d0+.07,h,
                    market_bays.FRAME,skip=("-x" if direction>0 else "+x","-y","+y"))


def pendant(mb,x,d,ceiling_z):
    mb.push(Matrix.Translation((x,-d,ceiling_z)))
    mb.lathe([(.032,-.48),(.032,0)],4,market_bays.FRAME)
    mb.lathe([(.245,-.58),(.042,-.42)],8,
             market.STEEL)
    mb.lathe([(.10,-.69),(.211,-.65),(.223,-.59)],8,market.LAMP,cap_bottom=True)
    mb.pop()


def entrance(mb):
    street,foyer,throat,nave=(PASSAGE[key] for key in ("street","foyer","throat","nave"))
    x0,x1=street["startX"],street["endX"]
    left,right=street["clearLeftX"],street["clearRightX"]
    head,soffit=street["lintelHeight"],street["soffitHeight"]
    pier=street["pierDepth"]
    d1,d2=throat["entryDepth"],throat["endDepth"]
    ta,tb=throat["leftX"],throat["rightX"]
    th=throat["ceilingHeight"]
    na,nb=nave["leftX"],nave["rightX"]
    front_d,back_d,nh=nave["frontDepth"],nave["backDepth"],nave["ceilingHeight"]
    finish=PASSAGE["floorFinish"]
    pavement(mb,PAVEMENT,x0,x1,-.035,d1,finish)
    pavement(mb,PAVEMENT,ta,tb,d1,d2,finish)
    pavement(mb,PAVEMENT,na,nb,front_d,back_d,finish)

    # Two square dressed piers and a broad flat lintel, under two fanlights.
    for a,b in ((x0,left),(right,x1)):
        foot=min(elevation(PAVEMENT,a,0),elevation(PAVEMENT,b,pier))-.015
        mb.box(a,-pier,foot,b,.03,.73,market.BASE,skip=("-z",))
        mb.box(a,-pier,.73,b,.018,head,market.STONE,skip=("-z","+z"))
        for bottom,top,projection in ((.71,.78,.095),(4.91,4.99,.075),(5.10,5.20,.12)):
            mb.box(a,-pier,bottom,b,projection,top,market.STONE,skip=("-y",))
    mb.box(x0,-pier,head,x1,.025,6.60,market.STONE,skip=("-z","+z"))
    mb.poly_n([(left,.025,head),(right,.025,head),(right,-pier,head),(left,-pier,head)],
              market.SOFFIT,(0,0,-1))
    mb.box(x0,-.09,head+.025,x1,.13,head+.15,market.STONE,skip=("-y","+z"))
    ceiling(mb,x0,x1,pier,d1,soffit)
    inside_wall(mb,x0,foyer["southWallFromDepth"],x0,d1,soffit,(1,0,0))
    inside_wall(mb,x1,pier,x1,d1,soffit,(-1,0,0))
    side_lights(mb,x1,[(1.42,3.60),(4.08,6.70)],-1)
    side_lights(mb,x0,[(4.18,6.91)],1)
    inside_wall(mb,x0,d1,ta,d1,soffit,(0,1,0))
    inside_wall(mb,tb,d1,x1,d1,soffit,(0,1,0))
    front(mb,ta,tb,d1,th,soffit,market.SOFFIT)

    # The ten-foot throat opens at right angles into the nave. No straight
    # line of sight through the building, and no door leaf blocking the route.
    ceiling(mb,ta,tb,d1,d2,th)
    inside_wall(mb,ta,d1,ta,d2,th,(1,0,0))
    inside_wall(mb,tb,d1,tb,d2,th,(-1,0,0))
    side_lights(mb,tb,[(9.25,11.84),(13.0,15.25)],-1)
    for x in (ta,tb):
        mb.boxc(x,-d1+.017,(th+.5)/2,.074,.09,th-.5,market_bays.FRAME)
    mb.boxc((ta+tb)/2,-d1+.018,th+.11,tb-ta+.1,.095,.18,market_bays.FRAME)
    ceiling(mb,na,nb,front_d,back_d,nh)
    inside_wall(mb,na,front_d,na,back_d,nh,(1,0,0))
    inside_wall(mb,nb,front_d,nb,back_d,nh,(-1,0,0))
    inside_wall(mb,na,back_d,nb,back_d,nh,(0,1,0))
    inside_wall(mb,tb,front_d,nb,front_d,nh,(0,-1,0))
    mb.poly_n([(ta,-d2,th),(tb,-d2,th),(tb,-d2,nh),(ta,-d2,nh)],market.SOFFIT,(0,-1,0))
    # In the nave the far wall has a low granite base and a divided bronze light.
    # Its reflections and localized glow let the end wall read from the street.
    a,b=na+.38,nb-.42
    y=-back_d+.028
    covered_surface(mb,[(a,y,.98),(b,y,.98),(b,y,3.96),(a,y,3.96)],(0,1,0),
                    GLASS,[(.02,.02),(.98,.02),(.98,.98),(.02,.98)])
    for i in range(7):
        mb.boxc(a+(b-a)*i/6,y+.021,2.46,.052,.065,3.06,market_bays.FRAME,
                skip=("-y","-z","+z"))
    for z in (.98,2.97,3.96):
        mb.boxc((a+b)/2,y+.030,z,b-a+.08,.09,.085,market_bays.FRAME,skip=("-y","-x","+x"))
    # Transverse beams and modest shaded pendants follow the surveyed arcade photos.
    for d in (2.08,5.65):
        mb.box(x0,-d-.11,soffit-.21,x1,-d+.11,soffit,market.SOFFIT,skip=("-x","+x","+z"))
    center=(left+right)/2
    for d,h in ((2.03,soffit-.21),(5.61,soffit-.21),(10.27,th),(14.72,th),(18.09,nh)):
        pendant(mb,center,d,h)
    pendant(mb,nb-1.39,18.09,nh)


def arch_window(mb,left,right,bottom,top,radius,spring,depth,pane,sash,upper,cell,fanlight=None):
    """One west opening with a solid stone hood, physical reveal and recessed sash."""
    cx=(left+right)/2
    sill=7.63 if upper else bottom
    # The previous ten windows are round in elevation in the old authored
    # frame and then compressed along the street to their measured pitch.
    # Their actual vertical rise must continue across this wall as well.
    rise=1.94 if upper else radius
    n=12
    def profile(angle,r,y):
        return (cx+r*math.cos(angle),y,spring+r*rise/radius*math.sin(angle))
    for a,b in ((left,cx-radius),(cx+radius,right)):
        foot=bottom if upper else min(elevation(DINING_PAVEMENT,a,0),elevation(DINING_PAVEMENT,b,0))-.02
        if upper:
            front(mb,a,b,0,bottom,spring,market.STONE)
        else:
            hidden_end = "-x" if a == left else "+x"
            mb.box(a,-depth,foot,b,.035,.77,market.BASE,skip=("-z","+z","-y",hidden_end))
            front(mb,a,b,0,.77,spring,market.STONE)
            for za,zb,proud in ((.73,.79,.10),(spring-.11,spring-.032,.062),
                                (spring-.015,spring+.074,.093)):
                mb.box(a,-.012,za,b,proud,zb,market.STONE,skip=("-y",hidden_end))
        # At the spring line the projecting arch ring and the straight pier
        # meet at different depths. Close the return behind that narrow joint.
        if upper and cell>=2:
            front(mb,a,b,.12,spring-.14,spring+.14,market.STONE)
    if upper:
        front(mb,cx-radius,cx+radius,0,bottom,sill,market.STONE)
    for x,normal in ((cx-radius,(1,0,0)),(cx+radius,(-1,0,0))):
        low=sill if upper else elevation(DINING_PAVEMENT,x,0)-.025
        mb.poly_n([(x,0,low),(x,-depth,low),(x,-depth,spring),(x,0,spring)],
                  market.STONE,normal)
    # Stone ring is bevelled at the exposed street lip. Most of the continuous
    # upper wall is just two faces per side; its outline follows the actual arch.
    outer=radius+(.19 if upper else .215)
    for i in range(n):
        a=math.pi*i/n
        b=math.pi*(i+1)/n
        pa,pb=profile(a,radius,0),profile(b,radius,0)
        mb.poly_n([pa,pb,profile(b,radius,-depth),profile(a,radius,-depth)],
                  market.STONE,(-math.cos((a+b)/2),0,-math.sin((a+b)/2)))
        lip=.058 if upper else .091
        outer_a,outer_b=profile(a,outer,lip),profile(b,outer,lip)
        mb.poly_n([pa,pb,outer_b,outer_a],market.STONE,(0,1,0))
        # The solid spandrel has a level top. Fan each arch half to its
        # outside corner rather than subdividing a straight upper edge.
        top_corner=(right if i<n//2 else left,0,top)
        mb.poly_n([outer_a,outer_b,top_corner],market.STONE,(0,1,0))
    crown=profile(math.pi/2,outer,lip)
    mb.poly_n([crown,(right,0,top),(left,0,top)],market.STONE,(0,1,0))
    for x,outer_x in ((left,cx-outer),(right,cx+outer)):
        mb.poly_n([(x,0,spring),(outer_x,lip,spring),(x,0,top)],market.STONE,(0,1,0))
    if upper:
        mb.poly_n([(cx-radius,0,sill),(cx+radius,0,sill),(cx+radius,-depth,sill),
                   (cx-radius,-depth,sill)],market.STONE,(0,0,1))
    # The glazing sits behind the masonry, so its edges disappear inside the
    # jambs. A shallow convex highlight in the transom follows the real glass.
    if upper:
        front(mb,cx-radius,cx+radius,depth,sill,spring+rise,pane)
        # Continue the same divided sash and clipped leadwork as the surveyed
        # adjacent gallery. The first two lights sit above the wide entrance.
        rooms=((1,None,3),(None,4,None),(2,None,None),(None,0,3),
               (None,None,4),(0,2,None),(None,1,None),(3,None,0))
        mb.push(Matrix.Translation((cx,0,0)) @ Matrix.Diagonal((radius/rise,1,1,1)))
        fanlight(mb,0,rise,sill,spring,large=False,columns=3,
                 rooms=rooms[cell],masonry_recess=True)
        mb.pop()
        return
    dining.glazing(mb,cx,radius,depth,sill,spring,pane,cell)


def build(mb, upper_glass, lower_glass, sash, trim, fanlight, shell_end, end_pavilion):
    """The public passage and the six street arches toward the north corner."""
    entrance(mb)
    axes=STATIONS["axes"]
    north=STATIONS["northEndAxes"]
    gotts=PASSAGE["gotts"]
    finish=PASSAGE["floorFinish"]
    for i,(a,b) in enumerate(zip(north,north[1:])):
        # The surveyed street line continues through the west face of the taller
        # terminal attic. Its perpendicular return and roof remain in place.
        center=(a+b)/2
        radius=gotts["archRadius"]
        pavement(mb,DINING_PAVEMENT,center-radius,center+radius,-.035,gotts["glassDepth"],finish)
        foot=min(elevation(DINING_PAVEMENT,center-radius,0),
                 elevation(DINING_PAVEMENT,center+radius,gotts["glassDepth"]))-.025
        arch_window(mb,a,b,foot,6.60,radius,gotts["springHeight"],gotts["glassDepth"],
                    lower_glass,market_bays.FRAME,False,i)
    dining.build(mb,north,covered_surface,FLOOR,WALL)
    upper_axes=[axes[10],axes[11],*north]
    for i,(a,b) in enumerate(zip(upper_axes,upper_axes[1:])):
        arch_window(mb,a,b,7.2,12.60,1.49,10.65,.46,upper_glass,sash,True,i,fanlight)
        if i:
            mb.box(a-.18,-.010,7.2,a+.18,.12,12.60,market.STONE,skip=("-y","-z","+z"))
            mb.box(a-.28,0,12.32,a+.28,.24,12.60,trim,skip=("-y","+z"))
    start,end=upper_axes[0],upper_axes[-1]
    # Seal the narrow footprint-to-shell tolerance inside the return. The survey
    # puts the corner 0.66 m before the modeled roof and perpendicular elevation.
    if shell_end>end:
        mb.box(end,-.40,min(DINING_PAVEMENT["heights"][0])-.03,shell_end,.4,14.7,
               market.STONE,skip=("-y","-z","+z"))
    # These courses have the same projections as the existing adjoining wing.
    # Their full outer profiles include the down-facing soffits. Each step
    # overlaps its backing, so upward and oblique views cannot see sky through it.
    for z0,z1,proud in ((6.60,7.20,.22),(12.60,13.20,.32),
                         (13.20,13.70,.78),(14.61,14.75,.30)):
        mb.box(start,0,z0,end,proud,z1,trim,skip=("-y",))
    mb.box(start,-.36,13.70,end,.14,14.61,market.STONE,skip=("-y",))
    for bottom,top in ((6.60,7.20),(12.60,14.75)):
        front(mb,start,end,.10,bottom,top,market.STONE)
    # Retain the modeled terminal attic silhouette above the newly surveyed
    # street openings. Its western face and projecting cornice meet the old roof.
    mb.box(end_pavilion,.40,14.7,shell_end,1.25,15.3,trim,skip=("-y",))
    mb.box(end_pavilion-.1,.1,15.3,shell_end+.1,.65,16.3,market.STONE,skip=("-z","-y"))
    cap=(end_pavilion+shell_end)/2
    mb.box(cap-2,.10,16.3,cap+2,.70,17.0,trim,skip=("-z","-y"))
