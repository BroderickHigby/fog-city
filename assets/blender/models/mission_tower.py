"""Salesforce Tower at 415 Mission. Run in Blender with --background --python.

The envelope follows the 1,070 ft elevation and 88 ft 6 in open crown in the
project architect's section. Intermediate radii and facade details are estimated.
https://pcparch.com/work/salesforce-tower
https://www.chrisherringarchitect.com/hq-salesforce
"""
import json
import math
import struct
import sys
import zlib
from pathlib import Path

import bpy
import numpy as np

lib = Path(__file__).resolve().parents[1] / "lib"
sys.path.insert(0, str(lib))
import fc

fc.reset()
site_file = Path(fc.REPO) / "assets/imports/fog-city-landmarks/source/assets/blender/data/landmark-sites.json"
site = next(s for s in json.loads(site_file.read_text())["sites"] if s["id"] == "415-mission")
base = site["records"][0]
root = fc.empty("tower_415")
root["fcLandmark"] = "415-mission"

# Curvature begins below the screen. Level 61 is under the glazed mechanical
# enclosure; the perforated metal above is open to the sky.
PROFILE = [(8.8, 28), (77, 28), (144, 27.45), (197, 26.45), (236, 25),
           (257, 23.95), (279.3, 22.15), (294.8, 19.8), (310, 16.95), (326.1, 13.49)]
N = 40
def radius(z):
    return float(np.interp(z, *zip(*PROFILE)))

def point(i, z, offset=0):
    angle = math.tau * i / N
    x, y = math.cos(angle), math.sin(angle)
    r = (radius(z) + offset) / (abs(x)**4 + abs(y)**4)**.25
    return x*r, y*r, z

def png_image(name, rgb):
    h, w = rgb.shape[:2]
    def chunk(key, value):
        return struct.pack(">I",len(value)) + key + value + struct.pack(">I",zlib.crc32(key+value))
    scan = b"".join(b"\0" + row.tobytes() for row in rgb.astype(np.uint8))
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR",struct.pack(">IIBBBBB",w,h,8,2,0,0,0)) + chunk(b"IDAT",zlib.compress(scan)) + chunk(b"IEND",b"")
    img = bpy.data.images.new(name, width=w, height=h)
    img.pack(data=png, data_len=len(png))
    img.source = 'FILE'
    img.filepath = "//" + name + ".png"
    return img

def texture(mat, socket, rgb, uv_map=None):
    tree = mat.node_tree
    node = tree.nodes.new("ShaderNodeTexImage")
    node.image = png_image(mat.name + "_" + socket, rgb)
    if uv_map:
        uv = tree.nodes.new("ShaderNodeUVMap")
        uv.uv_map = uv_map
        tree.links.new(uv.outputs["UV"], node.inputs["Vector"])
    tree.links.new(node.outputs['Color'], tree.nodes.get('Principled BSDF').inputs[socket])

