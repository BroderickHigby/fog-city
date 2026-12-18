"""Short Embarcadero pavilion return toward the south market wing.

The Port's 2024 existing-conditions plan shows an open route across the west
portico. Here the narrow return bay opens beneath a fanlight and a tripartite
clerestory. Fixtures and nocturnal occupancy are reconstructions.
"""
import json
import math
from pathlib import Path

import bpy
import numpy as np

import ferry_south_market as market
from ferry_south_market_textures import south_return_textures
from ferry_north_arcade import emission_uv, packed_light_map


def materials():
    global FLOOR, CEILING, JAMB, DRESSED, BASE
    DRESSED = market.STONE.copy()
    DRESSED.name = "south_return_buff_ashlar"
    shader = DRESSED.node_tree.nodes["Principled BSDF"]
    texture = shader.inputs["Base Color"].links[0].from_node
    path = south_return_textures() / "dressed-ashlar.png"
    texture.image = bpy.data.images.load(str(path),check_existing=True)
    texture.image.pack()
    shader.inputs["Normal"].links[0].from_node.inputs["Strength"].default_value = .57
    # The patio's old per-pier vertex weathering is specific to its five bays.
    # This return uses the same weathered base scan on its own strip of masonry.
    BASE = market.BASE.copy()
    BASE.name = "south_return_damp_plinth"
    FLOOR = market.PAVING.copy()
    FLOOR.name = "light_tower_flood"
    CEILING = market.SOFFIT.copy()
    CEILING.name = "light_tower_flood.002"
    JAMB = market.STONE.copy()
    JAMB.name = "light_tower_flood.001"
    v,u = (np.mgrid[:96,:96]+.5)/96
    # Coordinates run from the streetward edge into the portico. Render the
    # actual two pendant positions into the return's own lightmap.
    cross, depth = u*8.55, (1-v)*8.42
    # Use independent gradients, reaching the surrounding unlit paving before
    # the tile edges. There must be no luminous rectangle at the threshold.
    edge_distance = np.minimum.reduce([cross,8.55-cross,depth,8.42-depth])
    fade = np.clip(edge_distance/1.20,0,1)
    fade *= fade*(3-2*fade)
    floor = np.full_like(cross,.004)
    ceiling = np.full_like(cross,.016)
    for xc, distance in ((4.15,2.05),(4.6,5.65)):
        radius = (cross-xc)**2+(depth-distance)**2
        floor += .20/(1+.47*radius)**1.58
        # The underside picks up a visibly tighter pool directly above each
        # opal shade and a weaker, warmer wash along the soffit.
        ceiling += .31/(1+.73*radius)**1.4
    warm = np.array([1.,.68,.40])
    emission_uv(FLOOR,packed_light_map(floor[:,:,None]*fade[:,:,None]*warm,"south-return-pendant-spill.png"))
    emission_uv(CEILING,packed_light_map(ceiling[:,:,None]*(.25+.75*fade[:,:,None])*warm,"south-return-soffit-wash.png"))
    # Wall-coordinate footprint: fade toward the bright outside edge and the
    # sunken foot of the jamb, with most light at the height of the shade.
    lux = (.025+.39*u)*(.12+.88*np.exp(-((1-v-.72)/.36)**2))
    emission_uv(JAMB,packed_light_map(lux[:,:,None]*warm,"south-return-jamb-spill.png"))


def map_surfaces(building):
    mesh = building.data
    spill = mesh.uv_layers["NorthArcadeLight"]
    base = mesh.uv_layers["UVMap"]
    for face in mesh.polygons:
        mat = mesh.materials[face.material_index]
        if mat not in (FLOOR,CEILING,JAMB,DRESSED,BASE):
            continue
        for index in face.loop_indices:
            x,y,h = mesh.vertices[mesh.loops[index].vertex_index].co
            if mat in (FLOOR,CEILING):
                base.data[index].uv = (x/2.65,y/1.72)
                spill.data[index].uv = ((y+1.55)/8.55,(x+22.52)/8.42)
            elif mat in (DRESSED,BASE):
                n = face.normal
                a,b = (x,y) if abs(n.z)>.8 else (y if abs(n.x)>abs(n.y) else x,h)
                base.data[index].uv = (a/2.70,b/2.70)
            else:
                base.data[index].uv = (x/2.70,h/2.70)
                spill.data[index].uv = ((x+22.52)/.74,h/5.1)


def gallery_floor(mesh, length):
    # Local x runs toward the street corner, local -y into the portico.
    filename = Path(__file__).resolve().parents[1]/"data"/"south-return-grade.json"
    grid = json.loads(filename.read_text())
    xs,zs = grid["x"],grid["z"]
    def vertex(ix,iz):
        rendered = max(.17,grid["grade"][iz][ix])
        return (-zs[iz]-(7-length),-xs[ix]-22.52,rendered+.015)
    for iz in range(len(zs)-1):
        for ix in range(len(xs)-1):
            a,b = vertex(ix,iz),vertex(ix+1,iz)
            c,d = vertex(ix,iz+1),vertex(ix+1,iz+1)
            mesh.poly_n([a,b,c],FLOOR,(0,0,1))
            mesh.poly_n([b,d,c],FLOOR,(0,0,1))


