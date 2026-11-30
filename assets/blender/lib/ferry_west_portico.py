"""Finishes and recessed glazing for the Ferry Building's Embarcadero entrance."""
import math

import bpy
from mathutils import Matrix, Vector, geometry

import fc
from ferry_south_market_textures import west_portico_textures


def texture(material, filename, socket, normal_strength=None):
    tree = material.node_tree
    shader = tree.nodes["Principled BSDF"]
    image = bpy.data.images.load(str(west_portico_textures() / filename), check_existing=True)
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


def materials():
    global ASHLAR, CUT, BASE, ROOMS, SHADE_LIT, LAMP
    global SHELTER, PAVING, SOFFIT, CARVING_RECESS, GRAZED
    ASHLAR = fc.material("west_portico_ashlar", rough=.83)
    CUT = fc.material("west_portico_dressed_limestone", rough=.76)
    GRAZED = fc.material("light_tower_flood.003", rough=.76)
    BASE = fc.material("west_portico_splash_course", rough=.87)
    SHELTER = fc.material("west_portico_sheltered_stone", rough=.88)
    PAVING = fc.material("west_portico_paving", rough=.75)
    SOFFIT = fc.material("west_portico_soffit", rough=.81)
    CARVING_RECESS = fc.material("west_portico_carving_recess", "#645f54", .87)
    texture(PAVING, "portico-paving.png", "Base Color")
    texture(SOFFIT, "portico-soffit.png", "Base Color")
    for mat, color, normal, strength in (
        (SHELTER, "sheltered-stone.png", "stone-normal.png", .44),
        (ASHLAR, "stone.png", "stone-normal.png", .56),
        (BASE, "splash-course.png", "stone-normal.png", .50),
        (CUT, "cut-stone.png", "cut-normal.png", .38),
        (GRAZED, "cut-stone.png", "cut-normal.png", .38),
    ):
        texture(mat, color, "Base Color")
        texture(mat, normal, "Normal", strength)
    # The local 2013 night photograph shows the west columns picked out by warm uplights.
    sample = texture(GRAZED, "column-graze.png", "Emission Color")
    uv = GRAZED.node_tree.nodes.new("ShaderNodeUVMap")
    uv.uv_map = "NorthArcadeLight"
    GRAZED.node_tree.links.new(uv.outputs["UV"], sample.inputs["Vector"])
    GRAZED.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 1
    ROOMS = fc.material("light_office_glass.002", rough=.35, metal=.08)
    texture(ROOMS, "rooms-day.png", "Base Color")
    texture(ROOMS, "rooms-night.png", "Emission Color")
    ROOMS.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 1
    # The native registry strips Blender's numerical suffix when controlling light intensity.
    SHADE_LIT = fc.material("light_office_glass.003", "#9ea89f", .74,
                            emission="#ffdda1", strength=.83)
    LAMP = fc.material("light_accent.013", "#efe3cb", .43, emission="#ffdda6", strength=1)


def apply_stone(builder, stone, trim, shade, half_width):
    """Project outdoor masonry by metres. Keep the continuous shafts free of masonry joints."""
    rows = (-half_width+.79, -14.1, -4.7, 4.7, 14.1, half_width-.79)
    shafts = [x+offset for x in rows for offset in (-.47, .47)]
    for i, indices in enumerate(builder.faces):
        current = builder.mats[builder.face_mat[i]]
        verts = [Vector(builder.verts[v]) for v in indices]
        if current in (PAVING, SOFFIT):
            # Front-to-back gradients describe diffuse skylight lost under the 8.68 m portico.
            # Limit V to the bitmap edge to keep daylight from wrapping onto the rear wall.
            builder.face_uv[i] = [(p.x/4.0, max(.004,min(.996,(.08-p.y)/8.76))) for p in verts]
            continue
        if current not in (stone, trim, shade, SHELTER):
            continue
        high = max(p.z for p in verts)
        if high < .2:  # the existing paved portico floor
            continue
        if current == SHELTER:
            finish = SHELTER
        elif high <= 3.35 and min(p.y for p in verts) >= -1.0:
            finish = BASE
        else:
            finish = ASHLAR if current == stone else CUT
        if finish == CUT and builder.face_smooth[i] and min(p.z for p in verts) >= 3.55 and high <= 14.8:
            finish = GRAZED
        builder.face_mat[i] = builder._mi(finish)
        normal = geometry.normal(verts)
        u_scale, v_scale = (.95, .43) if finish in (CUT, GRAZED) else (3.6, 3.6)
        if finish == GRAZED:
            center_x = sum(p.x for p in verts) / len(verts)
            shaft = min(shafts, key=lambda x: abs(x-center_x))
            uv = [(.5+math.atan2(p.x-shaft,p.y-.53)/math.tau, (p.z-3.55)/.43) for p in verts]
            crosses_back = max(u for u,v in uv) - min(u for u,v in uv) > .5
            builder.face_uv[i] = [(2.8*(u+1 if crosses_back and u<.5 else u),v) for u,v in uv]
            continue
        uv = []
        for p in verts:
            u, v = (p.x, p.y) if abs(normal.z) > .8 else (p.x if abs(normal.y) >= abs(normal.x) else p.y, p.z)
            uv.append((u/u_scale, v/v_scale))
        builder.face_uv[i] = uv