def facade_colors(screen=False):
    # Eight panes and four storeys; mipmaps integrate the fine aluminium lines
    # into the same glass colour as the viewer pulls away.
    yy,xx = np.indices((256,256))
    y,x = yy%64, xx%32
    if screen:
        weave = ((xx % 4 == 0) | (yy % 4 == 0))
        brace = ((xx//3 + yy//4) % 37 < 3) | ((xx//3 - yy//4) % 37 < 3)
        backing = np.where(brace[:,:,None], [125,143,151], [83,104,116])
        rgb = np.where(weave[:,:,None], [159,176,181], backing)
        rgb = np.where(((y==9)|(y==24)|(x==3))[:,:,None], [201,209,206], rgb)
    else:
        panel = ((xx//32 * 17 + yy//64 * 7) % 9) - 4
        rgb = np.array([92,133,147]) + panel[:,:,None] + (y/64*10)[:,:,None]
        rgb = np.where((y<11)[:,:,None], [82,106,116], rgb)
        rgb = np.where((y==17)[:,:,None], [149,167,174], rgb)
    rgb = np.where((x<=1)[:,:,None], [148,164,168], rgb)
    rgb = np.where(((y<=3)|(y==9))[:,:,None], [199,207,206], rgb)
    rgb = np.where((y==4)[:,:,None], [70,88,96], rgb)
    return rgb

glass = fc.material("light_office_glass", "#ffffff", .30, .37, emission="#ffffff", strength=1)
texture(glass,"Base Color",facade_colors())
# A fixed occupancy map covers an entire 64-storey elevation; it remains
# attached to the building in flight. A few suites share lights on each floor.
yy,xx = np.indices((512,512))
rng = np.random.default_rng(415)
zones = rng.random((64,8)).repeat(4,axis=1)
windows = rng.random((64,32))
brightness = np.where(.63*zones+.37*windows>.58, 68+72*windows, 13+12*windows)
levels = brightness[yy//8,xx//16] * (((yy%8)>1)&((xx%16)>1))
office = levels[:,:,None]*np.array([1,.90,.70])
texture(glass,"Emission Color",office,"OfficeLighting")
screen = fc.material("light_tower_outline","#ffffff",.55,.22, emission="#ffffff",strength=1)
texture(screen,"Base Color",facade_colors(True))
yy,xx = np.indices((128,128))
# Understated static reflected light between perforated rails.
glow = np.where((((yy%32)>5)&((xx%16)>1))[:,:,None], [84,101,114], [37,49,58])
texture(screen,"Emission Color",glow)
alum = fc.material("415_aluminium","#adc0c4",.37,.38)
shadow = fc.material("415_mechanical","#505e65",.82,.10)
lobby = fc.material("415_lobby","#617f87",.27,.31)

# UV follows cumulative perimeter, so panes stay equally spaced along curves.
unit = [point(i,10) for i in range(N)]
lengths = [0]
for a,b in zip(unit,unit[1:]+unit[:1]):
    lengths.append(lengths[-1]+math.dist(a,b))
u = [value/lengths[-1]*16 for value in lengths]
def envelope(builder, levels, material):
    rings = [[point(i,z) for i in range(N)] for z in levels]
    uvs = [[[(u[i],a/18), (u[i+1],a/18),(u[i+1],b/18),(u[i],b/18)] for i in range(N)] for a,b in zip(levels,levels[1:])]
    builder.loft(rings, material, uvs=uvs)

tower = fc.MeshBuilder()
envelope(tower,[z for z,_ in PROFILE if z<=294.8],glass)
shaft = tower.build("glazed_shaft",parent=root)
light_uv = shaft.data.uv_layers.new(name="OfficeLighting")
for target, source in zip(light_uv.data, shaft.data.uv_layers["UVMap"].data):
    target.uv = (source.uv.x / 4, source.uv.y / 16)
rim = fc.MeshBuilder()
envelope(rim,[294.8,310,326.1],screen)
rim.build("crown_screen",parent=root)
base_mesh = fc.MeshBuilder()
foot = [(x,-z) for x,z in base["footprint"]]
if sum(a[0]*b[1]-a[1]*b[0] for a,b in zip(foot,foot[1:]+foot[:1]))<0:
    foot.reverse()
base_mesh.frustum(foot,foot,base["footY"]-.35,8.8,lobby)
base_mesh.frustum(foot,foot,8.8,9.08,alum)
# A shadowed recessed roof well shows through the open crown from above.
base_mesh.frustum([point(i,317)[0:2] for i in range(N)], [point(i,317)[0:2] for i in range(N)],316.7,317,shadow)
base_mesh.loft([[point(i,zz,-.22) for i in reversed(range(N))] for zz in [317,326.1]],shadow)
base_mesh.loft([[point(i,326.1,d) for i in range(N)] for d in [0,-.22]],alum)
for x in [-6,0,6]:
    for y in [-5,4]:
        base_mesh.box(x-1.9,y-2.8,317,x+1.9,y+2.8,318.8,shadow)
base_mesh.build("podium_and_roof",parent=root)

# Low-relief sunshades read as geometry on approach. The textured skin carries
# the matching fine lines when these become smaller than a pixel.
fins = fc.MeshBuilder()
for z in np.arange(10.,325.,4.5):
    fins.loft([[point(i,h,offset) for i in range(N)]
               for h,offset in [(z,-.02),(z,.46),(z+.14,.46)]],alum,smooth=False)
for i in [0,N//4,N//2,3*N//4]:
    for d in [-.55,.55]:
        sections = []
        for z,_ in PROFILE:
            px,py,_=point(i,z,.09)
            ax,ay=math.cos(i*math.tau/N),math.sin(i*math.tau/N)
            sections.append([(px+ax*off-ay*(d+w),py+ay*off+ax*(d+w),z)
                             for off,w in [(0,-.09),(.73,-.09),(.73,.09),(0,.09)]])
        fins.loft(sections,alum,smooth=False,cap_end=True)
# Street-facing mullions around the surveyed podium.
for a,b in zip(foot,foot[1:]+foot[:1]):
    count=max(1,round(math.dist(a,b)/2.4))
    for j in range(count):
        x,y=(float(np.interp(j/count,[0,1],axis)) for axis in zip(a,b))
        fins.box(x-.075,y-.075,base["footY"],x+.075,y+.075,8.8,alum)
fins.build("sunshade_detail",parent=root)
fc.export_glb("415-mission.glb",24_000,out_dir=fc.script_args()[0] if fc.script_args() else None)
