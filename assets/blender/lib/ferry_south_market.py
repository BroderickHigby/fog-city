"""Finishes and recessed glazing for the Ferry Building's south public market arcade."""
import json
import math
import os

import bpy
from mathutils import Matrix, Vector, geometry

import fc
from ferry_south_market_textures import south_market_textures

DATA = os.path.join(os.path.dirname(__file__), "..", "data", "south-market")


def texture(material, filename, socket, normal_strength=None):
    tree = material.node_tree
    shader = tree.nodes["Principled BSDF"]
    image = bpy.data.images.load(str(south_market_textures() / filename), check_existing=True)
    image.pack()
    sample = tree.nodes.new("ShaderNodeTexImage")
    sample.image = image
    output = sample.outputs["Color"]
    if normal_strength is not None:
        image.colorspace_settings.name = "Non-Color"
        relief = tree.nodes.new("ShaderNodeNormalMap")
        relief.inputs["Strength"].default_value = normal_strength
        tree.links.new(output, relief.inputs["Color"])
        output = relief.outputs["Normal"]
    tree.links.new(output, shader.inputs[socket])
    return sample



ROOMS_BY_BAY = {
    7: (None, 0, None), 8: (1, None, 2), 9: (None, 4, None),
    10: (3, None, None), 11: (None, 2, None),
}


def materials():
    global STONE, BASE, OFFICE, PAVING, SOFFIT, DISPLAY, STEEL, CLOTH, LAMP
    STONE = fc.material("south_market_gray_ashlar", rough=.83)
    BASE = fc.material("south_market_splash_course", rough=.88)
    PAVING = fc.material("south_market_concrete_floor", rough=.77)
    SOFFIT = fc.material("south_market_sheltered_ceiling", rough=.86)
    for mat, color, normal, roughness, intensity in (
            (STONE, "colusa-stone.png", "stone-normal.png", "stone-arm.png", .90),
            (BASE, "weathered-plinth.png", "stone-normal.png", "stone-arm.png", .92),
            (PAVING, "portico-paving.png", "concrete-normal.png", "concrete-arm.png", .50),
            (SOFFIT, "portico-soffit.png", "concrete-normal.png", "concrete-arm.png", .31)):
        texture(mat, color, "Base Color")
        texture(mat, normal, "Normal", intensity)
        tree = mat.node_tree
        shader = tree.nodes["Principled BSDF"]
        arm = tree.nodes.new("ShaderNodeTexImage")
        arm.image = bpy.data.images.load(str(south_market_textures() / roughness), check_existing=True)
        arm.image.colorspace_settings.name = "Non-Color"
        arm.image.pack()
        channels = tree.nodes.new("ShaderNodeSeparateColor")
        tree.links.new(arm.outputs["Color"], channels.inputs["Color"])
        tree.links.new(channels.outputs["Green"], shader.inputs["Roughness"])
        tree.links.new(channels.outputs["Blue"], shader.inputs["Metallic"])
    DISPLAY = fc.material("south_market_agricultural_display", rough=.91)
    texture(DISPLAY, "produce-study.png", "Base Color")
    OFFICE = fc.material("light_office_glass", rough=.34, metal=.08)
    texture(OFFICE, "rooms-day.png", "Base Color")
    texture(OFFICE, "rooms-night.png", "Emission Color")
    OFFICE.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 1
    LAMP = fc.material("light_accent", "#e5debb", .40, emission="#ffe1ab", strength=1)
    STEEL = fc.material("south_market_brushed_steel", "#a8aaa0", .38, .65)
    CLOTH = fc.material("south_market_event_linen", "#923e3b", .91)


