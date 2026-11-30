"""Public entrance at the inner end of the north arcade (Port survey, March 2024, pp. 46–48).

Local x increases along the north wing and +y points out to the Embarcadero.
The first two upper-storey bays share one flat-headed entrance below. The
neighboring round arch opens on the same covered aisle.
"""
from bisect import bisect_right
import json
import math
import struct
import tempfile
import zlib

import bpy
import numpy as np
from mathutils import Matrix
from pathlib import Path

from ferry_north_paving import paving_triangles
import ferry_south_market as market
import fc


def materials():
    global PAVING, WOOD, INNER, DOOR, GLASS, WINDSCREEN
    # This floor has a different geometry and grade from the south market's
    # exhibition floor. Share its scan maps without applying the exhibition AO.
    PAVING = market.PAVING.copy()
    PAVING.name = "light_accent.001"
    add_pendant_spill(PAVING)
    # The enclosed hall and door jambs receive considerably less skylight than
    # the curb. A scalar multiply retains the south scan and its normal map.
    INNER = market.STONE.copy()
    INNER.name = "light_accent.002"
    INNER["surface"] = "north_arcade_sheltered_ashlar"
    tree = INNER.node_tree
    shader = tree.nodes["Principled BSDF"]
    source = shader.inputs["Base Color"].links[0].from_socket
    multiply = tree.nodes.new("ShaderNodeMix")
    multiply.data_type = "RGBA"
    multiply.blend_type = "MULTIPLY"
    multiply.inputs[0].default_value = 1.0
    next(s for s in multiply.inputs if s.identifier == "B_Color").default_value = (.115, .11, .10, 1.0)
    tree.links.new(source, next(s for s in multiply.inputs if s.identifier == "A_Color"))
    tree.links.new(next(s for s in multiply.outputs if s.identifier == "Result_Color"), shader.inputs["Base Color"])
    WOOD = fc.material("light_accent.003", "#655642", .64)
    DOOR = fc.material("light_accent.004", "#73695b", .34, .49)
    GLASS = fc.material("north_arcade_smoked_glass", "#304447", .21, .42)
    WINDSCREEN = fc.material("light_office_glass.001", "#525953", .29, .35,
                             emission="#a88a64", strength=1)
    wall_map = wall_light_map()
    for mat in (INNER, WOOD, DOOR, WINDSCREEN):
        emission_uv(mat, wall_map)



def add_pendant_spill(material):
    """Bake the footprint of the three pendants onto the receiving floor only."""
    width, height = 256,128
    iz, ix = np.mgrid[:height,:width]
    x = (ix+.5)/width*17.765
    depth = (1-(iz+.5)/height)*9.035 - .035
    pools = np.zeros_like(x)
    for lamp_x in (.65*5.92167, 1.65*5.92167, 2.49*5.92167):
        r2 = (x-lamp_x)**2 + (depth-2.04)**2
        pools += .23*np.exp(-r2/2.1) + .078*np.exp(-r2/6.6)
    # Light leaking from the rear transom dies out before the street threshold.
    pools += .075*np.exp(-((x-3.5)**2/2.5 + (depth-7.8)**2/1.9))
    rgb = np.clip(pools[:,:,None]*np.array([1.,.75,.46]),0,1)
    emission_uv(material, packed_light_map(rgb, "north-arcade-pendant-light.png"))


def wall_light_map():
    """Warm spill on the hall surfaces, quantized by depth and reflectance.

    The spots come from the same three pendants as the floor; the darker
    threshold picks up a little of the transom light. The panes have a soft
    interior gradient so the window framing remains legible.
    """
    width, rows = 256,32
    rgb = np.zeros((16*rows,width,3))
    iz, ix = np.mgrid[:rows,:width]
    x = (ix+.5)/width*17.765
    height = (1-(iz+.5)/rows)*6.6
    for surface in range(4):
        for band,depth in enumerate((1.0,3.65,6.1,8.96)):
            value = np.full_like(x,.003)
            for lamp_x in (.65*5.92167,1.65*5.92167,2.49*5.92167):
                dist2 = (x-lamp_x)**2 + (height-4.27)**2 + (depth-2.04)**2
                value += .49/(1+.33*dist2)
            door = np.exp(-((x-3.48)/1.8)**2 - ((depth-8.96)/2.7)**2)
            value += .105*door*np.exp(-((height-2.8)/1.9)**2)
            value *= (.60,.72,.65,1.)[surface]
            if surface == 3:
                value += .040 + .105*np.exp(-((height-3.62)/.39)**2)
                value *= .76 + .21*np.cos(x*1.09 + height*.98)
            top = (15-(4*surface+band))*rows
            rgb[top:top+rows] = value[:,:,None]*np.array([1.,.65,.36])
    return packed_light_map(np.clip(rgb,0,1), "north-arcade-received-light.png")


