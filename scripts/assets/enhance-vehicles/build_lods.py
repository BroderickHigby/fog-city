#!/usr/bin/env python3
"""Deterministic headless Blender LOD1 & LOD2 generator for enhanced fleet-v3 vehicles.

Always generates LOD1 (<= 22,000 tris) and LOD2 (<= 6,000 tris) FRESH from an
enhanced LOD0 GLB (never stacking LOD2 on LOD1), preserving every Earth Online
runtime contract across all 21 fleet-v3 road vehicle bodies.

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
      -P scripts/assets/enhance-vehicles/build_lods.py -- \
      --body <body_id> --lod0 <enhanced-lod0.glb> --out-dir <dir> \
      [--only lod1|lod2] [--lod1-cap 22000] [--lod2-cap 6000] [--report <out.json>]

Contract guarantees (verified against check-skill-vehicle-glb.py & sync_manifest.py):
  - Coordinate frame: lhd-v1 (+X left, -Y nose, +Z up in Blender -> +X left, +Y up, +Z nose in glTF).
  - Never mirrors the GLB; preserves scene['vehicleFrame'] = 'lhd-v1'.
  - Preserves exact world transforms & extras on Wheel_FL/FR/RL/RR, Wheel_*_Spin,
    Door_*, SlideDoor_*, Hood, Trunk, PlateFront, PlateRear, TaxiSignBase, TaxiSign.
  - Preserves LOD1 required Panel_*, Window_*, HoodSkin, TrunkSkin, Panel_Slide*.
  - Welds split GLB seam vertices before clean QEM decimation with gentle
    material-boundary weighting, capping auxiliary aero/trim/grille/mirror/bezel
    parts on LOD1 so Body always keeps >= 8,000 tris for smooth roofs and quarters.
  - Handles sculptor-added sub-meshes under Wheel_*_Spin (joins rim/spoke/hub/barrel
    pieces cleanly for LOD1, builds a clean 16-segment Wheel_*_Face alloy disc for LOD2).
  - Clamps tyre vertices to each corner's exact LOD0 rolling radius (supports staggered
    and dual-rear wheels) so wheels never bloat or sink below ground y=0.
  - Preserves headlamp, taillamp, brake, and emergency emitter materials on both tiers.
  - Applies darkened tier glass (VehicleGlass alpha 0.75, VehicleGlassTint alpha 0.85)
    for solid mid/far appearance without a full cabin interior.
  - Reseats PlateFront and PlateRear via BVH raycast to stand 3.5-7.5 mm proud of the
    final decimated surface (within the 3.0-9.0 mm contract).
  - Rebuilds clean crease-respecting normals (48 deg + material boundaries), forces
    doubleSided materials, zero embedded images, zero morph targets, no transmission.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import math
import sys
from pathlib import Path
from typing import Any

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ASSETS_SCRIPTS_DIR = Path(__file__).resolve().parent.parent
if str(ASSETS_SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(ASSETS_SCRIPTS_DIR))

from vehicle_mid_lod import _reduce as reduce_protected  # noqa: E402


def _load_exporter_bodies() -> dict[str, dict[str, Any]]:
    """Load BODIES config from export-skill-vehicle-lods.py as single source of truth."""
    exp_path = ASSETS_SCRIPTS_DIR / "export-skill-vehicle-lods.py"
    spec = importlib.util.spec_from_file_location("skill_export_cfg", exp_path)
    mod = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return mod.BODIES


TIER_GLASS_LOD1 = {
    "VehicleGlass": dict(baseColor=(0.06, 0.064, 0.068, 1.0), alpha=0.75),
    "VehicleGlassTint": dict(baseColor=(0.025, 0.026, 0.028, 1.0), alpha=0.85),
}
TIER_GLASS_LOD2 = {
    "VehicleGlass": dict(baseColor=(0.032, 0.036, 0.040, 1.0), alpha=0.86),
    "VehicleGlassTint": dict(baseColor=(0.016, 0.018, 0.020, 1.0), alpha=0.92),
}

# Materials whose presence must be preserved across LOD1 & LOD2 (if present in LOD0).
CRITICAL_LAMP_MATS = {
    "VehicleHeadlamp",
    "VehicleTaillamp",
    "VehicleBrakeLamp",
    "VehicleEmergencyRed",
    "VehicleEmergencyBlue",
    "VehicleSignLED",
}

LOD1_LAMP_MATS = CRITICAL_LAMP_MATS | {"VehicleDRL", "VehicleIndicator", "VehicleReverse"}

RIG_EMPTY_PREFIXES = ("Wheel_", "Door_", "SlideDoor_")
RIG_EMPTY_EXACT = {"Hood", "Trunk"}

# Micro-detail name prefixes dropped on LOD1 (unless carrying a critical material or required node).
LOD1_DROP_PREFIXES = (
    "Fan_",
    "Pedal",
    "Rivet",
    "Lug",
    "Valve",
    "Bolt",
    "Screw",
    "Pin_",
    "ParkSensor",
    "GapFlange",
    "Tread_",
    "DiffuserFin",
    "Louvre_",
    "AntennaPuck",
    "Partition",
    "DriverBarrier",
    "FareBox",
    "Stanchion",
    "GrabRail",
    "Headliner",
    "LightStrip",
    "WheelHousing",
    "BikeRack",
    "Wiper",
    "CargoArch",
    "CargoFloor",
    "RearStepRib",
    "Bumper_StepRib",
    "Step_Pad",
    "Step_Bracket",
    "Bed_StakePocket",
    "Crossmember",
    "BoxCrossmember",
    "BoxRunner",
    "FrontSpring",
    "RearSpring",
    "Shackle",
    "Driveshaft",
    "RearDiff",
    "FrontAxle",
    "RearAxle",
    "Axle_",
    "Diff_",
    "Muffler",
    "TowHook",
    "HitchPin",
    "ExhaustStrap",
    "ExhaustHanger",
    "ExhaustShield",
    "Exhaust_TipIn",
    "FuelStrap",
    "FuelCap",
    "DEFStrap",
    "DEFCap",
    "CabStepRib",
    "CabStepHanger",
    "MudFlapRib",
    "MudFlapBar",
    "RearStepBracket",
    "DockBumper",
    "ETrack",
    "ScuffBand",
    "CamKeeper",
    "CamHandle",
    "CamPocket",
    "RailReflector",
    "Seam",
    "CapSeam",
    "Bumper_ShutLine",
    "SeatMesh_FL_Stripe",
    "SeatMesh_FR_Stripe",
    "Carpet",
    "FloorMat",
    "SunVisor",
    "DomeLight",
    "RearViewMirror",
    "InteriorMirror",
    "SpotlightReflector",
    "SpotlightCollar",
    "SpotlightHandle",
    "MarkerFront",
    "MarkerRear",
    "FuelFlap",
    "Lamp_SideMark",
    "Lamp_Clear",
    "Lamp_ID",
    "Lamp_CapMarker",
    "Lamp_RoofMarkerBase",
    "Lamp_DoorSideRim",
    "EngineCover_Louvre",
    "EngineCover_Hinge",
    "EngineCover_Latch",
    "AccessDoor_L_Slat",
    "AccessDoor_R_Slat",
    "RoofPod_Grille",
    "Bumper_Intake",
    "BumperIntakeBar",
    "PlateRecess",
    "PlateBracket",
    "PlateFront_Frame",
    "PlateRear_Frame",
    "PlateRear_Lamps",
    "PlateFront_Lamps",
    "RearReflector_Bezel",
    "SportDiffuserFin",
    "DoorCard_",
    "Screen_",
    "SteeringColumn",
    "SteeringWheel_Spoke",
    "Dash_Upper",
    "Cabin_RearView",
    "Cabin_Tunnel",
    "Cabin_Sill",
    "Cabin_Parcel",
    "Cabin_Firewall",
    "Cabin_Bulkhead",
    "Door_RL_Rod",
    "Door_RR_Rod",
    "Door_RL_Hinge",
    "Door_RR_Hinge",
    "Door_RL_Rib",
    "Door_RR_Rib",
    "Door_RL_Inner",
    "Door_RR_Inner",
)

LOD1_DROP_SUFFIXES = (
    "_ProjLip",
    "_Shroud",
    "_Divider",
    "_Lug",
    "_Lugs",
    "_Valve",
    "_Bolt",
    "_Bolts",
    "_Foot",
    "_Clamp",
    "_Bolsters",
    "_Headrest0",
    "_Headrest1",
    "_Headrest2",
    "_Armrest",
)

# Parts kept on LOD2 (besides Body, wheels, plates, required nodes, and lamp emitters).
LOD2_KEEP_EXACT = {
    "Body",
    "HoodSkin",
    "TrunkSkin",
    "Windscreen",
    "RearWindow",
    "PlateFront",
    "PlateRear",
    "TaxiSignBase",
    "TaxiSign",
    "Box_Shell",
    "BumperFront",
    "Bumper_Front",
    "Bumper_Rear",
    "RearStepBumper",
    "Bed_Liner",
    "Bed_Hump",
    "Step_L",
    "Step_R",
    "DestSign_Board",
    "DestSign_LED",
    "RoofPod_Fairing",
    "EngineCover_Skin",
    "Glass_DestSign",
    "PlateFront_Recess",
    "PlateRear_Recess",
    "Plate_Rear_Housing",
    "Plate_Front_Housing",
    "PlateMountFront",
    "Diffuser_Face_Housing",
    "RearBumper",
    "ExhaustCan",
    "FuelTank",
}

LOD2_KEEP_PREFIXES = (
    "Panel_",
    "Window_",
    "Glass_Quarter",
    "Glass_Sail",
    "Glass_Side",
    "Glass_Driver",
    "DLO_Pillar",
    "Arch_F_",
    "Arch_R_",
    "Mirror_L_Housing",
    "Mirror_R_Housing",
    "MirrorFL",
    "MirrorFR",
    "Grille_Front_Housing",
    "Intake_Front_L_Housing",
    "Intake_Front_R_Housing",
    "Intake_Lower_Housing",
    "Lamp_Tail_L_Housing",
    "Lamp_Tail_R_Housing",
    "Lamp_TailInner_L_Housing",
    "Lamp_TailInner_R_Housing",
    "Lamp_Head_L_Housing",
    "Lamp_Head_R_Housing",
    "Livery",
    "AdBoard",
    "EmergencyBar",
    "PushBar",
    "SpotlightHousing",
    "DeckSpoiler",
    "HatchSpoiler",
    "SportSplitter",
    "RoofRail",
    "ArchCladding",
    "SillCladding",
    "Flare_",
    "TopRail",
    "BottomRail",
    "RearPost",
    "RearHeader",
    "RearSill",
    "FrontPost",
    "RearCornerCasting",
    "ArchGuard",
    "MudFlap",
    "FrameRail",
    "DoorLeaf_",
    "AccessDoor_L_Skin",
    "AccessDoor_R_Skin",
    "SkirtPanel_",
    "Exhaust_",
)


def log(**kw: Any) -> None:
    print(json.dumps(kw, default=str), flush=True)


def meshes() -> list[bpy.types.Object]:
    return [o for o in bpy.context.scene.objects if o.type == "MESH"]


def triangles(ob: bpy.types.Object) -> int:
    ob.data.calc_loop_triangles()
    return len(ob.data.loop_triangles)


def total_triangles() -> int:
    return sum(triangles(o) for o in meshes())


def obj_material_names(ob: bpy.types.Object) -> set[str]:
    if ob.type != "MESH" or ob.data is None:
        return set()
    used_indices = {p.material_index for p in ob.data.polygons}
    out: set[str] = set()
    for i, slot in enumerate(ob.material_slots):
        if slot.material and (not used_indices or i in used_indices):
            out.add(slot.material.name)
    return out


def required_mesh_names(cfg: dict[str, Any], level: int) -> set[str]:
    doors = tuple(cfg.get("doors", ("FL", "FR", "RL", "RR")))
    window_doors = tuple(cfg.get("windowDoors", doors))
    slides = tuple(cfg.get("slideDoors") or ())
    no_lids = bool(cfg.get("noLids"))
    no_trunk = bool(cfg.get("noTrunk"))

    req = {"Body", "PlateFront", "PlateRear"}
    if cfg.get("typeIds", [""])[0].startswith("taxi"):
        req |= {"TaxiSignBase", "TaxiSign"}
    if level == 1:
        req |= {f"Panel_{c}" for c in doors}
        req |= {f"Window_{c}" for c in window_doors}
        req |= {f"Panel_Slide{c}" for c in slides}
        if not no_lids:
            req.add("HoodSkin")
            if not no_trunk:
                req.add("TrunkSkin")
        req |= {"Windscreen", "RearWindow"}
    return req


def paint_material_name(cfg: dict[str, Any]) -> str:
    if cfg.get("paintAs"):
        return cfg["paintAs"]["name"]
    if cfg.get("paintRename"):
        return cfg["paintRename"]
    return "VehiclePaint"


def _corner_of_wheel_obj(ob: bpy.types.Object) -> tuple[str | None, bool]:
    """Return (corner, is_under_spin) by walking parent hierarchy or name."""
    under_spin = False
    cur: bpy.types.Object | None = ob
    while cur is not None:
        nm = cur.name
        for c in ("FL", "FR", "RL", "RR"):
            if nm == f"Wheel_{c}_Spin":
                under_spin = True
                return c, True
            if nm == f"Wheel_{c}":
                return c, under_spin
        cur = cur.parent
    for c in ("FL", "FR", "RL", "RR"):
        if ob.name.startswith(f"Wheel_{c}_"):
            return c, False
    return None, False


def _is_tyre_obj(ob: bpy.types.Object) -> bool:
    nm = ob.name
    if "Tyre" in nm or "Tire" in nm:
        return True
    mats = obj_material_names(ob)
    return mats == {"VehicleTyre"}


def _is_caliper_obj(ob: bpy.types.Object) -> bool:
    nm = ob.name
    return "Caliper" in nm or obj_material_names(ob) == {"VehicleCaliper"}


def _is_disc_obj(ob: bpy.types.Object) -> bool:
    nm = ob.name
    return "Disc" in nm or "Rotor" in nm or obj_material_names(ob) == {"VehicleBrakeDisc"}


def measure_lod0_wheel_radii(cfg: dict[str, Any]) -> dict[str, float]:
    """Measure each corner's exact rolling radius from LOD0 tyre meshes before decimation."""
    default_r = float(cfg.get("wheelRadiusM", 0.34))
    radii: dict[str, float] = {}
    for c in ("FL", "FR", "RL", "RR"):
        spin = bpy.data.objects.get(f"Wheel_{c}_Spin") or bpy.data.objects.get(f"Wheel_{c}")
        if spin is None:
            radii[c] = default_r
            continue
        pivot = spin.matrix_world.translation.copy()
        axis = (spin.matrix_world.to_3x3() @ Vector((1.0, 0.0, 0.0))).normalized()
        max_r = 0.0
        for ob in spin.children_recursive:
            if ob.type != "MESH" or not _is_tyre_obj(ob):
                continue
            mw = ob.matrix_world
            for v in ob.data.vertices:
                d = (mw @ v.co) - pivot
                radial = d - axis * d.dot(axis)
                r = radial.length
                if r > max_r:
                    max_r = r
        radii[c] = max_r if max_r > 0.15 else default_r
    return radii