def furniture(mb, x, y, cart, steel, dark, grade):
    """A movable work surface kept by the storage side of the aisle."""
    # Level tabletop, individually seated wheel/leg contacts on the measured terrain.
    lift = grade["datum"] + .010 - .065
    mb.push(Matrix.Translation((0,0,lift)))
    half = .85 if cart else 1.17
    mb.boxc(x, y, .95, 2 * half, .72, .065, steel)
    if cart:
        mb.boxc(x, y, .35, 2 * half - .09, .65, .045, steel)
        mb.boxc(x, y - .33, 1.035, 2 * half, .045, .13, steel)
        mb.boxc(x + half + .07, y, .98, .045, .66, .055, steel)
        for side in (-1, 1):
            mb.boxc(x + half + .025, y + side * .28, .96, .14, .04, .04, steel)
    else:
        # The operator's event view shows portable folding tables dressed in red.
        mb.boxc(x, y, .98, 2 * half + .025, .75, .035, CLOTH)
        mb.boxc(x, y + .373, .71, 2 * half, .025, .54, CLOTH)
        for sign in (-1, 1):
            mb.boxc(x + sign * half, y, .74, .025, .74, .49, CLOTH)
    for ix, dx in enumerate((-half+.085, half-.085)):
        for iy, dy in enumerate((-.276, .276)):
            contact = grade["cornerHeights"][2*ix+1-iy] + .010 - lift
            leg_start = contact + .124 if cart else contact
            mb.box(x+dx-.0225,y+dy-.0225,leg_start, x+dx+.0225,y+dy+.0225,.93,steel)
            if cart:
                mb.push(Matrix.Translation((x+dx, y+dy-.028, contact+.078)) @ Matrix.Rotation(-math.pi/2, 4, "X"))
                mb.cylinder(.078, 0, .056, 10, dark)
                mb.pop()
    mb.pop()