def map_column_lighting(obj):
    # Three only needs this second UV set on the lit shafts. The native single-pass
    # renderer reads both it and the unbiased metre-scale stone normal from the GLB.
    mesh = obj.data
    primary = mesh.uv_layers["UVMap"]
    lighting = mesh.uv_layers["NorthArcadeLight"]
    for face in mesh.polygons:
        if mesh.materials[face.material_index] != GRAZED:
            continue
        for index in face.loop_indices:
            u,v = primary.data[index].uv
            lighting.data[index].uv = (u/2.8, max(0,min(1,v*.43/11.25)))
    mesh.uv_layers.active = primary
    primary.active_render = True


def room_pane(mb, left, right, y, low, high, room):
    u0, u1 = (room + .015)/5, (room + .985)/5
    mb.poly_n([(left,y,low), (right,y,low), (right,y,high), (left,y,high)],
              ROOMS, (0,1,0), uv=[(u1,.015),(u0,.015),(u0,.985),(u1,.985)])


def capital(mb, cut):
    """Folded acanthus leaves in two staggered rows, with carved upper volutes."""
    mb.lathe([(.40,15.78),(.47,16.29),(.57,16.83)],
             12, CARVING_RECESS, smooth=True)
    mb.lathe([(.555,16.73),(.61,16.78),(.595,16.84)],10,cut,smooth=False)
    for tier in range(2):
        for k in range(8):
            mb.push(Matrix.Rotation((k+.5*tier)*math.tau/8, 4, "Z"))
            z, r = 15.76+.38*tier, .425+.05*tier
            # The folded middle rib and undercut tip catch different light at street distance.
            root = (0,r,z)
            lobe_l,lobe_r = (-.175,r+.055,z+.27),(.175,r+.055,z+.27)
            curl_l,curl_r = (-.105,r+.13,z+.48),(.105,r+.13,z+.48)
            ridge,tip = (0,min(.58,r+.14),z+.28),(0,min(.60,r+.18),z+.46)
            mb.poly_n([root,lobe_l,curl_l,ridge],cut,(0,1,.1))
            mb.poly_n([root,ridge,curl_r,lobe_r],cut,(0,1,.1))
            mb.poly_n([curl_l,tip,ridge],cut,(0,1,.35))
            mb.poly_n([ridge,tip,curl_r],cut,(0,1,.35))
            mb.poly_n([curl_l,curl_r,tip],CARVING_RECESS,(0,1,-.5))
            mb.pop()
    # The abacus has projecting scrolls between deep pockets below its front corners.
    for k in range(4):
        mb.push(Matrix.Rotation(k*math.pi/2, 4, "Z"))
        for side in (-1,1):
            x, y, z = side*.36, .48,16.71
            outer, inner = [], []
            sides = (7, 5, 4, 5)[k]
            for i in range(sides+1):
                a=2*math.pi*i/sides
                outer.append((x+.142*math.cos(a), y+.060, z+.15*math.sin(a)))
                inner.append((x+.072*math.cos(a), y+.092, z+.08*math.sin(a)))
            for i in range(sides):
                mb.poly_n([outer[i],outer[i+1],inner[i+1],inner[i]],cut,(0,1,0))
            mb.poly_n(inner[:-1],CARVING_RECESS,(0,1,0))
        mb.pop()