def measure_plate_backings() -> dict[str, dict[str, Any]]:
    """Measure which mesh backs PlateFront and PlateRear in LOD0 so decimation never removes it."""
    dg = bpy.context.evaluated_depsgraph_get()
    others = [
        o
        for o in meshes()
        if o.name.split(".")[0] not in ("PlateFront", "PlateRear") and not o.name.split(".")[0].endswith("_Lining")
    ]
    trees = [(o, BVHTree.FromObject(o, dg), o.matrix_world.inverted()) for o in others]
    info: dict[str, dict[str, Any]] = {}
    for name, face in (("PlateFront", -1), ("PlateRear", 1)):
        p = bpy.data.objects.get(name)
        if p is None:
            continue
        c = p.matrix_world.translation.copy()
        ray_dir_world = Vector((0.0, -float(face), 0.0))
        best: tuple[float, str, Vector] | None = None
        for o, tree, inv in trees:
            local_dir = (inv.to_3x3() @ ray_dir_world).normalized()
            hit = tree.ray_cast(inv @ c, local_dir, 1.0)[0]
            if hit is not None:
                w = o.matrix_world @ hit
                d = (w - c).length
                if best is None or d < best[0]:
                    best = (d, o.name, w)
        if best is not None:
            info[name] = dict(onto=best[1], hitY=best[2].y, hitPos=best[2], proudM=best[0])
    return info


def sanitize_scene_materials() -> None:
    """Ensure every material is double-sided, has zero images, and zero transmission."""
    for img in list(bpy.data.images):
        bpy.data.images.remove(img, do_unlink=True)
    for ob in meshes():
        if ob.data.shape_keys:
            ob.shape_key_clear()
    for mat in bpy.data.materials:
        mat.use_backface_culling = False
        nt = getattr(mat, "node_tree", None)
        if not nt:
            continue
        for node in list(nt.nodes):
            if node.type == "TEX_IMAGE":
                nt.nodes.remove(node)
        for node in nt.nodes:
            if node.type != "BSDF_PRINCIPLED":
                continue
            tw = node.inputs.get("Transmission Weight")
            if tw is not None and not tw.is_linked and tw.default_value > 0.0:
                alpha = node.inputs.get("Alpha")
                if alpha is not None and not alpha.is_linked:
                    alpha.default_value = min(alpha.default_value, 1.0 - 0.75 * tw.default_value)
                    mat.surface_render_method = "BLENDED"
                tw.default_value = 0.0


def consolidate_wheel_rims_lod1() -> dict[str, int]:
    """On LOD1, drop micro lug/valve parts and join non-tyre/non-disc rim parts per corner into Wheel_<c>_Lip."""
    joined_counts: dict[str, int] = {}
    for c in ("FL", "FR", "RL", "RR"):
        spin = bpy.data.objects.get(f"Wheel_{c}_Spin")
        if spin is None:
            continue
        rim_parts: list[bpy.types.Object] = []
        for ob in list(spin.children_recursive):
            if ob.type != "MESH":
                continue
            nm = ob.name
            if _is_tyre_obj(ob) or _is_disc_obj(ob):
                continue
            if "TyreInner" in nm or "LipInner" in nm:
                continue
            if any(k in nm for k in ("Lug", "Valve", "Bolt", "Nut", "Weight")):
                bpy.data.objects.remove(ob, do_unlink=True)
                continue
            rim_parts.append(ob)
        if len(rim_parts) <= 1:
            continue
        target_ob = bpy.data.objects.get(f"Wheel_{c}_Lip")
        if target_ob not in rim_parts:
            target_ob = max(rim_parts, key=triangles)
        bpy.ops.object.select_all(action="DESELECT")
        for ob in rim_parts:
            ob.select_set(True)
        bpy.context.view_layer.objects.active = target_ob
        bpy.ops.object.join()
        target_ob.name = f"Wheel_{c}_Lip"
        joined_counts[c] = len(rim_parts)
    return joined_counts