def interior(mb, width, bays, dark):
    """Five openings share a continuous covered aisle. Local y=0 is the street arch."""
    length = width * bays
    rear = -4.57  # Operator describes the covered event space as approximately 15 ft deep.
    floor = .065
    with open(os.path.join(DATA,"aisle-grade.json"), encoding="utf-8") as f:
        profile = json.load(f)
    nx, ny = profile["nx"], profile["ny"]
    heights = profile["grade"]
    # The host terrain varies by several decimetres within the wing. Conform to
    # the actual local mesh with a 10 mm paving finish, including at the threshold.
    for ix in range(nx):
        xa, xb = length*ix/nx, length*(ix+1)/nx
        for iy in range(ny):
            ya = rear-.12 + (.035-rear+.12)*iy/ny
            yb = rear-.12 + (.035-rear+.12)*(iy+1)/ny
            za, zb = heights[iy][ix]+.010, heights[iy][ix+1]+.010
            zc, zd = heights[iy+1][ix]+.010, heights[iy+1][ix+1]+.010
            # Explicit diagonal matches the interpolation checked against DataSF terrain.
            mb.poly_n([(xa,ya,za),(xb,ya,zb),(xa,yb,zc)],PAVING,(0,0,1))
            mb.poly_n([(xb,ya,zb),(xb,yb,zd),(xa,yb,zc)],PAVING,(0,0,1))
    mb.box(0, rear-.12, 5.84, length, -.83, 6.55, SOFFIT, skip=("+z",))
    mb.box(0, rear-.17, floor, length, rear, 5.84, SOFFIT)
    # Closure at either end joins the untouched walls of this limited model section.
    for end in (0, length-.12):
        mb.box(end, rear, floor, end+.12, -.83, 5.85, STONE)
    for i in range(bays):
        left, right = i*width, (i+1)*width
        center = (left + right) / 2
        half_opening = min(2.05, width*.35)
        for a, b in ((left, center-half_opening), (center+half_opening, right)):
            mb.poly_n([(a,-.83,floor),(b,-.83,floor),(b,-.83,5.84),(a,-.83,5.84)],
                      STONE, (0,-1,0))
            # A damp splash course wraps into the actual stone jambs at pavement level.
            mb.box(a+.012, -.85, floor, b-.012, .073, .43, BASE, skip=("-z",))
        # A real second plane at the inner arch. Its ring is visible in grazing approaches.
        for k in range(20):
            a0, a1 = math.pi*k/20, math.pi*(k+1)/20
            def edge(angle,radius):
                return center+math.cos(angle)*radius, -.83, 3.68+math.sin(angle)*radius
            mb.poly_n([edge(a0,half_opening),edge(a1,half_opening),
                       edge(a1,half_opening+.24),edge(a0,half_opening+.24)], STONE,(0,-1,0))
        if i:
            mb.boxc(left, (rear-.83)/2, 5.62, .24, -rear-.83, .44, SOFFIT)
        mb.boxc(center, rear+.26, 5.45, width, .15, .14, dark)
        # Two 8 ft square panels per typical bay. Art is drawn for this game.
        for j in (0,1):
            px = left + (.265 if j == 0 else .735) * width
            mb.boxc(px, rear+.17, 1.48, 2.48, .16, 2.48, dark)
            low, high = .274, 2.686
            # Ten separately authored exhibition plates in a five-by-two atlas.
            plate = 2*i+j
            u = (plate % 5)/5
            v = (1 - plate//5)/2
            mb.poly_n([(px-1.206,rear+.255,low),(px+1.206,rear+.255,low),
                       (px+1.206,rear+.255,high),(px-1.206,rear+.255,high)],
                      DISPLAY, (0,1,0), uv=[(u+.199,v+.003),(u+.001,v+.003),
                                            (u+.001,v+.497),(u+.199,v+.497)])
        # A shallow storage head and hanging exhibit track follow the tops of the
        # displays. The continuous ceiling stays clear of the walking aisle.
        mb.box(left, rear, 2.79, right, rear+.37, 2.96, SOFFIT, skip=("-y",))
        mb.boxc(center, rear+.32, 2.77, width, .08, .055, dark)
        for frac in (.22,.78):
            mb.boxc(left+frac*width, rear+.18, 3.14, .065, .31, .42, dark)
        # Bell-shaped industrial pendants down the middle of the passage.
        mb.push(Matrix.Translation((center,-2.35,0)))
        mb.lathe([(.026,4.89),(.026,5.84)], 8, dark)
        mb.lathe([(.27,4.65),(.25,4.70),(.12,4.85),(.08,4.94)], 16, STEEL)
        mb.lathe([(.20,4.64),(.245,4.65)], 16, LAMP, cap_bottom=True)
        mb.pop()
    furniture(mb, width*2.56, -3.48, True, STEEL, dark, profile["objects"][0])
    furniture(mb, width*3.69, -3.51, False, STEEL, dark, profile["objects"][1])


def weather_pier_feet(path):
    """Apply measured street-level splash patina to the exposed street piers and returns.

    The landmark stands on origin grade 2.725 m. Per-pier terrain at the street edge
    is 0.18–0.35 m higher. Color fades from that local grade over the lowest half metre.
    Tessellation stays on existing planes to preserve collision, profile and stone UVs.
    """
    import json
    from pathlib import Path
    import struct
    import numpy as np

    path = Path(path)
    raw = path.read_bytes()
    n = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20:20+n])
    buf = bytearray(raw[28+n:])
    acc, views = doc["accessors"], doc["bufferViews"]
    coords = {"SCALAR":1, "VEC2":2, "VEC3":3, "VEC4":4}
    types = {5126:"<f4", 5125:"<u4", 5123:"<u2", 5121:"u1"}

    def read(i):
        a=acc[i]
        v=views[a["bufferView"]]
        dtype=np.dtype(types[a["componentType"]])
        size=coords[a["type"]]
        return np.ndarray((a["count"],size),dtype,buf,
                          v.get("byteOffset",0)+a.get("byteOffset",0),
                          (v.get("byteStride",dtype.itemsize*size),dtype.itemsize)).copy()

    def store(array, target, component, kind, normalized=False, bounds=False):
        array=np.asarray(array, dtype=types[component]).reshape(-1,coords[kind])
        buf.extend(bytes(-len(buf)%4))
        offset=len(buf)
        buf.extend(array.tobytes())
        record={"bufferView":len(views),"componentType":component,
                "count":len(array),"type":kind}
        views.append({"buffer":0,"byteOffset":offset,"byteLength":array.nbytes,"target":target})
        if normalized:
            record["normalized"]=True
        if bounds:
            record.update(min=array.min(axis=0).tolist(),max=array.max(axis=0).tolist())
        acc.append(record)
        return len(acc)-1

    def cut(poly, axis, level):
        vals=[p[axis]-level for p in poly]
        if min(vals)>-1e-6 or max(vals)<1e-6:
            return [poly]
        low,high=[],[]
        for i,a in enumerate(poly):
            b=poly[(i+1)%len(poly)]
            va,vb=vals[i],vals[(i+1)%len(poly)]
            if va<=1e-7: low.append(a)
            if va>=-1e-7: high.append(a)
            if va*vb<0 and abs(va)>1e-7 and abs(vb)>1e-7:
                hit=a+(b-a)*(va/(va-vb))
                low.append(hit); high.append(hit)
        return [piece for piece in (low,high) if len(piece)>=3]

    start,pitch=-52.1283333333,5.9216666667
    grades=np.array([.35228,.32079,.33265,.23131,.26839,.17870])
    def color(row):
        x,y,z=row[:3]
        pier=int(np.clip(round((x-start)/pitch),0,5))
        if x>0 or y>1.10 or z>3.16:
            return (255,255,255,255)
        u=x-start-pier*pitch
        # Use a weak side-to-side grade slope; joints continue to use the scan UV.
        grade=grades[pier]-.006*u
        above=y-grade
        if above>.69:
            return (255,255,255,255)
        lateral=x+.44*(z-2.1)
        drift=.51+.065*math.sin(lateral*1.63)+.037*math.sin(lateral*4.71+.7)
        # Rain runs and narrow splashes break the rim within and between individual stone faces.
        vein=(.5+.5*math.sin(lateral*7.8 + .9*math.sin(2.4*lateral)))**4
        extent=drift+.056*vein
        t=max(0,min(1,above/extent))
        falloff=1-t*t*(3-2*t)
        toe=math.exp(-max(0.,above)/.07)
        strength=.52*falloff+.075*toe
        minerals=.5+.5*math.sin(lateral*2.17+.53*pier)
        return tuple(round(255*(1-strength*k)) for k in
                     (.89+.05*minerals, .98+.06*minerals, 1.05+.09*minerals))+(255,)

    for mesh in doc["meshes"]:
        if mesh["name"]!="building":
            continue
        for prim in mesh["primitives"]:
            if doc["materials"][prim["material"]]["name"] not in (
                    "south_market_gray_ashlar","south_market_splash_course"):
                continue
            attrs=prim["attributes"]
            keys=["POSITION"]+[k for k in attrs if k!="POSITION"]
            template=[acc[attrs[k]].copy() for k in keys]
            arrays=[read(attrs[k]).astype(float) for k in keys]
            offsets=np.cumsum([0]+[a.shape[1] for a in arrays])
            rows=np.column_stack(arrays)
            out=list(rows); colors=[color(row) for row in rows]; indices=[]
            new_vertices={}
            def vertex(row):
                key=row.astype("<f4").tobytes()
                if key not in new_vertices:
                    new_vertices[key]=len(out); out.append(row); colors.append(color(row))
                return new_vertices[key]
            for tri in read(prim["indices"]).reshape(-1,3):
                trirows=rows[tri]
                xs,ys,zs=trirows[:,:3].T
                if ys.min()>=1.1 or zs.min()>3.16:
                    indices.extend(tri); continue
                pier=int(np.clip(round((xs.mean()-start)/pitch),0,5))
                cx=start+pitch*pier
                if xs.max()<cx-1.22 or xs.min()>cx+1.22:
                    indices.extend(tri); continue
                # Do not extend horizontal sampling into the uninterrupted upper stone.
                lowhigh=cut(list(trirows),1,1.1)
                for poly in lowhigh:
                    if min(v[1] for v in poly)>=1.1-1e-6:
                        bits=[poly]
                    else:
                        bits=[poly]
                        samples=[(1,grades[pier]+h) for h in (-.04,.035,.15,.30,.46,.62)]
                        samples += [(0,cx+k*.27) for k in range(-3,4)]
                        samples += [(2,z) for z in (2.36,2.75,3.16)]
                        for axis,level in samples:
                            bits=[outpoly for piece in bits for outpoly in cut(piece,axis,level)]
                    for piece in bits:
                        for j in range(1,len(piece)-1):
                            pa,pb,pc=piece[0],piece[j],piece[j+1]
                            if np.linalg.norm(np.cross(pb[:3]-pa[:3],pc[:3]-pa[:3]))>1e-8:
                                indices.extend((vertex(pa),vertex(pb),vertex(pc)))
            output=np.asarray(out)
            for j,k in enumerate(keys):
                a=template[j]
                attrs[k]=store(output[:,offsets[j]:offsets[j+1]],34962,
                               a["componentType"],a["type"],a.get("normalized",False),k=="POSITION")
            attrs["COLOR_0"]=store(colors,34962,5121,"VEC4",normalized=True)
            component=5123 if max(indices)<65536 else 5125
            prim["indices"]=store(indices,34963,component,"SCALAR",bounds=True)
    buf.extend(bytes(-len(buf)%4))
    doc["buffers"][0]["byteLength"]=len(buf)
    desc=json.dumps(doc,separators=(",",":"),ensure_ascii=False).encode()
    desc+=b" "*(-len(desc)%4)
    path.write_bytes(struct.pack("<4sII",b"glTF",2,28+len(desc)+len(buf))+
                     struct.pack("<I4s",len(desc),b"JSON")+desc+
                     struct.pack("<I4s",len(buf),b"BIN"+bytes([0]))+buf)


