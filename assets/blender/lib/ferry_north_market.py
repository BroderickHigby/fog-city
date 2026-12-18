"""Three trading bays immediately north of the Ferry Building's Embarcadero entrance.

Surveyed from outside, the first two counters interrupt an otherwise open arcade.
The final opening reveals the cafe seating and a second, set-back shop wall.
All geometry is authored in metres, with +y facing the street.
"""
import json
import math
import tempfile
from bisect import bisect_right
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix

import fc
from ferry_north_paving import paving_triangles
import ferry_north_arcade as arcade
import ferry_south_market as market
from ferry_south_market_textures import run_texture_bake, south_market_textures

START = 40.285
SPAN = 17.765
DATA = Path(__file__).parent.parent / "data"
PLAN = json.loads((DATA / "north-market-contact.json").read_text())
GRID = json.loads((DATA / "north-market-grade.json").read_text())
SEATING = json.loads((DATA / "north-seating-contact.json").read_text())
SEATING_GRADE = json.loads((DATA / "north-seating-grade.json").read_text())
PAIR = json.loads((DATA / "north-paired-kiosk-contact.json").read_text())
LAST = json.loads((DATA / "north-last-round-contact.json").read_text())
LAST_GRADE = json.loads((DATA / "north-last-round-grade.json").read_text())
PAIR_GRADE = json.loads((DATA / "north-paired-kiosk-grade.json").read_text())


def materials():
    global FLOOR, SOFFIT, WOOD, FRAME, HATCH, SMOKE, SHELF, GOODS, WALL, INSET, LEDGE, PANEL, PLINTH
    FLOOR = market.PAVING.copy()
    SOFFIT = market.SOFFIT.copy()
    WALL = market.SOFFIT.copy()
    PLINTH = market.BASE.copy()
    PLINTH.name = "ferry_market_tide_marked_plinth"
    FLOOR.name, SOFFIT.name, WALL.name = "light_accent.005", "light_accent.006", "light_accent.008"
    WOOD = fc.material("light_accent.007", "#726252", .53)
    INSET = fc.material("light_accent.009", "#c5bca9", .62)
    LEDGE = fc.material("light_accent.010", "#b3b1a1", .48, .30)
    HATCH = fc.material("light_accent.011", "#c8c4b8", .57, .16)
    PANEL = fc.material("light_accent.012", "#645e58", .46, .28)
    FRAME = fc.material("ferry_market_oiled_bronze", "#504c41", .42, .52)
    SMOKE = fc.material("ferry_market_kiosk_glass", "#4b5854", .23, .42)
    SHELF = fc.material("ferry_market_white_oak", "#a78969", .51)
    GOODS = [fc.material("ferry_market_" + name, color, rough,metal) for name,color,rough,metal in
             (("ceramics","#efe1c3",.31,.08),("clay","#a66c40",.52,.01),
              ("glass_bottle","#694126",.23,.28),("bottle_cap","#cdc5a0",.33,.55),
              ("wrapped_pack","#7f553a",.68,.01),("paper_label","#d9c494",.74,.01))]
    for mat in (FLOOR,SOFFIT,WOOD,WALL,INSET,LEDGE,HATCH,PANEL):
        ry,rx=np.mgrid[:144,:512]
        x=SPAN*(rx+.5)/512
        v=1-(ry+.5)/144
        level=.002
        h=v*5.84
        d=v*5.585-.035
        for i in range(3):
            cx=(i+.5)*SPAN/3
            dx=x-cx
            if mat in (FLOOR,SOFFIT):
                r=(dx/1.48)**2+((d-1.44)/1.28)**2
                level+=(.44 if mat==SOFFIT else .33)*np.exp(-r)+.063*np.exp(-r*.31)
                if i<2:
                    level+=.15*np.exp(-(dx/2.06)**4-((d-1.78)/.59)**2)
            elif mat==WALL:
                level+=.255*np.exp(-(dx/2.05)**2-((h-4.36)/1.35)**2)
            elif mat in (HATCH,INSET,LEDGE):
                # Over-counter task lights face the work and backsplash, independent
                # of the distant pendant. Light tapers at each kiosk's side jambs.
                window=np.exp(-(dx/2.24)**6)
                if i<2:
                    peak={INSET:.94,LEDGE:.72,HATCH:.63}[mat]
                    level+=peak*window*(.24+.76*np.exp(-((h-2.64)/1.37)**2))
            elif mat==PANEL:
                level+=.102*np.exp(-(dx/2.10)**4-((h-1.18)/.76)**2)
            else:
                level+=.255*np.exp(-(dx/2.)**2-((h-2.28)/1.21)**2)
        warmth=(1.,.81,.62) if mat in (LEDGE,INSET,HATCH) else (1.,.73,.46)
        arcade.emission_uv(mat,arcade.packed_light_map(np.clip(level[:,:,None]*np.array(warmth),0,1),
                           "north-market-received-"+mat.name+".png"))
    south=south_market_textures()
    wear_maps(south)
    # Both sets are generated in the same coordinate system and packed into
    # Blender before this temporary directory is released.
    with tempfile.TemporaryDirectory(prefix="fog-city-north-ferry-") as name:
        temp=Path(name)
        recipe=DATA.parent/"tools"/"ferry_north_textures.py"
        run_texture_bake(recipe, south, DATA/"north-seating-contact.json", temp)
        seating_finishes(temp)