def _material_base_luma(mat: bpy.types.Material | None) -> float:
    """Return approximate linear base-color luminance for a Blender PBR material."""
    if mat is None:
        return 0.5
    nt = getattr(mat, "node_tree", None)
    if nt:
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is not None:
            bc = bsdf.inputs.get("Base Color")
            if bc is not None and not bc.is_linked:
                r, g, b = bc.default_value[0], bc.default_value[1], bc.default_value[2]
                return 0.2126 * r + 0.7152 * g + 0.0722 * b
    c = mat.diffuse_color
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def build_far_wheel_faces_lod2(body: str = "", segments: int = 20) -> dict[str, Any]:
    """Replace all non-tyre children of Wheel_*_Spin with a clean dished wheel face on LOD2.

    Detects police pursuit stamped-steel wheels (VehicleChrome center hubcap alongside dark
    VehicleAlloy/VehicleWheelSteel or patrol* body) and builds a dark 6-window stamped steel
    dish with a convex gleaming chrome center dome instead of a civilian 5-spoke grey alloy star.
    """
    out: dict[str, Any] = {}
    dark_mat = (
        bpy.data.materials.get("VehicleAlloyDark")
        or bpy.data.materials.get("VehicleTrimBlack")
        or bpy.data.materials.get("VehicleVoid")
    )
    for c in ("FL", "FR", "RL", "RR"):
        spin = bpy.data.objects.get(f"Wheel_{c}_Spin")
        wheel = bpy.data.objects.get(f"Wheel_{c}")
        if spin is None:
            continue
        # Drop calipers / non-spin wheel meshes under Wheel_<c>.
        if wheel is not None:
            for ob in list(wheel.children):
                if ob is spin:
                    continue
                if ob.type == "MESH":
                    bpy.data.objects.remove(ob, do_unlink=True)
        rim_parts = [
            ob
            for ob in list(spin.children_recursive)
            if ob.type == "MESH" and not _is_tyre_obj(ob) and "TyreInner" not in ob.name
        ]
        if not rim_parts:
            continue
        pts: list[Vector] = []
        mat_choice: bpy.types.Material | None = None
        chrome_mat: bpy.types.Material | None = None
        preferred_mats = ("VehicleAlloy", "VehicleWheelSteel", "VehicleAlloyDark", "VehicleChrome")
        for ob in rim_parts:
            for slot in ob.material_slots:
                if slot.material and slot.material.name == "VehicleChrome":
                    chrome_mat = slot.material
                    break
        for pref in preferred_mats:
            for ob in rim_parts:
                for slot in ob.material_slots:
                    if slot.material and slot.material.name == pref:
                        mat_choice = slot.material
                        break
                if mat_choice is not None:
                    break
            if mat_choice is not None:
                break
        if mat_choice is None:
            for ob in rim_parts:
                if ob.material_slots and ob.material_slots[0].material:
                    mat_choice = ob.material_slots[0].material
                    break
        is_police_steel = (
            chrome_mat is not None
            and mat_choice is not None
            and mat_choice is not chrome_mat
            and (
                body.startswith("patrol")
                or mat_choice.name == "VehicleWheelSteel"
                or _material_base_luma(mat_choice) < 0.10
            )
        )
        spin_inv = spin.matrix_world.inverted()
        for ob in rim_parts:
            if _is_disc_obj(ob) and len(rim_parts) > 1:
                continue
            m = spin_inv @ ob.matrix_world
            for v in ob.data.vertices:
                pts.append(m @ v.co)
        if not pts:
            for ob in rim_parts:
                m = spin_inv @ ob.matrix_world
                for v in ob.data.vertices:
                    pts.append(m @ v.co)
        outboard = max(pts, key=lambda p: abs(p.x)).x
        radius = max(math.hypot(p.y, p.z) for p in pts) * 0.97
        side = 1.0 if outboard >= 0.0 else -1.0

        verts: list[tuple[float, float, float]] = []
        faces: list[tuple[int, ...]] = []
        mat_ids: list[int] = []
        mats_out: list[bpy.types.Material] = []

        if is_police_steel:
            # 18-segment deep-dish dark stamped steel pursuit wheel with 6 recessed dark cooling
            # windows and a prominent convex gleaming VehicleChrome center hubcap dome.
            segs = 18
            x_lip = outboard - side * 0.004
            x_dish_out = outboard - side * 0.022
            x_dish_in = outboard - side * 0.026
            x_cap_edge = outboard - side * 0.011
            x_cap_peak = outboard + side * 0.003
            r_outer = radius
            r_dish_out = radius * 0.78
            r_dish_in = radius * 0.42
            r_cap = radius * 0.36
            verts.append((x_cap_peak, 0.0, 0.0))
            for r_ring, x_ring in (
                (r_cap, x_cap_edge),
                (r_dish_in, x_dish_in),
                (r_dish_out, x_dish_out),
                (r_outer, x_lip),
            ):
                for k in range(segs):
                    ang = 2.0 * math.pi * k / segs
                    verts.append((x_ring, r_ring * math.cos(ang), r_ring * math.sin(ang)))
            # Material slots: 0=dark steel/alloy dish, 1=darker pocket, 2=chrome center hubcap
            mats_out.append(mat_choice)
            dark_slot = 0
            if dark_mat is not None and dark_mat is not mat_choice:
                dark_slot = len(mats_out)
                mats_out.append(dark_mat)
            chrome_slot = len(mats_out)
            mats_out.append(chrome_mat)
            # Convex chrome center hubcap fan
            for k in range(segs):
                k2 = (k + 1) % segs
                a, b = 1 + k, 1 + k2
                faces.append((0, a, b) if side > 0 else (0, b, a))
                mat_ids.append(chrome_slot)
            # Cap-to-inner-dish bezel transition (dark steel, slot 0)
            for k in range(segs):
                k2 = (k + 1) % segs
                c0, c1 = 1 + k, 1 + k2
                i0, i1 = 1 + segs + k, 1 + segs + k2
                faces.append((c0, i0, i1, c1) if side > 0 else (c0, c1, i1, i0))
                mat_ids.append(0)
            # Mid-dish ring: 6 stamped cooling windows (18 segs = 6 x 3: 1 steel pillar + 2 dark cutouts)
            for k in range(segs):
                k2 = (k + 1) % segs
                i0, i1 = 1 + segs + k, 1 + segs + k2
                m0, m1 = 1 + 2 * segs + k, 1 + 2 * segs + k2
                faces.append((i0, m0, m1, i1) if side > 0 else (i0, i1, m1, m0))
                mat_ids.append(0 if (k % 3) == 0 else dark_slot)
            # Outer steel rim lip ring (dark steel, slot 0)
            for k in range(segs):
                k2 = (k + 1) % segs
                m0, m1 = 1 + 2 * segs + k, 1 + 2 * segs + k2
                o0, o1 = 1 + 3 * segs + k, 1 + 3 * segs + k2
                faces.append((m0, o0, o1, m1) if side > 0 else (m0, m1, o1, o0))
                mat_ids.append(0)
        else:
            # Build a subtly dished rim (outer lip ring -> recessed mid-dish -> center hub cap)
            # so LOD2 wheels catch directional highlights and depth instead of looking like flat discs.
            x_lip = outboard - side * 0.004
            x_dish = outboard - side * 0.028
            x_hub = outboard - side * 0.018
            r_outer = radius
            r_mid = radius * 0.72
            r_hub = radius * 0.24
            verts.append((x_hub, 0.0, 0.0))
            for r_ring, x_ring in ((r_hub, x_hub), (r_mid, x_dish), (r_outer, x_lip)):
                for k in range(segments):
                    ang = 2.0 * math.pi * k / segments
                    verts.append((x_ring, r_ring * math.cos(ang), r_ring * math.sin(ang)))
            if mat_choice is not None:
                mats_out.append(mat_choice)
            dark_slot = 0
            if dark_mat is not None and dark_mat is not mat_choice:
                dark_slot = len(mats_out)
                mats_out.append(dark_mat)
            # Hub center fan (alloy, slot 0)
            for k in range(segments):
                k2 = (k + 1) % segments
                a, b = 1 + k, 1 + k2
                faces.append((0, a, b) if side > 0 else (0, b, a))
                mat_ids.append(0)
            # Mid-dish ring: 5-spoke alternating alloy/dark pattern across 20 segments
            spoke_period = max(2, segments // 5)
            for k in range(segments):
                k2 = (k + 1) % segments
                h0, h1 = 1 + k, 1 + k2
                m0, m1 = 1 + segments + k, 1 + segments + k2
                faces.append((h0, m0, m1, h1) if side > 0 else (h0, h1, m1, m0))
                is_spoke = (k % spoke_period) == 0
                mat_ids.append(0 if is_spoke else dark_slot)
            # Outer alloy lip ring (alloy, slot 0)
            for k in range(segments):
                k2 = (k + 1) % segments
                m0, m1 = 1 + segments + k, 1 + segments + k2
                o0, o1 = 1 + 2 * segments + k, 1 + 2 * segments + k2
                faces.append((m0, o0, o1, m1) if side > 0 else (m0, m1, o1, o0))
                mat_ids.append(0)

        for ob in rim_parts:
            bpy.data.objects.remove(ob, do_unlink=True)
        me = bpy.data.meshes.new(f"Wheel_{c}_Face")
        me.from_pydata(verts, [], faces)
        for mat in mats_out:
            me.materials.append(mat)
        for idx, poly in enumerate(me.polygons):
            poly.material_index = mat_ids[idx]
            poly.use_smooth = True
        if hasattr(me, "set_sharp_from_angle"):
            me.set_sharp_from_angle(angle=math.radians(36.0 if is_police_steel else 40.0))
        me.update()
        ob = bpy.data.objects.new(f"Wheel_{c}_Face", me)
        bpy.context.scene.collection.objects.link(ob)
        ob.parent = spin
        ob.matrix_parent_inverse.identity()
        ob.matrix_basis.identity()
        out[c] = dict(radiusM=round(radius, 4), outboardM=round(x_lip, 4), policeSteel=is_police_steel)
    return out


def strip_inner_wall_faces(names: set[str], level: int = 1) -> int:
    """Remove hidden inner-wall faces on exterior shell meshes to prevent decimation poke-through and creases.

    On LOD2, also strips tiny tucked-in VehicleVoid/edge-return strips on moving painted panels
    (and VehicleVoid backing behind opaque-tinted Glass_Sail panes) so coarse decimation never
    burns its budget on sub-centimeter shutline lips or tears holes in lower door skins.
    """
    removed = 0
    center = Vector((0.0, 0.0, 0.75))
    for nm in sorted(names):
        ob = bpy.data.objects.get(nm)
        if ob is None or ob.type != "MESH":
            continue
        interior_slots = {
            i for i, s in enumerate(ob.material_slots) if s.material and s.material.name == "VehicleInterior"
        }
        trim_slots = {
            i
            for i, s in enumerate(ob.material_slots)
            if s.material and s.material.name in ("VehicleTrimBlack", "VehicleUnderbody")
        }
        void_slots = {
            i for i, s in enumerate(ob.material_slots) if s.material and s.material.name == "VehicleVoid"
        }
        has_paint_or_livery = any(
            s.material and (s.material.name == "VehiclePaint" or s.material.name.startswith("VehicleLivery"))
            for s in ob.material_slots
        )
        is_moving_panel = nm.startswith(("Panel_", "HoodSkin", "TrunkSkin"))
        is_sail_glass = nm.startswith("Glass_Sail")
        if not interior_slots and not (is_moving_panel and (trim_slots or (level == 2 and void_slots))) and not (
            level == 2 and is_sail_glass and void_slots
        ):
            continue
        mw = ob.matrix_world
        rot = mw.to_3x3()
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bm.normal_update()
        tot_area = sum(f.calc_area() for f in bm.faces)
        void_area = sum(f.calc_area() for f in bm.faces if f.material_index in void_slots)
        strip_void_lip = level == 2 and is_moving_panel and has_paint_or_livery and void_slots and (
            void_area < 0.15 * max(1e-6, tot_area)
        )
        to_del = []
        for f in bm.faces:
            if f.material_index in interior_slots:
                to_del.append(f)
            elif level == 2 and is_sail_glass and f.material_index in void_slots:
                to_del.append(f)
            elif strip_void_lip and f.material_index in void_slots:
                to_del.append(f)
            elif is_moving_panel and f.material_index in trim_slots:
                wc = mw @ f.calc_center_median()
                wn = (rot @ f.normal).normalized()
                # On LOD2, also strip perpendicular/tucked edge-return trim strips (dot < 0.25) while
                # keeping genuine outward-facing door cladding (dot >= 0.25).
                dot_thresh = 0.25 if (level == 2 and has_paint_or_livery) else -0.25
                if (wc - center).normalized().dot(wn) < dot_thresh:
                    to_del.append(f)
        if to_del and len(to_del) < len(bm.faces):
            removed += len(to_del)
            bmesh.ops.delete(bm, geom=to_del, context="FACES")
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
            bm.to_mesh(ob.data)
            ob.data.update()
        bm.free()
        # Prune unused material slots so single-material panels skip seam-priority weighting cleanly.
        # IMPORTANT: ob.data.materials.clear() resets every polygon's material_index to 0 in Blender,
        # so capture remapped indices first and restore via foreach_set AFTER repopulating slots!
        if level == 2 and (is_moving_panel or is_sail_glass) and len(ob.data.materials) > 1:
            used_slots = {p.material_index for p in ob.data.polygons}
            if len(used_slots) < len(ob.data.materials):
                remap = {}
                new_mats = []
                for old_i, mat in enumerate(ob.data.materials):
                    if old_i in used_slots:
                        remap[old_i] = len(new_mats)
                        new_mats.append(mat)
                new_indices = [remap[p.material_index] for p in ob.data.polygons]
                ob.data.materials.clear()
                for mat in new_mats:
                    ob.data.materials.append(mat)
                ob.data.polygons.foreach_set("material_index", new_indices)
                ob.data.update()
    return removed


def weld_mesh(ob: bpy.types.Object, dist: float = 1e-5) -> int:
    """Weld split GLB seam vertices so boundary-preserving decimation sees true open boundaries."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    before = len(bm.verts)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=dist)
    # Remove degenerate zero-area faces that can trip decimation.
    degen = [f for f in bm.faces if f.calc_area() < 1e-10]
    if degen and len(degen) < len(bm.faces):
        bmesh.ops.delete(bm, geom=degen, context="FACES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()
    return before - len(ob.data.vertices)


def rebuild_steering_rim(major: int = 20, minor: int = 6) -> dict[str, Any] | None:
    """Replace SteeringWheel_Rim with a clean low-poly torus at LOD1 preserving center & plane."""
    ob = bpy.data.objects.get("SteeringWheel_Rim")
    if ob is None or ob.type != "MESH" or triangles(ob) <= major * minor * 2:
        return None
    pts = [v.co.copy() for v in ob.data.vertices]
    if len(pts) < 12:
        return None
    c = sum(pts, Vector()) / len(pts)
    # Covariance eigenvectors via simple Jacobi iteration.
    cov = [[sum((p - c)[i] * (p - c)[j] for p in pts) for j in range(3)] for i in range(3)]
    a = [row[:] for row in cov]
    v = [[1.0 if i == j else 0.0 for j in range(3)] for i in range(3)]
    for _ in range(40):
        p_i, q_i = max(((i, j) for i in range(3) for j in range(i + 1, 3)), key=lambda t: abs(a[t[0]][t[1]]))
        if abs(a[p_i][q_i]) < 1e-15:
            break
        theta = 0.5 * math.atan2(2.0 * a[p_i][q_i], a[q_i][q_i] - a[p_i][p_i])
        cth, sth = math.cos(theta), math.sin(theta)
        for k in range(3):
            akp, akq = a[k][p_i], a[k][q_i]
            a[k][p_i], a[k][q_i] = cth * akp - sth * akq, sth * akp + cth * akq
        for k in range(3):
            apk, aqk = a[p_i][k], a[q_i][k]
            a[p_i][k], a[q_i][k] = cth * apk - sth * aqk, sth * apk + cth * aqk
        for k in range(3):
            vkp, vkq = v[k][p_i], v[k][q_i]
            v[k][p_i], v[k][q_i] = cth * vkp - sth * vkq, sth * vkp + cth * vkq
    evecs = [Vector((v[0][i], v[1][i], v[2][i])).normalized() for i in range(3)]
    axis = min(evecs, key=lambda e: sum(((p - c).dot(e)) ** 2 for p in pts))
    u = Vector((1.0, 0.0, 0.0)) - axis * axis.x
    if u.length < 1e-6:
        u = Vector((0.0, 1.0, 0.0)) - axis * axis.y
    u.normalize()
    w = axis.cross(u)
    radial = [((p - c) - axis * (p - c).dot(axis)).length for p in pts]
    big_r = sum(radial) / len(radial)
    small_r = sum(math.hypot(rad - big_r, (p - c).dot(axis)) for rad, p in zip(radial, pts)) / len(pts)
    if big_r < 0.05 or small_r < 0.004:
        return None
    verts, faces = [], []
    for i in range(major):
        ang = 2.0 * math.pi * i / major
        d = u * math.cos(ang) + w * math.sin(ang)
        for j in range(minor):
            bang = 2.0 * math.pi * j / minor
            verts.append(tuple(c + d * (big_r + small_r * math.cos(bang)) + axis * (small_r * math.sin(bang))))
    for i in range(major):
        for j in range(minor):
            i2, j2 = (i + 1) % major, (j + 1) % minor
            faces.append((i * minor + j, i2 * minor + j, i2 * minor + j2, i * minor + j2))
    me = bpy.data.meshes.new("SteeringWheel_Rim-lod1")
    me.from_pydata(verts, [], faces)
    for m in ob.data.materials:
        me.materials.append(m)
    for f in me.polygons:
        f.use_smooth = True
    old = ob.data
    ob.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return dict(radiusM=round(big_r, 4), tubeM=round(small_r, 4), triangles=triangles(ob))


def _should_drop_lod1(ob: bpy.types.Object, cfg: dict[str, Any], req: set[str], paint_mat: str) -> bool:
    nm = ob.name
    if nm in req:
        return False
    # Always preserve actual wheel tyres (not rubber wiper blades that reuse VehicleTyre).
    if _is_tyre_obj(ob) and nm.startswith("Wheel_"):
        return False
    mats = obj_material_names(ob)
    # Never drop meshes carrying critical lamps, paint/livery, or plates.
    if mats & (LOD1_LAMP_MATS | {paint_mat, "VehiclePlate"}):
        return False
    if nm.startswith("Engine") and not nm.startswith("EngineCover"):
        return True
    if nm.endswith("_Grille"):
        return True
    # A grille or intake lattice of thin ribs (`Grille_*_Bars`, `Intake_*_Bars`, and a lower intake
    # assembly of matte-black honeycomb ribs): decimated to the LOD1 cap it breaks into shards and
    # stray struts; the dark housing or recess behind it reads as the opening at LOD1 distance. (An
    # assembly that carries the grille's chrome or gloss surround stays: without it the housing's
    # decimated outline shows.)
    if nm.startswith(("Grille_", "Intake_")) and nm.endswith("_Bars"):
        return True
    if nm == "Intake_Lower_Assembly" and "VehicleTrimBlack" in mats:
        return True
    if nm.startswith("Handle_") and nm.endswith(("_Recess", "_Chrome")):
        return True
    if nm.startswith(LOD1_DROP_PREFIXES) or nm.endswith(LOD1_DROP_SUFFIXES):
        return True
    body_drop = tuple(cfg.get("midDrop") or ())
    if body_drop and nm.startswith(body_drop):
        return True
    return False


def _should_keep_lod2(ob: bpy.types.Object, cfg: dict[str, Any], req: set[str], paint_mat: str) -> bool:
    nm = ob.name
    if nm in req or nm in LOD2_KEEP_EXACT:
        return True
    # Preserve tyre meshes (outer and dual inner).
    if _is_tyre_obj(ob) or nm.endswith("_Face"):
        return True
    mats = obj_material_names(ob)
    # Always keep critical lamp emitters so night visibility & far_body work cleanly.
    if mats & CRITICAL_LAMP_MATS:
        return True
    far_drop = tuple(cfg.get("farDrop") or ())
    far_drop_suf = tuple(cfg.get("farDropSuffix") or ())
    if far_drop and nm.startswith(far_drop):
        return False
    if far_drop_suf and nm.endswith(far_drop_suf):
        return False
    if nm.endswith(("_Seal", "_Frit", "_Gasket", "_Grille")):
        return False
    if nm.startswith(LOD2_KEEP_PREFIXES):
        return True
    for key in ("farKeep", "farKeepExtra"):
        extra = tuple(cfg.get(key) or ())
        if extra and nm.startswith(extra):
            return True
    # Keep outer lamp lenses (Head / Tail) for clean daytime appearance if not huge.
    if nm.startswith(("Lamp_Head", "Lamp_Tail")) and mats & {"VehicleHeadlampLens", "VehicleTaillampLens"}:
        return True
    return False


def drop_parts(cfg: dict[str, Any], level: int, extra_keep: set[str] | None = None) -> list[str]:
    req = required_mesh_names(cfg, level) | (extra_keep or set())
    paint_mat = paint_material_name(cfg)
    essential_mats = {paint_mat, "VehicleHeadlamp", "VehicleGlass", "VehicleTyre", "VehiclePlate"}

    candidates_keep: list[bpy.types.Object] = []
    candidates_drop: list[bpy.types.Object] = []

    for ob in meshes():
        if level == 1:
            drop = _should_drop_lod1(ob, cfg, req, paint_mat)
        else:
            drop = not _should_keep_lod2(ob, cfg, req, paint_mat)
        if drop:
            candidates_drop.append(ob)
        else:
            candidates_keep.append(ob)

    # Safety rescue: never eliminate the last mesh carrying any essential or rear-lamp material.
    kept_mats = set().union(*(obj_material_names(o) for o in candidates_keep)) if candidates_keep else set()
    needed = set(essential_mats) - kept_mats
    has_rear_lamp = bool(kept_mats & {"VehicleTaillamp", "VehicleBrakeLamp"})

    if needed or not has_rear_lamp:
        for mat_name in sorted(needed):
            donors = [o for o in candidates_drop if mat_name in obj_material_names(o)]
            if donors:
                rescue = max(donors, key=triangles)
                candidates_drop.remove(rescue)
                candidates_keep.append(rescue)
                kept_mats |= obj_material_names(rescue)
        if not (kept_mats & {"VehicleTaillamp", "VehicleBrakeLamp"}):
            donors = [o for o in candidates_drop if obj_material_names(o) & {"VehicleTaillamp", "VehicleBrakeLamp"}]
            for rescue in sorted(donors, key=triangles, reverse=True)[:2]:
                candidates_drop.remove(rescue)
                candidates_keep.append(rescue)

    dropped_names: list[str] = []
    for ob in candidates_drop:
        dropped_names.append(ob.name)
        bpy.data.objects.remove(ob, do_unlink=True)
    return dropped_names


def consolidate_lamp_emitters_lod2() -> int:
    """On LOD2, merge numerous tiny same-parent lamp emitter meshes so each lamp cluster gets a clean budget."""
    groups: dict[tuple[str, str], list[bpy.types.Object]] = {}
    for ob in meshes():
        mats = obj_material_names(ob)
        if not (mats & CRITICAL_LAMP_MATS):
            continue
        if ob.name in ("Body", "PlateFront", "PlateRear", "DestSign_LED"):
            continue
        if any(ob.name.startswith(p) for p in ("EmergencyBar", "TaxiSign", "AdBoard")):
            continue
        parent_name = ob.parent.name if ob.parent else ""
        # Group by (parent, lamp prefix like Lamp_Head_L or Lamp_Tail_R).
        parts = ob.name.split("_")
        prefix = "_".join(parts[:3]) if len(parts) >= 3 else parts[0]
        groups.setdefault((parent_name, prefix), []).append(ob)

    merged = 0
    for (_, _), obs in groups.items():
        if len(obs) <= 1:
            continue
        anchor = max(obs, key=triangles)
        bpy.ops.object.select_all(action="DESELECT")
        for o in obs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = anchor
        bpy.ops.object.join()
        merged += len(obs) - 1
    return merged


def _lod1_aux_cap(n: str) -> int | None:
    """Explicit LOD1 triangle caps for auxiliary aero, trim, grille, bezel, and equipment meshes."""
    if n in ("Windscreen_Seal", "RearWindow_Seal"):
        return 36
    if n.endswith("_Seal"):
        return 24
    if "Diffuser" in n:
        return 120
    if "Splitter" in n:
        return 80
    if "Spoiler" in n:
        return 80
    if n.startswith("SkirtPanel_"):
        return 96
    if "Skirt" in n:
        return 64
    if "Grille" in n:
        return 48 if n.endswith("_Housing") else 140
    if n == "Intake_Lower_Bezel":
        return 96
    if n.startswith("Intake"):
        return 36 if n.endswith("_Housing") else 48
    if n.startswith("Arch_"):
        return 48
    if n.startswith("ArchLip"):
        return 28
    if n.startswith(("ArchCladding", "SillCladding", "RoofRail", "SkidPlate")):
        return 72
    if n.startswith("Flare_"):
        return 96
    if n == "DLO_TopBridgeChrome" or n.startswith(("BeltChrome", "SillChrome")):
        return 16
    if n.startswith("DLO_"):
        return 240
    if n.startswith("LuxeChrome") or "Emblem" in n:
        return 32
    if n.startswith(("Badge_", "RoofAntenna", "DoorShield", "Handle_")) or n.endswith(("_Frame", "_Bezel")):
        return 20
    if n.startswith("RearReflector"):
        return 16
    if "Exhaust" in n:
        return 32
    if n.startswith("Mirror"):
        if n in ("MirrorFL", "MirrorFR") or n.endswith("_Housing"):
            return 72
        return 16
    if n.startswith(("EmergencyBar", "PushBar")):
        return 48
    if n == "SpotlightHousing":
        return 64
    if n.startswith("Spotlight"):
        return 24
    if n.startswith("AdBoard"):
        return 64
    if n.startswith("Livery"):
        return 120
    if n == "Bed_Liner":
        return 240
    if n == "Bed_Hump":
        return 80
    if n.startswith("Bed_"):
        return 48
    if n == "BumperFront":
        return 240
    if n.startswith("Bumper"):
        return 140
    return None


def target_for_part(ob: bpy.types.Object, cfg: dict[str, Any], level: int) -> tuple[int | None, bool]:
    """Return (target_triangles, protect_boundaries) for one non-Body mesh."""
    n = ob.name
    if n in ("PlateFront", "PlateRear", "TaxiSignBase", "TaxiSign", "DestSign_LED"):
        return None, False
    if n.endswith("_Face") and n.startswith("Wheel_"):
        return None, False

    if level == 1:
        if n == "SteeringWheel_Rim":
            return None, False
        aux_cap = _lod1_aux_cap(n)
        # Check per-body midByName/midTargets, but NEVER allow mid_keep=(None, ...) to leave
        # auxiliary aero/trim/grille/equipment meshes undecimated on LOD1.
        mid_by_name = cfg.get("midByName") or {}
        if n in mid_by_name:
            t_cfg, _ = mid_by_name[n]
            if t_cfg is None:
                return (aux_cap if aux_cap is not None else 80), False
            return (min(t_cfg, aux_cap) if aux_cap is not None else t_cfg), False
        mid_targets = cfg.get("midTargets") or {}
        for k, v in mid_targets.items():
            if n == k or n.startswith(k):
                t_cfg, _ = v
                if t_cfg is None:
                    return (aux_cap if aux_cap is not None else 80), False
                return (min(t_cfg, aux_cap) if aux_cap is not None else t_cfg), False
        if aux_cap is not None:
            return aux_cap, False
        if n == "Box_Shell":
            return 1200, False
        if n.startswith("Panel_"):
            return (720 if len(n) > 6 and n[6] == "F" else 580), False
        if n == "HoodSkin":
            return 720, False
        if n == "TrunkSkin":
            return 580, False
        if n.startswith("Wheel_"):
            role = n.split("_", 2)[-1]
            if "Tyre" in role:
                return (128 if "Inner" in role else 256), False
            if "Lip" in role or "Rim" in role:
                if "Inner" in role:
                    return 48, False
                if "VehicleChrome" in obj_material_names(ob):
                    return 260, False
                return 180, False
            if "Disc" in role or "Rotor" in role:
                return 32, False
            if "Caliper" in role:
                return 20, False
            return 24, False
        if n in ("Windscreen", "RearWindow"):
            return 180, False
        if n.startswith(("Window_", "Glass_Side", "Glass_Driver")):
            return 80, False
        if n.startswith("Glass_Quarter"):
            return 56, False
        if n.startswith("Glass_Sail"):
            return 96, False
        if n.startswith("Lamp_"):
            return (72 if n.count("_") == 2 else 28), False
        if n.startswith(("Seat", "Dash", "Console", "Steering", "Screen", "Cabin", "FloorPan", "DoorCard")):
            return 16, False
        return min(triangles(ob), 32), False

    # LOD2 targets
    if n == "SpotlightHousing":
        return 36, False
    if n == "Diffuser_Face_Housing":
        return 48, False
    if n.startswith("DLO_Pillar"):
        return 64, False
    far_skin = cfg.get("farSkinTargets") or {}
    key = "Panel" if n.startswith("Panel_") else n
    if key in far_skin:
        return far_skin[key], False
    for k, v in far_skin.items():
        if k.endswith("_") and n.startswith(k):
            return v, False
    far_targets = cfg.get("farTargets") or {}
    for k, v in far_targets.items():
        if n == k or n.startswith(k):
            return tuple(v)
    if n.startswith("Panel_"):
        livery_mats = [m for m in obj_material_names(ob) if m.startswith("VehicleLivery")]
        return (140 if len(livery_mats) >= 2 else 110), False
    if n == "HoodSkin":
        return 100, False
    if n == "TrunkSkin":
        return 100, False
    if n.startswith("Wheel_"):
        role = n.split("_", 2)[-1]
        if "Tyre" in role:
            return (112 if "Inner" in role else 160), False
        return 24, False
    if n in ("Windscreen", "RearWindow"):
        return 64, False
    if n.startswith(("Window_", "Glass_Quarter", "Glass_Sail", "Glass_Side", "Glass_Driver", "Glass_DestSign")):
        return 40, False
    if n.startswith("Lamp_"):
        mats = obj_material_names(ob)
        if mats & CRITICAL_LAMP_MATS:
            return 28, False
        return 16, False
    if n.startswith(("Mirror", "Grille_", "Intake_", "Exhaust_", "Arch_", "Bumper", "Plate_")):
        return 24, False
    return min(triangles(ob), 20), False


def decimate_clean(ob: bpy.types.Object, target: int, mat_seam_factor: float = 0.0) -> dict[str, Any]:
    """QEM collapse decimation preserving sharp livery boundaries and chrome wheel hubcaps."""
    before = triangles(ob)
    if before <= target:
        return dict(node=ob.name, before=before, after=before, target=target)
    vg_name = None
    vg_factor = mat_seam_factor
    n_verts = len(ob.data.vertices)

    # Case A: Police/steel wheels carrying a separate VehicleChrome center hubcap island inside Wheel_*_Lip.
    # Give chrome hubcap vertices priority so QEM keeps a clean round dome instead of a 4-sided block.
    if ob.name.startswith("Wheel_") and len(ob.material_slots) > 1:
        chrome_slots = {
            i for i, s in enumerate(ob.material_slots) if s.material and s.material.name == "VehicleChrome"
        }
        if chrome_slots:
            chrome_verts = {
                vi
                for p in ob.data.polygons
                if p.material_index in chrome_slots
                for vi in p.vertices
            }
            if chrome_verts and len(chrome_verts) < int(n_verts * 0.65):
                vg_name = "LodMatSeamPriority"
                old_vg = ob.vertex_groups.get(vg_name)
                if old_vg:
                    ob.vertex_groups.remove(old_vg)
                vg = ob.vertex_groups.new(name=vg_name)
                vg.add(list(chrome_verts), 1.0, "REPLACE")
                vg_factor = 14.0

    # Case B: Multi-material exterior shells — strongly protect contrasting livery-to-livery seams
    # (e.g. Black/White patrol roof headers, beltlines, D-pillars) so coplanar QEM never sawtooths them,
    # while keeping secondary material borders gently weighted so interior curvature never starves.
    if vg_name is None and mat_seam_factor > 0.0 and len(ob.material_slots) > 1:
        slot_names = [s.material.name if s.material else "" for s in ob.material_slots]
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        mat_verts: set[int] = set()
        liv_verts: set[int] = set()
        for e in bm.edges:
            if len(e.link_faces) == 2:
                i0, i1 = e.link_faces[0].material_index, e.link_faces[1].material_index
                if i0 != i1:
                    vs = (e.verts[0].index, e.verts[1].index)
                    mat_verts.update(vs)
                    m0 = slot_names[i0] if i0 < len(slot_names) else ""
                    m1 = slot_names[i1] if i1 < len(slot_names) else ""
                    is_liv0 = m0.startswith("VehicleLivery") or m0 == "VehiclePaint"
                    is_liv1 = m1.startswith("VehicleLivery") or m1 == "VehiclePaint"
                    if is_liv0 and is_liv1:
                        liv_verts.update(vs)
        bm.free()
        if liv_verts and len(liv_verts) < int(n_verts * 0.75) and len(liv_verts) <= int(target * 0.65):
            vg_name = "LodMatSeamPriority"
            old_vg = ob.vertex_groups.get(vg_name)
            if old_vg:
                ob.vertex_groups.remove(old_vg)
            vg = ob.vertex_groups.new(name=vg_name)
            vg_factor = 80.0
            other_mv = mat_verts - liv_verts
            if other_mv and len(mat_verts) <= int(target * 0.45):
                vg.add(list(other_mv), min(1.0, mat_seam_factor / vg_factor), "REPLACE")
            vg.add(list(liv_verts), 1.0, "REPLACE")
        elif mat_verts and len(mat_verts) < int(n_verts * 0.75) and len(mat_verts) <= int(target * 0.45):
            vg_name = "LodMatSeamPriority"
            old_vg = ob.vertex_groups.get(vg_name)
            if old_vg:
                ob.vertex_groups.remove(old_vg)
            vg = ob.vertex_groups.new(name=vg_name)
            vg.add(list(mat_verts), 1.0, "REPLACE")
            vg_factor = mat_seam_factor

    mod = ob.modifiers.new("LodCleanDecimate", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = max(1e-4, min(1.0, target / max(1, before)))
    mod.use_collapse_triangulate = True
    if vg_name is not None:
        mod.vertex_group = vg_name
        mod.invert_vertex_group = True
        mod.vertex_group_factor = vg_factor
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier=mod.name)
    ob.data.validate(clean_customdata=False)
    ob.data.update()
    if vg_name is not None:
        vg2 = ob.vertex_groups.get(vg_name)
        if vg2:
            ob.vertex_groups.remove(vg2)
    return dict(node=ob.name, before=before, after=triangles(ob), target=target, matSeamFactor=vg_factor)


def safe_reduce(ob: bpy.types.Object, target: int, protect: bool) -> dict[str, Any]:
    """Run protected reduction when requested, else clean QEM collapse preserving material zones."""
    if triangles(ob) <= target:
        return dict(node=ob.name, before=triangles(ob), after=triangles(ob), target=target)
    if not protect:
        return decimate_clean(ob, target, mat_seam_factor=2.5)
    try:
        return reduce_protected(ob, target, protect)
    except ValueError:
        return decimate_clean(ob, target, mat_seam_factor=2.5)


def reduce_protecting_plates(ob: bpy.types.Object, target: int, plate_hits: list[Vector]) -> dict[str, Any]:
    """Decimate a plate-backing mesh while preserving planar pockets & pinning vertices near the plate ray-hit."""
    before = triangles(ob)
    if before <= target:
        return dict(node=ob.name, before=before, after=before, target=target)
    # Dissolve coplanar faces on flat Plate_* recess boxes (keeps rectangular recesses sharp in few tris).
    if ob.name.startswith("Plate"):
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bmesh.ops.dissolve_limit(
            bm,
            angle_limit=math.radians(3.0),
            use_dissolve_boundaries=False,
            verts=list(bm.verts),
            edges=list(bm.edges),
            delimit={"MATERIAL"},
        )
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3], quad_method="BEAUTY", ngon_method="BEAUTY")
        bm.to_mesh(ob.data)
        bm.free()
        ob.data.update()
        if triangles(ob) <= target:
            return dict(node=ob.name, before=before, after=triangles(ob), target=target, method="planar")
    inv = ob.matrix_world.inverted()
    local_hits = [inv @ h for h in plate_hits]
    pin = [
        v.index
        for v in ob.data.vertices
        if any((v.co - lh).length < 0.28 for lh in local_hits)
    ]
    if not pin or len(pin) >= len(ob.data.vertices):
        return safe_reduce(ob, target, False)
    vg = ob.vertex_groups.get("PlatePin")
    if vg:
        ob.vertex_groups.remove(vg)
    vg = ob.vertex_groups.new(name="PlatePin")
    vg.add(pin, 1.0, "REPLACE")
    mod = ob.modifiers.new("PlateBackingDecimate", "DECIMATE")
    mod.ratio = max(1e-3, min(1.0, target / max(1, before)))
    mod.use_collapse_triangulate = True
    mod.vertex_group = vg.name
    mod.invert_vertex_group = True
    mod.vertex_group_factor = 1000.0
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier=mod.name)
    ob.data.validate(clean_customdata=False)
    ob.data.update()
    vg2 = ob.vertex_groups.get("PlatePin")
    if vg2:
        ob.vertex_groups.remove(vg2)
    return dict(node=ob.name, before=before, after=triangles(ob), target=target, platePinned=len(pin))


def allocate_budget(
    cfg: dict[str, Any],
    level: int,
    cap: int,
    plate_backings: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Weld all meshes, reduce non-Body parts to targets, allocate remainder to Body, and enforce cap."""
    body = bpy.data.objects.get("Body")
    if body is None:
        raise ValueError("Scene is missing required Body mesh")

    backing_hits_by_obj: dict[str, list[Vector]] = {}
    for info in (plate_backings or {}).values():
        backing_hits_by_obj.setdefault(info["onto"], []).append(info["hitPos"])

    # Weld split GLB vertices first so boundary-preserving decimation sees true boundaries.
    welded_total = 0
    for ob in meshes():
        welded_total += weld_mesh(ob)

    # Protect material-zone boundaries on Body and exterior panels during protected collapse.
    shell_prefixes = ("Panel_", "HoodSkin", "TrunkSkin", "Box_Shell")
    for ob in meshes():
        if ob is body or ob.name.startswith(shell_prefixes):
            ob["_protectZones"] = True

    reductions = []
    for ob in list(meshes()):
        if ob is body:
            continue
        target, protect = target_for_part(ob, cfg, level)
        if ob.name in backing_hits_by_obj:
            floor_t = 120 if level == 1 else 64
            t_use = max(floor_t, target) if target is not None else floor_t
            if triangles(ob) > t_use:
                reductions.append(reduce_protecting_plates(ob, t_use, backing_hits_by_obj[ob.name]))
            continue
        if target is not None and triangles(ob) > target:
            reductions.append(safe_reduce(ob, target, protect))

    body_in = triangles(body)
    body_floor = min(8000, body_in) if level == 1 else min(1600, body_in)
    other = sum(triangles(o) for o in meshes() if o is not body)
    rest = cap - other - 12

    # If non-Body parts leave less than body_floor for Body, shave auxiliary/trim donors FIRST,
    # and only touch core exterior silhouette parts (panels, glass, wheels) if still short.
    protected_names = {"Body", "PlateFront", "PlateRear", "TaxiSignBase", "TaxiSign", "DestSign_LED"} | set(
        backing_hits_by_obj.keys()
    )
    core_prefixes = ("Panel_", "HoodSkin", "TrunkSkin", "Box_Shell", "Windscreen", "RearWindow", "Window_", "Glass_Quarter")

    def _is_core_part(ob: bpy.types.Object) -> bool:
        nm = ob.name
        if nm.startswith(core_prefixes):
            return True
        if nm.startswith("Wheel_") and ("Tyre" in nm or "Lip" in nm or "Rim" in nm):
            return True
        return False

    stalled: set[str] = set()
    if rest < body_floor:
        for pass_core in (False, True):
            for _ in range(96):
                other = sum(triangles(o) for o in meshes() if o is not body)
                rest = cap - other - 12
                if rest >= body_floor:
                    break
                min_t = 12 if level == 2 else (60 if pass_core else 12)
                donors = sorted(
                    (
                        o
                        for o in meshes()
                        if o is not body
                        and o.name not in protected_names
                        and o.name not in stalled
                        and (_is_core_part(o) == pass_core)
                        and triangles(o) > min_t
                    ),
                    key=triangles,
                    reverse=True,
                )
                if not donors:
                    break
                ob = donors[0]
                cur = triangles(ob)
                shrink = 0.80 if pass_core else 0.60
                nxt = max(min_t, int(cur * shrink))
                if nxt >= cur:
                    stalled.add(ob.name)
                    continue
                reductions.append(decimate_clean(ob, nxt, mat_seam_factor=2.0))
                if triangles(ob) >= cur:
                    stalled.add(ob.name)

    body_target = max(body_floor, cap - sum(triangles(o) for o in meshes() if o is not body) - 8)
    # Use clean QEM with gentle material-seam weighting on Body (prevents roof/quarter origami
    # collapse caused by hard-locking thousands of open-boundary/material-zone vertices).
    reductions.append(decimate_clean(body, body_target, mat_seam_factor=3.0 if level == 1 else 2.0))

    # Final hard cap enforcement: never shave Body below body_floor while auxiliary/other donors exist.
    stalled_final: set[str] = set()
    for _ in range(96):
        tot = total_triangles()
        if tot <= cap:
            break
        over = tot - cap
        if triangles(body) > body_floor + 4 and "Body" not in stalled_final:
            cur_b = triangles(body)
            nxt_b = max(body_floor, cur_b - over - 4)
            if nxt_b < cur_b:
                reductions.append(decimate_clean(body, nxt_b, mat_seam_factor=3.0 if level == 1 else 2.0))
                if triangles(body) >= cur_b:
                    stalled_final.add("Body")
                continue
        donors = sorted(
            (
                o
                for o in meshes()
                if o.name not in protected_names
                and o.name not in stalled_final
                and triangles(o) > 8
            ),
            key=lambda o: (0 if not _is_core_part(o) else 1, -triangles(o)),
        )
        if not donors:
            cur_b = triangles(body)
            reductions.append(decimate_clean(body, max(64, cur_b - over - 4), mat_seam_factor=0.0))
            break
        ob = donors[0]
        cur = triangles(ob)
        reductions.append(decimate_clean(ob, max(8, cur - max(over, int(cur * 0.25))), mat_seam_factor=0.0))
        if triangles(ob) >= cur:
            stalled_final.add(ob.name)

    # Clean up temporary private property so it never leaks into glTF extras.
    for ob in bpy.context.scene.objects:
        if "_protectZones" in ob:
            del ob["_protectZones"]

    final_total = total_triangles()
    final_body = triangles(body)
    if final_total > cap:
        top = sorted(((o.name, triangles(o)) for o in meshes()), key=lambda x: -x[1])[:12]
        raise ValueError(f"LOD{level} exceeded cap: {final_total} > {cap}; largest: {top}")
    if level == 1 and final_body < body_floor:
        top = sorted(((o.name, triangles(o)) for o in meshes() if o is not body), key=lambda x: -x[1])[:12]
        raise ValueError(f"LOD1 Body below {body_floor} tris floor: {final_body}; largest non-Body: {top}")

    return dict(
        weldedVertices=welded_total,
        bodyTriangles=final_body,
        totalTriangles=final_total,
        cap=cap,
        reducedParts=len(reductions),
    )


def rebuild_clean_normals(
    cfg: dict[str, Any],
    level: int,
    sharp_deg: float = 42.0,
) -> None:
    """Rebuild clean face-area-weighted smooth normals respecting sharp creases and material boundaries."""
    flat_prefixes = tuple(cfg.get("farFlatPrefixes") or ()) if level == 2 else ()
    rad = math.radians(sharp_deg)
    weighted_prefixes = ("Panel_", "HoodSkin", "TrunkSkin", "Box_Shell", "Bumper", "Windscreen", "RearWindow", "Window_", "Glass_")

    for ob in meshes():
        me = ob.data
        if len(me.polygons) == 0:
            continue
        if ob.name in ("PlateFront", "PlateRear") or (ob.name.startswith("Wheel_") and ob.name.endswith("_Face")):
            continue
        bpy.context.view_layer.objects.active = ob
        if me.has_custom_normals:
            try:
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
            except RuntimeError:
                pass
        if flat_prefixes and ob.name.startswith(flat_prefixes):
            me.polygons.foreach_set("use_smooth", [False] * len(me.polygons))
            me.update()
            continue

        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        if hasattr(me, "set_sharp_from_angle"):
            me.set_sharp_from_angle(angle=rad)
        bm = bmesh.new()
        bm.from_mesh(me)
        for e in bm.edges:
            if len(e.link_faces) == 2 and e.link_faces[0].material_index != e.link_faces[1].material_index:
                e.smooth = False
        bm.to_mesh(me)
        bm.free()
        me.update()

        # Face-area weighted normals eliminate shading gradients near narrow panel borders/seams.
        if ob.name == "Body" or ob.name.startswith(weighted_prefixes):
            try:
                mod = ob.modifiers.new("WeightedNormals", "WEIGHTED_NORMAL")
                mod.mode = "FACE_AREA"
                mod.weight = 50
                mod.keep_sharp = True
                bpy.context.view_layer.objects.active = ob
                bpy.ops.object.modifier_apply(modifier=mod.name)
            except RuntimeError:
                pass


def clamp_tyres_to_lod0_radii(corner_radii: dict[str, float]) -> dict[str, int]:
    """Pull any decimated tyre vertex bulging outside its LOD0 rolling radius back onto the radius."""
    moved: dict[str, int] = {}
    for c in ("FL", "FR", "RL", "RR"):
        spin = bpy.data.objects.get(f"Wheel_{c}_Spin") or bpy.data.objects.get(f"Wheel_{c}")
        if spin is None:
            continue
        radius = corner_radii[c]
        pivot = spin.matrix_world.translation.copy()
        axis = (spin.matrix_world.to_3x3() @ Vector((1.0, 0.0, 0.0))).normalized()
        for ob in [o for o in spin.children_recursive if o.type == "MESH" and _is_tyre_obj(o)]:
            mw = ob.matrix_world
            inv = mw.inverted()
            count = 0
            for v in ob.data.vertices:
                w = mw @ v.co
                d = w - pivot
                radial = d - axis * d.dot(axis)
                rl = radial.length
                if rl > radius:
                    v.co = inv @ (pivot + axis * d.dot(axis) + radial * (radius / rl))
                    count += 1
            if count:
                ob.data.update()
                moved[ob.name] = count
    return moved


def apply_tier_glass(cfg: dict[str, Any], level: int) -> dict[str, Any]:
    """Darken glass on LOD1/LOD2 so vehicles without full interiors look solid at mid/far distances."""
    base_spec = TIER_GLASS_LOD1 if level == 1 else TIER_GLASS_LOD2
    custom = cfg.get("tierGlass")
    spec = {**base_spec, **(custom if isinstance(custom, dict) else {})}
    applied: dict[str, Any] = {}
    for name, v in spec.items():
        mat = bpy.data.materials.get(name)
        if mat is None:
            continue
        mat.use_backface_culling = False
        mat.surface_render_method = "BLENDED"
        nt = getattr(mat, "node_tree", None)
        if nt:
            bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf is not None:
                for sock, val in (("Base Color", v["baseColor"]), ("Alpha", v["alpha"])):
                    inp = bsdf.inputs.get(sock)
                    if inp is not None:
                        for link in list(inp.links):
                            nt.links.remove(link)
                        inp.default_value = val
                rough = bsdf.inputs.get("Roughness")
                if rough is not None and not rough.is_linked:
                    rough.default_value = 0.04
        mat.diffuse_color = (*v["baseColor"][:3], v["alpha"])
        applied[name] = dict(alpha=v["alpha"])
    return applied


def reseat_plates(cfg: dict[str, Any], plate_backings: dict[str, dict[str, Any]] | None = None) -> dict[str, Any]:
    """Reseat PlateFront and PlateRear 3.5-7.5 mm proud of the final decimated surface straight behind them."""
    offset = max(0.0036, float(cfg.get("plateProudM", 0.0036)))
    most = 0.0075
    dg = bpy.context.evaluated_depsgraph_get()
    others = [
        o
        for o in meshes()
        if o.name.split(".")[0] not in ("PlateFront", "PlateRear") and not o.name.split(".")[0].endswith("_Lining")
    ]
    trees = [(o, BVHTree.FromObject(o, dg), o.matrix_world.inverted()) for o in others]
    r0 = max(4.5, float(cfg.get("lengthM", 5.0)) * 0.6 + 1.5)
    out: dict[str, Any] = {}

    for name, face in (("PlateFront", -1), ("PlateRear", 1)):
        p = bpy.data.objects.get(name)
        if p is None:
            out[name] = None
            continue
        bpy.context.view_layer.update()
        c = p.matrix_world.translation.copy()
        ray_dir_world = Vector((0.0, -float(face), 0.0))
        ref_y = (plate_backings or {}).get(name, {}).get("hitY")

        # Cast from outside the vehicle inward along Y at x = 0 and +/- 0.10 m to find outermost surface.
        best_y: dict[float, float] = {}
        for o, tree, inv in trees:
            inv3 = inv.to_3x3()
            local_dir = (inv3 @ ray_dir_world).normalized()
            for dx in (-0.10, 0.0, 0.10):
                origin = Vector((c.x + dx, float(face) * r0, c.z))
                hit = tree.ray_cast(inv @ origin, local_dir, 2.0 * r0)[0]
                if hit is not None:
                    wy = (o.matrix_world @ hit).y
                    if ref_y is not None and abs(wy - ref_y) > 0.12:
                        continue
                    if dx not in best_y or face * wy > face * best_y[dx]:
                        best_y[dx] = wy

        if 0.0 not in best_y:
            out[name] = dict(status="no-hit-near-lod0")
            continue

        centre_y = best_y[0.0]
        # Account for bumper curvature across plate width, while strictly clamping to [offset, most]
        # so the centre ray in check-skill-vehicle-glb.py ALWAYS lands in [3.0, 9.0] mm.
        edge_y = max((face * best_y[d] for d in (-0.10, 0.10) if d in best_y), default=face * centre_y)
        proud = min(most, max(offset, (edge_y - face * centre_y) + offset))
        target_y = centre_y + face * proud
        dy = target_y - c.y

        # Apply translation delta cleanly in world space (works whether parented or root).
        mw = p.matrix_world.copy()
        mw.translation.y += dy
        p.matrix_world = mw
        bpy.context.view_layer.update()

        # Verify using the exact check-skill-vehicle-glb.py raycast (from plate origin inward).
        c2 = p.matrix_world.translation.copy()
        nearest: tuple[float, str] | None = None
        for o, tree, inv in trees:
            local_dir = (inv.to_3x3() @ ray_dir_world).normalized()
            hit = tree.ray_cast(inv @ c2, local_dir, 1.0)[0]
            if hit is not None:
                d = (o.matrix_world @ hit - c2).length
                if nearest is None or d < nearest[0]:
                    nearest = (d, o.name)
        out[name] = dict(
            movedMm=round(dy * 1000.0, 2),
            proudMm=round(nearest[0] * 1000.0, 2) if nearest else None,
            onto=nearest[1] if nearest else None,
        )
    return out


def prune_empty_orphans() -> int:
    """Remove unused non-rig empties that have no mesh descendants."""
    removed = 0
    for ob in list(bpy.context.scene.objects):
        if ob.type != "EMPTY":
            continue
        if ob.name in RIG_EMPTY_EXACT or ob.name.startswith(RIG_EMPTY_PREFIXES):
            continue
        if any(c.type == "MESH" for c in ob.children_recursive):
            continue
        bpy.data.objects.remove(ob, do_unlink=True)
        removed += 1
    return removed


def build_one_tier(body: str, cfg: dict[str, Any], lod0_path: Path, out_path: Path, level: int, cap: int) -> dict[str, Any]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(lod0_path))
    bpy.context.scene["vehicleFrame"] = "lhd-v1"

    tris_in = total_triangles()
    meshes_in = len(meshes())

    sanitize_scene_materials()
    corner_radii = measure_lod0_wheel_radii(cfg)
    plate_backings = measure_plate_backings()
    plate_backing_names = {v["onto"] for v in plate_backings.values()}

    if level == 1:
        wheel_notes: Any = consolidate_wheel_rims_lod1()
        rim_note = rebuild_steering_rim(12, 4)
    else:
        wheel_notes = build_far_wheel_faces_lod2(body=body, segments=20)
        rim_note = None

    dropped = drop_parts(cfg, level, extra_keep=plate_backing_names)
    merged_lamps = consolidate_lamp_emitters_lod2() if level == 2 else 0

    # Strip hidden inner-wall VehicleInterior faces on exterior shells so decimation cannot poke them out,
    # and on LOD2 also strip tiny shutline-return VehicleVoid strips on moving painted panels & Glass_Sail backings.
    shell_set = {"Body", "HoodSkin", "TrunkSkin"} | {
        o.name for o in meshes() if o.name.startswith(("Panel_", "Glass_Sail"))
    }
    if level == 2 and cfg.get("farFlatPrefixes"):
        shell_set |= {o.name for o in meshes() if o.name.startswith(tuple(cfg["farFlatPrefixes"]))}
    inner_stripped = strip_inner_wall_faces(shell_set, level=level)

    alloc = allocate_budget(cfg, level, cap, plate_backings=plate_backings)
    rebuild_clean_normals(cfg, level)
    tyre_clamped = clamp_tyres_to_lod0_radii(corner_radii)
    glass_note = apply_tier_glass(cfg, level)
    plates_note = reseat_plates(cfg, plate_backings=plate_backings)
    orphans = prune_empty_orphans()

    # Final sanitize pass before export.
    sanitize_scene_materials()
    bpy.context.scene["vehicleFrame"] = "lhd-v1"

    bpy.ops.object.select_all(action="DESELECT")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_extras=True,
        export_tangents=False,
    )

    # Verify actual GLB on disk.
    raw = out_path.read_bytes()
    doc = json.loads(raw[20 : 20 + int.from_bytes(raw[12:16], "little")])
    acc = doc.get("accessors", [])
    mesh_tris = [
        sum(
            (acc[p["indices"]]["count"] if "indices" in p else acc[p["attributes"]["POSITION"]]["count"]) // 3
            for p in m.get("primitives", [])
        )
        for m in doc.get("meshes", [])
    ]
    glb_tris = sum(mesh_tris[n["mesh"]] for n in doc.get("nodes", []) if "mesh" in n)
    if glb_tris > cap:
        raise ValueError(f"{out_path.name}: exported GLB triangles {glb_tris} > cap {cap}")

    summary = dict(
        body=body,
        lod=level,
        file=out_path.name,
        trianglesIn=tris_in,
        meshesIn=meshes_in,
        meshesOut=len(meshes()),
        triangles=glb_tris,
        cap=cap,
        bytes=len(raw),
        sha256=hashlib.sha256(raw).hexdigest(),
        droppedCount=len(dropped),
        mergedLamps=merged_lamps,
        innerFacesStripped=inner_stripped,
        wheels=wheel_notes,
        steeringRim=rim_note,
        allocation=alloc,
        tyreClamped=tyre_clamped,
        tierGlass=glass_note,
        plates=plates_note,
        orphansPruned=orphans,
    )
    log(
        stage=f"lod{level}",
        file=out_path.name,
        triangles=glb_tris,
        bodyTriangles=alloc["bodyTriangles"],
        cap=cap,
        bytes=len(raw),
        plates=plates_note,
    )
    return summary