def entrance(mb, start, end, center, gap, depth, wall, glass, bronze):
    """Glazed doors behind the 28 ft 6 in gallery, with a second plane visible beyond the glass."""
    half = gap*.82
    front, back, sill, head = -depth, -depth-1.35, .18, 4.38
    stone = SHELTER
    mb.box(start,back,sill,center-half,front,5.48,stone,skip=("-x","-z","+z"))
    mb.box(center+half,back,sill,end,front,5.48,stone,skip=("+x","-z","+z"))
    mb.box(center-half,back,head,center+half,front,5.48,stone,skip=("-x","+x","+z"))
    mb.box(center-half,back,.035,center+half,front,sill,wall,skip=("-x","+x","-z","-y"))
    nave = back-1.70
    mb.box(center-half,nave,.035,center+half,back,sill,wall,skip=("-x","+x","-z","+y"))
    mb.box(center-half,nave,sill,center-half+.16,back,head,stone,skip=("-x","-z","+z"))
    mb.box(center+half-.16,nave,sill,center+half,back,head,stone,skip=("+x","-z","+z"))
    mb.box(center-half,nave,head,center+half,back,head+.16,wall,skip=("-x","+x","+z"))
    mb.boxc(center+half*.34,nave+.14,(sill+head)/2,.19,.32,head-sill,wall,skip=("-z","+z"))
    # The sightline continues through both sets of glazing. The longitudinal floor,
    # sidewalls and overhead beams introduce parallax before the distant corridor.
    far = nave - 4.15
    width = half * 1.22
    top = 3.94
    def interior(pts, normal, uv):
        mb.poly_n(pts, ROOMS, normal, uv=[((4+.015+.97*u)/5,.015+.97*v) for u,v in uv])
    interior([(center-width,far,sill),(center+width,far,sill),
              (center+width,far,top),(center-width,far,top)], (0,1,0),
             [(1,0),(0,0),(0,1),(1,1)])
    interior([(center-width,nave,sill),(center+width,nave,sill),
              (center+width,far,sill),(center-width,far,sill)], (0,0,1),
             [(.83,.016),(.19,.016),(.31,.055),(.71,.055)])
    interior([(center-width,nave,head),(center+width,nave,head),
              (center+width,far,top),(center-width,far,top)], (0,0,-1),
             [(.92,.91),(.08,.91),(.25,.74),(.75,.74)])
    for sign in (-1,1):
        inner = center + sign*half
        outer = center + sign*width
        interior([(inner,nave,sill),(outer,far,sill),(outer,far,top),(inner,nave,head)],
                 (-sign,0,0),[(.045,.13),(.18,.19),(.18,.76),(.045,.86)])
    # A mid-distance pier at one side and a ceiling rib anchor the interior in depth.
    mb.boxc(center+width*.81,nave-1.42,2.03,.21,.30,3.70,wall)
    mb.boxc(center,nave-1.52,3.88,width*2.02,.17,.18,wall,skip=("-x","+x","+z"))
    # The secondary door and its framing give the entrance depth when seen across the columns.
    for side in (-1,1):
        x = center + side*half*.48
        # The clear lights are open through the frames so the deeper nave has parallax.
        for jamb in (-1,1):
            mb.boxc(x+jamb*half*.435,back+.06,2.10,.07,.10,3.82,bronze,skip=("-z","+z"))
        mb.boxc(x,back+.06,3.97,half*.92,.10,.10,bronze,skip=("-x","+x"))
        mb.boxc(x,back+.06,.36,half*.92,.10,.30,bronze,skip=("-x","+x","-z"))
        mb.boxc(center+side*.22,front+.18,1.13,.045,.12,.39,bronze)
        mb.boxc(x,back+.16,1.06,half*.65,.075,.052,bronze)
    # Sky reflection in the transom. The sightline through the clear lower door lights
    # stays open. The polished edge beside each stile reads at oblique angles.
    mb.poly_n([(center-half,front+.05,3.21),(center+half,front+.05,3.21),
               (center+half,front+.05,head),(center-half,front+.05,head)],
              glass,(0,1,0))
    for side in (-1, 1):
        mb.boxc(center+side*(half-.035),front+.07,1.65,.055,.035,2.94,glass)
    for k in (-2,-1,0,1,2):
        mb.boxc(center + k*half*.5,front+.12,(head+sill)/2,.085,.14,head-sill,bronze,skip=("-z","+z"))
    mb.boxc(center,front+.13,3.15,2*half,.16,.11,bronze,skip=("-x","+x"))
    # Opal pendant against the dark threshold. No new runtime light.
    mb.push(Matrix.Translation((center,front+.92,0)))
    mb.lathe([(.026,4.42),(.026,5.16)],6,bronze)
    mb.lathe([(.20,4.36),(.18,4.43),(.055,4.48)],10,bronze)
    mb.lathe([(.02,4.11),(.14,4.17),(.202,4.29),(.20,4.36)],10,LAMP,cap_bottom=True)
    mb.pop()