def wear_maps(south):
    """Retain the scanned grain and introduce prior foot traffic and splash locally."""
    width=1024
    rng=np.random.default_rng(9417)
    def scan(file,u,v):
        image=bpy.data.images.load(str(south/file),check_existing=True)
        w,h=image.size
        pixels=np.empty(w*h*4,dtype=np.float32)
        image.pixels.foreach_get(pixels)
        swatch=pixels.reshape(h,w,4)
        return swatch[(v*h).astype(int)%h,(u*w).astype(int)%w,:3]
    def input_map(mat,rgb):
        im=arcade.packed_light_map(np.clip(rgb,0,1),"north-market-finish-"+mat.name+".png")
        nt=mat.node_tree
        uv=nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map="NorthArcadeLight"
        tex=nt.nodes.new("ShaderNodeTexImage")
        tex.image=im
        nt.links.new(uv.outputs["UV"],tex.inputs["Vector"])
        nt.links.new(tex.outputs["Color"],nt.nodes["Principled BSDF"].inputs["Base Color"])
    for mat,height in ((FLOOR,320),(PLINTH,96),(PANEL,160),(INSET,192),(WALL,240)):
        iy,ix=np.mgrid[:height,:width]
        u,v=(ix+.5)/width,1-(iy+.5)/height
        x=SPAN*u
        h=v*(1.10 if mat==PLINTH else 5.84)
        d=v*5.585-.035
        local=d if mat==FLOOR else h
        noise=.36*np.sin(4.1*x+2.4*local)*np.cos(3.3*local-.44*x)+.19*np.sin(13.7*x-5.5*local)+.11*np.sin(31.1*x+2.8*local)+.08*rng.normal(size=x.shape)
        ground=np.interp(x,np.asarray(GRID["x"])-START,GRID["heights"][GRID["z"].index(2.065)])
        above=h-ground
        if mat==FLOOR:
            rgb=scan("portico-paving.png",(START+x)/2.65,-(2.1+d)/1.72)
            pier_dist=np.abs((x+SPAN/6)%(SPAN/3)-SPAN/6)
            base=np.exp(-(np.maximum(0,pier_dist-.86)/.32)**2-(np.maximum(0,d-.79)/.32)**2)
            kiosk_toe=(x<2*SPAN/3)*np.exp(-((d-2.14)/.32)**2)
            rgb*=np.clip(.88-.37*base-.22*kiosk_toe+.09*noise,.38,1.06)[:,:,None]
            # Boot marks cluster at the public ledges rather than on every slab.
            for i in range(35):
                cx=rng.uniform(.25,SPAN-.25)
                cy=rng.uniform(.18,2.0)
                m=np.exp(-((x-cx+.24*(d-cy))/.14)**2-((d-cy)/.043)**2)
                rgb*=1-(.08+.12*rng.random())*m[:,:,None]
        elif mat==PLINTH:
            rgb=scan("weathered-plinth.png",(START+x)/2.7,h/2.7)
            tide=np.exp(-(np.maximum(0,above)/(.152+.060*noise))**1.5)
            foot=.64*tide+.10*np.exp(-((above-.20-.045*noise)/.032)**2)
            rgb*=np.clip(.88-foot+.085*noise,.21,.99)[:,:,None]*np.array([1.00,.98,.90])
        elif mat==PANEL:
            dye=np.array([.132,.120,.107])
            grain=.028*np.sin(2*math.pi*iy/3)+.046*noise
            boot=.48*np.exp(-((above-.018)/.16)**2)
            rgb=np.clip(1.-boot+grain,.40,1.15)[:,:,None]*dye
        elif mat==INSET:
            dye=np.array([.57,.50,.405])
            # Fine joints on the light glazed tile behind the work surface.
            on_grid=(np.minimum((x/.32)%1,1-(x/.32)%1)<.015)|(np.minimum((h/.16)%1,1-(h/.16)%1)<.02)
            rgb=(1+.015*noise-.14*on_grid)[:,:,None]*dye
        else:
            rgb=scan("portico-soffit.png",(START+x)/2.8,h/2.8)
            seam=(np.minimum((x/1.34)%1,1-(x/1.34)%1)<.007)|(np.minimum((h/.57)%1,1-(h/.57)%1)<.009)
            rgb=np.minimum(1,rgb*np.array([1.14,1.14,1.13]))*(1-.17*seam+.045*noise)[:,:,None]
        input_map(mat,rgb)