def main() -> int:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    bodies = _load_exporter_bodies()

    parser = argparse.ArgumentParser(description="Build LOD1 and LOD2 GLBs fresh from an enhanced LOD0 GLB.")
    parser.add_argument("--body", required=True, choices=sorted(bodies.keys()))
    parser.add_argument("--lod0", required=True, type=Path, help="Path to enhanced <body_id>-lod0.glb")
    parser.add_argument("--out-dir", required=True, type=Path, help="Output directory for <body_id>-lod1.glb and -lod2.glb")
    parser.add_argument("--only", choices=("lod1", "lod2"), default=None, help="Build only one LOD tier")
    parser.add_argument("--lod1-cap", type=int, default=22000)
    parser.add_argument("--lod2-cap", type=int, default=6000)
    parser.add_argument("--report", type=Path, default=None, help="Optional JSON summary output path")
    args = parser.parse_args(argv)

    lod0_path = args.lod0.resolve()
    if not lod0_path.is_file():
        raise FileNotFoundError(f"LOD0 GLB not found: {lod0_path}")

    out_dir = args.out_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    cfg = bodies[args.body]

    levels = [1, 2] if args.only is None else ([1] if args.only == "lod1" else [2])
    caps = {1: args.lod1_cap, 2: args.lod2_cap}
    results = []
    for lv in levels:
        out_path = out_dir / f"{args.body}-lod{lv}.glb"
        results.append(build_one_tier(args.body, cfg, lod0_path, out_path, lv, caps[lv]))

    if args.report is not None:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(dict(body=args.body, lod0=str(lod0_path), lods=results), indent=2) + "\n")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
