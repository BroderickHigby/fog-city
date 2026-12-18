"""Batch the Ferry Building's small opaque, untextured architectural finishes.

Positions and normals stay in model space. Linear vertex colour carries each
finish's former baseColorFactor. A tiny padded lookup holds its original
roughness and metalness. The large stone draws keep their own culling bounds.
"""
from pathlib import Path
import json
import struct
import zlib

import numpy as np

import ferry_dining_finish as terrace


def palette_image(finishes):
    """Two interior pixels bracket each factor, with a one-pixel edge on all sides."""
    rgba = np.full((4, 4 * len(finishes), 3), 255, dtype=np.uint8)
    uvs = []
    for i, material in enumerate(finishes):
        pbr = material["pbrMetallicRoughness"]
        rough = pbr.get("roughnessFactor", 1.) * 255
        metal = pbr.get("metallicFactor", 1.) * 255
        left, lower = int(np.floor(rough)), int(np.floor(metal))
        start = i * 4
        rgba[:,start:start+2,1] = left
        rgba[:,start+2:start+4,1] = min(255,left+1)
        rgba[:2,start:start+4,2] = lower
        rgba[2:,start:start+4,2] = min(255,lower+1)
        uvs.append(((start+1.5+rough-left)/rgba.shape[1], (1.5+metal-lower)/4))
    def chunk(kind, body):
        return struct.pack(">I",len(body)) + kind + body + struct.pack(">I",zlib.crc32(kind+body))
    raw = b"".join(b"\0" + row.tobytes() for row in rgba)
    header = struct.pack(">IIBBBBB",rgba.shape[1],rgba.shape[0],8,2,0,0,0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR",header) + chunk(b"IDAT",zlib.compress(raw,9)) + chunk(b"IEND",b"")
    return png,uvs


def batch_flat_finishes(path):
    path = Path(path)
    data = path.read_bytes()
    size = struct.unpack_from("<I",data,12)[0]
    doc = json.loads(data[20:20+size])
    binary = bytearray(data[28+size:])
    meshes, materials = doc["meshes"], doc["materials"]
    building = next(mesh for mesh in meshes if mesh["name"] == "building")
    views, accessors = doc["bufferViews"], doc["accessors"]
    widths = {"SCALAR":1, "VEC2":2, "VEC3":3}
    dtypes = {5126:np.dtype("<f4"),5125:np.dtype("<u4"),5123:np.dtype("<u2")}

    def eligible(primitive):
        mat = materials[primitive["material"]]
        if mat["name"] in {"sandstone_trim","sandstone_shade"}:
            return False
        # Every textured, animated or night-controlled surface retains its own draw.
        if mat["name"].startswith("light_") or set(mat) - {"name","pbrMetallicRoughness"}:
            return False
        if set(mat["pbrMetallicRoughness"]) - {"baseColorFactor","metallicFactor","roughnessFactor"}:
            return False
        return (primitive.get("mode",4) == 4 and not primitive.get("targets")
                and not set(primitive["attributes"]) - {"POSITION","NORMAL","TEXCOORD_0","TEXCOORD_1"}
                and mat["pbrMetallicRoughness"].get("baseColorFactor",[1]*4)[3] == 1)

    parts = [p for p in building["primitives"] if eligible(p)]
    if len(parts) < 2:
        return
    def read(index):
        acc = accessors[index]
        view = views[acc["bufferView"]]
        n = widths[acc["type"]]
        dt = dtypes[acc["componentType"]]
        offset = acc.get("byteOffset",0) + view.get("byteOffset",0)
        return np.ndarray((acc["count"],n),dt,binary,offset,
                          (view.get("byteStride",n*dt.itemsize),dt.itemsize)).copy()
    def buffer(blob, target=None):
        binary.extend(bytes(-len(binary)%4))
        v = {"buffer":0,"byteOffset":len(binary),"byteLength":len(blob)}
        if target is not None:
            v["target"] = target
        binary.extend(blob)
        views.append(v)
        return len(views)-1
    def accessor(array, kind, component, target, bounds=False):
        array = np.asarray(array,dtype=dtypes[component]).reshape(-1,widths[kind])
        index = len(accessors)
        desc = {"bufferView":buffer(array.tobytes(),target),"componentType":component,"type":kind,"count":len(array)}
        if bounds:
            desc.update(min=array.min(axis=0).tolist(),max=array.max(axis=0).tolist())
        accessors.append(desc)
        return index
    def assemble(subset, name):
        finishes = [materials[p["material"]] for p in subset]
        png,uvs = palette_image(finishes)
        collected = {key:[] for key in ("POSITION","NORMAL","COLOR_0","TEXCOORD_0")}
        detail = name=="ferry_finish_palette"
        if detail:
            collected["TEXCOORD_1"]=[]
        winding = []
        offset = 0
        for p,mat,uv in zip(subset,finishes,uvs):
            xyz = read(p["attributes"]["POSITION"])
            collected["POSITION"].append(xyz)
            collected["NORMAL"].append(read(p["attributes"]["NORMAL"]))
            rgb = mat["pbrMetallicRoughness"].get("baseColorFactor",[1]*4)[:3]
            collected["COLOR_0"].append(np.broadcast_to(rgb,(len(xyz),3)))
            collected["TEXCOORD_0"].append(np.broadcast_to(uv,(len(xyz),2)))
            if detail:
                attrs=p["attributes"]
                primary=(read(attrs["TEXCOORD_0"]) if "TEXCOORD_0" in attrs
                         else np.zeros((len(xyz),2)))
                collected["TEXCOORD_1"].append(terrace.coordinates(mat["name"],primary))
            winding.append(read(p["indices"]).astype(np.uint32)+offset)
            offset += len(xyz)
        image = len(doc["images"])
        doc["images"].append({"name":name+"-pbr","bufferView":buffer(png),"mimeType":"image/png"})
        sampler = len(doc["samplers"])
        doc["samplers"].append({"minFilter":9729,"magFilter":9729,"wrapS":33071,"wrapT":33071})
        texture = len(doc["textures"])
        doc["textures"].append({"source":image,"sampler":sampler})
        mat_index = len(materials)
        materials.append({"name":name,"pbrMetallicRoughness":{"metallicRoughnessTexture":{"index":texture}},
                          "extras":{"finishNames":[m["name"] for m in finishes]}})
        if detail:
            # Retain the actual color of all earlier finishes at their neutral
            # swatch; only the three terrace finishes use the illustrated plates.
            image=len(doc["images"])
            doc["images"].append({"name":"ferry-dining-finish","bufferView":buffer(terrace.texture()),"mimeType":"image/png"})
            texture=len(doc["textures"])
            doc["textures"].append({"source":image,"sampler":sampler})
            materials[mat_index]["pbrMetallicRoughness"]["baseColorTexture"]={"index":texture,"texCoord":1}
        attributes = {k:accessor(np.concatenate(arrays), "VEC2" if k.startswith("TEXCOORD") else "VEC3",
                                 5126,34962,k=="POSITION") for k,arrays in collected.items()}
        return {"attributes":attributes,"indices":accessor(np.concatenate(winding),"SCALAR",5123 if offset<=65535 else 5125,34963),
                   "material":mat_index,"mode":4}

    def is_glass(p):
        mat = materials[p["material"]]
        # Keep the existing glass membership for model inspection and editing.
        return (any(word in mat["name"].lower() for word in ("glass","glaz","pane","window"))
                or mat["pbrMetallicRoughness"].get("roughnessFactor",1.) < .25)

    # Opaque glazing still needs its own identity. A glass/non-glass mixture also
    # prevents tools from reporting the glazed area of the facade correctly.
    replacements = {}
    original_ids = {p["material"] for p in parts}
    for flag,name in ((False,"ferry_finish_palette"),(True,"ferry_glass_palette")):
        group = [p for p in parts if is_glass(p) == flag]
        if group:
            replacements[group[0]["material"]] = assemble(group,name)
    building["primitives"] = [replacements.get(p["material"],p) for p in building["primitives"]
                              if p["material"] in replacements or p["material"] not in original_ids]
    alive = sorted({p["material"] for mesh in meshes for p in mesh["primitives"]})
    remap = {old:i for i,old in enumerate(alive)}
    doc["materials"] = [materials[i] for i in alive]
    for mesh in meshes:
        for p in mesh["primitives"]:
            p["material"] = remap[p["material"]]
    binary.extend(bytes(-len(binary)%4))
    doc["buffers"][0]["byteLength"] = len(binary)
    desc = json.dumps(doc,separators=(",",":"),ensure_ascii=False).encode()
    desc += b" "*(-len(desc)%4)
    path.write_bytes(struct.pack("<4sII",b"glTF",2,28+len(desc)+len(binary)) +
                     struct.pack("<I4s",len(desc),b"JSON") + desc +
                     struct.pack("<I4s",len(binary),b"BIN\0") + binary)