def pane(mesh,left,right,sill,head,depth,cell,dark):
    pts = [(left,depth,sill),(right,depth,sill),(right,depth,head),(left,depth,head)]
    if cell is None:
        mesh.poly_n(pts,dark,(0,1,0))
    else:
        u0,u1 = (cell+.02)/5,(cell+.98)/5
        mesh.poly_n(pts,market.OFFICE,(0,1,0),uv=[(u1,.02),(u0,.02),(u0,.98),(u1,.98)])


def build(mesh, length, cornice, top, metal, dark):
    stone, base = DRESSED,BASE
    c,half = length/2,2.20
    left,right = c-half,c+half
    shoulder,sill,spring,clerestory = 5.1,5.70,6.55,9.96
    # Open covered passage. The piers and lintel enclose all three reveals.
    for a,b in ((0,left),(right,length)):
        inside = "+x" if a==0 else "-x"
        mesh.box(a,-.68,0,b,.036,.61,base,skip=("-y","-z",inside))
        mesh.box(a,-.70,.61,b,0,shoulder,stone,skip=("-y","-z",inside))
        # The splash course returns around the streetward tip of each jamb.
        x = left if a==0 else right
        normal = (1,0,0) if a==0 else (-1,0,0)
        mesh.poly_n([(x,.036,.16),(x,.001,.16),(x,.001,.61),(x,.036,.61)],
                    base,normal)
    for x,n in ((left,1),(right,-1)):
        mesh.poly_n([(x,.001,.16),(x,-.74,.16),(x,-.74,shoulder),(x,.001,shoulder)],
                    JAMB,(n,0,0))
    mesh.box(0,-.75,shoulder,length,.14,sill,stone,skip=("-y",))
    mesh.box(left,-.76,shoulder-.065,right,.05,shoulder,market.SOFFIT,
             skip=("-y","+z"))
    for a,b in ((0,left),(right,length)):
        mesh.box(a,-.53,sill,b,0,clerestory,stone,skip=("-y","-z","+z"))
    ring=[(c+half*math.cos(k*math.pi/14),spring+half*math.sin(k*math.pi/14)) for k in range(15)]
    for (ax,az),(bx,bz) in zip(ring,ring[1:]):
        mesh.poly_n([(ax,0,az),(bx,0,bz),(bx,0,clerestory),(ax,0,clerestory)],
                    stone,(0,1,0))
        mesh.poly_n([(ax,0,az),(bx,0,bz),(bx,-.53,bz),(ax,-.53,az)],
                    stone,(c-(ax+bx)/2,0,spring-(az+bz)/2))
    mesh.poly_n([(left,-.52,sill),(right,-.52,sill)]+[(x,-.52,z) for x,z in ring],
                dark,(0,1,0))
    mesh.box(left,-.52,sill-.015,right,.015,sill+.038,stone,skip=("-y","-z"))
    mesh.box(left,-.47,spring-.048,right,-.37,spring+.048,metal,skip=("-y",))
    for k in (-1,0,1):
        x=c+k*half/2
        mesh.poly_n([(x-.028,-.442,sill),(x+.028,-.442,sill),
                     (x+.028,-.442,spring),(x-.028,-.442,spring)],metal,(0,1,0))
    # Narrow zinc muntins read at the walker's eye. Flat-ribbon geometry faces
    # the plaza; inset fan glass provides the solid back of the arch.
    for a in (30,60,90,120,150):
        rad=math.radians(a)
        dx,dz=math.cos(rad),math.sin(rad)
        bx,bz=c+(half-.02)*dx,spring+(half-.02)*dz
        p,q=.027*dz,-.027*dx
        mesh.poly_n([(c+p,-.427,spring+q),(bx+p,-.427,bz+q),
                     (bx-p,-.427,bz-q),(c-p,-.427,spring-q)],metal,(0,1,0))
    for i in range(13):
        lo,hi=math.pi*(i+.02)/13,math.pi*(i+.98)/13
        pts=[(c+r*math.cos(t),d,spring+r*math.sin(t))
             for t,r,d in ((lo,half,.018),(hi,half,.018),(hi,half+.19,.12),(lo,half+.19,.12))]
        mesh.poly_n(pts,stone,(0,1,0))
    for x in (left,right):
        mesh.boxc(x,.074,spring,.50,.23,.16,stone,skip=("-y",))
    # An uninterrupted daylight reveal extends past every upper pane.
    z0,z1,glass=11.24,14.43,-.57
    mesh.box(0,glass-.035,clerestory,length,0,z0,stone,skip=("-y","-z"))
    mesh.box(0,glass-.035,z1,length,0,cornice,stone,skip=("-y","+z"))
    x0=0
    for i,cell in enumerate((3,None,1)):
        mid=c+(i-1)*1.56
        a,b=mid-.57,mid+.57
        mesh.box(x0,glass-.035,z0,a,0,z1,stone,skip=("-y","-z","+z"))
        pane(mesh,a,b,z0,z1,glass,cell,dark)
        for z in (z0+.81,z1-.69):
            mesh.boxc(mid,-.445,z,b-a,.09,.073,metal,skip=("-y","-x","+x"))
        mesh.boxc(mid,-.436,(z0+z1)/2,.055,.09,z1-z0,metal,skip=("-y","-z","+z"))
        x0=b
    mesh.box(x0,glass-.035,z0,length,0,z1,stone,skip=("-y","-z","+z"))
    def band(x0,x1,z0,z1,proud,mat=stone):
        mesh.box(x0,-.05,z0,x1,proud,z1,mat,skip=("-y",))
    for z,depth in ((10.35,.13),(z0-.2,.20),(z1,.21)):
        band(c-2.56,c+2.56,z,z+.20,depth)
    # The raised collar wraps the corner onto each reveal. Its deepest
    # projection stays on the exterior of the surveyed clear opening.
    for a,b,is_left in ((0,left,True),(right,length,False)):
        for lower,upper,near,far in ((.61,.73,.045,.17),(2.02,2.17,.05,.23),
                                     (2.17,2.28,.23,.13)):
            mesh.poly_n([(a,near,lower),(b,near,lower),(b,far,upper),(a,far,upper)],
                        stone,(0,1,0))
            mesh.poly_n([(a,far,upper),(b,far,upper),(b,-.055,upper),(a,-.055,upper)],
                        stone,(0,0,1))
            edge = b if is_left else a
            mesh.poly_n([(edge,-.63,lower),(edge,near,lower),(edge,far,upper),
                         (edge,-.63,upper)],stone,(1 if is_left else -1,0,0))
    for x in (.54,length-.60):
        mesh.boxc(x,.09,8.23,.91,.28,14.76,stone,skip=("-y",))
        band(x-.62,x+.62,.15,.74,.28,base)
        # Bell cap with separately faceted leaf ribs under its abacus. Each
        # rib has two lit planes and a receding top that catches afternoon sun.
        band(x-.60,x+.60,15.49,15.72,.40)
        for off in (-.44,-.22,0,.22,.44):
            bottom = (x+off,.265,14.89)
            l,r = (x+off-.118,.33,15.44),(x+off+.118,.33,15.44)
            ridge,head = (x+off,.54,15.34),(x+off,.45,15.52)
            mesh.poly_n([bottom,l,ridge],stone,(0,1,-.1))
            mesh.poly_n([bottom,ridge,r],stone,(0,1,-.1))
            mesh.poly_n([l,head,r,ridge],stone,(0,1,.4))
    for za,zb,d in ((15.64,15.98,.19),(17.45,17.82,.30),(17.82,18.41,.55)):
        band(-.10,length+.10,za,zb,d)
    mesh.box(-.16,-.38,cornice+.33,length+.16,.23,top,stone)
    band(-.18,length+.18,top-.18,top,.39)
    gallery_floor(mesh,length)
    # Lined ceiling below the old solid slab. The photograph shows shallow
    # transverse framing with the pendants hanging between its beams.
    xmin,xmax = length-8.55,length-.12
    mesh.poly_n([(xmin,-8.42,5.108),(xmax,-8.42,5.108),(xmax,-.76,5.108),
                 (xmin,-.76,5.108)],CEILING,(0,0,-1))
    for depth in (1.22,4.10,7.65):
        mesh.box(xmin,-depth-.09,4.96,xmax,-depth+.09,5.12,market.SOFFIT,
                 skip=("+z","-x","+x"))
    for xc,dist in ((4.15,2.05),(4.6,5.65)):
        # Stepped opal pendants; their pools use the same horizontal positions.
        x = xc+(length-8.55)
        mesh.boxc(x,-dist,4.94,.045,.045,.39,metal,skip=("-z","+z"))
        mesh.cyl_between((x,-dist,4.58),(x,-dist,4.74),.18,8,market.LAMP,r1=.09,caps=False)
        mesh.poly_n([(x+.18*math.cos(n*math.pi/4),-dist+.18*math.sin(n*math.pi/4),4.58)
                     for n in range(8)],market.LAMP,(0,0,-1))
        mesh.cyl_between((x,-dist,4.73),(x,-dist,4.83),.13,8,metal,r1=.055,caps=False)
