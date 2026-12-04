"""Build boat close-up models and their collision from the same authoring frame.

Run from the repository root with Blender's Python:
  blender -b --factory-startup --python-exit-code 1 \
    --python scripts/assets/build-boat-interiors.py -- \
    [--output public/assets/boats] [--workshop /tmp/boat-fleet.blend]

The original builder supplies the exterior hull lines and shared material
atlas. This builder opens those shells and authors compartment geometry,
walkable surfaces, and independent fittings in metres.
"""
import argparse
import hashlib
import importlib.util
import json
import sys
import tempfile
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
from boat_interiors_yachts import motor, sail
from boat_interiors_workboats import fishing, jet


V1_PATH = HERE / 'build-boats-v1.py'
V1_MODULE = importlib.util.spec_from_file_location('boats_v1', V1_PATH)
v1 = importlib.util.module_from_spec(V1_MODULE)
V1_MODULE.loader.exec_module(v1)
AUTHORS = {'sailYacht': sail, 'motorYacht': motor, 'fishingBoat': fishing, 'jetSki': jet}


def split_polygon(points, axis, limit, keep_lower):
    """Divide a polygon along one plane, interpolating shared cut vertices."""
    def kept(p):
        return p[axis] <= limit if keep_lower else p[axis] >= limit

    inside, outside = [], []
    for a, b in zip(points[-1:] + points[:-1], points):
        if kept(a) != kept(b):
            ratio = (limit - a[axis]) / (b[axis] - a[axis])
            hit = tuple(x + ratio * (y - x) for x, y in zip(a, b))
            inside.append(hit)
            outside.append(hit)
        (inside if kept(b) else outside).append(b)
    return inside, outside


def subtract_box(points, lower, upper):
    for axis in range(3):
        if max(p[axis] for p in points) < lower[axis] or min(p[axis] for p in points) > upper[axis]:
            return [points]
    remain = []
    for axis in range(3):
        for limit, keep_lower in ((lower[axis], False), (upper[axis], True)):
            points, outside = split_polygon(points, axis, limit, keep_lower)
            if len(outside) >= 3:
                remain.append(outside)
            if len(points) < 3:
                return remain
    return remain


def triangles_for(points):
    if len(points) == 3:
        return [tuple(points)]
    return [tuple(points[p] if isinstance(p, int) else tuple(p) for p in tri)
            for tri in tessellate_polygon([[Vector(p) for p in points]])]