def packed_light_map(rgb, name):
    height,width = rgb.shape[:2]
    srgb = np.where(rgb<=.0031308,12.92*rgb,1.055*rgb**(1/2.4)-.055)
    pixels = np.rint(srgb*255).astype("uint8")
    def chunk(kind, body):
        return struct.pack(">I",len(body))+kind+body+struct.pack(">I",zlib.crc32(kind+body))
    raw = b"".join(b"\0"+row.tobytes() for row in pixels)
    png = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR",struct.pack(">IIBBBBB",width,height,8,2,0,0,0))
           +chunk(b"IDAT",zlib.compress(raw,9))+chunk(b"IEND",b""))
    with tempfile.TemporaryDirectory() as tmp:
        filename = Path(tmp)/name
        filename.write_bytes(png)
        img = bpy.data.images.load(str(filename))
        img.pack()
    return img


def emission_uv(material, img):
    tree = material.node_tree
    tex = tree.nodes.new("ShaderNodeTexImage")
    tex.image = img
    uv = tree.nodes.new("ShaderNodeUVMap")
    uv.uv_map = "NorthArcadeLight"
    tree.links.new(uv.outputs["UV"],tex.inputs["Vector"])
    shader = tree.nodes["Principled BSDF"]
    tree.links.new(tex.outputs["Color"],shader.inputs["Emission Color"])
    shader.inputs["Emission Strength"].default_value = 1


def map_pendant_spill(building):
    mesh = building.data
    uv = mesh.uv_layers.new(name="NorthArcadeLight")
    for face in mesh.polygons:
        mat = mesh.materials[face.material_index]
        receivers = (INNER, WOOD, DOOR, WINDSCREEN)
        if mat != PAVING and mat not in receivers:
            continue
        depth = -face.center.y - 2.10
        band = min(range(4), key=lambda i: abs(depth-(1.0,3.65,6.1,8.96)[i]))
        for k in face.loop_indices:
            x, y, h = mesh.vertices[mesh.loops[k].vertex_index].co
            u = (x-22.52)/17.765
            if mat == PAVING:
                uv.data[k].uv = (u, (-y-2.065)/9.035)
            else:
                layer = receivers.index(mat)*4+band
                uv.data[k].uv = (u, (layer+max(.015,min(.985,h/6.6)))/16)


def hanging_light(mb, x, y, bronze):
    mb.push(Matrix.Translation((x, y, 0)))
    mb.cylinder(.022, 4.45, 5.84, 6, bronze, caps=False)
    mb.lathe([(.32, 4.32), (.31, 4.38), (.17, 4.51), (.067, 4.56)], 12, market.STEEL)
    mb.lathe([(.13, 4.27), (.27, 4.32)], 12, market.LAMP, cap_bottom=True)
    mb.pop()


def dining_set(mb, x, y, floor, metal):
    mb.push(Matrix.Translation((x, y, floor)))
    mb.cylinder(.46, .715, .76, 16, WOOD)
    mb.cylinder(.065, .065, .72, 8, metal, caps=False)
    mb.cylinder(.28, .02, .07, 12, metal)
    for side, offset in ((-1, -.07), (1, .13)):
        cx, cy = side*.65, offset
        mb.boxc(cx, cy, .43, .39, .43, .055, WOOD)
        mb.boxc(cx+.18*side, cy, .73, .04, .40, .17, WOOD)
        for dx in (-.159, .159):
            for dy in (-.17, .17):
                top = .8 if dx*side > 0 else .42
                mb.boxc(cx+dx, cy+dy, top/2, .034, .034, top, metal, skip=("-z","+z"))
    mb.pop()