def finish_glb(path):
    """Store UV-derived tangent frames for the normal-mapped primitives.

    The native building contains n-gons. Blender declines to export tangents for
    that entire mesh; use the actual triangles and seam-split vertices in its GLB.
    """
    import json
    import struct
    from pathlib import Path
    import numpy as np

    path = Path(path)
    data = path.read_bytes()
    json_size = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:20+json_size])
    original = data[28+json_size:]
    binary = bytearray(original)
    accessors, views = doc["accessors"], doc["bufferViews"]

    def read(i):
        a = accessors[i]
        view = views[a["bufferView"]]
        dtype = np.dtype({5126:"<f4",5125:"<u4",5123:"<u2",5121:"u1"}[a["componentType"]])
        count = {"SCALAR":1,"VEC2":2,"VEC3":3}[a["type"]]
        start = view.get("byteOffset",0) + a.get("byteOffset",0)
        return np.ndarray((a["count"],count), dtype=dtype, buffer=original, offset=start,
                          strides=(view.get("byteStride",dtype.itemsize*count),dtype.itemsize))

    for mesh in doc["meshes"]:
        for primitive in mesh["primitives"]:
            material = doc["materials"][primitive["material"]]
            if material["name"] == "south_market_concrete_floor":
                attrs = primitive["attributes"]
                pos = read(attrs["POSITION"]).astype(float)
                x, h, z = pos.T
                start, end = x.min(), x.max()
                pitch = (end - start) / 5
                depth = z - 2.10
                # Bake only local diffuse contact. This is separate from sunlight
                # and shadow maps; it makes jamb and wheel contact visible at noon.
                def distance(dx, dz):
                    return np.hypot(np.maximum(dx,0), np.maximum(dz,0))
                piers = np.abs((x-start+pitch/2) % pitch-pitch/2) - (pitch/2-2.05)
                pier_distance = distance(piers, np.abs(depth-.415)-.415)
                shade = .40*np.exp(-pier_distance/.23)
                shelter = .20*np.clip((depth+.06)/4.51,0,1)
                shade += .14*np.exp(-np.maximum(4.32-depth,0)/.42)
                for bay, cy, half in ((2.56,3.48,.85),(3.69,3.51,1.17)):
                    cx = start + pitch*bay
                    footprint = distance(np.abs(x-cx)-half, np.abs(depth-cy)-.36)
                    shade += .18*np.exp(-footprint/.35)
                    for sign in (-1,1):
                        for side in (-1,1):
                            r = np.hypot(x-(cx+sign*(half-.085)),depth-(cy+side*.276))
                            shade += .20*np.exp(-r/.19)
                value = np.clip(1-shelter-shade, .25, 1)
                # Four packed normalized bytes keep the static mesh compact.
                rgba = np.column_stack((value, value, value, np.ones_like(value)))
                packed = np.rint(rgba*255).astype("u1").tobytes()
                attrs["COLOR_0"] = len(accessors)
                accessors.append({"bufferView":len(views),"componentType":5121,"normalized":True,
                                  "count":len(pos),"type":"VEC4"})
                views.append({"buffer":0,"byteOffset":len(binary),"byteLength":len(packed),"target":34962})
                binary.extend(packed)
            if "normalTexture" not in material:
                continue
            attrs = primitive["attributes"]
            pos = read(attrs["POSITION"]).astype(float)
            norm = read(attrs["NORMAL"]).astype(float)
            uv = read(attrs["TEXCOORD_0"]).astype(float)
            i0,i1,i2 = read(primitive["indices"]).reshape(-1,3).T
            dp1,dp2 = pos[i1]-pos[i0], pos[i2]-pos[i0]
            du1,du2 = uv[i1]-uv[i0], uv[i2]-uv[i0]
            det = du1[:,0]*du2[:,1] - du1[:,1]*du2[:,0]
            inv = np.divide(1,det,out=np.zeros_like(det),where=np.abs(det)>1e-10)[:,None]
            tangent = (du2[:,1,None]*dp1-du1[:,1,None]*dp2)*inv
            bitangent = (du1[:,0,None]*dp2-du2[:,0,None]*dp1)*inv
            ts,bs = np.zeros_like(pos), np.zeros_like(pos)
            for indices in (i0,i1,i2):
                np.add.at(ts,indices,tangent)
                np.add.at(bs,indices,bitangent)
            ts -= norm*np.sum(norm*ts,axis=1)[:,None]
            weak = np.linalg.norm(ts,axis=1)<1e-10
            axes = np.eye(3)[np.argmin(np.abs(norm[weak]),axis=1)]
            ts[weak] = np.cross(norm[weak],axes)
            ts /= np.linalg.norm(ts,axis=1)[:,None]
            sign = np.where(np.sum(np.cross(norm,ts)*bs,axis=1)<0,-1,1)
            packed = np.column_stack((ts,sign)).astype("<f4").tobytes()
            attrs["TANGENT"] = len(accessors)
            accessors.append({"bufferView":len(views),"componentType":5126,"count":len(pos),"type":"VEC4"})
            views.append({"buffer":0,"byteOffset":len(binary),"byteLength":len(packed),"target":34962})
            binary.extend(packed)
    # The Blender mesh needs a second UV layer on the grazed columns only. Retain
    # the UV sets sampled by each primitive and pack only referenced asset data.
    # This landmark is static: it has no animation, skin or morph accessors.
    if doc.get("animations") or doc.get("skins") or any(
            p.get("targets") for mesh in doc["meshes"] for p in mesh["primitives"]):
        raise ValueError("Unexpected animated Ferry Building geometry")
    live_accessors = set()
    for mesh in doc["meshes"]:
        for prim in mesh["primitives"]:
            mat = doc["materials"][prim["material"]]
            pbr = mat.get("pbrMetallicRoughness", {})
            textures = [mat.get("normalTexture"), mat.get("emissiveTexture"),
                        mat.get("occlusionTexture"), pbr.get("baseColorTexture"),
                        pbr.get("metallicRoughnessTexture")]
            # A primitive using UV1 must keep the intervening UV0 accessor,
            # even when its only sampler is the light baked into UV1.
            highest_uv = max((info.get("texCoord",0) for info in textures if info), default=-1)
            coords = range(highest_uv + 1)
            attrs = prim["attributes"]
            for key in list(attrs):
                if key.startswith("TEXCOORD_") and int(key.split("_")[1]) not in coords:
                    del attrs[key]
            live_accessors.update(attrs.values())
            live_accessors.add(prim["indices"])
    indices = sorted(live_accessors)
    renumber = {old:new for new,old in enumerate(indices)}
    doc["accessors"] = [accessors[i] for i in indices]
    for mesh in doc["meshes"]:
        for prim in mesh["primitives"]:
            prim["indices"] = renumber[prim["indices"]]
            prim["attributes"] = {key:renumber[i] for key,i in prim["attributes"].items()}
    owners = [*doc["accessors"],*doc["images"]]
    live_views = sorted({a["bufferView"] for a in owners})
    compact = bytearray()
    remap = {}
    new_views = []
    for old in live_views:
        view = views[old].copy()
        start = view.get("byteOffset",0)
        compact.extend(bytes(-len(compact)%4))
        view["byteOffset"] = len(compact)
        compact.extend(binary[start:start+view["byteLength"]])
        remap[old] = len(new_views)
        new_views.append(view)
    for item in owners:
        item["bufferView"] = remap[item["bufferView"]]
    doc["bufferViews"] = new_views
    compact.extend(bytes(-len(compact)%4))
    binary = compact
    doc["buffers"][0]["byteLength"] = len(binary)
    desc = json.dumps(doc,separators=(",",":"),ensure_ascii=False).encode()
    desc += b" "*(-len(desc)%4)
    path.write_bytes(struct.pack("<4sII",b"glTF",2,28+len(desc)+len(binary)) +
                     struct.pack("<I4s",len(desc),b"JSON") + desc +
                     struct.pack("<I4s",len(binary),b"BIN\x00") + binary)