class Craft:
    def __init__(self, body):
        self.body = body
        self.parts = {p.name: p for p in body.build(0)}
        self.contact = set()
        self.bevel = {}
        self.collision = []
        self.layout = None

    def cut(self, parts, minimum, maximum):
        for name in parts:
            original = self.parts[name]
            edited = v1.Part(name)
            edited.specs, edited._keys = original.specs, original._keys
            for indices, spec in zip(original.F, original.S):
                points = [original.V[i] for i in indices]
                if any(max(p[i] for p in points) < minimum[i] or min(p[i] for p in points) > maximum[i]
                       for i in range(3)):
                    base = edited.verts(points)
                    edited.face(range(base, base + len(points)), spec)
                else:
                    for tri in triangles_for(points):
                        for remaining in subtract_box(list(tri), minimum, maximum):
                            base = edited.verts(remaining)
                            edited.face(range(base, base + len(remaining)), spec)
            self.parts[name] = edited

    def drop_faces(self, name, predicate):
        part = self.parts[name]
        keep = [(face, spec) for face, spec in zip(part.F, part.S)
                if not predicate([part.V[i] for i in face], part.specs[spec])]
        part.F = [face for face, _ in keep]
        part.S = [spec for _, spec in keep]

    def clear_panes(self, *parts):
        """The opaque prop pass draws a clear aperture with its original frame.

        Call after finish so the windows retain solid contact geometry.
        """
        for part in parts:
            self.drop_faces(part, lambda _points, spec: spec['tile'] == 'glass')

    def group(self, name, contact=False):
        if name in self.parts:
            raise ValueError(f'{self.body.key}: duplicate part {name}')
        part = v1.Part(name)
        self.parts[name] = part
        if contact:
            self.contact.add(name)
        return part

    def box(self, name, center, size, tile, contact=False, radius=0.0):
        part = self.group(name, contact)
        v1.box(part, center, size, part.spec(tile))
        if radius:
            self.bevel[name] = radius
        return part

    def deck_surface(self, points):
        """Add a convex collision face. Both sides are solid to the character."""
        a, b, c = (Vector(p) for p in points[:3])
        if (b - a).cross(c - a).z > 0:
            points = points[::-1]
        self.collision.extend((points[0], points[i], points[i + 1]) for i in range(1, len(points) - 1))

    def include_faces(self, part, predicate):
        geometry = self.parts[part]
        for indices, spec in zip(geometry.F, geometry.S):
            points = [geometry.V[i] for i in indices]
            if predicate(points, geometry.specs[spec]):
                self.collision.extend(triangles_for(points))

    def point(self, point):
        aft, port, up = point
        return tuple(round(value, 5) for value in (port, up, self.body.xm - aft))

    def finish(self, boarding, helm, routes):
        for name in sorted(self.contact):
            self.include_faces(name, lambda _points, _spec: True)
        triangles = []
        for points in self.collision:
            tri = tuple(self.point(p) for p in points)
            a, b, c = (Vector(p) for p in tri)
            if (b - a).cross(c - a).length_squared > 1e-12:
                triangles.append(tri)
        if not triangles or not boarding:
            raise ValueError(f'{self.body.key}: missing playable deck')
        self.layout = {
            'triangles': triangles,
            'boarding': [self.point(p) for p in boarding],
            'helm': self.point(helm) if helm is not None else None,
            'routes': {name: [self.point(p) for p in points] for name, points in routes.items()},
        }


def emit_model(craft, mat, path):
    v1.clear_scene()
    body = craft.body
    parent = bpy.data.objects.new(body.key, None)
    bpy.context.scene.collection.objects.link(parent)
    parent['layout'] = 'Original hull, walkable decks and individually modeled boat fittings'
    for name, part in craft.parts.items():
        if not part.F:
            continue
        obj = v1.realize(part, body, mat)
        obj.parent = parent
        if (width := craft.bevel.get(name)) is not None:
            bevel = obj.modifiers.new('Machined or upholstered edge', 'BEVEL')
            bevel.width = width
            bevel.segments = 3
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.modifier_apply(modifier=bevel.name)
            # Blender can differ by one float bit when interpolating bevel UVs.
            # A millionth of the atlas is finer than the authored texture.
            for uv in obj.data.uv_layers.active.uv:
                uv.vector = tuple(round(component, 6) for component in uv.vector)
    bpy.ops.export_scene.gltf(
        filepath=str(path), export_format='GLB', export_apply=True,
        export_jpeg_quality=v1.JPEG_QUALITY, export_image_quality=v1.JPEG_QUALITY,
        export_animations=False, export_skins=False, export_morph=False,
        export_extras=True, export_cameras=False, export_lights=False,
    )
    data = path.read_bytes()
    info = v1.read_glb(path)
    return {
        'file': path.name,
        'sha256': hashlib.sha256(data).hexdigest(),
        'bytes': len(data),
        'triangles': info['triangles'],
        'boundsM': {'min': info['min'], 'max': info['max']},
    }