def pavement(mb):
    """Tessellate a pavement finish against the surveyed runtime terrain."""
    data = Path(__file__).parent.parent / "data" / "north-arcade-grade.json"
    grid = json.loads(data.read_text())
    xs, depths, heights = grid["x"], grid["z"], grid["heights"]
    floor = [[h+.018 for h in row] for row in heights]
    for triangle in paving_triangles([x-22.52 for x in xs], [2.10-d for d in depths], floor, .003):
        mb.poly_n(triangle, PAVING, (0,0,1))
    def grade(x, y):
        # Interpolate on the same split triangle as the drawn pavement.
        x, z = 22.52+x, 2.10-y
        col = min(max(0, bisect_right(xs, x)-1), len(xs)-2)
        row = min(max(0, bisect_right(depths, z)-1), len(depths)-2)
        u = (x-xs[col]) / (xs[col+1]-xs[col])
        v = (z-depths[row]) / (depths[row+1]-depths[row])
        a, b = heights[row][col:col+2]
        c, d = heights[row+1][col:col+2]
        return .018 + (a+u*(b-a)+v*(c-a) if u+v <= 1 else d+(1-u)*(c-d)+(1-v)*(b-d))
    return grade


def public_entry(mb, bay, bronze, glass):
    """Two masonry piers carry the wide lintel. The central post in the survey is a street sign."""
    grade = pavement(mb)
    length = 3*bay
    near, far = .83, 2*bay-.83
    for a, b in ((0, near), (far, 2*bay)):
        mb.box(a, -.93, .0, b, .025, .92, market.BASE, skip=("-z",))
        mb.box(a+.035, -.895, .92, b-.035, .0, 5.48, market.STONE)
        mb.box(max(0,a-.012), -.95, 5.26, b+.012, .065, 5.43, market.STONE)
    mb.box(0, -.94, 5.48, 2*bay, .025, 6.60, market.STONE)
    mb.box(near-.12, -.94, 5.37, far+.12, .13, 5.52, market.STONE)

    # The floor plan shows an open gallery with a recessed entrance to the nave,
    # beside leased space. Keep the route to the deeper entry physically clear.
    contact = json.loads((Path(__file__).parent.parent / "data" / "north-arcade-contact.json").read_text())
    nave, shop = contact["nave"], contact["shop"]
    rear = -contact["rearDepth"]
    mb.box(0, -9.0, 5.84, length, -.86, 6.59, market.SOFFIT, skip=("+z",))
    mb.box(0, -9.0, 0, .13, -.88, 5.85, INNER)
    mb.box(length-.14, rear, 0, length, -.84, 5.85, INNER)
    for x in (bay, 2*bay):
        mb.boxc(x, -3.65, 5.69, .21, 5.42, .32, market.SOFFIT)
    # Narrow, softly lit sides to the recessed doors and a rectangular clear
    # passage behind them align with the open ground floor in the plan.
    door_a, door_b = bay*nave["startBay"], bay*nave["endBay"]
    mb.box(.13, rear-.27, 0, door_a, rear, 5.84, market.STONE)
    # A second narrow band of glazing runs behind the host stand. It is framed
    # on four sides, with a recessed sill and a stone spandrel above.
    shop_a, shop_b = shop["startBay"]*bay, shop["endBay"]*bay
    screen_a, screen_b = door_b+.42, 1.96*bay
    mb.box(door_b, rear-.54, -.15, screen_a, rear, 5.85, INNER)
    mb.box(screen_b, rear-.54, -.15, shop_a, rear, 5.85, INNER)
    mb.box(screen_a, rear-.60, -.15, screen_b, rear, .95, INNER)
    mb.box(screen_a, rear-.60, 3.90, screen_b, rear, 5.85, INNER)
    for k in range(4):
        a = screen_a + (screen_b-screen_a)*k/4
        b = screen_a + (screen_b-screen_a)*(k+1)/4
        mb.box(a, rear-.58, .95, b, rear-.52, 3.16, GLASS if k!=1 else glass)
        mb.box(a, rear-.58, 3.16, b, rear-.52, 3.9, WINDSCREEN if k%2 else GLASS)
        mb.boxc(a+.025, rear-.46, 2.43, .055, .115, 2.95, DOOR)
    mb.boxc((screen_a+screen_b)/2, rear-.46, 3.16, screen_b-screen_a, .115, .065, DOOR)
    mb.box(shop_b, rear-.27, -.15, length, rear, 5.85, INNER)
    mb.box(shop_a, rear-.27, shop["headHeight"], shop_b, rear, 5.85, INNER)
    mb.box(shop_a, rear-.41, -.12, shop_b, rear-shop["glassSetback"], shop["headHeight"]+.01, GLASS)
    for x in (shop_a+shop["frameInset"], shop_a+(shop_b-shop_a)*shop["centerFraction"], shop_b-shop["frameInset"]):
        mb.boxc(x, rear-shop["frameSetback"], 1.63, shop["frameWidth"], shop["frameThickness"], 3.47, DOOR)
    mb.boxc((shop_a+shop_b)/2, rear-shop["frameSetback"], 2.59, shop_b-shop_a, shop["frameThickness"], .08, DOOR)
    # The ceiling of the deep portal runs right to the transom; a short street
    # head alone leaves a view of the sky over the door from the pavement.
    mb.box(door_a, -9, nave["headHeight"], door_b, rear, 5.85, INNER)
    for x in (door_a, door_b-nave["jambWidth"]):
        mb.box(x, -9, -.14, x+nave["jambWidth"], rear, nave["headHeight"], INNER)
    mid = (door_a+door_b)/2
    for a,b in ((door_a+nave["jambWidth"], mid), (mid, door_b-nave["jambWidth"])):
        mb.box(a,-9, -.14,b,-nave["glassDepth"],2.8, GLASS)
        mb.box(a,-9, 2.80,b,-nave["glassDepth"],nave["headHeight"], WINDSCREEN)
        for x in (a+.035,b-.035):
            mb.boxc(x,-8.91,1.88,.074,.12,3.91,DOOR)
        mb.boxc((a+b)/2,-8.89,2.8,b-a,.12,.087,DOOR)
        mb.boxc((a+b)/2,-8.89,1.28,b-a,.12,.075,DOOR)
        mb.boxc((a+b)/2,-nave["kickDepth"],.48,b-a,nave["kickThickness"],.24,DOOR)
        pull = mid + (nave["pullOffset"] if a==mid else -nave["pullOffset"])
        mb.boxc(pull,-nave["pullDepth"],1.38,.034,nave["pullThickness"],.36,market.STEEL)

    # A host cabinet, small round plaque, bench and seats can be seen in the 2024 photograph.
    hx, hy = 1.61*bay, -3.63
    h = grade(hx, hy)
    mb.boxc(hx, hy, h+.13, 1.63, .57, .23, bronze)
    mb.boxc(hx, hy, h+.67, 1.83, .68, .91, WOOD)
    for off in (-.83,-.42,0,.42,.83):
        mb.boxc(hx+off, hy+.35, h+.67, .036, .047, .86, bronze)
    mb.boxc(hx, hy, h+1.14, 1.95, .76, .09, market.STEEL)
    mb.boxc(hx+.53, hy+.01, h+1.26, .24, .12, .20, bronze)
    mb.push(Matrix.Translation((hx, rear-.43, h+2.15)) @ Matrix.Rotation(-math.pi/2, 4, "X"))
    mb.cylinder(.38, 0, .035, 20, market.STEEL)
    mb.pop()
    # Against the side of the access aisle, outside the through-door's centreline.
    bx, by = near+.25, -3.8
    h = grade(bx, by)
    mb.boxc(bx, by, h+.50, .44, 1.95, .095, WOOD)
    for offset in (-.73,.73):
        mb.boxc(bx, by+offset, h+.24, .31, .12, .48, bronze)
    dining_set(mb, 2.48*bay, -3.35, grade(2.48*bay,-3.35), bronze)
    for x in (bay*.65, bay*1.65, bay*2.49):
        hanging_light(mb, x, -2.04, bronze)