def kiosk_uv_plate(mat, face):
    """Choose a physically registered finish only inside the two trading bays."""
    x,y,h=face.center
    depth=-y-2.10
    # The last round bay uses the same sheltered paving as its south neighbour.
    if LAST["startX"] < x < LAST["endX"] and depth > -.04 and mat==SEATING_ATLAS and face.normal.z>.7:
        return ("floor",(8,8,640,1008))
    if not (PAIR["startX"]+.001<x<PAIR["endX"] and -.04<depth<PAIR["backDepth"]+.08):
        return None
    if mat==SEATING_ATLAS and face.normal.z>.7:
        return ("floor",(8,8,640,1008))
    if mat==PANEL:
        return ("panel",(664,8,864,266))
    if mat==INSET:
        return ("back",(664,290,480,312))
    if mat==LEDGE or (mat==SHELF and depth>6):
        return ("shelf",(1160,290,368,312))
    if mat in GOODS and 6.4<depth<7.0:
        i=GOODS.index(mat)
        return ("stock",(664+(i%3)*286,622+(i//3)*188,270,172))
    return None


def kiosk_uv(role, face, vertex):
    x,y,h=vertex
    depth=-y-2.10
    if role=="floor":
        which=int((face.center.x-PAIR["startX"])/PAIR["bayPitch"])
        return (x-PAIR["startX"])/PAIR["bayPitch"]-which,(depth+.035)/11.135
    if role=="panel":
        length=x-66.15 if abs(face.normal.x)<.6 else depth-4.94
        return length/9.28,(h+.08)/1.51
    if role=="back":
        return (x-71.23)/2.79,(h-1.42)/1.75
    if role=="shelf":
        if -face.center.y-2.10>6:
            return (x-71.23)/2.79, .48+(depth-6.54)/2 if face.normal.z>.5 else (h-face.center.z)*3+.46
        return (x-70.44)/4.8, (depth-4.62)/.4 if face.normal.z>.5 else (h-1.42)/.07
    shelf, props=(1.717, ((.25,.30),(.44,.34),(1.72,.22))) if face.center.z<2.16 else (2.277,((.48,.22),(1.54,.29),(1.76,.34)))
    offset,size=min(props,key=lambda l:abs(71.35+l[0]-face.center.x))
    return .5+(x-71.35-offset)/.23,(h-shelf)/size


def map_lights(building, new_passage_faces=()):
    mesh=building.data
    uv=mesh.uv_layers["NorthArcadeLight"]
    pair_slot=len(mesh.materials)
    mesh.materials.append(PAIR_ATLAS)
    materials=(FLOOR,SOFFIT,WOOD,WALL,INSET,LEDGE,HATCH,PANEL,PLINTH,SEATING_ATLAS)
    for face in mesh.polygons:
        if face.index in new_passage_faces:
            # The surveyed outer passage has its own UVs in the metric frame.
            continue
        mat=mesh.materials[face.material_index]
        plate=kiosk_uv_plate(mat,face)
        if plate:
            role,(left,top,width,height)=plate
            face.material_index=pair_slot
            for k in face.loop_indices:
                vertex=mesh.vertices[mesh.loops[k].vertex_index].co
                u,v=(min(.9999,max(.0001,c)) for c in kiosk_uv(role,face,vertex))
                mesh.uv_layers[0].data[k].uv=((left+u*width)/1536,1-(top+(1-v)*height)/1024)
            continue
        if mat not in materials:
            continue
        for k in face.loop_indices:
            x,y,h=mesh.vertices[mesh.loops[k].vertex_index].co
            if mat==SEATING_ATLAS:
                width=SEATING["endX"]-SEATING["startX"]
                back=SEATING["backDepth"]
                across=x-SEATING["startX"]
                if face.center.x > PAIR["startX"]+.002:
                    bay=int((face.center.x-PAIR["startX"])/PAIR["bayPitch"])
                    across=x-PAIR["startX"]-bay*PAIR["bayPitch"]
                depth=-y-2.10
                # All four texture plates share metre-based UVs. Rear panes
                # project 3 cm from the nave wall, independently of their frames.
                if face.normal.z>.7:
                    rect=(8,8,640,1280)
                    coords=(across/width,(depth+.035)/(back+.085))
                elif abs(-face.center.y-2.10-(back-.030))<.004:
                    rect=(672,672,512,384)
                    coords=(across/width,h/5.84)
                else:
                    rect=(672,8,1360,640)
                    along=depth if abs(face.normal.x)>.5 else back+across
                    coords=(along/(back+width),h/5.84)
                left,top,w,height=rect
                u,v=(min(.9999,max(.0001,c)) for c in coords)
                mesh.uv_layers[0].data[k].uv=((left+w*u)/2048,1-(top+height*(1-v))/1344)
                continue
            u=(x-START)/SPAN
            # The adjoining seating bay repeats the unoccupied end of the market's
            # scanned floor and receives a pendant pool at each end of its deep aisle.
            seating = face.center.x > SEATING["startX"]+.001
            if face.center.x > PAIR["startX"]+.002:
                if mat in (PANEL,LEDGE,HATCH,INSET,WOOD):
                    u=(x-PAIR["startX"])/SPAN
                else:
                    which=int((face.center.x-PAIR["startX"])/PAIR["bayPitch"])
                    u=(x-PAIR["startX"]-which*PAIR["bayPitch"])/SPAN+2/3
            elif seating:
                u = (x-SEATING["startX"])/SPAN + 2/3
            v=h/5.84
            if mat in (FLOOR,SOFFIT):
                v=(-y-2.065)/5.585
                if seating and v>1:
                    v=2-v
            elif mat==PLINTH:
                if abs(face.normal.x)>.8:
                    u+=(-y-2.1)*.42/SPAN
                v=h/1.10
            uv.data[k].uv=(min(.9998,max(.0002,u)),min(.999,max(.001,v)))


def grade(x, y, survey=GRID, start=START):
    xs, zs, grid = survey["x"], survey["z"], survey["heights"]
    wx, wz = x+start, 2.10-y
    i = min(len(xs)-2,max(0,bisect_right(xs,wx)-1))
    j = min(len(zs)-2,max(0,bisect_right(zs,wz)-1))
    u, v = (wx-xs[i])/(xs[i+1]-xs[i]), (wz-zs[j])/(zs[j+1]-zs[j])
    a,b = grid[j][i:i+2]
    c,d = grid[j+1][i:i+2]
    return a+u*(b-a)+v*(c-a) if u+v<=1 else d+(1-u)*(c-d)+(1-v)*(b-d)


def front(mb, x0, x1, y, z0, z1, mat):
    mb.poly_n([(x0,y,z0),(x1,y,z0),(x1,y,z1),(x0,y,z1)], mat, (0,1,0))


def arch(mb, x0, x1, bottom, top, opening, upper=False):
    """Plane of ashlar, radial dressed stones, actual return and recessed pane."""
    x = opening["xc"]
    radius, spring, sill = opening["a"], opening["zs"], opening["zo"]
    depth = opening["depth"] if upper else PLAN["pierDepth"]
    n = 12 if upper else 14
    if opening.get("seating"):
        n = 10 if upper else 12
    angles = [math.pi*k/n for k in range(n+1)]
    def arc(t, r, y):
        return (x+r*math.cos(t), y, spring+r*math.sin(t))
    if upper:
        front(mb,x0,x1,0,bottom,sill,market.STONE)
        mb.poly_n([(x-radius,0,sill),(x+radius,0,sill),(x+radius,-depth,sill),(x-radius,-depth,sill)], market.STONE,(0,0,1))
    for side, a, b in ((-1,x0,x-radius),(1,x+radius,x1)):
        front(mb,a,b,0,sill if upper else .78,top,market.STONE)
        jamb=x+radius*side
        mb.poly_n([(jamb,0,sill),(jamb,-depth,sill),(jamb,-depth,spring),(jamb,0,spring)],market.STONE,(-side,0,0))
        if not upper:
            mb.box(a,-depth,0,b,.027,.78,PLINTH,skip=("-z","-x" if side<0 else "+x"))
        # Five raised jamb courses are restrained at walkway distance.
        rows=4 if upper else 5
        step=(spring-sill)/rows
        for j in range(rows):
            z0=sill+j*step+.018
            left,right=sorted((jamb,jamb+side*.25))
            front(mb,left,right,.078,z0,z0+step-.034,market.STONE if upper or j else PLINTH)
        if opening.get("impost_course"):
            # The Port's outboard elevation has one continuous double course
            # across each pier, with a flat projecting shoe at the pavement.
            a,b=sorted((a,b))
            mb.box(a,-depth,-.08,b,.118,.70,PLINTH,skip=("-y","-z"))
            mb.box(a,-.02,.68,b,.148,.76,market.STONE,skip=("-y","-z"))
            mb.box(a,-depth,spring-.13,b,.102,spring-.025,market.STONE,skip=("-y","-z"))
            mb.box(a,-depth,spring-.025,b,.165,spring+.052,market.STONE,skip=("-y",))
            for row in range(1,5):
                course=.76+row*.53
                front(mb,a,b,.010,course-.010,course+.006,PLINTH)
                joint=a+(b-a)*(.34 if row%2 else .74)
                front(mb,joint-.005,joint+.006,.010,course+.008,course+.518,PLINTH)
        else:
            mb.box(jamb+side*.31,-.02,spring-.12,jamb-side*.055,.135,spring+.03,market.STONE,skip=("-y","-z"))
    for lo, hi in zip(angles,angles[1:]):
        a,b=arc(lo,radius,0),arc(hi,radius,0)
        points=[a,b,(x+(radius if lo+hi<math.pi else -radius),0,top)]
        mb.poly_n(points,market.STONE,(0,1,0))
        mb.poly_n([a,b,arc(hi,radius,-depth),arc(lo,radius,-depth)],market.STONE,
                  (-math.cos((lo+hi)/2),0,-math.sin((lo+hi)/2)))
        if not upper:
            mb.poly_n([(px,-depth,pz) for px,_,pz in points],market.STONE,(0,-1,0))
        a0,b0=lo+.0045,hi-.0045
        mb.poly_n([arc(a0,radius+.009,.044),arc(b0,radius+.009,.044),
                   arc(b0,radius+.274,.121),arc(a0,radius+.274,.121)],market.STONE,(0,1,0))
        if not (upper and opening.get("seating")):
            mb.poly_n([arc(a0,radius+.274,.121),arc(b0,radius+.274,.121),
                       arc(b0,radius+.305,.004),arc(a0,radius+.305,.004)],market.STONE,(0,1,.3))
    # Each convex half of the spandrel fans to its outside corner. Close the
    # small strip above the crown separately so no triangle crosses the arch.
    pts=[(x-radius,0,top),(x+radius,0,top),(x,0,spring+radius)]
    mb.poly_n(pts,market.STONE,(0,1,0))
    if not upper:
        mb.poly_n([(px,-depth,pz) for px,_,pz in pts],market.STONE,(0,-1,0))
    if upper:
        # This is an opaque backing pane behind the complete stone reveal.
        front(mb,x-radius,x+radius,-depth,sill,spring+radius,SMOKE)
    else:
        mb.boxc(x,.072,spring+radius+.137,.51,.144,.57,market.STONE,skip=("-y","-z"))
        for a,b in ((x0,x-radius),(x+radius,x1)):
            mb.poly_n([(a,-depth,.78),(b,-depth,.78),(b,-depth,top),(a,-depth,top)],market.STONE,(0,-1,0))


def floor(mb, survey=GRID, start=START, finish=None):
    finish = FLOOR if finish is None else finish
    """Conform the finish to surveyed terrain, retaining slope breakpoints."""
    xs = [v-start for v in survey["x"]]
    ys = [2.10-v for v in survey["z"] if v>=2.065]
    # A planar terrain triangle needs no intermediate vertices. Refine a cell
    # locally until the true patch stays within 5 mm of its corner plane.
    heights = [[grade(x,y,survey,start)+.024 for x in xs] for y in ys]
    for triangle in paving_triangles(xs,ys,heights,.012):
        mb.poly_n(triangle,finish,(0,0,1))


def kiosk(mb, bay, width, closed):
    """Bronze lower front, open hatch, real shelving and a separate shallow roof."""
    middle = (bay+.5)*width
    left,right=bay*width+.10,(bay+1)*width-.10
    y=-PLAN["counterDepth"]
    rear=-PLAN["counterBack"]
    mb.box(left,rear,.0,right,y,1.47,WOOD,skip=("-z","-y","+z"))
    for x in (left,right-.075):
        mb.box(x,rear,1.46,x+.075,y,3.64,FRAME,skip=("-z","+z"))
    mb.box(left,rear,3.62,right,y,3.72,FRAME,skip=("-y",))
    mb.box(left,rear,1.41,right,y-.02,1.50,LEDGE,skip=("-y","-z"))
    front(mb,left,right,rear+.03,1.46,3.63,INSET)
    # Raised body panels, plinth, individual hatch frames and continuous light counter.
    for i in range(4):
        a=left+.07+i*(right-left-.14)/4
        b=left+.07+(i+1)*(right-left-.14)/4
        front(mb,a+.015,b-.015,y+.012,.56,1.37,PANEL)
    front(mb,left,right,y+.018,.32,.54,PANEL)
    front(mb,left,right,y+.017,1.46,1.50,HATCH)
    for x in (left+.14, middle+(1.2 if closed else 1.56),right-.17):
        mb.box(x-.032,y-.045,1.50,x+.032,y,3.64,FRAME,skip=("-z","+z","-y"))
    mb.box(left,y-.06,3.05,right,y,3.61,FRAME,skip=("-y","+z"))
    for j in (0,1,2):
        front(mb,left+.08,right-.08,y+.004,3.18+.115*j,3.20+.115*j,WOOD)
    if closed:
        # A pale half-lowered screen leaves a display opening on its left.
        front(mb,middle-.53,right-.17,y-.105,1.52,3.05,HATCH)
        for j in range(4):
            front(mb,middle-.53,right-.17,y-.096,1.71+j*.355,1.726+j*.355,market.STEEL)
    else:
        front(mb,right-.90,right-.18,y-.105,1.51,3.05,SMOKE)
        # The merchandise is supported by shelves a full metre behind the hatch.
    shelf_left=left+.18
    shelf_right=middle-.64 if closed else right-1.06
    for row,h in enumerate((1.73,2.32)):
        mb.box(shelf_left,rear+.035,h,shelf_right,rear+.92,h+.045,SHELF,skip=("-z","-y"))
        # Groups of returnable amber bottles and cream takeaway cups, as seen
        # in the architect's hatch photograph. Bottle and cup profiles, label
        # stock and the shelf all occupy different real depths.
        span=shelf_right-shelf_left
        configs=(((.22,.34,"bottle"),(.40,.29,"bottle")) if closed else
                 ((.08,.32,"bottle"),(.165,.36,"bottle"),(.50,.22,"bag"),(.58,.26,"bag"),(.83,.26,"cup")))
        if row:
            configs=(((.18,.22,"cup"),(.37,.31,"bag")) if closed else
                     ((.14,.22,"cup"),(.31,.30,"bag"),(.66,.39,"bottle"),(.74,.34,"bottle")))
        for fraction,tall,kind in configs:
            stock(mb,shelf_left+fraction*span,rear+.62+.085*math.sin(11*fraction+row),h+.045,tall,kind)
    # Narrow light under the canopy serves the work and rear shelves.
    front(mb,shelf_left+.13,shelf_right-.12,rear+.12,3.37,3.405,market.LAMP)
    # A small till and stack of ceramic cups sit within the opening.
    mb.boxc(left+.66,y-.23,1.576,.29,.24,.15,FRAME,skip=("-z",))
    mb.push(Matrix.Translation((middle-.88,y-.24,1.5)))
    mb.lathe([(.09,0),(.112,.18)],7,GOODS[0],cap_top=True)
    mb.pop()


def stock(mb,x,y,z,h,kind):
    """Front halves of vessels fixed to the shelf, with convex sides readable obliquely."""
    mb.push(Matrix.Translation((x,y,z)))
    if kind=="bottle":
        # The paper label interrupts the amber body, the shoulder narrows
        # to a separate neck and a small brass cap.
        seg=3
        r=.098*h/.34
        for profile,mat in (([(r,0),(r,h*.20)],GOODS[2]),
                            ([(r,h*.20),(r,h*.61)],GOODS[5]),
                            ([(r,h*.61),(r*.36,h*.82),(r*.35,h*.93)],GOODS[2]),
                            ([(r*.4,h*.93),(r*.4,h)],GOODS[3])):
            mb.lathe(profile,seg,mat,arc=(0,math.pi))
    elif kind=="cup":
        mb.lathe([(.071,0),(.106,h*.85)],4,GOODS[0],arc=(0,math.pi))
        mb.lathe([(.106,h*.85),(.115,h)],4,GOODS[0],arc=(0,math.pi))
    else:
        pts=[(-.107,.058,0),(.107,.058,0),(.102,.041,h*.72),(.078,-.005,h),(-.078,-.005,h),(-.102,.041,h*.72)]
        mb.poly_n(pts,GOODS[4],(0,1,0))
        for sign in (-1,1):
            mb.poly_n([(sign*.107,.058,0),(sign*.107,-.043,0),(sign*.080,-.005,h),(sign*.102,.041,h*.72)],GOODS[1],(sign,0,0))
        front(mb,-.059,.059,.065,h*.17,h*.51,GOODS[5])
    mb.pop()


def furniture(mb):
    table=PLAN["outerTable"]
    x,y=table["x"]-START,-table["depth"]
    h=grade(x,y)
    mb.push(Matrix.Translation((x,y,h)))
    mb.lathe([(.22,.012),(.041,.10),(.041,.71)],8,FRAME)
    mb.lathe([(.414,.715),(.42,.755)],12,market.STEEL,cap_top=True)
    mb.pop()
    for i,chair in enumerate(PLAN["outerChairs"]):
        x,y=chair["x"]-START,-chair["depth"]
        h=grade(x,y)
        ext=-1 if i==0 else 1
        # Slender splayed metal legs meet the individual terrain samples.
        for sx in (-1,1):
            for sy in (-1,1):
                bx,by=x+.184*sx,y+.212*sy
                mb.cyl_between((bx,by,grade(bx,by)+.002),(x+.16*sx,y+.175*sy,h+.44),
                               .016,4,FRAME,caps=False)
        mb.boxc(x,y,h+.426,.416,.44,.047,WOOD,skip=("-z",))
        for dy in (-.18,.18):
            mb.cyl_between((x+ext*.168,y+dy,h+.43),(x+ext*.20,y+dy,h+.815),.015,4,FRAME,caps=False)
        for z in (.677,.77):
            mb.boxc(x+ext*.196,y,h+z,.029,.394,.076,WOOD,skip=("-z",))


def build(mb, bay):
    length=3*bay
    floor(mb)
    mb.box(0,-5.55,5.84,length,-.82,6.59,SOFFIT,skip=("+z","-y","-x","+x"))
    mb.box(length-.14,-5.55,0,length,-PLAN["rearDoorDepth"],5.84,WALL,skip=("-z","+z","+x","-y"))
    front(mb,0,length,-5.55,.0,5.84,WALL)
    kiosk(mb,0,bay,True)
    kiosk(mb,1,bay,False)
    # This last bay shows a sheltered route to the recessed glazed and timber shopfront.
    a,b=2*bay,length-.14
    y=-PLAN["rearDoorDepth"]
    front(mb,a,b,y,0,3.67,WOOD)
    for j in range(5):
        u=a+.10+(b-a-.20)*j/5
        v=a+.10+(b-a-.20)*(j+1)/5
        front(mb,u+.032,v-.032,y+.006,.58 if j in (1,2) else 1.17,2.96,SMOKE)
        front(mb,u+.032,v-.032,y+.006,3.015,3.54,SMOKE)
        mb.boxc(u,y+.023,2.02,.046,.045,3.07,FRAME,skip=("-z","+z","-y"))
    mb.box(a,y,3.63,b,y+.065,3.73,FRAME,skip=("-y","-z","-x","+x"))
    x=a+.10+(b-a-.20)*2/5
    for sign in (-1,1):
        mb.boxc(x+.105*sign,y+.051,1.52,.030,.058,.38,market.STEEL,skip=("-y","-z"))
    furniture(mb)
    for i in range(3):
        mb.push(Matrix.Translation(((i+.5)*bay,-1.48,0)))
        mb.lathe([(.023,4.72),(.023,5.84)],4,FRAME)
        mb.lathe([(.125,4.62),(.044,4.76)],8,FRAME)
        mb.lathe([(.032,4.26),(.193,4.39),(.172,4.53),(.088,4.62)],8,market.LAMP,cap_bottom=True)
        mb.pop()


def seating_bay(mb, width):
    """Open public seating between kiosks, as shown on the Port's existing plan."""
    start = SEATING["startX"]
    depth = SEATING["backDepth"]
    ceiling = SEATING["soffitHeight"]
    floor(mb, SEATING_GRADE, start, SEATING_ATLAS)

    # Split the soffit at the two light pools' UV boundary.
    for a, b in ((.83, 5.55), (5.55, depth)):
        mb.poly_n([(0,-a,ceiling),(width,-a,ceiling),(width,-b,ceiling),(0,-b,ceiling)], SOFFIT,(0,0,-1))
    # The neighboring seating/kiosk door occupies the near part of the south wall.
    # Only the section behind that door needs to close the gallery from this side.
    # The next two surveyed bays connect on the north. The south return
    # beyond bay six's kiosk remains physically closed behind that shop.
    mb.poly_n([(0,-5.55,0),(0,-depth,0),(0,-depth,ceiling),(0,-5.55,ceiling)],SEATING_ATLAS,(1,0,0))
    front(mb,0,width,-depth,0,ceiling,SEATING_ATLAS)

    # Recessed nave-side wall. A bronze grid frames dark glazing beneath the
    # masonry lintel; this is a wall of the shared aisle, with no retail signage.
    front(mb,.16,width-.16,-depth+.014,.73,4.20,FRAME)
    for index in range(4):
        a=.20+index*(width-.40)/4
        b=a+(width-.40)/4
        front(mb,a+.032,b-.032,-depth+.03,.87,3.16,SEATING_ATLAS)
        front(mb,a+.032,b-.032,-depth+.03,3.25,4.06,SEATING_ATLAS)
    mb.box(.13,-depth,4.16,width-.13,-depth+.12,4.28,WOOD,skip=("-x","+x","-y","+z"))

    # A modest slatted bench along the back leaves the central aisle clear.
    bench=SEATING["wallBench"]
    x0,x1=bench["left"]-start,bench["right"]-start
    front_y,rear_y=-bench["frontDepth"],-bench["rearDepth"]
    top=grade((x0+x1)/2,(front_y+rear_y)/2,SEATING_GRADE,start)
    for y in (front_y-.04, front_y-.19,front_y-.34):
        mb.box(x0,y-.08,top+.415,x1,y+.04,top+.45,SHELF,skip=("-z",))
    for x in (x0+.18,x1-.18):
        mb.box(x-.027,rear_y,top,x+.027,front_y,top+.42,FRAME,skip=("-z","+z"))
        mb.box(x-.025,rear_y,top+.42,x+.025,rear_y+.04,top+.86,FRAME,skip=("-z","+z"))
    for h in (.67,.80):
        front(mb,x0,x1,rear_y+.055,top+h-.043,top+h+.043,SHELF)

    for group in SEATING["tableGroups"]:
        x,y=group["x"]-start,-group["depth"]
        h=grade(x,y,SEATING_GRADE,start)
        r=group["radius"]
        # The survey shows light metal café tables with square tops and slender
        # perimeter frame chairs. Chamfered corners keep their plan legible.
        corner=.055
        outline=[(-r+corner,-r),(r-corner,-r),(r,-r+corner),(r,r-corner),
                 (r-corner,r),(-r+corner,r),(-r,r-corner),(-r,-r+corner)]
        mb.push(Matrix.Translation((x,y,h)))
        mb.prism(outline,.719,.755,market.STEEL)
        mb.lathe([(.23,.012),(.047,.078),(.043,.72)],5,FRAME)
        mb.pop()
        for i, cx in enumerate(group["chairs"]):
            cx-=start
            side=-1 if i==0 else 1
            cz=grade(cx,y,SEATING_GRADE,start)
            # Two U-shaped steel frames, each made from two inclined tubes.
            # The exterior legs run up to carry the curved-back metal seat.
            for dy in (-.185,.185):
                for dx in (-1,1):
                    foot_x=cx+dx*.204
                    foot_y=y+dy*1.12
                    base=grade(foot_x,foot_y,SEATING_GRADE,start)
                    height=.83 if dx==side else .44
                    mb.cyl_between((foot_x,foot_y,base+.003),(cx+dx*.182,y+dy,cz+height),.017,3,market.STEEL,caps=False)
            mb.boxc(cx,y,cz+.423,.402,.420,.046,FRAME,skip=("-z",))
            a=cx+side*.183
            for h0,h1 in ((.65,.71),(.758,.823)):
                mb.poly_n([(a,y-.196,cz+h0),(a,y+.196,cz+h0),(a,y+.196,cz+h1),(a,y-.196,cz+h1)],FRAME,(-side,0,0))
                mb.poly_n([(a,y-.196,cz+h0),(a,y+.196,cz+h0),(a,y+.196,cz+h1),(a,y-.196,cz+h1)],FRAME,(side,0,0))

    # The rear wall has a concealed linear fixture; only its warm face and
    # mounting shade can be seen from below. The street pendant hangs freely.
    mb.push(Matrix.Translation((width/2,-1.48,0)))
    mb.lathe([(.023,4.71),(.023,5.84)],3,FRAME)
    mb.lathe([(.119,4.62),(.044,4.73)],5,FRAME)
    mb.lathe([(.027,4.27),(.181,4.38),(.161,4.53),(.077,4.62)],6,market.LAMP,cap_bottom=True)
    mb.pop()
    mb.box(width/2-.55,-9.64,5.64,width/2+.55,-9.46,5.84,FRAME,skip=("+z","-z"))
    mb.poly_n([(width/2-.52,-9.62,5.64),(width/2+.52,-9.62,5.64),
               (width/2+.52,-9.48,5.64),(width/2-.52,-9.48,5.64)],market.LAMP,(0,0,-1))

def seating_finishes(folder):
    """One PBR material for the deep aisle, using registered daylight and night plates."""
    global SEATING_ATLAS, PAIR_ATLAS
    SEATING_ATLAS = registered_finish("light_accent.020", folder/"north-seating-atlas", "")
    PAIR_ATLAS = registered_finish("light_accent.021", folder/"north-kiosk-finish", "pair-")


def registered_finish(name, folder, prefix):
    mat = fc.material(name, rough=.7)
    tree=mat.node_tree
    shader=tree.nodes["Principled BSDF"]
    def image(filename, data=False):
        node=tree.nodes.new("ShaderNodeTexImage")
        node.image=bpy.data.images.load(str(folder/(prefix+filename)))
        if data:
            node.image.colorspace_settings.name="Non-Color"
        node.image.pack()
        return node.outputs["Color"]
    tree.links.new(image("day.png"),shader.inputs["Base Color"])
    tree.links.new(image("night.png"),shader.inputs["Emission Color"])
    shader.inputs["Emission Strength"].default_value=1
    normal=tree.nodes.new("ShaderNodeNormalMap")
    tree.links.new(image("normal.png",True),normal.inputs["Color"])
    tree.links.new(normal.outputs["Normal"],shader.inputs["Normal"])
    channels=tree.nodes.new("ShaderNodeSeparateColor")
    tree.links.new(image("arm.png",True),channels.inputs["Color"])
    tree.links.new(channels.outputs["Green"],shader.inputs["Roughness"])
    tree.links.new(channels.outputs["Blue"],shader.inputs["Metallic"])
    return mat


def paired_kiosk(mb, pitch):
    """The Port's two outboard arches share one deep aisle and a freestanding kiosk."""
    start=PAIR["startX"]
    ceiling,back=PAIR["soffitHeight"],PAIR["backDepth"]
    width=2*pitch
    spec=PAIR["kiosk"]
    middle=min(range(len(PAIR_GRADE["x"])),key=lambda i:abs(PAIR_GRADE["x"][i]-(start+pitch)))
    for first,last in ((0,middle),(middle,len(PAIR_GRADE["x"])-1)):
        survey={"x":PAIR_GRADE["x"][first:last+1],"z":PAIR_GRADE["z"],
                "heights":[r[first:last+1] for r in PAIR_GRADE["heights"]]}
        floor(mb,survey,start,SEATING_ATLAS)
    for i in (0,1):
        x0,x1=pitch*i,pitch*(i+1)
        for a,b in ((.83,5.55),(5.55,back)):
            mb.poly_n([(x0,-a,ceiling),(x1,-a,ceiling),(x1,-b,ceiling),(x0,-b,ceiling)],SOFFIT,(0,0,-1))
        front(mb,x0,x1,-back,-.08,ceiling,SEATING_ATLAS)
        cx=(i+.5)*pitch
        mb.push(Matrix.Translation((cx,-1.48,0)))
        mb.lathe([(.020,4.66),(.020,5.84)],4,FRAME)
        mb.lathe([(.105,4.58),(.040,4.71)],7,FRAME)
        mb.lathe([(.040,4.27),(.155,4.36),(.163,4.48),(.085,4.59)],8,market.LAMP,cap_bottom=True)
        mb.pop()
    # The next round bay opens onto this gallery behind the street piers.

    # The aisle runs past a partial-height case. Its closed return on the left
    # stays markedly darker than the service face and the pale front ledge.
    left,right=spec["startX"]-start,spec["endX"]-start
    y=-spec["bodyDepth"]
    rear=-spec["backDepth"]
    service=spec["ledgeStartX"]-start
    mb.box(left,rear,-.08,right,y,spec["baseTop"],PANEL,skip=("-z",))
    mb.box(left,rear,1.42,left+.09,y,3.72,FRAME,skip=("-z","+z"))
    mb.box(right-.09,rear,1.42,right,y,3.72,FRAME,skip=("-z","+z"))
    front(mb,left,right,rear+.09,1.39,3.72,WOOD)
    mb.box(left,rear,3.72,right,-spec["roofFrontDepth"],3.85,FRAME,skip=("-y",))
    # Projecting vertical stiles and a recessed toe break the low steel
    # cabinet into access panels. The photographed upper fascia stays dark.
    front(mb,left+.04,right-.04,y+.013,.42,.475,FRAME)
    for stile in (1.13, 3.39, 5.65, 6.78, 7.91):
        x=left+stile-.16
        mb.box(x-.017,y,.48,x+.017,y+.037,1.41,FRAME,skip=("-y","-z","+z"))
    mb.box(left,y-.11,1.43,service,y,3.72,FRAME,skip=("-z","+z"))
    for j in range(3):
        a=left+.09+(service-left-.18)*j/3
        b=left+.09+(service-left-.18)*(j+1)/3
        front(mb,a+.032,b-.032,y+.004,1.55,2.88,SMOKE)
        front(mb,a+.032,b-.032,y+.004,2.97,3.50,SMOKE)
    mb.box(service,y-.12,3.14,right,y,3.72,FRAME,skip=("-z","-y","+z"))
    for h in (3.28,3.48):
        front(mb,service+.10,right-.12,y+.008,h,h+.028,WOOD)
    end=spec["ledgeEndX"]-start
    mb.box(service,y-.05,spec["ledgeUnder"],end,-spec["ledgeFrontDepth"],spec["ledgeTop"],LEDGE,
           skip=("-y",))
    for wx in (70.47,71.32,73.93,75.18):
        x=wx-start
        mb.box(x-.0275,y-.088,1.49,x+.0275,y,3.14,FRAME,skip=("-z","+z","-y"))
    for a,b in ((70.50,71.29),(73.965,75.15)):
        front(mb,a-start,b-start,-5.22,1.49,2.86,SMOKE)
        front(mb,a-start,b-start,-5.22,2.92,3.14,SMOKE)
        front(mb,a-start,b-start,-5.19,2.86,2.92,FRAME)
    # The opening is genuinely recessed. Its work ledges carry ceramic cups,
    # amber bottles and folded packages against an illuminated rear tile wall.
    a,b=71.35-start,73.90-start
    front(mb,a-.12,b+.12,-7.56,1.42,3.17,INSET)
    for h in (1.67,2.23):
        mb.box(a-.12,-7.52,h,b+.12,-6.54,h+.047,SHELF,skip=("-y","-z"))
    for x,h,tall,kind in ((.25,1.717,.30,"bottle"),(.44,1.717,.34,"bottle"),(1.72,1.717,.22,"cup"),
                          (.48,2.277,.22,"cup"),(1.54,2.277,.29,"bag"),(1.76,2.277,.34,"bag")):
        stock(mb,a+x,-6.72,h,tall,kind)
    # The actual small task fitting faces down, towards the stock. Frontal
    # views see its local reflection in the shelf rather than a glowing bar.
    mb.poly_n([(a+.09,-7.14,2.99),(a+.86,-7.14,2.99),(a+.86,-6.99,2.99),(a+.09,-6.99,2.99)],
              market.LAMP,(0,0,-1))
    mb.boxc(service+.52,y-.19,1.56,.29,.29,.14,FRAME,skip=("-z",))

    table=PAIR["apronTable"]
    x0,x1=table["startX"]-start,table["endX"]-start
    y0,y1=-table["backDepth"],-table["frontDepth"]
    grade_at=lambda xx,yy:grade(xx,yy,PAIR_GRADE,start)
    base=grade_at((x0+x1)/2,(y0+y1)/2)
    # The Port photograph shows slender trestles with the loose chairs stacked
    # above them before service. Keep the central opening and side aisle free.
    mb.box(x0,y0,base+.71,x1,y1,base+.75,SHELF)
    for x in (x0+.16,x1-.16):
        for lower,upper in ((y0+.018,y0+.09),(y1-.018,y1-.09)):
            mb.cyl_between((x,lower,grade_at(x,lower)),(x,upper,base+.71),.024,4,FRAME,caps=False)
        mb.box(x-.019,y0+.066,base+.57,x+.019,y1-.066,base+.61,FRAME,skip=("-z",))
    cx=table["stackedSeatX"]-start
    cy=-table["stackedSeatDepth"]
    mb.boxc(cx,cy,base+1.14,.40,.42,.044,WOOD,skip=("-z",))
    for dx in (-1,1):
        for dy in (-1,1):
            mb.cyl_between((cx+dx*.146,cy+dy*.160,base+1.15),(cx+dx*.181,cy+dy*.206,base+1.60),
                           .015,4,FRAME,caps=False)
    for dx in (-1,1):
        mb.cyl_between((cx+dx*.17,cy+.19,base+.75),(cx+dx*.17,cy+.18,base+1.15),.017,4,FRAME,caps=False)
    mb.boxc(cx,cy+.186,base+.79,.37,.038,.075,WOOD,skip=("-z",))

def last_round_bay(mb, pitch):
    """Public turning aisle between the end of the long kiosk and the straight portal."""
    start, depth, ceiling=LAST["startX"],LAST["backDepth"],LAST["soffitHeight"]
    # Terminate at the rear wall. The last 5 cm of the survey extends
    # behind it solely to interpolate elevations on that line.
    zs=[z for z in LAST_GRADE["z"] if z < 2.10+depth]+[2.10+depth]
    xs=LAST_GRADE["x"]
    heights=LAST_GRADE["heights"][:len(zs)-1]+[
        [grade(x-start,-depth,LAST_GRADE,start) for x in xs]]
    floor(mb,{"x":xs,"z":zs,"heights":heights},start,SEATING_ATLAS)
    # A continuous sheltered aisle turns around the kiosk's end. The straight
    # public portal across its north boundary belongs to a separate frontage.
    for near,far in ((.83,5.55),(5.55,depth)):
        mb.poly_n([(0,-near,ceiling),(pitch,-near,ceiling),(pitch,-far,ceiling),(0,-far,ceiling)],SOFFIT,(0,0,-1))
    # The surveyed grade drops in the outer rear corner. Cut the bottom
    # edge of each limited-width masonry panel to the same native surface.
    for i in range(len(xs)-1):
        a,b=xs[i]-start,xs[i+1]-start
        mb.poly_n([(a,-depth,heights[-1][i]+.018),(b,-depth,heights[-1][i+1]+.018),
                   (b,-depth,ceiling),(a,-depth,ceiling)],SEATING_ATLAS,(0,1,0))
    # The lateral doorway sits behind the outer street pier. Its returned
    # jamb and solid reveal obscure the exterior across the next portal
    # while maintaining a clear, head-height route around the public corner.
    ret=LAST["northReturn"]
    north=ret["edgeX"]-start
    nib0,nib1=ret["nibStartX"]-start,ret["nibEndX"]-start
    end=ret["nibEndDepth"]
    door=ret["solidFromDepth"]
    def return_panel(x,d0,d1,outward):
        z0,z1=(grade(x,-d,LAST_GRADE,start)+.018 for d in (d0,d1))
        mb.poly_n([(x,-d0,z0),(x,-d1,z1),(x,-d1,ceiling),(x,-d0,ceiling)],SEATING_ATLAS,(outward,0,0))
    for d0,d1 in ((door,5.55),(5.55,8.20),(8.20,depth)):
        return_panel(north,d0,d1,-1)
    return_panel(nib0,ret["nibFrontDepth"],end,-1)
    return_panel(nib1,ret["nibFrontDepth"],end,1)
    z0,z1=(grade(x,-end,LAST_GRADE,start)+.018 for x in (nib0,nib1))
    mb.poly_n([(nib0,-end,z0),(nib1,-end,z1),(nib1,-end,ceiling),(nib0,-end,ceiling)],SEATING_ATLAS,(0,-1,0))
    # Only the upper part of the passage closes. Its dark underside reads
    # as a real lintel when standing behind the outer jamb.
    x=north-ret["headerThickness"]
    mb.box(x,-door,ret["doorUnder"],north,-ret["nibFrontDepth"],ceiling,SEATING_ATLAS,skip=("+x","+z"))
    sill=LAST["rearSill"]
    left,right=sill["startX"]-start,sill["endX"]-start
    y=-depth+.03
    # Fixed nave-side glazing sits behind the narrow surround and sill. It
    # carries little light, leaving the round doorway as the dominant outline.
    front(mb,left,right,y,sill["top"],4.11,SEATING_ATLAS)
    mb.box(left,-depth,sill["bottom"],right,-sill["frontDepth"],sill["top"],market.BASE,skip=("-y","-z"))
    for x in (left,left+(right-left)/3,left+(right-left)*2/3,right):
        mb.box(x-.031,-depth+.031,sill["top"],x+.031,-depth+.075,4.11,FRAME,skip=("-y","-z","+z"))
    for lower,upper in ((3.35,3.42),(4.10,4.16)):
        mb.box(left,-depth+.031,lower,right,-depth+.075,upper,FRAME,skip=("-x","+x","-y"))
    # Two set-back horizontal glazing beads catch grazing light. The low
    # bronze rail and deep jambs at both ends keep the nave panes in a frame.
    mb.box(left,-depth+.033,1.38,right,-depth+.071,1.46,FRAME,skip=("-x","+x","-y","-z"))
    for x in (left+.047,right-.047):
        front(mb,x-.009,x+.009,-depth+.078,1.45,4.11,SHELF)
    # Understated reflected light behind the bronze frame; the street fixture
    # is carried by a real suspension, using the other round bays' glass.
    lamp=LAST["pendant"]
    mb.push(Matrix.Translation((lamp["x"]-start,-lamp["depth"],0)))
    mb.lathe([(.018,4.62),(.018,ceiling)],4,FRAME)
    mb.lathe([(.104,4.56),(.04,4.70)],6,FRAME)
    mb.lathe([(.034,lamp["bottom"]),(.15,4.37),(.15,4.49),(.075,4.57)],8,market.LAMP,cap_bottom=True)
    mb.pop()
    # The Port photo resolves the slender unbranded folding table on the
    # apron. Its legs are planted independently on the surveyed pavement.
    table=LAST["streetTable"]
    x0,x1=table["startX"]-start,table["endX"]-start
    y0,y1=-table["backDepth"],-table["frontDepth"]
    ground=lambda x,y:grade(x,y,LAST_GRADE,start)
    support=ground((x0+x1)/2,(y0+y1)/2)
    # Thin rolled rim and a scuffed timber top. The lip is solid in profile.
    mb.box(x0,y0,support+table["underside"],x1,y1,support+table["height"]-.006,FRAME,skip=("+z",))
    mb.poly_n([(x0,y0,support+table["height"]),(x1,y0,support+table["height"]),
               (x1,y1,support+table["height"]),(x0,y1,support+table["height"])],SHELF,(0,0,1))
    for x in (x0+table["legInset"],x1-table["legInset"]):
        for foot,top in ((y0+.035,y0+.11),(y1-.035,y1-.11)):
            mb.cyl_between((x,foot,ground(x,foot)),(x,top,support+table["underside"]),.0212,4,FRAME,caps=False)
        mb.box(x-.017,y0+.105,support+.641,x+.017,y1-.105,support+.677,FRAME,skip=("-z",))
