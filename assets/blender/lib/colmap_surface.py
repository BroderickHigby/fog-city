"""Pack a rectified photographic surface into its existing landmark mesh hierarchy."""
from pathlib import Path
import json
import math

import bpy
from mathutils import Vector


def add_panel(root, name, center, right, up, width, height, opening=0.0):
    directory = Path(__file__).resolve().parents[1] / 'data' / 'colmap'
    source = next(row for row in json.loads((directory/'sources.json').read_text())
                  if row['surface'] == name)
    center, right, up = map(Vector, (center, right, up))
    if opening:
        # The clock face, hour marks and animated hands occupy this opening.
        # Insert the rectangle corners explicitly so the ring fits the square surround.
        angles = sorted({k*math.pi/48 for k in range(96)} |
                        {math.atan2(y*height,x*width) % (2*math.pi) for x in (-1,1) for y in (-1,1)})
        coordinates = []
        for angle in angles:
            x,y = math.cos(angle),math.sin(angle)
            outer = min(width/(2*max(abs(x),1e-9)),height/(2*max(abs(y),1e-9)))
            coordinates.extend([(x*opening,y*opening),(x*outer,y*outer)])
        faces = [(2*i,2*i+1,2*((i+1)%len(angles))+1,2*((i+1)%len(angles))) for i in range(len(angles))]
    else:
        coordinates = [(-width/2,-height/2),(width/2,-height/2),(width/2,height/2),(-width/2,height/2)]
        faces = [(0,1,2,3)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([center+right*x+up*y for x,y in coordinates],[],faces)
    mesh.update()
    uv = mesh.uv_layers.new(name='Rectified photograph')
    for loop in mesh.loops:
        x,y = coordinates[loop.vertex_index]
        uv.data[loop.index].uv = (x/width+.5,y/height+.5)
    image = bpy.data.images.load(str(directory/(name+'.webp')),check_existing=True)
    image.pack()
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value = .87
    texture = material.node_tree.nodes.new('ShaderNodeTexImage')
    texture.image = image
    material.node_tree.links.new(texture.outputs['Color'],shader.inputs['Base Color'])
    mesh.materials.append(material)
    panel = bpy.data.objects.new('Photo_'+name,mesh)
    bpy.context.collection.objects.link(panel)
    panel.parent = root
    for key in ('author','photo','license','licenseUrl','tracksOnPlane'):
        panel[key] = source[key]
    if 'commonsPageId' in source:
        panel['photo'] = f"https://commons.wikimedia.org/?curid={source['commonsPageId']}"