def save_workshop(paths, destination):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for i, path in enumerate(paths):
        previous = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(path))
        group = bpy.data.collections.new(path.stem.removesuffix('-walkable'))
        bpy.context.scene.collection.children.link(group)
        for obj in sorted(set(bpy.data.objects) - previous, key=lambda ob: ob.name):
            if obj.parent is None:
                obj.location += Vector((i % 4 * 13, i // 4 * 24, 0))
            group.objects.link(obj)
            for owner in list(obj.users_collection):
                if owner != group:
                    owner.objects.unlink(obj)
    for workspace in bpy.data.workspaces:
        for screen in workspace.screens:
            for area in screen.areas:
                if area.type == 'VIEW_3D':
                    area.spaces.active.region_3d.view_location = (19.5, 12, 1.8)
                    area.spaces.active.region_3d.view_distance = 48
                    area.spaces.active.shading.color_type = 'TEXTURE'
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.file.pack_all()
    destination.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(destination))


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--output', type=Path, default=ROOT / 'public/assets/boats')
    args.add_argument('--workshop', type=Path)
    args.add_argument('--bodies', help='Comma-separated body names for a scratch build')
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    opts = args.parse_args(argv)
    output = opts.output.resolve()
    if opts.bodies and output == (ROOT / 'public/assets/boats').resolve():
        args.error('A partial build requires a separate --output')
    output.mkdir(parents=True, exist_ok=True)
    bodies = {f'{kind}-{v}': v1.BODY_MAKERS[kind](v) for kind in v1.TYPES for v in 'ab'}
    keys = opts.bodies.split(',') if opts.bodies else sorted(bodies)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    models, records = [], {}
    with tempfile.TemporaryDirectory(prefix='boat-interiors-') as work:
        albedo, roughness = v1.make_atlas(bodies, work)
        mat = v1.make_material(albedo, roughness)
        for key in keys:
            craft = Craft(bodies[key])
            AUTHORS[craft.body.kind](v1, craft)
            if craft.layout is None:
                raise ValueError(f'{key}: missing authored layout')
            model_path = output / f'{key}-walkable.glb'
            records[key] = {'model': emit_model(craft, mat, model_path), 'layout': craft.layout}
            models.append(model_path)
            print('BOAT-INTERIOR', key, records[key]['model']['triangles'], len(craft.layout['triangles']), flush=True)
    scripts = (Path(__file__), V1_PATH, HERE / 'boat_interiors_yachts.py', HERE / 'boat_interiors_workboats.py')
    provenance = {
        'name': 'Walkable boat fleet',
        'generator': str(Path(__file__).resolve().relative_to(ROOT)),
        'sourceSha256': {str(p.resolve().relative_to(ROOT)): hashlib.sha256(p.read_bytes()).hexdigest() for p in scripts},
        'blenderVersion': bpy.app.version_string,
        'licence': 'Original work of this repository. No third-party geometry or pixels.',
        'thirdPartyContent': False,
        'frame': 'glTF +Y up, +Z bow, +X port, metres; origin on the v1 design waterline',
        'referenceLayouts': [
            'https://www.catalinayachts.com/wp-content/uploads/2016/12/Cat-34-MKII-Brochure-2004.pdf',
            'https://www.manualslib.com/manual/1073510/Carver-42-Super-Sport.html',
            'https://dockstreetbrokers.com/vessels/co26-003',
            'https://cdn2.yamaha-motor.eu/prod/owner-manuals/Waverunners/F4G-F819T-72.pdf',
        ],
        'bodies': records,
    }
    # Keep the full geometry reproducible while wrapping at one triangle per line.
    collision_records = {key: record['layout']['triangles'] for key, record in records.items()}
    for key, record in records.items():
        record['layout']['triangles'] = f'__{key}_triangles__'
    manifest = json.dumps(provenance, indent=2)
    for key in records:
        craft_triangles = collision_records[key]
        indent = ' ' * 10
        rows = ',\n'.join(indent + json.dumps(tri, separators=(',', ':')) for tri in craft_triangles)
        manifest = manifest.replace(f'"__{key}_triangles__"', f'[\n{rows}\n        ]')
    (output / 'boat-interiors.provenance.json').write_text(manifest + '\n')
    if opts.workshop:
        save_workshop(models, opts.workshop.resolve())


if __name__ == '__main__':
    main()
