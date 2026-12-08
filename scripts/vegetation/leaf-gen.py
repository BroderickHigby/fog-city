"""Procedural leaf texture generator: one leaf blade's maps from botanical descriptors.

No scan, photo or download goes in. Each species is a record of the descriptors a
flora uses (outline, base, tip, margin teeth, lobing, venation, colour of each face,
thickness, gloss, indumentum, the pests it carries in a city); the generator turns that
record into per-leaf maps. Every map shares one UV frame: x across the blade, y along
the midrib toward the tip, image row 0 = the tip end.

Maps, per species and variant (`<species>_<v>_*`):

  * `_albedo.png`        sRGB, alpha = blade coverage (true-distance anti-aliased, cut
                         at 0.5 by the game's alpha test): upper (adaxial) face.
  * `_normal.png`        linear, OpenGL tangent frame (x across, y toward the tip):
                         upper-face relief in physical units (sunken vein channels, the
                         blade's dome where the species carries one in the normal map,
                         a revolute margin falling outward, spines bent down with it).
  * `_trans.png`         sRGB diffuse transmission colour (LOPEX93 band ratios; veins
                         pass more light through less pigment but lose it through their
                         thickness; dead tissue dark brown; felt, soot and dust absorb).
  * `_rough.png`         linear grey: GGX roughness of the upper face, including dust,
                         sooty mould and the slope variance of relief too fine to keep.
  * `_height.png`        16-bit linear grey: the blade's dome (a membrane over the
                         outline), normalised to 1 at its peak; stats.json `cup` gives
                         its sign, sagitta in mm and a fitted paraboloid for a card baker.
  * `_albedo_lower.png`  sRGB, same alpha: lower (abaxial) face colour, indumentum.
  * `_rough_lower.png`   linear grey: roughness of the lower face.
  * `_normal_lower.png`  linear, same tangent frame and encoding as `_normal.png`: the
                         lower face's relief (raised veins) written as the height of the
                         lower surface along the UPPER normal (+z), i.e. a thin sheet
                         seen through from above. A renderer that flips the whole shading
                         normal on back faces (Cycles, most two-sided shaders) uses it as is.
  Species whose two faces are alike (isobilateral adult Eucalyptus) get no lower maps;
  stats.json says `lower_shares_upper`.

Plus `stats.json` (Oklab statistics of each face and of the transmission, T/A band ratios
against the LOPEX target, back-lit vein contrast p95/median against its target and the
vein hierarchy against light (secondaries over the open lamina, the net's own p95), the
open lamina's chroma against the species colour, mip-3 edge bleed, normal length after
box mips, damage / dust / soot / wax wear cover, the mould's mirror symmetry about the
midrib, silhouette symmetry, the dome's paraboloid fit, the valley oak's length / width) and review sheets (`sheet.png`: v0 front, v1 front,
v0 back-lit, v0 normal, v0 lower face, v0 at 32 px) and `closeup_<species>.png` (a crude
numpy front-lit preview, not a render; judge the maps with leaf-preview.py).

Method, in order:

  1. Outline. Pinnate blades: two margin curves offset from a bowed or falcate midrib,
     superellipse base and tip, an acumen that continues the body's flanks, a base
     decurrent into the petiole, per-side width, oblique bases and three-octave margin
     irregularity. Coast live oak: spinose teeth spaced by a gamma renewal process,
     sized by a lognormal with a distal trend, a share reduced to bare spinules, some
     leaves subentire below, flanks joined by a p-norm union (filleted sinuses), cone
     awns rooted on the drawn edge. Plane: a rounded polygon of broad acute lobes whose
     flanks are sinuate, 2-6 coarse teeth where secondaries meet the margin, basal lobes
     spreading. Valley oak: an SDF of radiating obovate lobes with blunt, irregular ends,
     sized by the clearance to their neighbours, lobules, each sinus cut to its own
     depth; outlines that are not obovate or that enclose a hole are redrawn. Ginkgo: a
     fan with an undulate-crenate margin at vein pitch, splits, a variable notch. Every
     outline is resampled at 0.4 px and gets an exact scanline fill, a true Euclidean
     distance (jump flood plus exact projection) and a margin frame; alpha anti-aliases
     on that distance, every piece not joined to the blade is dropped, and a rolled edge
     (its width and angle wandering along the margin) pulls the projected outline in.
     Each species' variants are drawn in different leaf classes.
  2. Petiole: tapered from the blade join (no seam: colour, relief and the midrib run
     on into it), swollen at the stem end where the species has a pulvinus, bent, cut
     flat, striated and darker toward the abscission end; flattened and twisted on adult
     Eucalyptus.
  3. Veins (Ellis et al. 2009, Manual of Leaf Architecture): secondaries evaluated vein
     by vein with irregular spacing, angle, strength and a gentle sinuous course, tapering
     toward the margin; craspedodromous (aimed at tooth apices), brochidodromous festoons
     drawn by gradient-normalised distance, Myrtaceae intramarginal veins at a constant
     inset; plane primaries filleted at the junction, basal ones branching from the
     laterals; valley-oak secondaries forking into lobules, weaker veins toward sinuses.
     Tertiaries: percurrent rungs that join both secondaries (irregular spacing, forks,
     flares), or a reticulate net bounded by the secondaries (per-gap cells, bowed sides,
     per-edge strength); a quaternary areole net nested in it, with freely ending
     veinlets. Every line is band-limited by its size in texels.
  4. Damage and ageing: necrosis from the margin (lobe apices first) between the veins,
     whole lesions attached to the edge with a dark front and a chlorotic band; clustered
     scalloped chewing bites of heavy-tailed size and holes that leave ragged strips
     along the larger veins, with callus rims and chlorotic halos; clustered, vein-
     delimited fungal spots with fruiting bodies of uneven size; species pests (oakworm
     skeleton windows that keep the vein net, anthracnose, lace-bug areole flecks,
     snout-beetle trails, thrips flecks in a midrib fold, axil tufts); dust as a near-
     continuous film heaviest in grooves, at the base and at coffee-ring tidelines,
     washed toward the tip; clumped tyre and brake specks; sooty mould as a feathered
     density film pooled on the downhill flank and toward the tip, with a spatter of
     drops and flaking.
  5. The cuticle's wax: a residual glaucous bloom in sheltered grooves, wax worn at the
     margin, apex, base and in rubbed patches (more on old leaves), abrasion arcs from
     neighbouring leaves; its roughness varies across the blade at 0.5-5 mm.
  6. Relief in millimetres (heights per species, slopes per mm, so independent of the
     output size): vein channels as Gaussian swales no deeper than the lamina allows and
     smoothed by the tissue over them, areole pillows on thin blades only, costal
     puckering, broad undulation, millimetre waviness and a fine cuticle peel that break
     a highlight up, the cartilaginous rim, sunken lesions, the membrane dome (oak), a
     margin roll capped at 40 deg; relief faded out of the normal map below its texel
     size is folded into roughness.
  7. Colour in Oklab from the species' linear albedo, shifted per leaf class (young
     flush per species, sun, shade, old) and capped at the LOPEX93 luminance ceiling;
     the variation within a blade follows its anatomy (per-panel offsets between the
     secondaries, vein clearing, a sun-side gradient), with transmission following the
     same pigment.
  8. Mip safety: push-pull fill of every map into the cut-away border.

numpy only (the pinned Blender's Python has it):

    <Blender.app>/Contents/Resources/4.5/python/bin/python3.11 \\
        scripts/vegetation/leaf-gen.py --out <dir> [--size 1024] [--variants 2] [--species k ..] \\
        [--cup-in-geometry]

--cup-in-geometry is for a card baker that bends the card by the fitted paraboloid: the
normal map then carries only the dome's residual (margin, base and teeth curl).

Output is deterministic: each species/variant draws from its own seed, so a subset run
gives the same leaves as a full run.

Sources (species facts are cited next to each record): Jepson eFlora; Calflora; Prigge &
Gibson, Flora of the Santa Monica Mountains (Q. agrifolia); Trees and Shrubs Online; NCSU
Extension plant toolbox; SelecTree; RHS; Go Botany; Flora of North America (Magnoliaceae,
Ginkgoaceae); Flora of China; PlantNET NSW; VicFlora; EUCLID; NZPCN; Landcare NZ; NParks;
UC IPM Pest Notes (sooty mould 74108, anthracnose 7420, lace bugs 7428, oakworm);
Ellis et al. 2009 (leaf architecture); Hosgood et al. 1995 (LOPEX93); Vogelmann 1993 and
Jacquemoud & Ustin 2019 (leaf optics); Terashima 1992 and Karabourniotis et al. 2000
(heterobaric leaves); Barthlott et al. 1998, Neinhuis & Barthlott 1998, Holmes & Keiller
2002 and van Gardingen, Grace & Jeffree 1991 (epicuticular wax, its erosion and abrasion);
Saebo et al. 2012 and Popek et al. 2013 (particulate matter on urban leaves); Hunter et al.
2011 (Eucalyptus leaf spots); Witkowski & Lamont 1991 (leaf thickness); Givnish 1988 (sun
and shade leaves).

Leaf colours are linear sRGB, the same modelling values `bake-twig-cards.py` uses for the
shared species (bounded by the X-Rite ColorChecker foliage patch and LOPEX93 reflectance);
the added species use the same method. They are modelling values, not measurements, and
every new colour below says what bounds it.
"""

import argparse
import json
import math
import os
import struct
import time
import warnings
import zlib

import numpy as np

warnings.filterwarnings("ignore", message=".*encountered in matmul")  # spurious BLAS warnings on macOS

VERSION = "leaf-gen-v3"
SEED = 1729

# LOPEX93 (Hosgood et al. 1995): transmittance over reflectance in the display bands of
# fresh mesophytic broadleaves; the same numbers as eo-render props_leaf_pbr.wgsl LP_T_OVER_R.
T_OVER_R = np.array([0.8, 0.95, 0.35])
# props_leaf_pbr.wgsl LP_T_MM: transmission falls by e per 0.5 mm of tissue past the blade.
T_MM = 0.5
# Vein tissue (xylem, bundle sheath, collenchyma) holds little chlorophyll and mostly
# scatters (Vogelmann 1993, Annu. Rev. Plant Physiol. 44:231; Jacquemoud & Ustin 2019,
# Leaf Optical Properties, ch. 3): its extra thickness is attenuated over a longer path
# than chlorophyll-bearing mesophyll. Modelling value: e per 2 mm.
T_VEIN_MM = 2.0
# Transmitted colour through vein tissue: carotenoids and lignin absorb blue, so veins
# glow amber against the lamina (same references). Modelling factor on (R, G, B).
VEIN_T_TINT = np.array([1.15, 1.0, 0.55])

# Modelling colours (linear sRGB). Dried and dead leaf tissue: inside the LOPEX93
# dried-leaf reflectance range (about 0.03-0.25 across 450-650 nm).
NECRO_TAN = (0.13, 0.085, 0.045)
NECRO_GREY = (0.17, 0.13, 0.09)      # bleached, sun-dried interior of an old lesion
NECRO_RIM = (0.035, 0.022, 0.012)    # dark advancing front of a scorch lesion
WOUND = (0.045, 0.028, 0.014)        # callus / necrotic rim round a chewed edge
SPOT_CENTRE = (0.12, 0.09, 0.055)
SPOT_RIM = (0.05, 0.025, 0.02)       # purple-brown fungal spot margin
CHLOROSIS = (0.20, 0.17, 0.035)      # the r0 yellow, chlorotic but living tissue
SKELETON = (0.16, 0.13, 0.08)        # emptied epidermis window over eaten mesophyll
# Road dust: weathered asphalt fines darkened by tyre and brake wear particles, a grey-
# brown of about 7 % reflectance (aged asphalt 0.08-0.12, concrete 0.25-0.35; the mix on
# SF street trees is mostly the former, plus black carbon). Modelling value at the dark
# end of that range: lighter dust lifts R and B and greys the blade (C1 of the r2 review).
DUST = (0.075, 0.068, 0.055)
# Sooty mould (Capnodium etc. on honeydew, UC IPM Sooty mold): near-black, slightly warm
# where dense; a thin film is olive-grey (modelling value, inside the LOPEX93 dried-leaf
# range).
SOOT = (0.020, 0.019, 0.017)
SOOT_THIN = (0.050, 0.050, 0.040)
FRASS = (0.020, 0.018, 0.015)        # lace-bug frass, dried black spots (Forest Research UK)
AWN_STRAW = (0.15, 0.11, 0.065)      # straw to yellow-brown oak spine (dried, lignified tissue)

# ---------------------------------------------------------------------------
# species descriptors
# ---------------------------------------------------------------------------
# Units: leaf units, the blade's length = 1 for pinnate leaves (base 0, tip 1); L_mm is
# millimetres per leaf unit (a mid-range blade from the cited flora; a modelling value).
# Outline (pinnate): W half width, p widest point, base_se / tip_se = superellipse end
#   exponents (a, b): f(u) = (1 - (1 - u)^a)^(1/b), b = 1 cuneate, 2 rounded, 4 truncate,
#   < 1 attenuate; acumen = its length (its half width continues the body's), ac_g =
#   range of its flank exponent (> 1 concave, acuminate; < 1 blunt); r_tip tip radius;
#   lw / p_rng = the blade's length / width and widest point allowed by the cited flora
#   (modelling bounds: within one crown L/W varies by 10-20 % CV, Givnish 1988, not by
#   the +-40 % a free width and widest-point draw gives); tip_loss: a narrow acumen that
#   is lost whole when damaged rather than notched.
# sec: (count per side, angle to the midrib in degrees, arch toward the tip near the
#   margin as a share of W); dang: how much more acute the upper secondaries are (deg).
# loop: "festoon" (brochidodromous arches), "intramarginal" (Myrtaceae), "craspedo".
# tert: "percurrent" (rung_mm spacing) or "reticulate" (tert_mm mesh); areole_mm.
# w1_mm: midrib half width at the base. relief: d1/d2/d3 depth of midrib, secondary and
#   tertiary channels on the upper face (mm, sunken), lf low-frequency undulation (mm),
#   costal interveinal relief (mm: puckering on thin blades, low cushions between flush or
#   impressed veins on coriaceous ones, Ellis et al. 2009), rim cartilaginous margin ridge
#   (mm), hf areole pillow share; lower: raised B1/B2 on the lower face. Depth goes with
#   width (Ellis et al. 2009 vein-order hierarchy).
# form: revolute (deg, band as a share of W, optional cap in mm), undulate (deg), bend (deg,
#   tooth up/down), dome_n (share of the membrane dome drawn into the normal map); cup:
#   (sign, sagitta as a share of the width) of the blade's dome (+1 convex, edges down),
#   exported for a card baker as `_height.png` and a fitted paraboloid in stats.json.
# young: Oklab (dL, dhue deg, chroma x) of a new flush leaf when it differs from the
#   default yellow-green flush; deciduous: True for the three deciduous species (class odds).
# colour: upper / lower linear albedo, rough, rough_lower, thick 0..1, t_scale (leaf
#   transmission against a thin mesophytic leaf, = bake-twig-cards.py), vw = vein colour
#   weight (midrib, secondary, tertiary), pet_col petiole, hair = (colour, density) of the
#   lower-face indumentum, dust / soot loads 0..1, glands = (density, visibility) of
#   pellucid oil dots, age / damage 0..1, pests: damage generators.
# lam_mm: lamina thickness away from the veins (modelling values bounded by Witkowski &
#   Lamont 1991, Oecologia 88:486, and the floras' "thin" / "coriaceous"): an upper-face
#   vein channel is a shallow swale, never deeper than a fraction of it.
# bloom: share of a residual epicuticular wax haze (glaucous crystalloids, Barthlott et
#   al. 1998, Bot. J. Linn. Soc. 126:237; they raise visible reflectance and scatter
#   diffusely, Holmes & Keiller 2002, Plant Cell Environ. 25:85), kept in sheltered spots
#   and rubbed off at the margin; heterobaric: bundle-sheath extensions carry light to
#   the upper face, so the minor veins glow back-lit (Terashima 1992, Photosynth. Res.
#   31:195; Karabourniotis et al. 2000, Plant Cell Environ. 23:423, Quercus coccifera).
SPECIES = [
    # Platanus x hispanica. Trees and Shrubs Online: 3-5(-7) lobes, variably deep, with
    # variable secondary toothing, lobes rarely entire. NCSU: 6-7 in leaves, margins coarse-
    # toothed or entire, petiole 2-4 in, hollow swollen base over the bud. Go Botany
    # (P. hybrida): base truncate or cordate. Basal actinodromous primaries, craspedodromous
    # secondaries, percurrent tertiaries (Ellis et al. 2009). Lower face paler, hairy along
    # the veins when young. Lace bug and anthracnose: UC IPM, Forest Research UK.
    {"key": "london-plane", "latin": "Platanus x hispanica", "type": "palmate", "L_mm": 200,
     # sinus = depth class by leaf class (sun deeply, shade shallowly lobed; modelling
     # ranges for the "variably deep" lobing of one crown); basal lobes small, toothed,
     # spreading outward to slightly down from a cuneate, truncate or cordate base
     "lobes": {"centre": 0.78, "lateral": (0.70, 1.02), "basal": (0.28, (1.55, 1.85)),
               "sinus": {"sun": (0.5, 0.62), "shade": (0.75, 0.88), "other": (0.62, 0.75)},
               "teeth": (2, 6), "tooth_amp": (0.03, 0.06)},
     "sec": (7, 50.0, 0.0), "tert": "percurrent", "rung_mm": 3.5, "areole_mm": 0.9,
     "w1_mm": 1.2, "relief": {"d1": 0.25, "d2": 0.10, "d3": 0.03, "lf": 0.0, "costal": 0.14,
                              "rim": 0.0, "B1": 0.6, "B2": 0.22},
     "form": {"revolute": (4.0, 0.02), "undulate": 3.0, "cup": (-1, 0.03)},
     "upper": (0.078, 0.114, 0.040), "lower": (0.112, 0.152, 0.074), "rough": 0.62, "rough_lower": 0.78,
     "thick": 0.3, "t_scale": 1.0, "vw": (1.0, 0.6, 0.25), "pet_col": (0.10, 0.095, 0.055),
     "hair": ((0.16, 0.16, 0.12), 0.25), "dust": 0.75, "soot": 0.03, "glands": None,
     "age": 0.35, "damage": 0.25, "pests": ["chew", "vein_blotch", "stipple", "frass"],
     "petiole": (0.35, 0.010, 0.6), "pet_bend": 0.10, "deciduous": True,
     "lam_mm": 0.18, "bloom": 0.0, "heterobaric": True},
    # Tristaniopsis laurina: leaves narrow-elliptic to lanceolate, 5-12 cm, apex acute to
    # acuminate, base attenuate (PlantNET NSW flora); Myrtaceae: secondaries close, joining
    # an intramarginal vein; oil dots (modelling visibility, check against a flora).
    {"key": "water-gum", "latin": "Tristaniopsis laurina", "type": "pinnate", "L_mm": 90,
     "W": 0.14, "p": 0.52, "lw": (3.2, 5.0), "p_rng": (0.50, 0.66), "base_se": (2.0, 0.85), "tip_se": (2.0, 1.0), "acumen": 0.06,
     "r_tip": 0.003, "sec": (22, 62.0, 0.30), "dang": 12.0, "loop": "intramarginal", "im_mm": 1.2, "inter": True,
     "tert": "reticulate", "tert_mm": 2.0, "areole_mm": 0.7,
     "w1_mm": 0.6, "relief": {"d1": 0.12, "d2": 0.03, "d3": 0.01, "lf": 0.25, "costal": 0.0,
                              "rim": 0.0, "B1": 0.30, "B2": 0.06},
     "form": {"revolute": (8.0, 0.02), "undulate": 3.0, "cup": (1, 0.04)},
     "upper": (0.052, 0.085, 0.036), "lower": (0.085, 0.122, 0.064), "rough": 0.38, "rough_lower": 0.55,
     "thick": 0.5, "t_scale": 0.75, "vw": (1.0, 0.45, 0.08), "pet_col": (0.085, 0.08, 0.05),
     "hair": None, "dust": 0.35, "soot": 0.05, "glands": (0.6, 0.35),
     "age": 0.15, "damage": 0.10, "pests": ["chew"], "petiole": (0.05, 0.007, 0.0),
     "lam_mm": 0.30, "bloom": 0.15, "tip_loss": True},
    # Metrosideros excelsa (NZPCN): leaves 5-10 cm, elliptic to oblong, apex acute or
    # obtuse, leathery; upper glossy dark green, lower densely white tomentose ("paler
    # below, mainly due to thick layer of grey-white hairs", petiole hairy: Landcare NZ
    # Myrtaceae key); oil glands not readily visible.
    {"key": "nz-christmas-tree", "latin": "Metrosideros excelsa", "type": "pinnate", "L_mm": 75,
     "W": 0.25, "p": 0.50, "lw": (1.8, 2.6), "p_rng": (0.45, 0.58), "base_se": (2.2, 1.15), "tip_se": (2.2, 1.7), "acumen": None,
     "r_tip": 0.006, "sec": (13, 58.0, 0.35), "dang": 10.0, "loop": "intramarginal", "im_mm": 1.3,
     "tert": "reticulate", "tert_mm": 2.5, "areole_mm": 0.8,
     # veins obscure above (NZPCN): shallow channels between low cushions
     "w1_mm": 0.8, "relief": {"d1": 0.15, "d2": 0.015, "d3": 0.008, "lf": 0.35, "costal": 0.02,
                              "rim": 0.04, "B1": 0.45, "B2": 0.05},
     "form": {"revolute": (20.0, 0.03), "undulate": 4.0, "cup": (1, 0.06)},
     "upper": (0.049, 0.080, 0.036), "lower": (0.300, 0.310, 0.262), "rough": 0.32, "rough_lower": 0.90,
     "thick": 0.7, "t_scale": 0.55, "vw": (1.0, 0.28, 0.06), "pet_col": (0.20, 0.20, 0.17),
     "hair": ((0.300, 0.310, 0.262), 1.0), "dust": 0.45, "soot": 0.05, "glands": (0.3, 0.1),
     "age": 0.20, "damage": 0.10, "pests": ["chew"], "petiole": (0.10, 0.012, 0.0),
     # new growth silvery-tomentose (NZPCN): paler, greyer flush (modelling value)
     "young": (0.04, 0.0, 0.6), "lam_mm": 0.45, "bloom": 0.10},
    # Ficus microcarpa: blades 4-10 cm, elliptic to obovate, tips blunt or scarcely
    # pointed (NParks), margin sinuate (Australian Tropical Rainforest Plants);
    # brochidodromous, tertiaries scalariform to reticulate (Leiden thesis, Flora
    # Malesiana). Cuban laurel thrips galls fold the blade along the midrib and leave
    # reddish-purple scars; honeydew and sooty mould (UC IPM).
    {"key": "indian-laurel-fig", "latin": "Ficus microcarpa", "type": "pinnate", "L_mm": 70,
     "W": 0.23, "p": 0.52, "lw": (1.7, 2.5), "p_rng": (0.50, 0.62), "base_se": (2.0, 1.1), "tip_se": (2.0, 1.35), "acumen": 0.03,
     "ac_clip": (0.015, 0.03), "ac_g": (0.8, 1.1), "r_tip": 0.010, "w2_share": 0.22, "sec": (8, 60.0, 0.45), "dang": 10.0, "loop": "festoon", "inter": True,
     "tert": "percurrent", "rung_mm": 2.0, "areole_mm": 0.7,
     "w1_mm": 0.75, "relief": {"d1": 0.15, "d2": 0.04, "d3": 0.012, "lf": 0.50, "costal": 0.02,
                               "rim": 0.0, "B1": 0.40, "B2": 0.10},
     "form": {"revolute": (10.0, 0.02), "undulate": 6.0, "cup": (1, 0.05)},
     "upper": (0.044, 0.075, 0.030), "lower": (0.075, 0.115, 0.050), "rough": 0.24, "rough_lower": 0.50,
     "thick": 0.6, "t_scale": 0.70, "vw": (1.0, 0.30, 0.08), "pet_col": (0.075, 0.085, 0.045),
     "hair": None, "dust": 0.30, "soot": 0.35, "glands": None,
     "age": 0.15, "damage": 0.15, "pests": ["chew", "gall_scar"], "petiole": (0.12, 0.009, 0.0),
     # new leaves pale bronze-pink (NParks Flora & Fauna Web): modelling shift
     "young": (0.03, -25.0, 0.9), "lam_mm": 0.40, "bloom": 0.10},
    # Lophostemon confertus: leaves 8-15 cm, elliptic, base attenuate, apex acute to
    # acuminate; intramarginal vein; "oil dots numerous but scarcely visible" (PlantNET NSW).
    {"key": "brisbane-box", "latin": "Lophostemon confertus", "type": "pinnate", "L_mm": 110,
     "W": 0.20, "p": 0.55, "lw": (2.5, 3.4), "p_rng": (0.45, 0.60), "base_se": (2.0, 0.9), "tip_se": (2.0, 1.1), "acumen": 0.05,
     "r_tip": 0.004, "sec": (14, 55.0, 0.35), "dang": 12.0, "loop": "intramarginal", "im_mm": 1.5,
     "tert": "reticulate", "tert_mm": 2.5, "areole_mm": 0.8,
     "w1_mm": 0.9, "relief": {"d1": 0.15, "d2": 0.04, "d3": 0.012, "lf": 0.30, "costal": 0.02,
                              "rim": 0.0, "B1": 0.40, "B2": 0.08},
     "form": {"revolute": (8.0, 0.02), "undulate": 3.0, "cup": (1, 0.04)},
     "upper": (0.056, 0.091, 0.037), "lower": (0.090, 0.135, 0.070), "rough": 0.40, "rough_lower": 0.58,
     "thick": 0.6, "t_scale": 0.70, "vw": (1.0, 0.30, 0.08), "pet_col": (0.12, 0.085, 0.055),
     "hair": ((0.13, 0.15, 0.10), 0.2), "dust": 0.50, "soot": 0.05, "glands": (0.6, 0.12),
     "age": 0.25, "damage": 0.15, "pests": ["chew"], "petiole": (0.10, 0.009, 0.0),
     "lam_mm": 0.35, "bloom": 0.20},
    # Magnolia grandiflora (NCSU): leaves ovate to elliptic, apex acute, base cuneate,
    # "stiffly coriaceous"; VT Dendrology: "very thick almost plastic-like, waxy/shiny",
    # paler with rusty fuzz below (FNA: usually rusty tomentose beneath); brochidodrome
    # (UF/IFAS) with intersecondaries. Undulate margin is a modelling assumption.
    {"key": "southern-magnolia", "latin": "Magnolia grandiflora", "type": "pinnate", "L_mm": 170,
     "W": 0.22, "p": 0.50, "lw": (1.8, 2.6), "p_rng": (0.48, 0.62), "p_alt": (0.3, 0.56, 0.62), "base_se": (2.0, 1.0), "tip_se": (2.0, 1.25), "acumen": None,
     "r_tip": 0.008, "sec": (12, 60.0, 0.40), "dang": 12.0, "loop": "festoon", "inter": True,
     "tert": "reticulate", "tert_mm": 3.5, "areole_mm": 0.9,
     "w1_mm": 1.5, "relief": {"d1": 0.25, "d2": 0.06, "d3": 0.015, "lf": 0.55, "costal": 0.03,
                              "rim": 0.05, "B1": 0.8, "B2": 0.30},
     "form": {"revolute": (25.0, 0.03), "undulate": 12.0, "cup": (1, 0.05)},
     "upper": (0.036, 0.064, 0.027), "lower": (0.120, 0.075, 0.040), "rough": 0.20, "rough_lower": 0.88,
     "thick": 0.8, "t_scale": 0.45, "vw": (1.0, 0.30, 0.08), "pet_col": (0.11, 0.075, 0.045),
     "hair": ((0.120, 0.075, 0.040), 0.9), "dust": 0.30, "soot": 0.30, "glands": None,
     "age": 0.20, "damage": 0.10, "pests": ["chew"], "petiole": (0.10, 0.012, 0.0),
     # young leaves rusty-tomentose on both faces (FNA Magnoliaceae): a rust flush
     "young": (0.02, -20.0, 0.9), "lam_mm": 0.50, "bloom": 0.15},
    # Quercus agrifolia (Prigge & Gibson, UCLA Santa Monica Mountains flora): blade oblong
    # or broadly elliptic to roundish, (15-)25-75 x (10-)15-45 mm, typically strongly
    # cupped, truncate or broadly tapered to rounded at base and sometimes oblique,
    # spinose-serrate, acute with a hard point at the tip; petiole subcylindric 4-15 mm.
    # Trees and Shrubs Online: leathery, distinctly convex, up to 24 awns. Lower face
    # glabrous except hair-tufted vein axils (Jepson key). California oakworm young larvae
    # skeletonize, older ones chew through (UC IPM).
    {"key": "coast-live-oak", "latin": "Quercus agrifolia", "type": "pinnate", "L_mm": 45,
     "W": 0.31, "p": 0.45, "lw": (1.2, 2.0), "p_rng": (0.35, 0.55), "base_se": (2.0, 1.27), "base_b": (1.15, 1.4), "obl_max": 0.06,
     "tip_se": (2.0, 1.15), "acumen": None,
     "r_tip": 0.004, "sec": (6, 48.0, 0.15), "dang": 6.0, "loop": "craspedo",
     # low, broad, mucronate teeth, irregular in spacing and size, many reduced to a bare
     # spinule, larger distally, often subentire in the lower third (Prigge & Gibson;
     # Jepson eFlora: margin entire to spiny-toothed); the margin between teeth straight
     # to slightly concave, apical flanks sloping (no ratchet); the spines stiff, straw-
     # coloured, leaning toward the apex
     "teeth": {"n": (6, 12), "amp": 0.08, "lean": 30.0, "awn": (0.016, 0.032), "r0": 0.0042,
               "entire_share": 0.08, "nsec": (4, 8), "gap_k": 4.0, "re": (1.15, 1.3), "fe": 1.8,
               "a_sigma": 0.55, "wd": (0.55, 0.85), "spinule_share": 0.20, "subentire_share": 0.30},
     "tert": "percurrent", "rung_mm": 1.4, "areole_mm": 0.45,
     "w1_mm": 0.32, "relief": {"d1": 0.15, "d2": 0.05, "d3": 0.010, "lf": 0.15, "costal": 0.04,
                               "rim": 0.06, "B1": 0.35, "B2": 0.12},
     # strongly convex, the margin turned down over about a millimetre (Trees and Shrubs
     # Online "distinctly convex"): a soft fall-off, not a black rim
     "form": {"revolute": (26.0, 0.08, 1.2), "undulate": 0.0, "bend": 15.0, "dome_n": 1.0,
              "cup": (1, 0.10)},
     "upper": (0.040, 0.068, 0.028), "lower": (0.085, 0.105, 0.060), "rough": 0.30, "rough_lower": 0.52,
     "thick": 0.7, "t_scale": 0.55, "vw": (1.0, 0.45, 0.10), "pet_col": (0.065, 0.065, 0.035),
     "hair": ((0.10, 0.075, 0.045), 0.0), "dust": 0.55, "soot": 0.05, "glands": None,
     "age": 0.30, "damage": 0.20, "pests": ["chew", "skeleton", "spots", "tufts"],
     "petiole": (0.15, 0.012, 0.0), "lam_mm": 0.35, "bloom": 0.20, "heterobaric": True},
    # Quercus lobata (Trees and Shrubs Online): leaves oval or obovate, tapered at the
    # base, rounded or blunt at the apex, four or five rounded lobes each side (Jepson:
    # deeply 7-11 lobed, lobes rounded), dull green, finely hairy beneath.
    {"key": "valley-oak", "latin": "Quercus lobata", "type": "lobed", "L_mm": 75,
     # 3-5 lobes a side and a terminal lobe (Jepson: deeply 7-11 lobed)
     # lobing depth by leaf class: sun leaves deeply lobed, shade leaves less so (Givnish
     # 1988; modelling ranges)
     "W": 0.30, "p": 0.62, "lobing": {"n": (3, 6), "depth": {"sun": (0.6, 0.8), "shade": (0.35, 0.5),
                                                          "other": (0.5, 0.65)}},
     "sec": (5, 52.0, 0.0), "tert": "percurrent", "rung_mm": 2.2, "areole_mm": 0.6,
     # upper face dull, minutely pubescent, areoles faint (Jepson): half-height pillows
     "w1_mm": 0.55, "relief": {"d1": 0.20, "d2": 0.08, "d3": 0.03, "lf": 0.0, "costal": 0.07,
                               "rim": 0.0, "B1": 0.5, "B2": 0.18, "hf": 0.5},
     "form": {"revolute": (3.0, 0.02), "undulate": 4.0, "cup": (-1, 0.02)},
     "upper": (0.070, 0.100, 0.040), "lower": (0.115, 0.140, 0.080), "rough": 0.70, "rough_lower": 0.85,
     "thick": 0.35, "t_scale": 0.85, "vw": (1.0, 0.6, 0.25), "pet_col": (0.11, 0.10, 0.055),
     "hair": ((0.15, 0.16, 0.12), 0.4), "dust": 0.80, "soot": 0.03, "glands": None,
     "age": 0.45, "damage": 0.30, "pests": ["chew", "skeleton", "spots"], "petiole": (0.08, 0.009, 0.0),
     "deciduous": True, "lam_mm": 0.20, "bloom": 0.0, "heterobaric": True},
    # Ginkgo biloba: fan-shaped, two-lobed, dichotomously veined, smooth (NCSU); blades
    # mostly 1.5 times wider than long, apices cleft to truncate (FNA-style treatment);
    # great range of lobing on one tree (Britannica); open venation, no areoles (UCMP).
    {"key": "ginkgo", "latin": "Ginkgo biloba", "type": "fan", "L_mm": 72,
     "R": 0.62, "spread": (0.75, 1.3), "sec": (2, 0.0, 0.0), "tert": "none",
     "w1_mm": 0.25, "relief": {"d1": 0.0, "d2": 0.012, "d3": 0.0, "lf": 0.12, "costal": 0.0,
                               "rim": 0.0, "B1": 0.05, "B2": 0.02},
     "form": {"revolute": (0.0, 0.02), "undulate": 6.0, "cup": (-1, 0.03)},
     "upper": (0.080, 0.130, 0.040), "lower": (0.100, 0.150, 0.060), "rough": 0.55, "rough_lower": 0.65,
     "thick": 0.3, "t_scale": 0.85, "vw": (0.0, 0.15, 0.0), "pet_col": (0.085, 0.11, 0.04),
     "hair": None, "dust": 0.45, "soot": 0.0, "glands": None,
     "age": 0.25, "damage": 0.05, "pests": [], "petiole": (0.45, 0.007, 0.0), "pet_bend": 0.25,
     "deciduous": True, "lam_mm": 0.25, "bloom": 0.0},
    # Eucalyptus globulus adult leaves: lanceolate to falcate, 12-30 cm x 1.7-3 cm,
    # petiole 2-3.5 cm (EUCLID, subsp. globulus); concolorous, glossy, green to dark green,
    # numerous mostly intersectional oil glands (VicFlora); base symmetric or somewhat
    # oblique (NZ Flora); intramarginal vein well removed from the margin (EUCLID). The
    # glaucous blue-green belongs to the juvenile leaves. Snout-beetle larvae scrape
    # trails, tortoise beetles chew the edges, psyllid honeydew carries sooty mould (UC IPM).
    {"key": "blue-gum", "latin": "Eucalyptus globulus", "type": "pinnate", "L_mm": 200,
     "W": 0.060, "p": 0.35, "lw": (6.0, 10.0), "p_rng": (0.28, 0.42), "base_se": (2.0, 1.0), "tip_se": (1.7, 0.7), "acumen": None,
     "r_tip": 0.002, "falcate": True, "sec": (34, 50.0, 0.20), "dang": 6.0, "inter": True, "w2_share": 0.22,
     "loop": "intramarginal", "im_mm": 3.0, "tert": "reticulate", "tert_mm": 3.0, "areole_mm": 1.0,
     "w1_mm": 1.0, "relief": {"d1": 0.10, "d2": 0.02, "d3": 0.008, "lf": 0.20, "costal": 0.0,
                              "rim": 0.0, "B1": 0.10, "B2": 0.02},
     "form": {"revolute": (0.0, 0.02), "undulate": 4.0, "cup": (0, 0.0)},
     "upper": (0.055, 0.087, 0.033), "lower": None, "rough": 0.40, "rough_lower": None,
     "thick": 0.55, "t_scale": 0.65, "vw": (1.0, 0.30, 0.12), "pet_col": (0.13, 0.10, 0.06),
     "hair": None, "dust": 0.45, "soot": 0.15, "glands": (1.0, 1.0),
     "age": 0.35, "damage": 0.20, "pests": ["chew", "scrape", "spots"], "petiole": (0.13, 0.006, 0.0),
     # flattened, twisted petiole (EUCLID): the leaves hang edge-on
     "pet_bend": 0.25, "pet_twist": True, "fal": (0.16, 0.28),
     # street flush of adult E. globulus is green to slightly glaucous, not yellow (VicFlora)
     "young": (-0.01, 6.0, 0.9), "lam_mm": 0.40, "bloom": 0.45, "tip_loss": True,
     # Mycosphaerella / Teratosphaeria spots with raised red-purple margins (Hunter et al.
     # 2011, Fungal Diversity 50:145): modelling colour inside the LOPEX93 dried-leaf range
     "spot_rim": (0.07, 0.02, 0.03)},
]

# ---------------------------------------------------------------------------
# noise and small helpers
# ---------------------------------------------------------------------------


class Noise:
    def __init__(self, seed):
        r = np.random.default_rng(seed)
        self.perm = r.permutation(512).astype(np.int64)
        self.val = r.random(512)
        self.jit = r.random((512, 2))

    def _h(self, i, j):
        return self.perm[(self.perm[i & 511] + j) & 511]

    def value(self, x, y):
        xi, yi = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
        fx, fy = x - xi, y - yi
        sx, sy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
        v00, v10 = self.val[self._h(xi, yi)], self.val[self._h(xi + 1, yi)]
        v01, v11 = self.val[self._h(xi, yi + 1)], self.val[self._h(xi + 1, yi + 1)]
        return (v00 * (1 - sx) + v10 * sx) * (1 - sy) + (v01 * (1 - sx) + v11 * sx) * sy

    def fbm(self, x, y, octaves=4):
        s, a, tot = 0.0, 1.0, 0.0
        for o in range(octaves):
            s = s + a * self.value(x * 2 ** o + 17 * o, y * 2 ** o - 9 * o)
            tot += a
            a *= 0.5
        return s / tot

    def fbm1(self, x, octaves=3, row=0.37):
        return self.fbm(np.asarray(x, float), np.full(np.shape(x), row), octaves)

    def cells(self, x, y, salt=None, full=False):
        """Worley F1, F2 and the id of the nearest cell. `salt` (int or int array) re-hashes
        the feature points per region, so the cells of one vein order end at the veins of
        the order above (cells never straddle a bounding vein). full=True also returns the
        id of the second-nearest cell and the texel's offset from its own feature point."""
        xi, yi = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
        f1 = np.full(x.shape, 9.0)
        f2 = np.full(x.shape, 9.0)
        cid = np.zeros(x.shape, np.int64)
        cid2 = np.zeros(x.shape, np.int64)
        ox = np.zeros(x.shape)
        oy = np.zeros(x.shape)
        so = 0 if salt is None else np.asarray(salt, np.int64)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                h = self._h(xi + dx + so * 131, yi + dy + so * 71)
                px = xi + dx + self.jit[h, 0]
                py = yi + dy + self.jit[h, 1]
                d = np.hypot(x - px, y - py)
                closer = d < f1
                second = ~closer & (d < f2)
                f2 = np.where(closer, f1, np.minimum(f2, d))
                if full:
                    cid2 = np.where(closer, cid, np.where(second, h, cid2))
                    ox = np.where(closer, x - px, ox)
                    oy = np.where(closer, y - py, oy)
                cid = np.where(closer, h, cid)
                f1 = np.where(closer, d, f1)
        if full:
            return f1, f2, cid, cid2, ox, oy
        return f1, f2, cid


def smoothstep(a, b, x):
    den = np.asarray(b - a, float)
    den = np.where(np.abs(den) < 1e-12, np.where(den < 0, -1e-12, 1e-12), den)
    t = np.clip((x - a) / den, 0.0, 1.0)
    return t * t * (3 - 2 * t)


def smax(a, b, k):
    """Polynomial smooth maximum (union of inside-positive distances), fillet k."""
    h = np.clip(0.5 + 0.5 * (a - b) / k, 0.0, 1.0)
    return b + (a - b) * h + k * h * (1 - h)


def smin(a, b, k):
    """Polynomial smooth minimum (union of outside-positive distances), fillet k."""
    return -smax(-a, -b, k)


def resize_bilinear(a, H, W):
    """Bilinear resize of a 2-D array (cell centres aligned)."""
    h, w = a.shape
    ys = np.clip((np.arange(H) + 0.5) * h / H - 0.5, 0, h - 1)
    xs = np.clip((np.arange(W) + 0.5) * w / W - 0.5, 0, w - 1)
    y0 = np.floor(ys).astype(np.int64)
    x0 = np.floor(xs).astype(np.int64)
    y1, x1 = np.minimum(y0 + 1, h - 1), np.minimum(x0 + 1, w - 1)
    fy, fx = (ys - y0)[:, None], (xs - x0)[None, :]
    top = a[y0][:, x0] * (1 - fx) + a[y0][:, x1] * fx
    bot = a[y1][:, x0] * (1 - fx) + a[y1][:, x1] * fx
    return top * (1 - fy) + bot * fy


def membrane_dome(mask, n=128):
    """Height of a pressurised membrane over the blade: lap(h) = -1 inside, h = 0 on the
    outline (Jacobi, coarse to fine 32 -> 64 -> 128), normalised to a peak of 1. It is
    outline-agnostic and steepest at the margin, base and teeth included, like a cupped
    leaf whose edge curls down all round."""
    H, W = mask.shape
    f = max(1, H // n)
    m = box_down(mask.astype(float), f) > 0.5
    levels = [m]
    while levels[-1].shape[0] > 32:
        levels.append(box_down(levels[-1].astype(float), 2) > 0.5)
    h = np.zeros(levels[-1].shape)
    for li, mk in enumerate(reversed(levels)):
        if h.shape != mk.shape:
            h = resize_bilinear(h, *mk.shape) * 4.0
        for _ in range(600 if li == 0 else 300):
            p = np.pad(h, 1)
            h = np.where(mk, 0.25 * (p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:] + 1.0), 0.0)
    h /= max(h.max(), 1e-9)
    return np.clip(resize_bilinear(h, H, W), 0, None)


def label_components(mask):
    """8-connected component labels of a boolean mask (label propagation with pointer
    jumping): an int array, -1 off the mask, and the texel count of each label."""
    lab_full = np.full(mask.shape, -1, np.int64)
    rows, cols = np.nonzero(mask)
    if not len(rows):
        return lab_full, np.zeros(0, np.int64)
    r0, r1, c0, c1 = rows.min(), rows.max() + 1, cols.min(), cols.max() + 1
    m = mask[r0:r1, c0:c1]
    h, w = m.shape
    big = h * w
    lab = np.where(m, np.arange(big).reshape(h, w), big)
    for _ in range(400):
        p = np.pad(lab, 1, constant_values=big)
        nb = lab
        for dy in (0, 1, 2):
            for dx in (0, 1, 2):
                nb = np.minimum(nb, p[dy:dy + h, dx:dx + w])
        nb = np.where(m, nb, big)
        for _j in range(6):
            flat = np.append(nb.ravel(), big)
            nb = np.where(m, flat[nb], big)
        if np.array_equal(nb, lab):
            break
        lab = nb
    lab_full[r0:r1, c0:c1] = np.where(m, lab, -1)
    return lab_full, np.bincount(lab[m], minlength=big)


def keep_touching(mask, seeds):
    """The components of a boolean mask that contain at least one seed texel."""
    lab, cnt = label_components(mask)
    if not cnt.size:
        return mask
    hit = np.zeros(cnt.size + 1, bool)
    hit[lab[seeds & mask]] = True
    return mask & hit[np.maximum(lab, 0)]


def narrow_parts(mask, r):
    """Texels of a boolean region where it is narrower than 2 r: the region minus its
    morphological opening by a disc of radius r texels."""
    H, W = mask.shape
    offs = [(dy, dx) for dy in range(-r, r + 1) for dx in range(-r, r + 1) if dy * dy + dx * dx <= r * r]
    pad = np.pad(mask, r, constant_values=True)
    er = np.ones(mask.shape, bool)
    for dy, dx in offs:
        er &= pad[r + dy:r + dy + H, r + dx:r + dx + W]
    pad = np.pad(er, r, constant_values=False)
    op = np.zeros(mask.shape, bool)
    for dy, dx in offs:
        op |= pad[r + dy:r + dy + H, r + dx:r + dx + W]
    return mask & ~op


def se(u, a, b):
    """Superellipse end profile: 0 at the end (u = 0), 1 with zero slope at the widest
    point (u = 1). b = 1 cuneate, 2 rounded, 4 truncate, < 1 attenuate."""
    u = np.clip(u, 0.0, 1.0)
    return (1.0 - (1.0 - u) ** a) ** (1.0 / b)


def vein_line(dist, width, px):
    """Colour weight of a vein of half width `width`; sub-pixel veins fade instead of
    breaking up (coverage scaling)."""
    w = np.maximum(width, 0.6 * px)
    return np.exp(-(dist / w) ** 2) * np.minimum(1.0, width / w)


def swale(dist, w):
    """Vein channel profile of half width w, 1 on the vein axis: a Gaussian swale with
    broad shoulders (a narrow core plus a 4x wider skirt), so a channel reads as a soft
    crease between low cushions, not a piped groove (upper-face channels are shallow,
    Ellis et al. 2009)."""
    w = np.maximum(w, 1e-9)
    return 0.65 * np.exp(-(dist / (1.4 * w)) ** 2) + 0.35 * np.exp(-(dist / (4.0 * w)) ** 2)


def box_blur(a, r):
    """Separable box blur of radius r pixels (edge-clamped)."""
    if r < 1:
        return a
    for ax in (0, 1):
        pad = [(0, 0)] * a.ndim
        pad[ax] = (r + 1, r)
        c = np.cumsum(np.pad(a, pad, mode="edge"), axis=ax)
        n = a.shape[ax]
        hi = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=ax)
        lo = np.take(c, np.arange(0, n), axis=ax)
        a = (hi - lo) / (2 * r + 1)
    return a


def box_down(a, f):
    h, w = a.shape[0] // f * f, a.shape[1] // f * f
    a = a[:h, :w]
    return a.reshape(h // f, f, w // f, f, *a.shape[2:]).mean((1, 3))


# ---------------------------------------------------------------------------
# colour
# ---------------------------------------------------------------------------

def lin_to_oklab(c):
    m1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929],
                   [0.2119034982, 0.6806995451, 0.1073969566],
                   [0.0883024619, 0.2817188376, 0.6299787005]])
    m2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468],
                   [1.9779984951, -2.4285922050, 0.4505937099],
                   [0.0259040371, 0.7827717662, -0.8086757660]])
    lms = np.cbrt(np.maximum(c @ m1.T, 0.0))
    return lms @ m2.T


def oklab_to_lin(c):
    m1 = np.array([[1.0, 0.3963377774, 0.2158037573],
                   [1.0, -0.1055613458, -0.0638541728],
                   [1.0, -0.0894841775, -1.2914855480]])
    m2 = np.array([[4.0767416621, -3.3077115913, 0.2309699292],
                   [-1.2684380046, 2.6097574011, -0.3413193965],
                   [-0.0041960863, -0.7034186147, 1.7076147010]])
    lms = (c @ m1.T) ** 3
    return np.maximum(lms @ m2.T, 0.0)


def lch_shift(lab, dL=0.0, dh_deg=0.0, cmul=1.0):
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    C = np.hypot(a, b) * cmul
    h = np.arctan2(b, a) + np.radians(dh_deg)
    return np.stack([L + dL, C * np.cos(h), C * np.sin(h)], -1)


def lerp(a, b, t):
    t = np.asarray(t)
    if t.ndim and np.ndim(a) and np.shape(a)[-1:] == (3,) and t.shape[-1:] != (3,):
        t = t[..., None]
    return a + (b - a) * t


def srgb(x):
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, 12.92 * x, 1.055 * x ** (1 / 2.4) - 0.055)


def write_png16(path, a):
    """a: float HxW (greyscale) or HxWx3 (RGB) in 0..1, written as 16-bit linear PNG."""
    v = (np.clip(a, 0, 1) * 65535 + 0.5).astype(">u2")
    h, w = v.shape[:2]
    ctype = 2 if v.ndim == 3 else 0
    raw = b"".join(b"\x00" + v[y].tobytes() for y in range(h))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 16, ctype, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


def write_png(path, img):
    """img: float HxWx{3,4} in 0..1 (already encoded)."""
    a = (np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)
    h, w, ch = a.shape
    raw = b"".join(b"\x00" + a[y].tobytes() for y in range(h))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ctype = 6 if ch == 4 else 2
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, ctype, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


# ---------------------------------------------------------------------------
# outline machinery: closed polylines, true distance, margin frame
# ---------------------------------------------------------------------------

def bezier2(p0, c, p1, n):
    t = np.linspace(0.0, 1.0, n)[:, None]
    return (1 - t) ** 2 * p0 + 2 * (1 - t) * t * c + t ** 2 * p1


def arclen(P):
    return np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(P, axis=0).T))])


def rounded_path(V, radii, bulge, custom=None, n_edge=500):
    """Closed counter-clockwise path through vertices V (K, 2): edge i (V[i] -> V[i+1]) is
    a quadratic curve bowed outward by bulge[i] x its length (or the dense polyline
    custom[i]); vertex i is rounded over radius radii[i] (0 = sharp). Returns the dense
    points and, per point, the edge index (>= 0) or -(vertex + 1) on a rounded corner."""
    K = len(V)
    edges = []
    for i in range(K):
        a, b = V[i], V[(i + 1) % K]
        if custom and custom.get(i) is not None:
            edges.append(np.asarray(custom[i], float))
            continue
        e = b - a
        L = math.hypot(*e)
        n_out = np.array([e[1], -e[0]]) / max(L, 1e-9)
        edges.append(bezier2(a, 0.5 * (a + b) + bulge[i] * L * n_out, b, n_edge))
    lens = [arclen(E) for E in edges]
    pts, eid = [], []
    for i in range(K):
        E, s = edges[i], lens[i]
        r0, r1 = radii[i], radii[(i + 1) % K]
        keep = (s >= min(r0, 0.45 * s[-1])) & (s <= s[-1] - min(r1, 0.45 * s[-1]))
        seg = E[keep]
        if r0 > 0:
            Ep, sp_ = edges[i - 1], lens[i - 1]
            rp = min(r0, 0.45 * sp_[-1])
            j = np.searchsorted(sp_, sp_[-1] - rp) - 1
            prev_pt = Ep[max(j, 0)]
            corner = bezier2(prev_pt, V[i], seg[0], 40)
            pts.append(corner[1:-1])
            eid.append(np.full(len(corner) - 2, -(i + 1)))
        pts.append(seg)
        eid.append(np.full(len(seg), i))
    return np.concatenate(pts), np.concatenate(eid)


def resample_closed(P, ds, attrs=None):
    """Uniform arc-length resampling of a closed polyline; attrs (name -> per-point array)
    are carried by linear interpolation (integer arrays by nearest)."""
    Q = np.vstack([P, P[:1]])
    s = arclen(Q)
    n = max(64, int(math.ceil(s[-1] / ds)))
    u = np.linspace(0.0, s[-1], n, endpoint=False)
    out = np.stack([np.interp(u, s, Q[:, 0]), np.interp(u, s, Q[:, 1])], -1)
    res = {}
    for k, a in (attrs or {}).items():
        a2 = np.concatenate([a, a[:1]])
        if np.issubdtype(a.dtype, np.integer):
            j = np.clip(np.searchsorted(s, u, side="right") - 1, 0, len(a) - 1)
            nxt = np.minimum(j + 1, len(a2) - 1)
            pick = np.where(u - s[j] > s[nxt] - u, nxt, j) % len(a)
            res[k] = a[pick]
        else:
            res[k] = np.interp(u, s, a2.astype(float))
    return out, u, s[-1], res


def poly_frame(P):
    """Unit tangents (direction of travel) and outward normals of a closed CCW polyline."""
    T = np.roll(P, -1, 0) - np.roll(P, 1, 0)
    T /= np.maximum(np.linalg.norm(T, axis=1, keepdims=True), 1e-12)
    N = np.stack([T[:, 1], -T[:, 0]], -1)
    return T, N


def poly_inside(P, x0, y_top, px, H, Wd):
    """Even-odd scanline fill of a closed polygon on the pixel grid (pixel centres)."""
    c = (P[:, 0] - x0) / px
    r = (y_top - P[:, 1]) / px
    c1, r1 = np.roll(c, -1), np.roll(r, -1)
    rmin, rmax = np.minimum(r, r1), np.maximum(r, r1)
    i0 = np.ceil(rmin - 0.5).astype(np.int64)
    i1 = np.ceil(rmax - 0.5).astype(np.int64)
    cnt = np.maximum(i1 - i0, 0)
    sel = np.nonzero(cnt)[0]
    rep = cnt[sel]
    e = np.repeat(sel, rep)
    start = np.repeat(np.cumsum(rep) - rep, rep)
    rows = np.repeat(i0[sel], rep) + (np.arange(rep.sum()) - start)
    yc = rows + 0.5
    xc = c[e] + (yc - r[e]) * (c1[e] - c[e]) / (r1[e] - r[e])
    ok = (rows >= 0) & (rows < H)
    col = np.clip(np.ceil(xc - 0.5).astype(np.int64), 0, Wd)
    acc = np.zeros((H, Wd + 1), np.int32)
    np.add.at(acc, (rows[ok], col[ok]), 1)
    return (np.cumsum(acc, axis=1)[:, :Wd] & 1).astype(bool)


def points_inside(P, Q):
    """Even-odd test of points Q (M, 2) against the closed polygon P (crossing number)."""
    x0, y0 = P[:, 0], P[:, 1]
    x1, y1 = np.roll(x0, -1), np.roll(y0, -1)
    res = np.zeros(len(Q), bool)
    for c in range(0, len(Q), 256):
        q = Q[c:c + 256]
        qy = q[:, 1:2]
        cond = (y0[None] > qy) != (y1[None] > qy)
        xi = x0[None] + (qy - y0[None]) * (x1 - x0)[None] / np.where(y1 == y0, 1e-12, y1 - y0)[None]
        res[c:c + 256] = ((cond & (q[:, 0:1] < xi)).sum(1) & 1).astype(bool)
    return res


def jfa(sr, sc, H, Wd, idx=None, steps=None):
    """Nearest seed (row, col in pixel units; pixel centres at i + 0.5) by jump flooding."""
    S = len(sr)
    srs = np.concatenate([sr, [1e7]]).astype(np.float32)
    scs = np.concatenate([sc, [1e7]]).astype(np.float32)
    rr = (np.arange(H, dtype=np.float32) + 0.5)[:, None]
    cc = (np.arange(Wd, dtype=np.float32) + 0.5)[None, :]
    if idx is None:
        idx = np.full((H, Wd), S, np.int32)
        ri = np.clip(np.floor(sr).astype(np.int64), 0, H - 1)
        ci = np.clip(np.floor(sc).astype(np.int64), 0, Wd - 1)
        idx[ri, ci] = np.arange(S, dtype=np.int32)
    best = (srs[idx] - rr) ** 2 + (scs[idx] - cc) ** 2
    if steps is None:
        s, steps = 1 << max(0, int(math.ceil(math.log2(max(H, Wd)))) - 1), []
        while s >= 1:
            steps.append(s)
            s //= 2
        steps += [2, 1]
    for s in steps:
        Pd = np.pad(idx, s, constant_values=S)
        for dy in (-s, 0, s):
            for dx in (-s, 0, s):
                if dy == 0 and dx == 0:
                    continue
                cand = Pd[s + dy:s + dy + H, s + dx:s + dx + Wd]
                d2 = (srs[cand] - rr) ** 2 + (scs[cand] - cc) ** 2
                better = d2 < best
                idx = np.where(better, cand, idx)
                best = np.where(better, d2, best)
    return idx


def outline_fields(geo, X, Y, x0, y_top, px):
    """True distance to the base outline, its sign, and the margin frame at the foot point
    (arc coordinate U, outward normal, side, midrib parameter)."""
    P = geo["P"]
    H, Wd = X.shape
    inside = poly_inside(P, x0, y_top, px, H, Wd)
    sr = (y_top - P[:, 1]) / px
    sc = (P[:, 0] - x0) / px
    h2, w2 = (H + 1) // 2, (Wd + 1) // 2
    idx2 = jfa(sr / 2, sc / 2, h2, w2)
    idx = np.repeat(np.repeat(idx2, 2, 0), 2, 1)[:H, :Wd]
    idx = jfa(sr, sc, H, Wd, idx=idx, steps=[2, 1, 1])
    n = len(P)
    idx = np.minimum(idx, n - 1)
    best = np.full(X.shape, np.inf)
    seg = np.zeros(X.shape, np.int64)
    frac = np.zeros(X.shape)
    # the flood keeps one seed per texel (seeds are 0.4 px apart): search the
    # neighbouring segments so the foot point, and the arc U the teeth hang on, is exact
    for off in range(-6, 6):
        a = (idx + off) % n
        b = (a + 1) % n
        ex, ey = P[b, 0] - P[a, 0], P[b, 1] - P[a, 1]
        t = np.clip(((X - P[a, 0]) * ex + (Y - P[a, 1]) * ey) / np.maximum(ex * ex + ey * ey, 1e-18), 0, 1)
        fx, fy = P[a, 0] + t * ex - X, P[a, 1] + t * ey - Y
        d2 = fx * fx + fy * fy
        better = d2 < best
        best = np.where(better, d2, best)
        seg = np.where(better, a, seg)
        frac = np.where(better, t, frac)
    dist = np.sqrt(best)
    b = (seg + 1) % n
    U = geo["U"]
    Ub = np.where(b == 0, geo["Ltot"], U[b])
    Uf = U[seg] * (1 - frac) + Ub * frac
    Nf = geo["N"][seg] * (1 - frac)[..., None] + geo["N"][b] * frac[..., None]
    Nf /= np.maximum(np.linalg.norm(Nf, axis=-1, keepdims=True), 1e-9)
    out = {"inside": inside, "dist": dist, "U": Uf, "N": Nf, "d_base": np.where(inside, dist, -dist)}
    if "side" in geo:
        out["side"] = geo["side"][seg]
    return out


# ---------------------------------------------------------------------------
# teeth (in the outline's own frame) and awns
# ---------------------------------------------------------------------------

def tooth_field(U, v, teeth, pn=3.0):
    """Height g >= 0 of the teeth above the base outline at arc U, outward offset v.
    Each tooth leans toward sigma = +1 (increasing U) or -1: a long rear flank A x^re
    (re = 1 straight, > 1 slightly concave), filleted where it leaves the margin (no
    corner, so a toothed flank never reads as a staircase), up to a sharp apex, then a
    shorter front flank A (1 - y)^fe (fe > 1 slightly concave). A tooth flagged `round`
    (a spine lost) is a low bump with a rounded top. Neighbouring teeth are joined by a
    p-norm union, which is exact where one tooth is alone and fillets the sinus where two
    flanks meet (no sharp V). Returns the height, the share of the dominant tooth, its
    bend flag and its amplitude."""
    g = np.zeros(U.shape)
    w = np.zeros(U.shape)  # how much of the dominant tooth this texel belongs to (0..1)
    bend = np.zeros(U.shape)
    amp = np.zeros(U.shape)
    if teeth is None or len(teeth["U"]) == 0:
        return g, w, bend, amp
    s = teeth["U"]
    n = len(s)
    j = np.searchsorted(s, U)
    vp = np.maximum(v, 0.0)
    acc = np.zeros(U.shape)
    best = np.zeros(U.shape)
    for k in (j - 2, j - 1, j, j + 1):
        valid = (k >= 0) & (k < n)
        kk = np.clip(k, 0, n - 1)
        sig, A = teeth["sig"][kk], teeth["A"][kk]
        uu = U - sig * vp * teeth["tl"][kk]
        delta = (uu - s[kk]) * sig
        x = 1.0 + delta / teeth["wp"][kk]
        y = delta / teeth["wd"][kk]
        x = np.clip(x, 0, 1)
        yc = np.clip(y, 0, 1)
        rnd = teeth["round"][kk] > 0.5
        gl = A * np.where(rnd, smoothstep(0.0, 1.0, x), x ** teeth["re"][kk] * smoothstep(0.0, 0.3, x))
        gs = A * np.where(rnd, 1 - smoothstep(0.0, 1.0, yc), (1 - yc) ** teeth["fe"][kk])
        gk = np.where(delta <= 0, gl * (x > 0), gs * (y < 1)) * valid
        acc = acc + gk ** pn
        better = gk > best
        best = np.where(better, gk, best)
        rel = gk / np.maximum(A, 1e-9)
        w = np.where(better, rel, w)
        bend = np.where(better, teeth["bend"][kk], bend)
        amp = np.where(better, A, amp)
    g = acc ** (1.0 / pn)
    return g, w, bend, amp


def add_awns(awns, F, alpha, awn_w):
    """Cone awns (spines) continuing each tooth apex; sub-pixel parts fade by coverage.
    The apex is found on the drawn blade edge (marching out from the base outline along
    its normal until the blade ends), so an awn never floats where the tooth was faded or
    filleted lower than its nominal height."""
    X, Y, x0, y_top, px = F["X"], F["Y"], F["x_left"], F["y_top"], F["px"]
    H, Wd = X.shape
    for a in awns:
        axis, r0, Ls = a["axis"], a["r0"], a["Ls"]
        steps = np.arange(0.0, a["reach"] + 3 * px, 0.4 * px)
        inside = [sample_px(F, F["d_blade"], a["foot"] + a["nrm"] * s) > 0 for s in steps]
        last = int(np.nonzero(inside)[0].max()) if any(inside) else 0
        apex = a["foot"] + a["nrm"] * steps[last] - axis * 0.5 * px
        R = Ls + r0 + 4 * px
        c0 = int(max(0, math.floor((apex[0] - R - x0) / px)))
        c1 = int(min(Wd, math.ceil((apex[0] + R - x0) / px) + 1))
        r0_ = int(max(0, math.floor((y_top - apex[1] - R) / px)))
        r1_ = int(min(H, math.ceil((y_top - apex[1] + R) / px) + 1))
        if c1 <= c0 or r1_ <= r0_:
            continue
        xs, ys = X[r0_:r1_, c0:c1] - apex[0], Y[r0_:r1_, c0:c1] - apex[1]
        al = xs * axis[0] + ys * axis[1]
        ac = np.abs(xs * axis[1] - ys * axis[0])
        r = np.where(al < 0, r0, r0 * np.clip(1 - al / Ls, 0, 1) ** 0.85)
        rd = np.maximum(r, 0.55 * px)
        cov = np.clip(r / rd, 0, 1)
        side = np.clip((rd - ac) / px + 0.5, 0, 1)
        ends = np.clip((Ls - al) / px + 0.5, 0, 1) * np.clip((al + 1.5 * r0) / px + 0.5, 0, 1)
        aa = side * ends * cov
        sl = (slice(r0_, r1_), slice(c0, c1))
        alpha[sl] = np.maximum(alpha[sl], aa)
        awn_w[sl] = np.maximum(awn_w[sl], aa * smoothstep(-r0, 0.3 * Ls, al))


# ---------------------------------------------------------------------------
# venation: secondary phase fields
# ---------------------------------------------------------------------------

def secondary_field(t, ax, t0, cot, arch, archR, dR, wig=None):
    """Phase field of secondaries leaving a primary at origins t0 (sorted) with per-vein
    cot(angle) and arch: vein j is the curve t = t0_j + ax cot_j + arch_j R(ax), R a
    shape (rel^4 for pinnate blades, ax^2 for the plane) with derivative dR. Evaluated
    vein by vein (exact, no fixed-point flicker where neighbouring veins converge).
    Returns q (continuous vein coordinate, integer on veins: the count of veins below
    the texel plus the fraction between the bracketing two), the nearest vein, the
    perpendicular distance to it, and validity. wig(j), if given, is a gentle sinuous
    offset of vein j (Ellis et al. 2009: secondary courses are gently sinuous)."""
    n = len(t0)
    if n == 0:
        z = np.zeros(t.shape)
        return z - 9, z.astype(np.int64), z + 9, z.astype(bool)
    arch = np.broadcast_to(np.asarray(arch, float), (n,))
    step = (t0[-1] - t0[0]) / max(n - 1, 1) if n > 1 else 0.1
    cnt = np.zeros(t.shape, np.int64)
    best = np.full(t.shape, np.inf)
    bj = np.zeros(t.shape, np.int64)
    dt_lo = np.zeros(t.shape)
    dt_hi = np.full(t.shape, np.nan)
    dt_first = dt_last = None
    for j in range(n):
        dt = t - t0[j] - ax * cot[j] - arch[j] * archR
        if wig is not None:
            dt = dt - wig(j)
        pos = dt > 0
        cnt += pos
        dt_lo = np.where(pos, dt, dt_lo)
        dt_hi = np.where(~pos & np.isnan(dt_hi), dt, dt_hi)
        dist = np.abs(dt) / np.sqrt(1 + (cot[j] + arch[j] * dR) ** 2)
        better = dist < best
        best = np.where(better, dist, best)
        bj = np.where(better, j, bj)
        if j == 0:
            dt_first = dt
        dt_last = dt
    frac = dt_lo / np.maximum(dt_lo - np.nan_to_num(dt_hi, nan=-1.0), 1e-12)
    q = np.where(cnt == 0, dt_first / step, np.where(cnt == n, n - 1 + dt_last / step, cnt - 1 + frac))
    valid = (q > -0.5) & (q < n - 0.5)
    return q, bj, best, valid


# ---------------------------------------------------------------------------
# species geometry builders
# ---------------------------------------------------------------------------

def pinnate_geo(sp, var, rng, gnoise):
    """Entire or toothed pinnate blade: two margin curves offset from a (bowed or falcate)
    midrib, superellipse ends, a tapering acumen joined by a concave shoulder, a tip round
    where the taper can carry it, per-side width, oblique base, an attenuate base that
    narrows into the petiole on both sides without a neck or a notch, and low-frequency
    margin irregularity; the length / width and widest point held inside the species'
    flora range; spinose teeth placed by arc length (coast live oak)."""
    W = sp["W"] * var["w"]
    p = sp["p"]
    if sp.get("p_alt") and rng.random() < sp["p_alt"][0]:
        p = rng.uniform(*sp["p_alt"][1:])        # obovate leaves on the same tree (FNA)
    p = float(np.clip(p + var["dp"], *sp.get("p_rng", (0.25, 0.7))))
    ab, bb = sp["base_se"]
    if sp.get("base_b"):
        bb = rng.uniform(*sp["base_b"])
    at, bt = sp["tip_se"]
    j = var["se"]
    ab, bb, at, bt = ab * j[0], bb * j[1], at * j[2], bt * j[3] * var["tip_k"]
    ab, at = max(ab, 1.4), max(at, 1.4)
    ac = sp.get("acumen")
    ac_len = 0.0
    g_ac = 1.0
    if ac:
        ac_len = ac * var["ac_len"]
        ac_len = float(np.clip(ac_len, *sp["ac_clip"])) if sp.get("ac_clip") else min(ac_len, 1.2 * ac)
        g_ac = rng.uniform(*sp.get("ac_g", (1.3, 1.8)))     # concave flanks: acuminate
    r_tip = sp.get("r_tip", 0.004)
    obl, obl_side = var["obl"] * sp.get("obl_max", 0.06) / 0.06, var["obl_side"]
    if sp.get("falcate"):
        lo, hi = sp.get("fal", (0.08, 0.18))
        c, sg = lo + (hi - lo) * var["fal_u"], var["fal_sign"]
        obl, obl_side = 0.02 + var["obl"], sg     # base oblique on the concave side (NZ Flora)

        def midrib(t):
            tcl = np.clip(t, 0.0, 1.0)
            # curvature along the whole blade (a sickle with a sagitta of 6-9 % of the
            # length against its chord), not a tilted strap or a bent tip
            return (sg * (c * (tcl ** 2 - 0.4 * tcl) + 0.02 * np.sin(np.pi * tcl)),
                    sg * (c * (2 * tcl - 0.4) + 0.02 * np.pi * np.cos(np.pi * tcl)))
    else:
        bow = var["bow"] * W

        def midrib(t):
            return bow * np.sin(np.pi * t), bow * np.pi * np.cos(np.pi * t)

    M = 3000
    tt = 0.5 - 0.5 * np.cos(np.pi * np.linspace(0.0, 1.0, M))
    xm, dxm = midrib(tt)
    nrm = np.stack([np.ones_like(dxm), -dxm], -1) / np.sqrt(1 + dxm ** 2)[:, None]
    pet_len, pw0, swell = sp["petiole"]
    w_mid = sp["w1_mm"] / sp["L_mm"]
    pw_join = max(1.3 * w_mid, 0.9 * pw0)

    def half(side, W):
        wf = var["wr"] if side > 0 else var["wl"]
        if sp.get("falcate"):
            wf *= 0.88 if side == var["fal_sign"] else 1.12   # convex side (opposite the bend) fuller
        o = obl if side == obl_side else 0.0
        ts = np.clip((tt - o) / (1 - o), 0.0, 1.0)
        body_end = 1.0 - 0.2 * ac_len
        ub = np.clip(ts / p, 0, 1)
        ut = np.clip((body_end - ts) / (body_end - p), 0, 1)
        f = np.where(ts < p, se(ub, ab, bb), se(ut, at, bt))
        hw = W * wf * f
        if ac:
            # the acumen starts at the body's own half width and narrows to the point, so
            # the flanks run on continuously (PlantNET NSW: acute to acuminate): no finger
            # outliving the body, no neck
            t_a = 1.0 - ac_len
            hs = float(np.interp(t_a, ts, hw))
            ua = np.clip((1 - ts) / max(ac_len, 1e-4), 0, 1)
            hw = lerp(hw, hs * ua ** g_ac, smoothstep(t_a, t_a + 0.6 * ac_len, ts))
        rr = r_tip
        hw_at = float(np.interp(1 - rr, ts, hw))
        if hw_at > 0.7 * rr:   # a round only where the taper is wide enough to carry it
            hround = np.sqrt(np.clip(rr ** 2 - (ts - (1 - rr)) ** 2, 0, None))
            hw = np.where(ts > 1 - 3 * rr, smax(hw, hround, 0.4 * rr), hw)
        rowv = 0.31 if side > 0 else 0.77
        nz = (0.024 * (gnoise.fbm1(tt * 4 + 3 * side, 3, rowv) - 0.5) + 0.008 * (gnoise.fbm1(tt * 18, 2, rowv + 5) - 0.5)
              + 0.004 * (gnoise.fbm1(tt * 34, 2, rowv + 9) - 0.5))
        hw = np.maximum(hw + W * nz * np.clip(3 * f, 0, 1), 0.0)
        # attenuate base: from the petiole's width at the join the margin rises smoothly to
        # the body (Ellis et al. 2009, base shape), on the oblique side too, where the body
        # starts higher; then the half width never falls going up to the widest point, so
        # the join has no notch, neck or constant-width collar
        t_c = o + 0.06
        h_c = float(np.interp(t_c, tt, hw))
        rise = pw_join + max(h_c - pw_join, 0.0) * np.clip(tt / t_c, 0, 1) ** 1.3
        hw = np.where(tt < t_c, lerp(rise, hw, smoothstep(0.55 * t_c, t_c, tt)), hw)
        i_p = int(np.argmax(hw))
        hw[:i_p] = np.maximum.accumulate(hw[:i_p])
        return np.where(tt <= 0, 0.0, hw)

    # length / width inside the flora's range: sun leaves toward the narrow end, shade
    # leaves toward the broad end (Givnish 1988), one draw per leaf
    hw = {+1: half(+1, W), -1: half(-1, W)}
    if sp.get("lw"):
        lw_now = 1.0 / max(hw[+1].max() + hw[-1].max(), 1e-6)
        lw_t = sp["lw"][0] + (sp["lw"][1] - sp["lw"][0]) * var["lw_u"]
        W = W * lw_now / lw_t
        hw = {+1: half(+1, W), -1: half(-1, W)}
    right = np.stack([xm, tt], -1) + hw[+1][:, None] * nrm
    left = np.stack([xm, tt], -1) - hw[-1][:, None] * nrm
    P = np.vstack([right, left[::-1][1:-1]])
    side = np.concatenate([np.ones(M, np.int64), -np.ones(M - 2, np.int64)])
    tpar = np.concatenate([tt, tt[::-1][1:-1]])
    base = tt < 0.1
    geo = {"kind": "poly", "Pd": P, "side_d": side, "t_d": tpar, "W": W, "p": p,
           "midrib": midrib, "hw_t": tt, "hw": hw,
           "l_over_w": round(1.0 / max(hw[+1].max() + hw[-1].max(), 1e-6), 3),
           "base_monotone": bool(all((np.diff(hw[s_][base]) >= -1e-9).all() for s_ in (+1, -1)))}

    # petiole along the midrib's base direction
    d0 = np.array([-dxm[0], -1.0]) / math.hypot(dxm[0], 1.0)
    rot = var["pet_rot"]
    d0 = np.array([d0[0] * math.cos(rot) - d0[1] * math.sin(rot), d0[0] * math.sin(rot) + d0[1] * math.cos(rot)])
    geo["petiole"] = petiole_spec(sp, var, np.array([xm[0], 0.0]), d0, pw_join)

    # secondaries per side: irregular spacing, angle, strength and course
    n_sec, ang, arch = sp["sec"]
    n_sec = max(2, int(round(n_sec * var["sec"])))
    dang = sp.get("dang", 10.0)
    sec = {}
    teeth_spec = sp.get("teeth")
    # Myrtaceae secondaries are faint and irregular, many incomplete (EUCLID, Hunter et al.
    # 2011 figures): wider spacing and angle jitter, a heavy-tailed strength and about 40 %
    # stopping short of the intramarginal vein (stop = rel at which the vein fades)
    myrt = sp.get("loop") == "intramarginal"
    jit, a_sd = (0.45, 9.0) if myrt else (0.3, 5.0)
    if teeth_spec is None:
        for s in (+1, -1):
            g = (np.arange(n_sec) + 0.5 + rng.uniform(-jit, jit, n_sec)) / n_sec
            g = g + (0.5 * var["alt"] / n_sec if s > 0 else 0.0)
            a_s = rng.uniform(0.15, 0.3)
            # S(t) = t + a_s sin(2 pi t) / (2 pi): veins crowd toward base and apex
            tg = np.linspace(0, 1, 512)
            Sg = tg + a_s * np.sin(2 * np.pi * tg) / (2 * np.pi)
            t0 = 0.03 + 0.92 * np.interp(np.clip(g, 0, 1), Sg, tg)
            t0 = np.sort(t0)
            angs = ang + dang * (0.5 - t0) + rng.normal(0, a_sd, n_sec)
            angs = np.clip(angs, 25, 85)
            step = 0.92 / n_sec
            stren = np.clip(rng.lognormal(0.0, 0.45, n_sec), 0.2, 1.3) if myrt else 0.75 + 0.5 * rng.random(n_sec)
            stop = np.where(rng.random(n_sec) < 0.4, rng.uniform(0.45, 0.85, n_sec), 2.0) if myrt else np.full(n_sec, 2.0)
            sec[s] = {"t0": t0, "cot": 1 / np.tan(np.radians(angs)), "str": stren, "stop": stop,
                      "arch": arch * W, "wig": np.minimum(rng.uniform(0.01, 0.02, n_sec), 0.2 * step)}
    geo["sec"] = sec
    geo["teeth_spec"] = teeth_spec
    return geo


def petiole_spec(sp, var, base, direction, w_join):
    """Petiole record: tapered from the blade join, an optional swollen end (pulvinus /
    the plane's hollow base over the bud), a bend, a flat abscission end and the
    flattened, twisted petiole of adult Eucalyptus. Petioles curve and twist (FNA; Flora
    of China): none is a straight rod."""
    pet_len, pw0, swell = sp["petiole"]
    kb = sp.get("pet_bend", 0.18)
    return {"base": np.asarray(base, float), "dir": np.asarray(direction, float), "len": pet_len, "pw0": pw0,
            "swell": swell, "w_mid": sp["w1_mm"] / sp["L_mm"], "w_join": w_join,
            "kappa": var["pet_kappa"] * kb / max(pet_len, 1e-3), "twist": bool(sp.get("pet_twist")),
            "pulvinus": 0.25 if sp["key"] in ("indian-laurel-fig", "southern-magnolia", "blue-gum") else 0.0}


def pinnate_teeth(sp, geo, rng, var):
    """Coast live oak: spinose teeth by margin arc length, spaced by a gamma renewal
    process (irregular), sized by a lognormal with a distal trend, a quarter reduced to a
    bare spinule, some leaves subentire in the lower third; each secondary aimed at a
    tooth apex (craspedodromous) along a gently sinuous course, awns continuing the veins
    and leaning apically; a tooth whose spine broke off is a low rounded bump, not a bare
    corner (Prigge & Gibson; Jepson eFlora)."""
    ts = geo["teeth_spec"]
    W = geo["W"]
    P, U, Ltot = geo["P"], geo["U"], geo["Ltot"]
    side, tpar = geo["side"], geo["t"]
    T, N = geo["T"], geo["N"]
    lean = math.radians(ts["lean"])
    teeth = {k: [] for k in ("U", "A", "sig", "wp", "wd", "tl", "bend", "re", "fe", "round")}
    awns = []
    sec = {}
    entire = rng.random() < ts["entire_share"]
    subentire = rng.random() < ts.get("subentire_share", 0.0)
    n_sec, ang, arch = sp["sec"]
    Ls_rng = ts["awn"]
    for s in (+1, -1):
        # the closing segment at the base wraps round U = 0: keep each side's own run
        m = (side == s) & ~((U > 0.75 * Ltot) if s > 0 else (U < 0.25 * Ltot))
        Us = U[m]
        if s > 0:
            u_side = Us - Us.min()
        else:
            u_side = Us.max() - Us
        Lside = u_side.max()
        order = np.argsort(u_side)
        u_sorted, t_sorted = u_side[order], tpar[m][order]
        U_sorted = Us[order]
        n_t = int(rng.integers(*ts["n"]))
        S0, S1 = 0.05 * Lside, 0.95 * Lside
        # gamma renewal spacing (k = 4: CV 0.5), not a jittered lattice
        gk = rng.gamma(ts.get("gap_k", 7.0), 1.0, n_t + 1)
        gk[0] *= 0.5
        gk[-1] *= 0.5
        cum = np.cumsum(gk)
        pos = S0 + (S1 - S0) * cum[:-1] / cum[-1]
        r = pos / Lside
        A = ts["amp"] * W * rng.lognormal(0.0, ts.get("a_sigma", 0.35), n_t) * (0.55 + 0.6 * smoothstep(0.1, 0.6, r))
        A *= np.clip((Lside - pos) / (0.15 * Lside), 0.45, 1.0)
        A = np.minimum(A, 1.8 * ts["amp"] * W)
        # sun leaves spinier, shade leaves less so (Givnish 1988; Jepson: entire to spiny-toothed)
        A = A * {"sun": 1.25, "shade": 0.9}.get(var["cls"], 1.0)
        spin = rng.random(n_t) < ts.get("spinule_share", 0.0)
        A = np.where(spin, A * rng.uniform(0.12, 0.3, n_t), A)
        if subentire:
            A = np.where(r < 0.35, 0.3 * A, A)
        if entire:
            keep = r > 0.7
            pos, A, spin = pos[keep], A[keep], spin[keep]
        if not len(pos):
            continue
        nt = len(pos)
        lo_ = pos[0] - (pos[1] - pos[0] if nt > 1 else 0.1 * Lside)
        hi_ = pos[-1] + (pos[-1] - pos[-2] if nt > 1 else 0.1 * Lside)
        ext = np.concatenate([[max(lo_, 0.0)], pos, [min(hi_, Lside)]])
        g_prev, g_next = pos - ext[:-2], ext[2:] - pos
        tl = np.tan(lean + np.radians(rng.normal(0, 8.0, nt)))
        # teeth follow the revolute blade: most spines bent down (+1), a few up
        bend = np.where(rng.random(nt) < 0.8, 1.0, -1.0) * rng.uniform(0.4, 0.8, nt)
        Ug = np.interp(pos, u_sorted, U_sorted)
        sig = 1.0 if s > 0 else -1.0
        drop = rng.random(nt) < rng.uniform(0.10, 0.25)      # spine broken off
        short = rng.random(nt) < 0.4
        for i in range(nt):
            # low, broad teeth with wide, shallow sinuses; the apical flank a slope, not a
            # cliff; a tooth that lost its spine is lower and rounded
            k_w = 1.3 if drop[i] else 1.0
            teeth["U"].append(Ug[i])
            teeth["A"].append(A[i] * (0.6 if drop[i] else 1.0))
            teeth["sig"].append(sig)
            teeth["wp"].append(k_w * max(rng.uniform(0.6, 0.8) * max(g_prev[i], 1e-4), 2.5 * A[i]))
            teeth["wd"].append(k_w * max(rng.uniform(*ts.get("wd", (0.35, 0.5))) * max(g_next[i], 1e-4), 2.5 * A[i]))
            teeth["tl"].append(tl[i])
            teeth["bend"].append(bend[i])
            teeth["re"].append(rng.uniform(*ts.get("re", (1.0, 1.0))))
            teeth["fe"].append(ts.get("fe", 1.2))
            teeth["round"].append(float(drop[i]))
        # awns: from the apex along the leaning tooth axis (spinules keep theirs)
        for i in range(nt):
            if drop[i]:
                continue
            Ua = Ug[i] + sig * A[i] * tl[i]
            k = int(np.clip(np.searchsorted(U, Ua % Ltot), 0, len(U) - 1))
            beta = math.atan(tl[i]) + 0.15
            axis = N[k] * math.cos(beta) + sig * T[k] * math.sin(beta)
            Ls = rng.uniform(*Ls_rng) * (0.6 if short[i] else 1.0)
            awns.append({"foot": P[k], "nrm": N[k], "reach": 1.6 * A[i], "axis": axis / np.linalg.norm(axis),
                         "r0": ts["r0"] * rng.uniform(0.85, 1.15), "Ls": Ls})
        # secondaries aimed at the apices; teeth beyond the secondary count get a
        # tertiary-strength vein
        t_i = np.interp(pos, u_sorted, t_sorted)
        hw_i = np.interp(t_i, geo["hw_t"], geo["hw"][s])
        theta = np.radians(ang + (65 - ang) * smoothstep(0.35, 0.0, t_i) - sp.get("dang", 6.0) * (t_i - 0.5)
                           + rng.normal(0, 3.0, nt))
        cot = 1 / np.tan(theta)
        # basal veins: no acropetal arch, and origins kept apart on the midrib; the angle
        # is re-solved so each vein still ends at its tooth
        arch_i = arch * W * smoothstep(0.08, 0.3, t_i)
        t0 = t_i - hw_i * cot - arch_i
        t_min = 0.012 + 0.018 * np.arange(nt)
        t0 = np.maximum(np.maximum.accumulate(t0), t_min)
        t0 = np.maximum.accumulate(t0 + np.arange(nt) * 1e-5)
        cot = (t_i - arch_i - t0) / np.maximum(hw_i, 1e-3)
        # never flatter than 70 deg to the midrib: no basal vein parallel to the base margin
        cmin = 1 / math.tan(math.radians(70))
        low = cot < cmin
        cot = np.where(low, cmin, cot)
        t0 = np.maximum(np.where(low, t_i - arch_i - hw_i * cmin, t0), 0.004)
        ns = int(rng.integers(*ts["nsec"]))
        cand = np.nonzero(~spin)[0] if (~spin).sum() >= 2 else np.arange(nt)
        strong = np.zeros(nt, bool)
        strong[cand[np.unique(np.round(np.linspace(0, len(cand) - 1, min(ns, len(cand)))).astype(int))]] = True
        stren = np.where(strong, 0.85 + 0.3 * rng.random(nt), np.where(spin, 0.35, 0.45))
        o = np.argsort(t0, kind="stable")
        # gently sinuous courses (Ellis et al. 2009), small against the tooth spacing; the
        # craspedodromous envelope in vein_fields still pins each vein to its tooth
        sec[s] = {"t0": t0[o], "cot": cot[o], "str": stren[o], "arch": arch_i[o],
                  "wig": np.minimum(rng.uniform(0.006, 0.014, nt), 0.15 * float(np.median(g_next)))}
    # apical mucro (Prigge & Gibson: acute with hard point at tip)
    tip_k = int(np.argmax(geo["P"][:, 1]))
    xm, dxm = geo["midrib"](np.array([1.0]))
    ax_ = np.array([dxm[0], 1.0]) / math.hypot(dxm[0], 1.0)
    awns.append({"foot": P[tip_k] - ax_ * 0.01, "nrm": ax_, "reach": 0.02, "axis": ax_, "r0": ts["r0"] * 0.9,
                 "Ls": rng.uniform(*Ls_rng) * 0.9})
    order = np.argsort(teeth["U"])
    geo["teeth"] = {k: np.asarray(v, float)[order] for k, v in teeth.items()}
    geo["awns"] = awns
    geo["sec"] = sec


def lobed_geo(sp, var, rng, gnoise):
    """Valley oak: obovate lobes that broaden to rounded, irregular ends and point forward
    (about 75 deg to the midrib at the base, 35-45 deg near the apex), the middle ones the
    largest, built along the secondaries and smooth-unioned with a midrib strip; every
    sinus is cut to its own depth with a wide rounded bottom, shallower toward the apex;
    lobules where there is room; a broad, 3-lobulate terminal lobe that merges into the
    uppermost laterals (no neck); a cuneate base. The blade stays obovate, 1.5-2.2 times as
    long as wide; an outline with a finger-like lobe, a slit sinus or an enclosed hole is
    redrawn (Jepson eFlora: deeply 7-11 lobed, lobes rounded; Trees and Shrubs Online:
    leaves oval or obovate). Sun leaves are deeply lobed, shade leaves shallowly."""
    W = sp["W"] * var["w"]
    p = float(np.clip(sp["p"] + var["dp"], 0.45, 0.75))
    lob = sp["lobing"]
    bow = var["bow"] * W

    def midrib(t):
        return bow * np.sin(np.pi * t), bow * np.pi * np.cos(np.pi * t)

    def env(t):
        u_b = np.clip(t / p, 0, 1)
        u_t = np.clip((1 - t) / (1 - p), 0, 1)
        return W * np.where(t < p, se(u_b, 1.6, 1.0), se(u_t, 2.0, 2.2))

    def env1(t):
        return float(env(np.array([float(np.clip(t, 0.0, 1.0))]))[0])

    def depth_at(depth, t):
        """Sinus depth along the blade: shallower toward the apex, at most 0.45 beside the
        terminal lobe."""
        d = depth * (1 - 0.35 * smoothstep(0.55, 0.82, t))
        return lerp(d, np.minimum(d, 0.45), smoothstep(0.62, 0.72, t))

    def lobe(o, d, L, re, rn, k, main=False):
        """One lobe capsule; the end is a superellipse cap (exponent 1.7-2.1: round, not
        square) whose radius wobbles with the angle round the end (asymmetric ends)."""
        return {"o": o, "d": d, "L": L, "re": re, "rn": rn, "k": k, "pn": rng.uniform(1.7, 2.1), "main": main,
                "wob": (rng.uniform(-0.1, 0.1), rng.uniform(0.0, 0.08), rng.uniform(0.0, 0.06),
                        rng.uniform(0, 2 * math.pi), rng.uniform(0, 2 * math.pi))}

    def build():
        d_rng = lob["depth"].get(var["cls"], lob["depth"]["other"])
        depth = rng.uniform(*d_rng)
        lobes, cuts = [], []
        branches = []   # vein segments: into the lobules (secondary branches) and toward the sinuses
        sec = {}
        for s in (+1, -1):
            n_l = int(rng.integers(*lob["n"]))
            t0 = 0.12 + (np.arange(n_l) + 0.5 * (var["alt"] if s > 0 else 0.0) + rng.uniform(-0.15, 0.15, n_l)) / n_l * 0.66
            t0 = np.sort(np.clip(t0, 0.13, 0.82))
            # the lobes point forward, the basal ones at about 75 deg, so their ends stand
            # further apart than their origins and each lobe widens outward
            theta = np.radians(np.clip(74 - 38 * (t0 - 0.12) / 0.7 + rng.normal(0, 6, n_l), 35, 80))
            spacing = 0.66 / n_l
            wf = var["wr"] if s > 0 else var["wl"]
            dirs, lens, origins = [], [], []
            for k in range(n_l):
                d = np.array([s * math.sin(theta[k]), math.cos(theta[k])])
                Lk = env1(t0[k] + 0.6 * W / math.tan(theta[k])) * wf / math.sin(theta[k]) * rng.uniform(0.92, 1.12)
                # the middle lobes the largest
                Lk = max(Lk, 0.08) * (0.75 + 0.35 * math.sin(math.pi * float(np.clip((t0[k] - 0.1) / 0.75, 0, 1))))
                # the lobe end stays inside the blade's envelope (no arm-like lobes)
                for _ in range(2):
                    Lk = min(Lk, 1.05 * env1(t0[k] + d[1] * Lk) * wf / max(abs(d[0]), 0.3))
                xm0, _ = midrib(np.array([t0[k]]))
                dirs.append(d)
                lens.append(Lk)
                origins.append(np.array([xm0[0], t0[k]]))
            # clearance between neighbouring lobe axes near the ends and half way out bounds
            # the end and neck widths, so neighbours never fuse and close a sinus into a hole
            def clear(f0, f1):
                seg = [o + d[None] * L * np.linspace(f0, f1, 12)[:, None] for o, d, L in zip(origins, dirs, lens)]
                return [min([float(np.min(np.hypot(*(seg[k][:, None] - seg[j][None]).T))) for j in (k - 1, k + 1)
                             if 0 <= j < n_l] or [0.1]) for k in range(n_l)]
            gap, gap_mid = clear(0.8, 1.0), clear(0.45, 0.65)
            for k in range(n_l):
                o, d, Lk = origins[k], dirs[k], lens[k]
                re = max(min(rng.uniform(0.40, 0.46) * gap[k], 0.45 * Lk), 0.035)   # no finger-thin lobe
                # a lobe stands out from the sinus bottoms by at most about 1.3 widths
                body = (1 - float(depth_at(depth, t0[k]))) * env1(t0[k]) / max(abs(d[0]), 0.3)
                Lk = lens[k] = min(Lk, body + 2.6 * re)
                if t0[k] < 0.2:   # small basal lobes: short rounded bumps, not arms
                    Lk = lens[k] = min(Lk, 2.4 * re)
                rn = min(rng.uniform(0.4, 0.55) * re, 0.33 * gap_mid[k]) if t0[k] >= 0.2 else 0.85 * re
                lobes.append(lobe(o, d, Lk, re, rn, rng.uniform(0.004, 0.02), main=True))
                lobes[-1]["body"] = body
                if t0[k] >= 0.2 and rng.random() < 0.7 and gap[k] > 1.6 * re:   # 1-2 lobules, where there is room
                    for _ in range(int(rng.integers(1, 3))):
                        fl = 1.0 if rng.random() < 0.6 else -1.0       # apical flank more often
                        a = rng.uniform(0.45, 0.85) * Lk
                        th2 = theta[k] - fl * rng.uniform(0.5, 0.9)
                        d2 = np.array([s * math.sin(th2), math.cos(th2)])
                        Ll = min(rng.uniform(0.5, 0.8) * re, 0.3 * gap[k])
                        lobes.append(lobe(o + d * a, d2, Ll, rng.uniform(0.28, 0.38) * re, 0.3 * re,
                                          rng.uniform(0.004, 0.015)))
                        branches.append({"o": o + d * a, "d": d2, "L": 0.8 * Ll, "w": 0.6, "str": 0.8})
            # each sinus: its own depth, falling toward the apex, and a wide rounded bottom
            # of lognormal radius (a capsule cut along the bisector), with a weaker vein from
            # the midrib toward it (Ellis et al. 2009)
            for k in range(n_l - 1):
                dm = dirs[k] + dirs[k + 1]
                dm = dm / np.linalg.norm(dm)
                tm = 0.5 * (t0[k] + t0[k + 1])
                xm0, _ = midrib(np.array([tm]))
                om = np.array([xm0[0], tm])
                e_m = env1(tm)
                dk_ = float(np.clip(depth_at(depth, tm) + rng.normal(0, 0.08), 0.3, 0.85))
                rs = spacing * float(np.clip(rng.lognormal(math.log(0.2), 0.4), 0.1, 0.35))
                reach = (1 - dk_) * e_m / max(abs(dm[0]), 0.3)
                cuts.append({"a": om + dm * (reach + rs), "b": om + dm * (reach + rs + 0.1 * e_m), "r": rs,
                             "k": rng.uniform(0.004, 0.012)})
                branches.append({"o": om, "d": dm, "L": 0.85 * reach, "w": 0.45, "str": 0.4})
            sec[s] = {"t0": t0, "cot": 1 / np.tan(theta), "str": 0.85 + 0.3 * rng.random(n_l), "arch": 0.0,
                      "len": np.array(lens), "wig": np.minimum(rng.uniform(0.008, 0.016, n_l), 0.15 * spacing)}
        # terminal lobe: a broad wedge from t = 0.68 with two lobules (3-lobulate)
        xt, _ = midrib(np.array([0.68]))
        re_t = 0.5 * env1(0.8)
        Lt = rng.uniform(0.28, 0.31)
        lobes.append(lobe(np.array([xt[0], 0.68]), np.array([0.0, 1.0]), Lt, re_t, 0.35 * env1(0.72), 0.02))
        for s in (+1, -1):
            a = math.radians(rng.uniform(35, 55))
            dl = np.array([s * math.sin(a), math.cos(a)])
            xl, _ = midrib(np.array([0.86]))
            lobes.append(lobe(np.array([xl[0], 0.86]), dl, 0.5 * re_t + 0.025, rng.uniform(0.28, 0.4) * re_t,
                              0.3 * re_t, rng.uniform(0.006, 0.02)))
            branches.append({"o": np.array([xl[0], 0.86]), "d": dl, "L": 0.85 * (0.5 * re_t + 0.025), "w": 0.6,
                             "str": 0.7})
        return depth, lobes, cuts, branches, sec

    def make_sdf(depth, lobes, cuts):
        def sdf(X, Y):
            t = Y
            xmv, _ = midrib(t)
            x = X - xmv
            tcl = np.clip(t, 0, 1)
            dm = (1 - depth_at(depth, tcl)) * env(tcl) - np.abs(x)
            d = np.where((t >= 0) & (t <= 1), dm, -np.hypot(np.maximum(-t, t - 1), x))
            for lb in lobes:
                rx, ry = X - lb["o"][0], Y - lb["o"][1]
                Lc = max(lb["L"] - lb["re"], 1e-4)
                a_raw = rx * lb["d"][0] + ry * lb["d"][1]
                cs = ry * lb["d"][0] - rx * lb["d"][1]
                c = np.abs(cs)
                a = np.clip(a_raw, 0, Lc)
                # obovate: the lobe widens toward its end (fan-shaped)
                r = lb["rn"] + (lb["re"] - lb["rn"]) * smoothstep(0.0, Lc, a) ** 1.5
                ex = a_raw - a
                cap = ex > 0
                pn = np.where(cap, lb["pn"], 2.0)
                dist = (np.abs(ex) ** pn + c ** pn) ** (1.0 / pn)
                th = np.arctan2(cs, np.maximum(ex, 1e-12))
                w1, w2, w3, p2, p3 = lb["wob"]
                wob = 1 + cap * np.cos(th) ** 1.5 * (w1 * np.sin(th) + w2 * np.cos(2 * th + p2) + w3 * np.cos(3 * th + p3))
                d = smax(d, r * wob - dist, lb["k"])
            for ct in cuts:   # sinus bottoms
                e = ct["b"] - ct["a"]
                u = np.clip(((X - ct["a"][0]) * e[0] + (Y - ct["a"][1]) * e[1]) / (e @ e), 0, 1)
                dc = np.hypot(X - ct["a"][0] - u * e[0], Y - ct["a"][1] - u * e[1]) - ct["r"]
                d = smin(d, dc, ct["k"])
            # margin irregularity (two scales)
            return d + W * 0.02 * (gnoise.fbm(X * 9 + 2, Y * 9, 3) - 0.5) \
                + W * 0.006 * (gnoise.fbm(X * 30 + 5, Y * 30, 2) - 0.5)
        return sdf

    # an obovate blade, 1.5-2.2 times as long as wide, every sinus open and at least about
    # 1.2 bottom radii wide over most of its depth, no lobe longer than about 1.5 widths
    # past the sinus bottoms: redraw an outline that is not
    Xc, Yc = np.meshgrid(np.linspace(-0.8, 0.8, 400), np.linspace(-0.05, 1.1, 290))
    border = np.zeros(Xc.shape, bool)
    border[[0, -1], :] = border[:, [0, -1]] = True
    for _attempt in range(16):
        depth, lobes, cuts, branches, sec = build()
        sdf = make_sdf(depth, lobes, cuts)
        ins = sdf(Xc, Yc) > 0
        ys, xs = np.nonzero(ins)
        lw = (Yc[ys.max(), 0] - max(Yc[ys.min(), 0], 0.0)) / max(Xc[0, xs.max()] - Xc[0, xs.min()], 1e-6)
        enclosed = (~ins & ~keep_touching(~ins, border)).any()
        finger = any(lb["L"] - lb["body"] > 3.0 * lb["re"] for lb in lobes if lb["main"])
        rs_m = float(np.median([c["r"] for c in cuts])) if cuts else 0.03
        slit_c = narrow_parts(~ins, max(1, int(round(0.6 * rs_m / 0.004))))
        lab_s, cnt_s = label_components(slit_c)
        slit = cnt_s.size > 0 and cnt_s.max() > 0.3 * (0.6 * W / 0.004) * (1.2 * rs_m / 0.004)
        if 1.5 <= lw <= 2.3 and not enclosed and not finger and not slit:
            break
    pet_dir = np.array([math.sin(var["pet_rot"]), -math.cos(var["pet_rot"])])
    w_mid = sp["w1_mm"] / sp["L_mm"]
    geo = {"kind": "sdf", "sdf": sdf, "W": W, "p": p, "midrib": midrib, "env": env, "sec": sec,
           "lobes": lobes, "depth": depth, "branches": branches, "l_over_w": round(float(lw), 3),
           "petiole": petiole_spec(sp, var, np.array([0.0, 0.0]), pet_dir, max(1.3 * w_mid, 0.9 * sp["petiole"][1]))}
    return geo


def palmate_geo(sp, var, rng, gnoise):
    """London plane: broad triangular acute lobes on a body with rounded U sinuses, the
    lobing shallow to deep by leaf class, as a rounded polygon whose flanks (some concave,
    most convex) are sinuate and broken by a two-scale margin irregularity; small acute
    basal lobes spreading outward to slightly down, whose primaries branch from the
    laterals near the base; the base margin runs from the petiole to them as a gently
    curved slope, cuneate, truncate or cordate by variant (Go Botany: base truncate or
    cordate; no horizontal shelf); coarse teeth placed where secondaries reach the margin
    (palmate_teeth)."""
    lb = sp["lobes"]
    B = np.array([0.0, 0.0])
    sc_w = var["w"]
    lobes = []  # (angle, length)
    a_c = rng.normal(0, 0.04)
    lobes.append((a_c, lb["centre"] * sc_w * rng.uniform(0.92, 1.08)))
    basal_w = rng.uniform(0.0, 1.0)
    for s in (+1, -1):
        a = s * lb["lateral"][1] * rng.uniform(0.88, 1.12) + rng.normal(0, 0.05)
        lobes.append((a, lb["lateral"][0] * sc_w * rng.uniform(0.88, 1.12)))
        if basal_w > 0.25:   # spreading outward to slightly down, not hooked (Go Botany)
            a = s * rng.uniform(*lb["basal"][1])
            lobes.append((a, lb["basal"][0] * sc_w * rng.uniform(0.6, 1.0)))
    lobes.sort(key=lambda z: -z[0])   # right (positive angle) first ... left
    # angles measured from +Y clockwise toward +X: point = B + L (sin a, cos a)
    # CCW traversal goes from the right-hand base toward the tip then down the left:
    # i.e. decreasing angle.
    y_b = -rng.uniform(0.02, 0.05)
    base_c = ("cuneate", "truncate", "cordate")[var["form_c"]]
    notch = rng.uniform(0.02, 0.04) if base_c == "cordate" else rng.uniform(0.0, 0.015)
    pn_ = np.array([0.0, y_b + notch])
    V, radii, bulge, kind, lobe_of = [], [], [], [], []

    def corner(s):
        """The base corner on the slope from the petiole top to the outermost lobe tip of
        side s, raised (cuneate) or lowered (cordate) off that line."""
        a, L = lobes[0] if s > 0 else lobes[-1]
        tip = B + L * np.array([math.sin(a), math.cos(a)])
        fr = rng.uniform(0.35, 0.55) if abs(a) > 1.35 else rng.uniform(0.25, 0.4)
        dy = {"cuneate": rng.uniform(0.0, 0.03), "truncate": rng.uniform(-0.015, 0.015),
              "cordate": rng.uniform(-0.05, -0.02)}[base_c]
        return pn_ + fr * (tip - pn_) + np.array([0.0, dy])

    def add(pt, r, b, kd, lk=-1):
        V.append(np.asarray(pt, float))
        radii.append(r)
        bulge.append(b)
        kind.append(kd)
        lobe_of.append(lk)

    add(pn_, 0.015, rng.uniform(-0.04, 0.06), "notch")
    add(corner(+1), rng.uniform(0.03, 0.06), rng.uniform(-0.04, 0.06), "corner")
    sin_lo, sin_hi = lb["sinus"].get(var["cls"], lb["sinus"]["other"])
    for i, (a, L) in enumerate(lobes):
        tip = B + L * np.array([math.sin(a), math.cos(a)])
        # flanks between tip and sinus: some concave, most convex; every tip acute
        add(tip, rng.uniform(0.006, 0.014), rng.uniform(-0.03, 0.14), "tip", i)
        if i + 1 < len(lobes):
            a2, L2 = lobes[i + 1]
            am = 0.5 * (a + a2) + rng.normal(0, 0.04)
            rs = min(L, L2) * rng.uniform(sin_lo, sin_hi)
            add(B + rs * np.array([math.sin(am), math.cos(am)]), rng.uniform(0.035, 0.07),
                rng.uniform(-0.03, 0.14), "sinus")
    add(corner(-1), rng.uniform(0.03, 0.06), rng.uniform(-0.04, 0.06), "corner")
    V = np.array(V)
    Pd, eid = rounded_path(V, radii, bulge)
    # no straight chord: a two-scale offset along the normal plus a sinuate wave per flank
    # (2.5-4 waves, faded at the tips and sinuses), so the lobes are not cut from card
    # (Trees and Shrubs Online: variable secondary toothing; flanks sinuate between teeth)
    Tn, Nn = poly_frame(Pd)
    Ud = arclen(np.vstack([Pd, Pd[:1]]))[:-1]
    off = 0.7 * (0.025 * (gnoise.fbm1(Ud * 6 + 1.3, 3, 0.45) - 0.5) + 0.010 * (gnoise.fbm1(Ud * 25, 2, 2.9) - 0.5))
    for e in range(len(V)):
        on = np.nonzero(eid == e)[0]
        if len(on) < 8 or "tip" not in (kind[e], kind[(e + 1) % len(V)]):
            continue
        s_e = Ud[on] - Ud[on[0]]
        fr_e = s_e / max(s_e[-1], 1e-9)
        lam = rng.uniform(0.3, 0.5) * s_e[-1]
        off[on] += rng.uniform(0.003, 0.006) * np.sin(2 * np.pi * s_e / lam + rng.uniform(0, 2 * np.pi)) \
            * smoothstep(0.0, 0.2, fr_e) * smoothstep(1.0, 0.8, fr_e)
    Pd = Pd + Nn * off[:, None]
    geo = {"kind": "poly", "Pd": Pd, "eid_d": eid, "V": V, "vkind": kind, "lobes": lobes, "B": B,
           "W": 0.3, "lobe_of": lobe_of}
    pet_dir = np.array([math.sin(var["pet_rot"]), -math.cos(var["pet_rot"])])
    w_mid = sp["w1_mm"] / sp["L_mm"]
    geo["petiole"] = petiole_spec(sp, var, np.array([0.0, y_b + notch + 0.01]), pet_dir,
                                  max(1.3 * w_mid, 0.9 * sp["petiole"][1]))
    # primaries: laterals and centre from the petiole top; basal primaries branch from the
    # lateral of their side close to the base (Platanus: basal actinodromous, the basal
    # lobes served by veins off the laterals)
    lat = {}
    for (a, L) in lobes:
        if 0.5 < abs(a) <= 1.35:
            lat[1 if a > 0 else -1] = (a, L)
    n_sec, ang, _ = sp["sec"]
    prim = []
    for i, (a, L) in enumerate(lobes):
        tip = B + L * np.array([math.sin(a), math.cos(a)])
        o = B.copy()
        basal = abs(a) > 1.35 and (1 if a > 0 else -1) in lat
        if basal:
            al_, Ll = lat[1 if a > 0 else -1]
            o = B + rng.uniform(0.05, 0.10) * Ll * np.array([math.sin(al_), math.cos(al_)])
        dv = tip - o
        Lv = float(np.linalg.norm(dv))
        d = dv / Lv
        n = max(3, int(round(n_sec * Lv / 0.75 * var["sec"])))
        sides = {}
        for s in (+1, -1):
            g = (np.arange(n) + 0.35 + (0.5 * var["alt"] if s > 0 else 0) + rng.uniform(-0.3, 0.3, n)) / n
            oo = np.sort(0.06 + 0.80 * np.clip(g, 0, 1) * Lv)
            th = np.radians(ang + 8 * (0.5 - oo / Lv) + rng.normal(0, 5.0, n))
            sides[s] = {"t0": oo, "cot": 1 / np.tan(th), "str": 0.8 + 0.4 * rng.random(n), "kappa": 0.6,
                        "wig": np.minimum(rng.uniform(0.006, 0.012, n), 0.2 * 0.8 * Lv / n)}
        prim.append({"a": a, "L": Lv, "o": o, "d": d, "perp": np.array([d[1], -d[0]]), "sec": sides,
                     "basal": basal})
    geo["prim"] = prim
    geo["tooth_rng"] = (lb["teeth"], lb["tooth_amp"])
    return geo


def palmate_teeth(sp, geo, rng):
    """2-6 coarse acute teeth per lobe flank where secondaries reach the margin, leaning
    toward the lobe tip: a straight to slightly convex basal flank, a concave apical
    flank, rounded sinuses (Trees and Shrubs Online, Platanus x hispanica)."""
    P, U, T, N = geo["P"], geo["U"], geo["T"], geo["N"]
    eid = geo["eid"]
    (n_lo, n_hi), (a_lo, a_hi) = geo["tooth_rng"]
    V, kind = geo["V"], geo["vkind"]
    K = len(V)
    ends = []  # (U at the vein end, primary index)
    for pi, pr in enumerate(geo["prim"]):
        for s in (+1, -1):
            sd = pr["sec"][s]
            for j in range(len(sd["t0"])):
                ax = np.linspace(0, 0.6, 400)
                along = sd["t0"][j] + ax * sd["cot"][j] + sd["kappa"] * ax ** 2
                pts = pr["o"][None] + along[:, None] * pr["d"][None] + s * ax[:, None] * pr["perp"][None]
                ins = points_inside(P, pts)
                out = np.nonzero(~ins)[0]
                if len(out) == 0 or out[0] == 0:
                    continue
                q = pts[out[0]]
                k = int(np.argmin(np.hypot(P[:, 0] - q[0], P[:, 1] - q[1])))
                ends.append((U[k], k, pi))
    teeth = {k: [] for k in ("U", "A", "sig", "wp", "wd", "tl", "bend", "re", "fe", "round")}
    # flanks: edges whose one end is a lobe tip
    for e in range(K):
        a_k, b_k = kind[e], kind[(e + 1) % K]
        if "tip" not in (a_k, b_k) or a_k == b_k:
            continue
        tip_v = e if a_k == "tip" else (e + 1) % K
        lobe_i = geo["lobe_of"][tip_v]
        L = geo["lobes"][lobe_i][1]
        on = [(u, k) for (u, k, pi) in ends if eid[k] == e]
        if not on:
            continue
        # position along the flank (0 at the far end, 1 at the tip)
        tipP = V[tip_v]
        far = V[(e + 1) % K] if tip_v == e else V[e]
        flen = np.linalg.norm(tipP - far)
        cand = []
        for (u, k) in on:
            fr = 1 - np.linalg.norm(P[k] - tipP) / max(flen, 1e-6)
            if 0.1 < fr < 0.85:
                cand.append((u, k, fr))
        # teeth 1.5-3 cm apart at most (a flank is never a saw)
        nt = min(len(cand), int(rng.integers(n_lo, n_hi)), max(1, int(flen / 0.08)))
        if nt == 0:
            continue
        pick = sorted(rng.choice(len(cand), nt, replace=False))
        for ci in pick:
            u, k, fr = cand[ci]
            to_tip = tipP - P[k]
            sig = 1.0 if np.dot(T[k], to_tip) > 0 else -1.0
            A = min(0.5 * (a_lo + a_hi) * rng.lognormal(0.0, 0.4), 1.6 * a_hi) * L * (0.6 + 0.4 * smoothstep(0.2, 0.6, fr))
            tl = math.tan(math.radians(rng.uniform(5, 20)))
            teeth["U"].append(u - sig * A * tl)
            teeth["A"].append(A)
            teeth["sig"].append(sig)
            teeth["wp"].append(A * rng.uniform(1.8, 2.6))
            teeth["wd"].append(A * rng.uniform(2.0, 3.0))
            teeth["tl"].append(tl)
            teeth["bend"].append(0.0)
            teeth["re"].append(1.0)                       # straight basal flank, filleted start
            teeth["fe"].append(rng.uniform(1.3, 1.8))     # concave apical flank
            teeth["round"].append(0.0)
    order = np.argsort(teeth["U"])
    geo["teeth"] = {k: np.asarray(v, float)[order] for k, v in teeth.items()}
    geo["awns"] = []


def fan_geo(sp, var, rng, gnoise):
    """Ginkgo: straight lateral margins from the petiole, an irregularly undulate-crenate
    outer margin with small splits where vein bundles end, a central notch on 60 % of
    leaves (shallow or deep, near the centre) and 0-2 shallower incisions on either side;
    corners rounded (FNA vol. 2 Ginkgoaceae; Britannica on the range of lobing). The
    crenation is a sum of low bumps at the vein ends, each with its own phase jitter and
    size, a third missing, and whole stretches nearly entire (FNA: irregularly undulate to
    crenate, often minutely erose), so it never reads as a periodic pie-crust edge."""
    spread = rng.uniform(*sp["spread"])
    R0 = sp["R"] * var["w"]
    D = [0.0, rng.uniform(0.05, 0.15), rng.uniform(0.25, 0.5)][int(rng.choice(3, p=[0.4, 0.4, 0.2]))]
    phi0 = rng.normal(0, 0.06)
    wn = rng.uniform(0.10, 0.22)
    inc = [(rng.choice([-1, 1]) * rng.uniform(0.4, 0.9), min(rng.uniform(0.05, 0.15), 0.5 * max(D, 0.1)),
            rng.uniform(0.06, 0.12)) for _ in range(int(rng.integers(0, 3)))]
    splits = [(rng.uniform(-0.95, 0.95) * spread, rng.uniform(0.01, 0.03), rng.uniform(0.004, 0.01))
              for _ in range(int(rng.integers(2, 6)))]
    seedrow = rng.uniform(0, 50)
    # the dichotomous veins end along the margin about 1 mm apart (n_v ends)
    n_v = R0 * spread * 2 * sp["L_mm"] / 1.0
    pitch = 2 * spread / n_v
    nb = int(n_v) + 4
    b_jit = rng.uniform(-0.35, 0.35, nb)
    b_amp = 0.0015 * rng.lognormal(0.0, 0.6, nb) * (rng.random(nb) > 0.35)

    def crenate(phi):
        u = (phi + spread) / pitch - 0.5
        k0 = np.floor(u).astype(np.int64)
        acc = np.zeros(np.shape(phi))
        for dk in (-1, 0, 1, 2):
            k = np.clip(k0 + dk, 0, nb - 1)
            dp_ = u - k - b_jit[k]
            acc = acc + b_amp[k] * np.cos(np.pi * np.clip(dp_, -0.5, 0.5)) ** 2
        return acc * smoothstep(0.3, 0.7, gnoise.fbm1(phi * 4 + 2.0, 2, 4.4))

    def Rfun(phi):
        e = phi / spread
        R = R0 * (1 - 0.10 * e ** 2) * (1 + 0.036 * (gnoise.fbm1(phi * 5 + seedrow, 3) - 0.5)
                                       + 0.012 * (gnoise.fbm1(phi * 22, 2, 3.3) - 0.5)
                                       + 0.009 * (gnoise.fbm1(phi * 70 + seedrow, 2, 7.7) - 0.5)
                                       + crenate(phi))
        R = R * (1 - D * np.clip(1 - np.abs(phi - phi0) / wn, 0, 1) ** 1.4)
        for (pc, dd, ww) in inc:
            R = R * (1 - dd * np.clip(1 - np.abs(phi - pc) / ww, 0, 1) ** 1.6)
        for (pc, dd, ww) in splits:
            R = R * (1 - dd * np.clip(1 - np.abs(phi - pc) / ww, 0, 1) ** 0.7)
        return R

    phis = np.linspace(spread, -spread, 5000)
    Rs = Rfun(phis)
    arc = np.stack([Rs * np.sin(phis), Rs * np.cos(phis)], -1)
    O = np.array([0.0, 0.0])
    V = np.array([O, arc[0], arc[-1]])
    Pd, eid = rounded_path(V, [0.0, 0.045, 0.045], [rng.uniform(-0.03, 0.0), 0.0, rng.uniform(-0.03, 0.0)],
                           custom={1: arc})
    pet_dir = np.array([math.sin(var["pet_rot"]), -math.cos(var["pet_rot"])])
    w_mid = sp["w1_mm"] / sp["L_mm"]
    geo = {"kind": "poly", "Pd": Pd, "eid_d": eid, "W": R0 * math.sin(min(spread, 1.2)), "spread": spread,
           "R0": R0, "Rfun": Rfun, "O": O, "notch": D, "teeth": None, "awns": [],
           "petiole": petiole_spec(sp, var, O + np.array([0.0, 0.015]), pet_dir, max(1.3 * w_mid, 0.9 * sp["petiole"][1]))}
    return geo


SHAPES = {"pinnate": pinnate_geo, "palmate": palmate_geo, "fan": fan_geo, "lobed": lobed_geo}


def finish_poly(geo, px):
    """Resample the dense outline to uniform 0.4 px spacing and set its frame."""
    attrs = {}
    for k in ("side_d", "t_d", "eid_d"):
        if k in geo:
            attrs[k] = geo[k]
    P, U, Ltot, res = resample_closed(geo["Pd"], 0.4 * px, attrs)
    T, N = poly_frame(P)
    geo.update({"P": P, "U": U, "Ltot": Ltot, "T": T, "N": N})
    if "side_d" in res:
        geo["side"] = res["side_d"]
    if "t_d" in res:
        geo["t"] = res["t_d"]
    if "eid_d" in res:
        geo["eid"] = res["eid_d"]


# ---------------------------------------------------------------------------
# variant parameters
# ---------------------------------------------------------------------------

CLASSES = ["young", "sun", "shade", "old"]
# Class odds (young, sun, shade, old): a fresh flush is a brief share of an evergreen
# street crown seen from below, a larger one in spring on the deciduous trees (modelling).
CLASS_P = {"evergreen": [0.05, 0.40, 0.40, 0.15], "deciduous": [0.15, 0.35, 0.35, 0.15]}


def variant_classes(sp, n):
    """Leaf class of each variant of a species, so that two variants are never the same
    class. A street crown seen from below is mostly mature leaves, so the first variants
    take the mature classes (sun, shade, old) by their odds without repeats and the young
    flush comes after them; then the cycle repeats. Depends on the species and the
    variant index only, so a subset run gives the same classes."""
    rng = np.random.default_rng(np.random.SeedSequence([SEED, zlib.crc32(sp["key"].encode()), 4099]))
    odds = np.array(CLASS_P["deciduous" if sp.get("deciduous") else "evergreen"])
    out = []
    while len(out) < n:
        left = [1, 2, 3]
        while left:
            k = left[int(rng.choice(len(left), p=odds[left] / odds[left].sum()))]
            left.remove(k)
            out.append(CLASSES[k])
        out.append(CLASSES[0])
    return out[:n]


def variant_cycle(sp, vi, k, salt):
    """Form class 0..k-1 of variant vi: each run of k variants takes every class once, in
    a deterministic order per species (so two variants of a species differ in form)."""
    rng = np.random.default_rng(np.random.SeedSequence([SEED, zlib.crc32(sp["key"].encode()), salt, vi // k]))
    return int(rng.permutation(k)[vi % k])


def variant_params(rng, sp, cls, vi):
    """Per-leaf draws. Within one crown the length:width ratio varies by roughly 10-20 %
    CV, the widest point moves, tips range from acute to obtuse and bases are often
    slightly oblique; sun leaves are narrower and more revolute, shade leaves broader,
    flatter and longer-tipped (Givnish 1988, Aust. J. Plant Physiol. 15:63)."""
    return {"seed": int(rng.integers(1 << 30)),
            "w": rng.uniform(0.82, 1.18) * {"sun": 0.9, "shade": 1.12}.get(cls, 1.0),
            "dp": rng.normal(0, 0.07),
            "wl": 1 + rng.uniform(-0.12, 0.12), "wr": 1 + rng.uniform(-0.12, 0.12),
            "obl": rng.uniform(0, 0.06), "obl_side": int(rng.choice([-1, 1])),
            "bow": rng.uniform(-0.06, 0.06), "se": rng.uniform(0.8, 1.25, 4),
            "sec": rng.uniform(0.9, 1.1), "alt": rng.uniform(0.2, 0.6),
            "fal_u": rng.uniform(0, 1), "fal_sign": int(rng.choice([-1, 1])),
            "pet_rot": rng.normal(0, 0.06), "pet_kappa": rng.normal(0, 1.0),
            "ac_len": rng.uniform(0.6, 1.5) * (1.2 if cls == "shade" else 1.0),
            "tip_k": 0.85 if cls == "shade" else 1.0,
            "form_k": 1.3 if cls == "sun" else (0.85 if cls == "shade" else 1.0),
            # where in the flora's L/W range the blade falls: sun narrow, shade broad
            "lw_u": rng.uniform(*{"sun": (0.5, 1.0), "shade": (0.0, 0.5)}.get(cls, (0.2, 0.8))),
            "form_c": variant_cycle(sp, vi, 3, 7),
            "cls": cls}


# ---------------------------------------------------------------------------
# fields over the pixel grid
# ---------------------------------------------------------------------------

def frame_bounds(geo):
    if geo["kind"] == "poly":
        P = geo["Pd"]
        x0, x1, y0, y1 = P[:, 0].min(), P[:, 0].max(), P[:, 1].min(), P[:, 1].max()
    else:
        n = 400
        Xc, Yc = np.meshgrid(np.linspace(-0.8, 0.8, n), np.linspace(-0.3, 1.15, n))
        d = geo["sdf"](Xc, Yc)
        ys, xs = np.nonzero(d > 0)
        x0, x1 = Xc[0, xs.min()] - 0.005, Xc[0, xs.max()] + 0.005
        y0, y1 = Yc[ys.min(), 0] - 0.005, Yc[ys.max(), 0] + 0.005
    pt = geo["petiole"]
    dx, dy = pt["dir"]
    L = pt["len"]
    for f in (0.5, 1.0):
        e = pt["base"] + pt["dir"] * (f * L + pt["pw0"] * 2) + pt["kappa"] * (f * L) ** 2 * np.array([dy, -dx])
        x0, x1, y0, y1 = min(x0, e[0] - pt["pw0"]), max(x1, e[0] + pt["pw0"]), min(y0, e[1]), max(y1, e[1])
    return x0, x1, y0 - 0.005, y1 + 0.03  # head room for the apical awn


def petiole_sdf(X, Y, pt):
    """Petiole distance: flows out of the blade (as wide as the midrib base at the join),
    tapers to its own width over the first quarter, may thicken at the stem end, bends
    gently, and ends in a flat abscission cut; adult Eucalyptus petioles are flattened and
    twisted, so their apparent width falls toward the middle."""
    bx, by = pt["base"]
    dx, dy = pt["dir"]
    rx, ry = X - bx, Y - by
    along = rx * dx + ry * dy          # > 0 down the petiole
    acr = rx * dy - ry * dx
    L = pt["len"]
    acr = acr - pt["kappa"] * np.clip(along, 0, None) ** 2
    across = np.abs(acr)
    pw = pt["w_join"] + (pt["pw0"] - pt["w_join"]) * smoothstep(0.0, 0.5 * L, along)
    pw = pw * (1 + pt["swell"] * smoothstep(0.75 * L, L, along) + pt["pulvinus"] * smoothstep(0.85 * L, L, along))
    if pt["twist"]:
        pw = pw * (0.55 + 0.45 * np.abs(np.cos(np.pi * np.clip(along, 0, L) / L)))
    d = pw - across
    d = np.minimum(d, L - along)       # flat abscission end
    d = np.minimum(d, along + 0.05)
    return d, along, across, pw


def make_fields(sp, var, size):
    rng = np.random.default_rng(var["seed"])
    gnoise = Noise(var["seed"] + 7)
    geo = SHAPES[sp["type"]](sp, var, rng, gnoise)
    x0, x1, y0, y1 = frame_bounds(geo)
    span = max(x1 - x0, y1 - y0) * 1.06
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    px = span / size
    xs = cx - span / 2 + (np.arange(size) + 0.5) * px
    ys = cy + span / 2 - (np.arange(size) + 0.5) * px  # row 0 = top (the tip)
    X, Y = np.meshgrid(xs, ys)
    x_left, y_top = cx - span / 2, cy + span / 2
    mm = 1.0 / sp["L_mm"]
    F = {"X": X, "Y": Y, "px": px, "geo": geo, "mm": mm, "px_mm": px * sp["L_mm"]}

    # --- outline, teeth, awns
    teeth = None
    if geo["kind"] == "poly":
        finish_poly(geo, px)
        if sp["type"] == "pinnate" and geo.get("teeth_spec"):
            pinnate_teeth(sp, geo, rng, var)
        elif sp["type"] == "palmate":
            palmate_teeth(sp, geo, rng)
        teeth = geo.get("teeth")
        of = outline_fields(geo, X, Y, x_left, y_top, px)
        v = -of["d_base"]
        g, tw, tbend, tA = tooth_field(of["U"], v, teeth)
        # teeth live in the margin band only: fade them out inward (keeps d monotone in v)
        a_max = float(teeth["A"].max()) if teeth is not None and len(teeth["A"]) else 1e-3
        band = smoothstep(-2.0 * a_max, 0.0, v)
        g, tw, tbend, tA = g * band, tw * band, tbend * band, tA * band
        d_blade = of["d_base"] + g
        F.update({"Nout": of["N"], "Uarc": of["U"], "tooth_g": g, "tooth_w": tw, "tooth_bend": tbend,
                  "tooth_A": tA, "v_base": v, "side": of.get("side")})
    else:
        d_blade = geo["sdf"](X, Y)
        gy, gx = np.gradient(d_blade)
        gn = np.maximum(np.hypot(gx, gy), 1e-12)
        z = np.zeros_like(X)
        F.update({"Nout": np.stack([-gx / gn, gy / gn], -1), "Uarc": None, "tooth_g": z,
                  "tooth_w": z, "tooth_bend": z, "tooth_A": z, "v_base": -d_blade, "side": None})
        d_blade = d_blade / np.maximum(gn / px, 0.3)   # to a near-true distance

    d_pet, p_along, p_across, p_w = petiole_sdf(X, Y, geo["petiole"])
    d = smax(d_blade, d_pet, 0.018)    # a filleted, decurrent join (no collar, no notch)
    # petiole colour and form ramp in over a few millimetres round the join: the midrib runs
    # on into the petiole, the blade base is decurrent onto it (Ellis et al. 2009), no seam
    F["pet_w"] = np.maximum(smoothstep(-0.6 * mm, 0.6 * mm, d_pet - d_blade) * smoothstep(-2.0 * mm, 4.0 * mm, p_along),
                            smoothstep(0.5 * mm, -0.5 * mm, p_across - p_w) * smoothstep(-3.0 * mm, 3.0 * mm, p_along))
    # petiole territory: margin features (roll, rim, tomentum edge) stay off it
    F["pet_zone"] = smoothstep(-2 * px, 2 * px, d_pet - d_blade)
    F.update({"d_blade": d_blade, "d": d, "pet_across": p_across, "pet_pw": p_w, "pet_along": p_along})
    F["rng"] = rng
    F["gnoise"] = gnoise
    F["x_left"], F["y_top"] = x_left, y_top
    return F


def wiggle_fn(gnoise, axv, sd, scale, env, salt):
    """Per-vein sinuous offset for secondary_field: a 1-D noise along the vein's course
    (tabulated, then interpolated), enveloped so the vein still leaves its origin and, for
    craspedodromous veins, still ends at its tooth."""
    amp = sd.get("wig")
    if amp is None or not np.any(amp):
        return None
    top = float(np.max(axv)) + 1e-6
    xs = np.linspace(0.0, top, 256)
    tabs = [gnoise.fbm1(xs / scale + 7.0 * j + salt, 2, 0.53) - 0.5 for j in range(len(amp))]

    def wig(j):
        return amp[j] * np.interp(axv, xs, tabs[j]) * env
    return wig


def vein_fields(sp, var, F):
    """Distances and widths of each vein order, gap coordinates, rel and tc."""
    X, Y, px, geo, mm = F["X"], F["Y"], F["px"], F["geo"], F["mm"]
    gnoise = F["gnoise"]
    d_in = np.maximum(F["d_blade"], 0.0)
    w1_0 = sp["w1_mm"] * mm
    w2_share = sp.get("w2_share", 0.40)
    kind = sp["type"]
    out = {}
    if kind in ("pinnate", "lobed"):
        t = Y
        xm, dxm = geo["midrib"](t)
        cphi = 1 / np.sqrt(1 + dxm ** 2)
        xo = (X - xm) * cphi
        ax = np.abs(xo)
        right = xo >= 0
        tc = np.clip(t, 0, 1)
        if kind == "pinnate":
            hw0 = np.where(right, np.interp(t, geo["hw_t"], geo["hw"][+1]), np.interp(t, geo["hw_t"], geo["hw"][-1]))
        else:
            hw0 = geo["env"](tc)
        hw0 = np.maximum(hw0, 1e-3)
        w1 = w1_0 * (1 - 0.75 * tc)
        mid_d = ax
        # the midrib fades out down the petiole (a hard stop leaves a seam in the normals)
        mid_ok = smoothstep(-0.05, -0.01, t) * (t < 1.0)
        rel0 = np.clip(ax / hw0, 0, 1.25)
        q = np.zeros(X.shape)
        sec_d = np.full(X.shape, 9.0)
        w2 = np.full(X.shape, 1e-4)
        sstr = np.zeros(X.shape)
        valid = np.zeros(X.shape, bool)
        jidx = np.zeros(X.shape, np.int64)
        crasp = sp.get("loop", "craspedo") == "craspedo"
        env_w = smoothstep(0.0, 0.25, rel0) * (smoothstep(1.0, 0.75, rel0) if crasp else 1.0)
        for s in (+1, -1):
            sd = geo["sec"].get(s)
            if sd is None:
                continue
            wig = wiggle_fn(gnoise, ax, sd, 0.25 * geo["W"], env_w, 31.0 * (s > 0))
            qs, js, ds, vs = secondary_field(t, ax, sd["t0"], sd["cot"], sd["arch"], rel0 ** 4, 4 * rel0 ** 3 / hw0,
                                             wig=wig)
            m = right if s > 0 else ~right
            t0j = sd["t0"][js]
            # secondaries taper toward the margin to a fraction of their basal width
            w2s = w2_share * w1_0 * (1 - 0.75 * np.clip(t0j, 0, 1)) * (1 - 0.75 * np.clip(rel0, 0, 1)) * sd["str"][js]
            if kind == "lobed":
                along = ax / np.maximum(np.sin(np.arctan(1 / sd["cot"][js])), 0.2)
                Lk = sd["len"][np.minimum(js, len(sd["len"]) - 1)] if len(sd["len"]) else np.ones_like(along)
                ext = smoothstep(0.92 * Lk, 0.82 * Lk, along)
            else:
                ext = 1.0
            if "stop" in sd:   # incomplete secondaries fade out before the margin
                stp = sd["stop"][js]
                ext = ext * smoothstep(stp + 0.05, stp - 0.1, rel0)
            q = np.where(m, qs, q)
            sec_d = np.where(m, ds, sec_d)
            w2 = np.where(m, w2s, w2)
            sstr = np.where(m, sd["str"][js] * ext * vs, sstr)
            valid = np.where(m, vs, valid)
            jidx = np.where(m, js + (0 if s > 0 else 1000), jidx)
        # valley oak: secondaries fork into the lobules, weaker veins run toward the sinuses
        for b in geo.get("branches", []):
            rx, ry = X - b["o"][0], Y - b["o"][1]
            al = rx * b["d"][0] + ry * b["d"][1]
            alc = np.clip(al, 0, b["L"])
            db = np.hypot(rx - alc * b["d"][0], ry - alc * b["d"][1])
            w2b = w2_share * w1_0 * (1 - 0.75 * float(np.clip(b["o"][1], 0, 1))) * 0.55 * b["w"] \
                * (1 - 0.5 * np.clip(al / b["L"], 0, 1))
            sb = b["str"] * smoothstep(b["L"], 0.85 * b["L"], al) * (al > -w1_0)
            take = (db < sec_d) & (sb > 0.05)
            sec_d = np.where(take, db, sec_d)
            w2 = np.where(take, w2b, w2)
            sstr = np.where(take, sb, sstr)
        # secondaries flare into the midrib (decurrent junction)
        w2 = w2 * (1 + 1.2 * np.exp(-np.maximum(ax - w1, 0) / (2 * w1_0)))
        sstr = sstr * smoothstep(0.6 * w1, 1.4 * w1, ax) * (t > 0)
        gap_u = q - np.floor(q)
        loop = sp.get("loop", "craspedo")
        loop_d = np.full(X.shape, 9.0)
        w_loop = 0.5 * w1_0 * 0.4
        if loop == "festoon":
            # level sets drawn by gradient-normalised distance: the loop keeps its width where
            # it turns (no crescent hooks)
            def lsd(f):
                gy_, gx_ = np.gradient(f)
                gm = np.hypot(gx_, gy_) / px
                return np.abs(f) / np.clip(gm, 0.3 / hw0, 6.0 / hw0)
            rl = 0.76 + 0.08 * np.sin(np.pi * gap_u)
            loop_d = lsd(rel0 - rl)
            sstr = sstr * smoothstep(rl + 0.03, rl - 0.01, rel0)
            rl2 = rl + 0.55 * (1 - rl) + 0.03 * np.sin(2 * np.pi * gap_u)
            out["loop2_d"] = lsd(rel0 - rl2)
            loop_ok = smoothstep(0.04, 0.12, tc) * smoothstep(1.0, 0.9, tc)
            out["loop_ok"] = loop_ok
        elif loop == "intramarginal":
            # the intramarginal vein festoons: it bows inward between the secondary
            # junctions and runs closer to the margin near base and apex (Ellis et al. 2009;
            # PlantNET on Tristaniopsis and Lophostemon), never a constant-inset bevel
            d_im = sp["im_mm"] * mm * (1 + 0.4 * np.abs(np.sin(np.pi * q))) * (0.7 + 0.3 * np.sin(np.pi * tc))
            loop_d = np.abs(d_in - d_im)
            sstr = sstr * smoothstep(d_im - 1.5 * w_loop, d_im + 2 * w_loop, d_in)
            out["loop_ok"] = smoothstep(0.03, 0.1, tc) * smoothstep(1.0, 0.93, tc)
        out.update({"mid_d": mid_d, "w1": w1, "mid_ok": mid_ok, "sec_d": sec_d, "w2": w2, "sec_str": sstr,
                    "q": q, "gap_u": gap_u, "vein_j": jidx, "rel": np.clip(rel0, 0, 1), "tc": tc,
                    "gap_id": np.floor(q).astype(np.int64) + np.where(right, 0, 1000),
                    "loop_d": loop_d, "w_loop": w_loop, "along_v": ax, "along_t": t, "ax": ax})
        if sp.get("inter"):
            qi = q - 0.5
            # distance to the intersecondary ~ its phase share of the gap times the gap width
            gapw = np.where(np.abs(q - np.round(q)) > 1e-6, sec_d / np.maximum(np.abs(q - np.round(q)), 1e-3), 0.0)
            out["inter_d"] = np.abs(qi - np.round(qi)) * gapw
            out["inter_ok"] = valid * smoothstep(0.62, 0.35, rel0) * smoothstep(0.15, 0.3, rel0) * (t > 0.05) * (t < 0.92)
    elif kind == "palmate":
        B = geo["B"]
        rx, ry = X - B[0], Y - B[1]
        phi = np.arctan2(rx, ry)
        best_tube = np.full(X.shape, 9.0)
        soft_tube = np.full(X.shape, 9.0)
        mid_d = np.full(X.shape, 9.0)
        w1 = np.full(X.shape, w1_0)
        # ownership: sector boundaries are rays through the sinuses (and straight down)
        tips = [pr["a"] for pr in geo["prim"]]
        bounds_a = [0.5 * (tips[i] + tips[i + 1]) for i in range(len(tips) - 1)]
        Vs = geo["V"][[i for i, k in enumerate(geo["vkind"]) if k == "sinus"]]
        if len(Vs) == len(bounds_a):
            bounds_a = [math.atan2(v[0], v[1]) for v in Vs]
        owner = np.zeros(X.shape, np.int64)
        for bi, ba in enumerate(bounds_a):
            owner = np.where(phi < ba, bi + 1, owner)
        bnd_d = np.full(X.shape, 9.0)
        for ba in bounds_a + [math.pi]:
            dirb = np.array([math.sin(ba), math.cos(ba)])
            al = rx * dirb[0] + ry * dirb[1]
            dd = np.where(al > 0, np.abs(rx * dirb[1] - ry * dirb[0]), np.hypot(rx, ry))
            bnd_d = np.minimum(bnd_d, dd)
        q = np.zeros(X.shape)
        sec_d = np.full(X.shape, 9.0)
        w2 = np.full(X.shape, 1e-4)
        sstr = np.zeros(X.shape)
        jidx = np.zeros(X.shape, np.int64)
        relp = np.zeros(X.shape)
        al_own = np.zeros(X.shape)
        ac_own = np.zeros(X.shape)
        L_max = max(pr["L"] for pr in geo["prim"])
        for i, pr in enumerate(geo["prim"]):
            d_, L, o = pr["d"], pr["L"], pr["o"]
            rxi, ryi = X - o[0], Y - o[1]
            al = rxi * d_[0] + ryi * d_[1]
            ac = rxi * pr["perp"][0] + ryi * pr["perp"][1]
            alc = np.clip(al, 0, 0.94 * L)
            dist = np.hypot(rxi - alc * d_[0], ryi - alc * d_[1])
            # width follows the primary's length (short basal primaries are much thinner)
            wv = w1_0 * (1 - 0.7 * np.clip(al / L, 0, 1)) * max((L / L_max) ** 0.8, 0.4)
            tube = dist - wv
            closer = tube < best_tube
            best_tube = np.where(closer, tube, best_tube)
            soft_tube = smin(soft_tube, tube, 1.5 * w1_0)   # a filleted fan at the junction
            mid_d = np.where(closer, dist, mid_d)
            w1 = np.where(closer, wv, w1)
            m = owner == i
            aac = np.abs(ac)
            al_own = np.where(m, al, al_own)
            ac_own = np.where(m, aac, ac_own)
            rel_i = aac / np.maximum(aac + d_in, 1e-4)
            for s in (+1, -1):
                sd = pr["sec"][s]
                mm_ = m & ((ac >= 0) if s > 0 else (ac < 0))
                wig = wiggle_fn(gnoise, aac, sd, 0.06, smoothstep(0.0, 0.25, rel_i) * smoothstep(1.0, 0.8, rel_i),
                                13.0 * i + 5.0 * s)
                qs, js, ds, vs = secondary_field(al, aac, sd["t0"], sd["cot"], sd["kappa"], aac ** 2, 2 * aac, wig=wig)
                w2s = 0.40 * wv * (1 - 0.75 * rel_i) * sd["str"][js]
                q = np.where(mm_, qs, q)
                sec_d = np.where(mm_, ds, sec_d)
                w2 = np.where(mm_, w2s, w2)
                sstr = np.where(mm_, sd["str"][js] * vs, sstr)
                jidx = np.where(mm_, js + 100 * i + (0 if s > 0 else 50), jidx)
                relp = np.where(mm_, rel_i, relp)
        mid_d = np.maximum(soft_tube + w1, 0.0)
        own_fade = smoothstep(0.004, 0.02, bnd_d)
        sstr = sstr * smoothstep(0.004, 0.014, bnd_d) * smoothstep(0.8 * w1, 1.6 * w1, mid_d)
        w2 = w2 * (1 + 1.0 * np.exp(-np.maximum(mid_d - w1, 0) / (2 * w1_0)))
        tc = np.clip((Y - geo["V"][:, 1].min()) / (geo["V"][:, 1].max() - geo["V"][:, 1].min()), 0, 1)
        rel = np.clip(mid_d / np.maximum(mid_d + d_in, 1e-4), 0, 1)
        out.update({"mid_d": mid_d, "w1": w1, "mid_ok": smoothstep(geo["petiole"]["base"][1] - 0.04, geo["petiole"]["base"][1] - 0.01, Y),
                    "sec_d": sec_d, "w2": w2, "sec_str": sstr, "q": q, "gap_u": q - np.floor(q), "vein_j": jidx,
                    "gap_id": np.floor(q).astype(np.int64) + 1000 * (jidx // 50),
                    "rel": rel, "tc": tc, "loop_d": np.full(X.shape, 9.0), "w_loop": 1e-4,
                    "along_v": ac_own, "along_t": al_own, "ax": mid_d, "own_fade": own_fade})
    else:  # fan: dichotomous veins in polar coordinates round the petiole top
        O = geo["O"]
        rx, ry = X - O[0], Y - O[1]
        r = np.hypot(rx, ry)
        phi = np.arctan2(rx, ry)
        spread = geo["spread"]
        eta = np.clip(phi / spread, -1, 1)
        n0 = 2
        s_max = 0.85 * mm         # veins fork once they are ~0.85 mm apart (modelling value)
        K = 9
        pos = np.zeros(X.shape)
        lev = np.zeros(X.shape)
        rfk = np.zeros(X.shape)       # radius of the fork the texel's vein last left
        spacing = np.full(X.shape, 1.0)
        hrng = np.random.default_rng(var["seed"] + 3)
        jit = hrng.random((K, n0 << K))
        for k in range(K):
            Nk = n0 << k
            j = np.clip(np.floor((eta + 1) / 2 * Nk).astype(np.int64), 0, Nk - 1)
            cp = -1 + (2 * j + 1) / Nk
            rf = Nk * s_max / (2 * spread) * (0.6 + 0.8 * jit[k, j])
            sgo = smoothstep(rf, rf + 0.06 * geo["R0"], r)
            child = cp + np.sign(eta - cp + 1e-9) * sgo / (2 * Nk)
            if k == 0:
                pos = cp
                spacing = 2 * spread * r / Nk
            pos = np.where(r > rf, child, pos)
            spacing = np.where(r > rf, 2 * spread * r / (2 * Nk), spacing)
            lev = np.where(r > rf, k + 1, lev)
            rfk = np.where(r > rf, rf, rfk)
        sec_d = np.abs(eta - pos) * spread * r
        # each daughter starts a little thinner than its parent and reaches full width
        # 1.5 mm past the fork, so the Y-forks read (FNA Ginkgoaceae: veins fork repeatedly)
        w2 = 0.05 * mm * (0.6 + 0.4 * smoothstep(0.0, 1.5 * mm, r - rfk))
        R = geo["Rfun"](phi)
        rel = np.clip(r / np.maximum(R, 1e-3), 0, 1)
        mid_d = np.abs(rx)
        out.update({"mid_d": mid_d, "w1": np.full(X.shape, w1_0), "mid_ok": smoothstep(0.05, 0.03, r), "sec_d": sec_d, "w2": w2,
                    "sec_str": (r > 0.01) * 1.0, "q": eta, "gap_u": np.zeros(X.shape), "vein_j": lev.astype(np.int64),
                    "rel": rel, "tc": rel, "loop_d": np.full(X.shape, 9.0), "w_loop": 1e-4, "spacing": spacing,
                    "along_v": r, "ax": mid_d, "fan_pos": pos, "fan_eta": eta, "fan_r": r})
    out["d_in"] = d_in
    return out


def tertiary_fields(sp, F, V, noise):
    """Tertiary and quaternary veins, freely ending veinlets and the areole patchwork, band-
    limited by their size in texels. Each order is bounded by the order above (Ellis et al.
    2009, Manual of Leaf Architecture): percurrent rungs run from secondary to secondary
    (irregular spacing, some forked, few missing, flared where they join); a reticulate
    3rd-order net is evaluated per intercostal area, so its walls meet the secondaries at T
    junctions, with curved sides, unequal and partly incomplete walls (Ellis et al. 2009);
    areoles nest in the 3rd-order cells or between the rungs, and about 60 % hold a freely
    ending veinlet. Relief profiles are Gaussian swales (no bevelled walls)."""
    X, Y, px, mm = F["X"], F["Y"], F["px"], F["mm"]
    px_mm = F["px_mm"]
    kind = sp.get("tert", "none")
    thick = sp["thick"]
    tert_line = np.zeros(X.shape)
    tert_h = np.zeros(X.shape)
    w2 = V["w2"]
    gid = V.get("gap_id", V["vein_j"])
    wmin = 2.5 * px if thick >= 0.6 else 2 * px      # no groove narrower than 4-5 px (no 1-px V-cuts)
    parent = None
    w3 = np.full(X.shape, 0.04 * mm)
    fade_n = 1.0
    if kind == "percurrent":
        rung = sp["rung_mm"] * mm
        ang = math.radians(sp["sec"][1])
        # position along the secondaries: lines of constant va run across the gap,
        # about perpendicular to them (opposite percurrent, Ellis et al. 2009)
        va = V["along_v"] * math.sin(ang) + V.get("along_t", 0.0) * math.cos(ang)
        u = V["gap_u"]
        ph = noise.val[(gid * 17 + 3) & 511]
        bow = 2 * noise.val[(gid * 7 + 1) & 511] - 1
        x = va / rung
        # irregular spacing per gap: a monotone warp of the rung coordinate (slope > 0.5)
        x = x + 0.55 * (noise.fbm(x * 0.5 + 50.0 * noise.val[(gid * 29 + 5) & 511], np.full(x.shape, 0.61), 2) - 0.5)
        p = x + ph + 0.15 * (noise.fbm(X / rung * 0.6, Y / rung * 0.6, 3) - 0.5) \
            + 0.35 * bow * np.sin(np.pi * u) + 0.45 * (u - 0.5)
        pr = np.round(p).astype(np.int64)
        # rungs run continuously from secondary to secondary; few are missing
        kill = noise.val[(pr * 7 + gid * 13) & 511] < 0.04
        stren = 0.75 + 0.25 * noise.val[(pr * 3 + gid * 5 + 11) & 511]
        # about 15 % of rungs fork once (Y) near one end
        fork = noise.val[(pr * 19 + gid * 3 + 7) & 511] < 0.15
        fend = noise.val[(pr * 23 + gid * 11 + 1) & 511] < 0.5
        ue = np.where(fend, u, 1 - u)
        dl = np.where(fork, 0.22 * smoothstep(0.32, 0.0, ue), 0.0)
        gy, gx = np.gradient(p)
        gp = np.clip(np.hypot(gx, gy) / px, 0.3 / rung, 4.0 / rung)
        e = p - pr
        dist = np.minimum(np.abs(e - dl), np.abs(e + dl)) / gp      # gradient-normalised
        w3 = 0.35 * w2 * (1 + 0.6 * np.exp(-V["sec_d"] / (2 * w2))) * (1 - 0.25 * (dl > 0.02))
        gap_w = V["sec_d"] / np.maximum(np.minimum(u, 1 - u), 0.05)
        win = (~kill) * stren * smoothstep(0.8 * rung, 2.0 * rung, gap_w) * smoothstep(0.97, 0.88, V["rel"])
        fade_n = smoothstep(8, 16, sp["rung_mm"] / px_mm) if thick >= 0.6 else smoothstep(4, 8, sp["rung_mm"] / px_mm)
        fade_c = smoothstep(2, 4, sp["rung_mm"] / px_mm)
        tert_line = vein_line(dist, w3, px) * win * fade_c
        tert_h = swale(dist, np.maximum(w3, wmin)) * win * fade_n * (w3 / np.maximum(w2, 1e-9))
        cell_mm = 0.5 * sp["rung_mm"]
        parent = gid * 97 + pr
    elif kind == "reticulate":
        cell_mm = sp["tert_mm"]
        s = 1.0 / (cell_mm * mm)
        # a low warp varies the cell size; warps at the cell frequency and twice it bend
        # the sides, so no wall is a straight polygon edge
        wx = X * s + 0.9 * (noise.fbm(X * s * 0.35 + 11, Y * s * 0.35, 3) - 0.5) \
            + 0.9 * (noise.fbm(X * s + 3.7, Y * s, 2) - 0.5) + 0.35 * (noise.fbm(X * s * 2.3 - 6.1, Y * s * 2.3, 2) - 0.5)
        wy = Y * s + 0.9 * (noise.fbm(X * s * 0.35, Y * s * 0.35 + 7, 3) - 0.5) \
            + 0.9 * (noise.fbm(X * s + 1.9, Y * s - 5.3, 2) - 0.5) + 0.35 * (noise.fbm(X * s * 2.3 + 4.4, Y * s * 2.3 + 8, 2) - 0.5)
        # cells end at the secondaries (and at the loop / intramarginal vein beyond which
        # the secondaries stop)
        salt = np.where(V["sec_str"] > 0.2, gid, 99991)
        f1, f2, cid, cid2, _, _ = noise.cells(wx, wy, salt=salt, full=True)
        dist = 0.5 * (f2 - f1) / s
        es = noise.val[(cid * cid2 + cid + cid2) & 511]      # per-edge strength
        w3 = 0.04 * mm * (0.55 + 0.9 * es)
        fade_n = smoothstep(8, 16, cell_mm / px_mm) if thick >= 0.6 else smoothstep(4, 8, cell_mm / px_mm)
        fade_c = smoothstep(2, 4, cell_mm / px_mm)
        # unequal walls, many faint, some missing (Ellis et al. 2009: incomplete reticulum)
        ew = smoothstep(0.12, 0.3, es) * es ** 2
        tert_line = vein_line(dist, w3, px) * fade_c * (0.35 + 0.65 * ew)
        tert_h = swale(dist, np.maximum(w3, wmin)) * fade_n * 0.5 * ew
        parent = cid + 512 * salt
    else:
        cell_mm = 1.0
    # finest order: areoles, nested in the cells of the order above
    a_mm = sp.get("areole_mm", 0.8)
    sa = 1.0 / (a_mm * mm)
    axw = X * sa + 3.3 + 0.6 * (noise.fbm(X * sa * 0.3, Y * sa * 0.3, 2) - 0.5) + 0.45 * (noise.fbm(X * sa + 2.2, Y * sa - 1.1, 2) - 0.5)
    ayw = Y * sa + 0.6 * (noise.fbm(X * sa * 0.3 + 5, Y * sa * 0.3, 2) - 0.5) + 0.45 * (noise.fbm(X * sa - 4.1, Y * sa + 0.7, 2) - 0.5)
    f1, f2, cida, cidb, oxa, oya = noise.cells(axw, ayw, salt=parent, full=True)
    edge4 = 0.5 * (f2 - f1) / sa
    pillow = 1 - (f1 / np.maximum(f2, 1e-6)) ** 2
    a_fade = smoothstep(4, 8, a_mm / px_mm)
    quat_line = np.zeros(X.shape)
    quat_h = np.zeros(X.shape)
    if kind in ("percurrent", "reticulate"):
        w4 = 0.5 * w3
        es4 = noise.val[(cida * cidb + cida + cidb + 7) & 511]
        fade_c4 = smoothstep(2.5, 5, a_mm / px_mm)
        quat_line = vein_line(edge4, w4 * (0.6 + 0.8 * es4), px) * (0.5 + 0.5 * es4)
        # freely ending veinlets: from the wall toward the areole centre, ending free
        fev_on = noise.val[(cida * 5 + 3) & 511] < 0.6
        th = 2 * np.pi * noise.val[(cida * 13 + 1) & 511]
        ux, uy = np.cos(th), np.sin(th)
        proj = oxa * ux + oya * uy
        start = 0.08 + 0.3 * noise.val[(cida * 7 + 2) & 511]
        sproj = np.clip(proj, 0.0, 0.8)
        dfe = np.hypot(oxa - sproj * ux, oya - sproj * uy) / sa
        fev = vein_line(dfe, 0.6 * w4, px) * fev_on * smoothstep(start, start + 0.15, proj)
        quat_line = np.maximum(quat_line, 0.8 * fev) * fade_c4
        fade_n4 = smoothstep(6, 12, a_mm / px_mm)
        quat_h = np.maximum(swale(edge4, np.maximum(w4, 1.5 * px)), 0.7 * swale(dfe, np.maximum(0.6 * w4, 1.5 * px))
                            * fev_on * smoothstep(start, start + 0.15, proj)) * fade_n4 * 0.5 * (0.4 + 0.6 * es4)
    # tone varies smoothly within each areole (a pillow), never as flat facets
    if kind == "none" and "fan_eta" in V:
        # ginkgo: no areoles; tone streaks along the dichotomous veins (8:1)
        acr = V["fan_eta"] * F["geo"]["spread"] * V["fan_r"]
        cellv = noise.fbm(acr / (0.3 * mm) + 5.1, V["fan_r"] / (2.4 * mm), 3)
        pillow = np.zeros(X.shape)
    else:
        cellv = 0.5 + (noise.val[(cida * 3 + 1) & 511] - 0.5) * pillow
    return {"tert_line": tert_line, "tert_h": tert_h, "quat_line": quat_line, "quat_h": quat_h, "cellv": cellv,
            "areole_pillow": pillow, "areole_fade": a_fade, "areole_edge": edge4, "areole_id": cida,
            "areole_id2": cidb, "areole_f1": f1, "areole_f2": f2, "a_mm": a_mm, "cell_mm": cell_mm,
            "tert_fade_n": fade_n}


# ---------------------------------------------------------------------------
# damage
# ---------------------------------------------------------------------------

def window(F, x0, x1, y0, y1):
    """Row and column slices of the pixel window over the box x0..x1, y0..y1 (leaf units)."""
    px = F["px"]
    H, Wd = F["X"].shape
    c0 = int(max(0, math.floor((x0 - F["x_left"]) / px)))
    c1 = int(min(Wd, math.ceil((x1 - F["x_left"]) / px) + 1))
    r0 = int(max(0, math.floor((F["y_top"] - y1) / px)))
    r1 = int(min(H, math.ceil((F["y_top"] - y0) / px) + 1))
    return slice(r0, max(r0, r1)), slice(c0, max(c0, c1))


def scalloped_cut(F, noise, discs, k):
    """Signed distance (leaf units, negative inside) of a cut-out made of chewing bites:
    wobbly discs (two noise scales) joined by a minimum with only a small fillet k, so
    the cusps between bites stay sharp. Evaluated on the window round the discs."""
    full = np.full(F["X"].shape, 9.0)
    if not discs:
        return full
    cs = np.array([c for c, r in discs])
    rs = np.array([r for c, r in discs])
    pad = 1.5 * rs.max() + 4 * F["px"]
    sl = window(F, cs[:, 0].min() - pad, cs[:, 0].max() + pad, cs[:, 1].min() - pad, cs[:, 1].max() + pad)
    Xs, Ys = F["X"][sl], F["Y"][sl]
    if Xs.size == 0:
        return full
    acc = None
    for i, (c, r) in enumerate(discs):
        wob = 1 + 0.25 * (noise.fbm(Xs / r * 1.1 + c[0] * 9 + i, Ys / r * 1.1, 2) - 0.5) \
            + 0.12 * (noise.fbm(Xs / r * 4.4 + 3.1 * i, Ys / r * 4.4 + c[1] * 7, 2) - 0.5)
        dk = np.hypot(Xs - c[0], Ys - c[1]) - r * wob
        acc = dk if acc is None else smin(acc, dk, k)
    full[sl] = acc
    return full


def add_scallops(discs, rng, n, r_lo, r_hi):
    """Small mandible-sized bites centred on the boundary of a cut's base discs."""
    out = list(discs)
    for _ in range(n):
        c, r = discs[int(rng.integers(len(discs)))]
        th = rng.uniform(0, 2 * math.pi)
        out.append((c + r * np.array([math.cos(th), math.sin(th)]), rng.uniform(r_lo, r_hi)))
    return out


def sample_px(F, a, pt):
    """Value of a full-grid field at the texel nearest a leaf-unit point."""
    H, Wd = F["X"].shape
    c = int(np.clip((pt[0] - F["x_left"]) / F["px"], 0, Wd - 1))
    r = int(np.clip((F["y_top"] - pt[1]) / F["px"], 0, H - 1))
    return a[r, c]


def damage_fields(sp, var, F, V, Tt, noise):
    """Margin bites and interior holes with scalloped, mandible-sized edges that skirt the
    larger veins (a ragged strip of tissue stays along them), wound rims and chlorotic
    halos; clustered, vein-delimited fungal spots with halos, fruiting bodies of uneven
    size and zonation; species pests. Returns coverage masks (1 = removed) and colour
    masks."""
    X, Y, px, mm, rng = F["X"], F["Y"], F["px"], F["mm"], F["rng"]
    dmg = sp["damage"] * (1.6 if var["cls"] == "old" else (0.5 if var["cls"] == "young" else 1.0))
    age = sp["age"] * (1.6 if var["cls"] == "old" else (0.4 if var["cls"] == "young" else 1.0))
    H, Wd = X.shape
    cut = np.full(X.shape, 9.0)       # distance to the nearest cut-out (leaf units, + outside it)
    pests = sp.get("pests", [])
    mid_line = vein_line(V["mid_d"], V["w1"], px) * V["mid_ok"]
    sec_line = vein_line(V["sec_d"], V["w2"], px) * np.clip(V["sec_str"], 0, 1)
    vein_keep = np.clip(np.maximum(3 * mid_line, sec_line), 0, 1)
    W = F["geo"].get("W", 0.25)
    blade = (F["d_blade"] > 0) & (F["pet_w"] < 0.5)
    tissue_n = noise.fbm(X / (1.2 * mm) + 7.7, Y / (1.2 * mm), 3) - 0.5
    sc_hi = 1.0 * mm
    # margin bites. Feeding is clustered: one caterpillar or beetle eats a contiguous
    # stretch of margin, bite sizes are heavy-tailed and the deepest reach toward the
    # midrib (UC IPM pest notes on chewing damage). On coriaceous blades the bites are
    # shallow confluent arcs drawn out along the margin, on one stretch of one side, never
    # round punches; a bite never notches a strip narrower than itself (a narrow acumen is
    # lost whole instead).
    coriaceous = sp["thick"] >= 0.5
    marg = np.nonzero((np.abs(F["d_blade"]) < 1.5 * px) & (V["tc"] > 0.12) & (F["pet_w"] < 0.1) & (V["rel"] > 0.4))
    hw_loc = V["mid_d"] + np.maximum(F["d_blade"], 0)
    n_b = int(rng.poisson(6 * dmg)) if "chew" in pests else 0
    halo_cut = np.full(X.shape, 9.0)
    # each cut's own wound: a narrow browned band (0.1-0.3 mm, wider with age), broken
    # along the edge, absent on about a third of the cuts (fresh feeding stays green)
    rim_mm = np.full(X.shape, 0.2)
    rim_on = np.ones(X.shape)
    rim_age = np.zeros(X.shape)

    def take_cut(cb, base):
        nonlocal rim_mm, rim_on, rim_age
        a_c = rng.random()
        closer = cb < base
        rim_mm = np.where(closer, 0.1 + 0.2 * a_c, rim_mm)
        rim_on = np.where(closer, float(rng.random() >= 0.35), rim_on)
        rim_age = np.where(closer, a_c, rim_age)
        return np.minimum(base, cb)
    sites = []
    side0 = None
    for _ in range(n_b):
        if len(marg[0]) == 0:
            break
        for _try in range(8):
            k = int(rng.integers(len(marg[0])))
            if sites and rng.random() < (0.85 if coriaceous else 0.65):   # next to an earlier bite
                c0_, rb0 = sites[int(rng.integers(len(sites)))]
                dd_ = np.hypot(X[marg] - c0_[0], Y[marg] - c0_[1])
                near = np.nonzero((dd_ < 3 * rb0) & (dd_ > 0.8 * rb0))[0]
                if len(near):
                    k = int(near[rng.integers(len(near))])
            r_, c_ = marg[0][k], marg[1][k]
            same_side = side0 is None or n_b > 3 or (X[r_, c_] > 0) == side0
            if same_side or not coriaceous:
                break
        cxy = np.array([X[r_, c_], Y[r_, c_]])
        Nn = F["Nout"][r_, c_]
        Tn = np.array([-Nn[1], Nn[0]])
        lo_r = max(2.5 * mm, 0.03 * W) if coriaceous else 0.012 * W
        rb = float(np.clip(0.05 * W * rng.lognormal(0.0, 0.7), lo_r, 0.22 * W))
        if hw_loc[r_, c_] < 3 * rb:     # too narrow here for a bite of this size
            continue
        sites.append((cxy, rb))
        side0 = (cxy[0] > 0) if side0 is None else side0
        discs = []
        if coriaceous:
            # a walk along the margin in one direction, shallow inset: elongated arcs
            for _redraw in range(4):
                discs = []
                sa_ = 0.0
                step = rng.choice([-1.0, 1.0])
                for _i in range(int(rng.integers(3, 8))):
                    ri = float(np.clip(0.55 * rb * rng.lognormal(0.0, 0.35), 0.3 * rb, 1.0 * rb))
                    discs.append((cxy + Tn * sa_ + Nn * rng.uniform(-0.45, 0.1) * rb, ri))
                    sa_ += step * rng.uniform(0.6, 1.0) * rb
                rel_ = np.array([[(c - cxy) @ Tn, (c - cxy) @ Nn, r] for c, r in discs])
                along = (rel_[:, 0] + rel_[:, 2]).max() - (rel_[:, 0] - rel_[:, 2]).min()
                depth_ = max(-(rel_[:, 1] - rel_[:, 2]).min(), 1e-9)
                if along >= 1.8 * depth_:
                    break
        else:
            # a short walk of overlapping bites along and into the margin
            deep = -1.2 if rng.random() < 0.2 else -0.5
            sa_ = rng.uniform(-0.6, 0.6) * rb
            step = rng.choice([-1.0, 1.0])
            for _i in range(int(rng.integers(3, 9))):
                ri = float(np.clip(0.55 * rb * rng.lognormal(0.0, 0.45), 0.2 * rb, 1.2 * rb))
                discs.append((cxy + Tn * sa_ + Nn * rng.uniform(deep, 0.3) * rb, ri))
                sa_ += step * rng.uniform(0.4, 0.8) * rb * rng.choice([1.0, 1.0, -0.5])
        # mandible-sized scallops, never so small that a bite collapses to one disc
        r_lo = max(1.5 * px, 0.2 * rb)
        r_hi = max(1.2 * r_lo, min(sc_hi, 0.45 * rb))
        discs = add_scallops(discs, rng, int(rng.integers(8, 21)), r_lo, r_hi)
        cb = scalloped_cut(F, noise, discs, 0.15 * mm)
        cut = take_cut(cb, cut)
        if rng.random() < 0.5:
            halo_cut = np.minimum(halo_cut, cb)
    # a narrow acumen is broken or browned off whole, with a frayed truncation
    if sp.get("tip_loss") and "chew" in pests and rng.random() < 0.3 * dmg:
        tc_cut = rng.uniform(0.93, 0.98)
        cb = (tc_cut - Y) + 0.3 * mm * (noise.fbm(X / (0.5 * mm) + 3.3, Y / (0.5 * mm), 2) - 0.5)
        cut = take_cut(cb, cut)
    # interior holes: scalloped; they stop at the larger veins but leave ragged, uneven
    # strips along them, so no edge follows a ruler
    n_h = int(rng.poisson(2.0 * dmg)) if "chew" in pests else 0
    inn = np.nonzero(blade & (V["rel"] > 0.12) & (V["rel"] < 0.8) & (V["tc"] > 0.15) & (V["tc"] < 0.85))
    hole_cut = np.full(X.shape, 9.0)
    rag = tissue_n + 0.5 * (noise.fbm(X / (0.3 * mm) + 2.9, Y / (0.3 * mm), 2) - 0.5)
    strip = np.where((V["w2"] > 1.5 * px) & (V["sec_str"] > 0.3), V["w2"] + (0.3 + 0.6 * rag) * mm, -1.0) - V["sec_d"]
    strip = np.maximum(strip, V["w1"] + (0.45 + 0.9 * tissue_n) * mm - V["mid_d"])
    if "loop_ok" in V:
        strip = np.maximum(strip, np.where(V["loop_ok"] > 0.5, V["w_loop"] + (0.25 + 0.5 * tissue_n) * mm, -1.0)
                           - V["loop_d"])
    for _ in range(n_h):
        if len(inn[0]) == 0:
            break
        k = int(rng.integers(len(inn[0])))
        ri_, ci_ = inn[0][k], inn[1][k]
        cxy = np.array([X[ri_, ci_], Y[ri_, ci_]])
        hr = rng.uniform(0.8, 3.0) * mm * (1 + 1.5 * (sp["L_mm"] > 120))
        u_c = V["gap_u"][ri_, ci_]
        gapw = V["sec_d"][ri_, ci_] / max(min(u_c, 1 - u_c), 0.05)
        hr = min(hr, 0.45 * gapw) if sp["type"] != "fan" else hr
        hr = max(hr, 3 * px)
        discs = []
        p_ = cxy.copy()
        for _k in range(int(rng.integers(3, 8))):
            discs.append((p_.copy(), hr * rng.uniform(0.4, 1.0)))
            th = rng.uniform(0, 2 * math.pi)
            p_ = p_ + 0.5 * hr * np.array([math.cos(th), math.sin(th)])
        r_hi = min(sc_hi, 0.5 * hr)
        discs = add_scallops(discs, rng, int(rng.integers(8, 21)), max(1.5 * px, 0.3 * r_hi), r_hi)
        ck = smax(scalloped_cut(F, noise, discs, 0.15 * mm), strip, 0.3 * hr)
        hole_cut = take_cut(ck, hole_cut)
        if rng.random() < 0.5:
            halo_cut = np.minimum(halo_cut, ck)
    # coverage removed by bites (whole) and by holes (larger veins survive)
    bite_cov = np.clip(-cut / px + 0.5, 0, 1)
    hole_cov = np.clip(-hole_cut / px + 0.5, 0, 1)
    removed = np.maximum(bite_cov, hole_cov)
    cut_all = np.minimum(cut, hole_cut)
    # wound band: drawn at least 2.5 px wide (kept at mip 1), its opacity scaled by the
    # true width over the drawn one so the mip mean holds; broken along the edge
    rim_true = rim_mm * mm * (1 + 0.5 * (noise.fbm(X / (1.0 * mm) + 4, Y / (1.0 * mm), 2) - 0.5))
    rim_w = np.maximum(rim_true, 2.5 * px)
    brk = smoothstep(0.35, 0.55, noise.fbm(X / (0.6 * mm) + 1.9, Y / (0.6 * mm), 2))
    wound = np.clip(smoothstep(rim_w, 0.0, cut_all) - removed, 0, 1) * (F["d_blade"] > -px) \
        * rim_on * brk * np.clip(rim_true / rim_w, 0, 1)
    wound_t = np.clip(cut_all / rim_w, 0, 1)
    halo = smoothstep((0.3 + 0.7 * rng.random()) * mm + rim_w, rim_w, halo_cut) * (1 - removed) * blade

    # fungal spots: clustered and coalescing, sizes lognormal, held back by the secondaries
    # so their edges straighten along them (Hunter et al. 2011, Fungal Diversity 50:145, on
    # Mycosphaerella / Teratosphaeria of E. globulus; oak leaf spot and anthracnose are
    # irregular vein-delimited blotches, UC IPM 7420)
    spot = np.zeros(X.shape)
    spot_rim = np.zeros(X.shape)
    spot_cd = np.full(X.shape, 9.0)    # depth inside the nearest spot (0 at its centre, 1 at its edge)
    fruit = np.zeros(X.shape)
    zon = np.zeros(X.shape)
    e_bl = 0.5 * smoothstep(1.5 * px, 0.0, Tt["areole_edge"])     # blend across areole walls

    def areole_offset(m1, a1):
        o1 = noise.val[(Tt["areole_id"] * m1 + a1) & 511]
        o2 = noise.val[(Tt["areole_id2"] * m1 + a1) & 511]
        return o1 * (1 - e_bl) + o2 * e_bl
    if "spots" in pests and len(inn[0]):
        off = areole_offset(3, 7) - 0.5
        centres = []
        for _ in range(int(rng.poisson(2.5 * age))):
            k = int(rng.integers(len(inn[0])))
            par = np.array([X[inn[0][k], inn[1][k]], Y[inn[0][k], inn[1][k]]])
            for _c in range(int(rng.integers(1, 6))):
                centres.append(par + rng.normal(0.0, 1.5 * mm, 2) * (_c > 0))
        for cxy in centres:
            rs = float(np.clip(1.1 * mm * rng.lognormal(0.0, 0.6), 0.4 * mm, 4.0 * mm))
            sl = window(F, cxy[0] - 2.5 * rs, cxy[0] + 2.5 * rs, cxy[1] - 2.5 * rs, cxy[1] + 2.5 * rs)
            Xs, Ys = X[sl], Y[sl]
            if Xs.size == 0:
                continue
            gid0 = sample_px(F, V.get("gap_id", V["vein_j"]), cxy)
            dd = np.hypot(Xs - cxy[0], Ys - cxy[1]) / rs
            cell_in = dd + 0.25 * off[sl] + 0.5 * (noise.fbm(Xs / rs * 1.3 + cxy[0], Ys / rs * 1.3, 3) - 0.5) \
                + 0.35 * (V.get("gap_id", V["vein_j"])[sl] != gid0)
            ew = max(0.1, 1.5 * px / rs)
            sp_k = smoothstep(1.0, 1.0 - ew, cell_in)
            spot[sl] = np.maximum(spot[sl], sp_k)
            spot_cd[sl] = np.minimum(spot_cd[sl], cell_in)
            # young, small spots are solid purple-brown; only larger, older ones have a
            # pale centre inside the raised margin (Hunter et al. 2011)
            inner = sp_k if rs < 1.5 * mm else sp_k * smoothstep(0.6, 0.95, cell_in)
            spot_rim[sl] = np.maximum(spot_rim[sl], smoothstep(1.25, 1.0, cell_in) * (1 - sp_k) + inner)
            halo[sl] = np.maximum(halo[sl], 0.6 * smoothstep(1.0 + (0.5 + rng.random()) * mm / rs, 1.15, cell_in)
                                  * (1 - sp_k))
            if rs > 1.5 * mm:   # faint concentric zonation in larger spots
                zon[sl] = np.maximum(zon[sl], 0.3 * np.exp(-((cell_in - 0.6) / max(0.05, px / rs)) ** 2) * sp_k)
        if age > 0.3:
            # dark fruiting bodies (acervuli / pycnidia), erumpent pinpoints scattered over
            # the lesion, denser toward its centre (UC IPM 7420), of uneven size and tone
            sfb = 1.0 / (0.35 * mm)
            g1, _, gid_ = noise.cells(X * sfb + 17.0, Y * sfb - 3.0)
            rfb = max(0.04 * mm, 1.0 * px) * sfb * np.exp(0.4 * (noise.val[(gid_ * 5 + 1) & 511] - 0.5) * 2)
            dens = 0.6 * np.clip(1.0 - spot_cd, 0, 1)
            dot = smoothstep(rfb + 0.5 * px * sfb, rfb - 0.5 * px * sfb, g1) * (noise.val[(gid_ * 3) & 511] < dens)
            fruit = dot * (0.6 + 0.4 * noise.val[(gid_ * 11 + 2) & 511]) * spot
    # species pests
    extra = {}
    if "skeleton" in pests and rng.random() < 0.15 + 0.8 * dmg and len(inn[0]):
        # young California oakworm larvae eat the lower tissue and leave the upper
        # epidermis with the veinlet lattice: a papery window with the dark net still in
        # it, glowing between the veins against light, browning with age (UC IPM)
        # a larva grazes a few patches near one another, not one disc
        k = int(rng.integers(len(inn[0])))
        c0 = np.array([X[inn[0][k], inn[1][k]], Y[inn[0][k], inn[1][k]]])
        dd = np.full(X.shape, 9.0)
        for _w in range(int(rng.integers(2, 6))):
            cxy = c0 + rng.normal(0.0, 2.0 * mm, 2) * (_w > 0)
            rs = rng.uniform(0.6, 1.6) * mm
            sl = window(F, cxy[0] - 3 * rs, cxy[0] + 3 * rs, cxy[1] - 3 * rs, cxy[1] + 3 * rs)
            Xs, Ys = X[sl], Y[sl]
            if Xs.size == 0:
                continue
            dd[sl] = np.minimum(dd[sl], np.hypot(Xs - cxy[0], Ys - cxy[1]) / rs
                                + 1.0 * (noise.fbm(Xs / rs * 0.9 + 3, Ys / rs * 0.9, 3) - 0.5)
                                + 0.45 * (noise.fbm(Xs / rs * 3 + 7.3, Ys / rs * 3, 2) - 0.5)
                                + 0.12 * (noise.fbm(Xs / (0.4 * mm) + 1.7, Ys / (0.4 * mm), 2) - 0.5))
        # the window is bounded by veinlets, between the secondaries, never across the
        # midrib (UC IPM, California oakworm)
        gid_all = V.get("gap_id", V["vein_j"])
        dd = dd + 0.35 * (gid_all != sample_px(F, gid_all, c0))
        win = smoothstep(1.0, 1.0 - max(0.1, 1.5 * px / (1.0 * mm)), dd) * blade \
            * smoothstep(1.2 * V["w1"], 1.8 * V["w1"], V["mid_d"])
        veins = np.clip(np.maximum(np.maximum(mid_line, sec_line), np.maximum(Tt["tert_line"], 0.8 * Tt["quat_line"])), 0, 1)
        extra["skeleton"] = win
        extra["skel_veins"] = win * veins
        extra["skel_rim"] = smoothstep(1.0 + max(0.3 * mm, 2 * px) / (1.0 * mm), 1.0, dd) * (1 - win) * blade
        if var["cls"] == "old" and rng.random() < 0.5:  # later feeding: a few areoles eaten through
            lace = (Tt["areole_pillow"] > 0.85) & (win > 0.8) & (veins < 0.2) \
                & (noise.val[(Tt["areole_id"] * 11 + 5) & 511] < 0.25)
            removed = np.maximum(removed, lace * smoothstep(0.85, 0.93, Tt["areole_pillow"]))
    if "vein_blotch" in pests:
        # anthracnose: tan-brown necrosis along primaries and strong secondaries,
        # spreading between the veins (UC IPM Pest Notes: Anthracnose, 7420)
        bl = np.zeros(X.shape)
        n_bl = int(rng.poisson(2.5 * age))
        on_v = np.nonzero(blade & (((V["mid_d"] < V["w1"]) & (V["tc"] > 0.2))
                                   | ((V["sec_d"] < V["w2"]) & (V["sec_str"] > 0.6))))
        for _ in range(n_bl):
            if len(on_v[0]) == 0:
                break
            k = int(rng.integers(len(on_v[0])))
            ri_, ci_ = on_v[0][k], on_v[1][k]
            cxy = np.array([X[ri_, ci_], Y[ri_, ci_]])
            on_mid = V["mid_d"][ri_, ci_] < V["w1"][ri_, ci_]
            vd = V["mid_d"] if on_mid else V["sec_d"]
            ln = rng.uniform(6, 16) * mm
            wb = rng.uniform(2, 5) * mm
            sl = window(F, cxy[0] - ln, cxy[0] + ln, cxy[1] - ln, cxy[1] + ln)
            Xs, Ys = X[sl], Y[sl]
            dd = np.hypot(Xs - cxy[0], Ys - cxy[1]) / ln + 0.6 * vd[sl] / wb \
                + 0.5 * (noise.fbm(Xs / (2 * mm) + cxy[0] * 3, Ys / (2 * mm), 3) - 0.5)
            bl[sl] = np.maximum(bl[sl], smoothstep(1.0, 1.0 - max(0.08, 1.5 * px / ln), dd))
        extra["blotch"] = bl * blade
    if "stipple" in pests:
        # sycamore lace bug: tiny angular pale yellow-white flecks, whole areoles emptied,
        # starting along the main veins near the petiole and coalescing into a bleached
        # mottle; black varnish-like frass below (UC IPM Pest Notes 7428)
        n_c = int(rng.poisson(3 * age + 2))
        dens = np.zeros(X.shape)
        on_v = np.nonzero(blade & (V["mid_d"] < 3 * V["w1"]) & (V["mid_d"] > V["w1"]) & (V["tc"] < 0.6))
        for _ in range(n_c):
            if len(on_v[0]) == 0:
                break
            k = int(rng.integers(len(on_v[0])))
            cx, cy = X[on_v[0][k], on_v[1][k]], Y[on_v[0][k], on_v[1][k]]
            sdv = rng.uniform(10, 25) * mm
            dens = dens + rng.uniform(0.5, 1.0) * np.exp(-((X - cx) ** 2 + (Y - cy) ** 2) / (2 * sdv ** 2))
        dens = np.clip(dens * np.exp(-np.maximum(V["mid_d"] - V["w1"], 0) / (10 * mm)) * (1 - 0.7 * V["tc"]), 0, 1)
        dens = dens * (0.4 if var["cls"] in ("young", "shade") else 1.0)
        aid = Tt["areole_id"]
        pick = noise.val[(aid * 7 + 2) & 511] < 2.5 * dens
        thr = 0.05 + 0.5 * noise.val[(aid * 13 + 9) & 511]          # emptied share of each areole
        fleck = smoothstep(thr, thr + 0.15, Tt["areole_pillow"]) * pick
        st = np.maximum(0.55 * fleck, 0.6 * smoothstep(0.35, 0.8, dens)
                        * (0.6 + 0.4 * noise.fbm(X / (1.5 * mm), Y / (1.5 * mm), 2)))
        extra["stipple"] = st * blade * (1 - vein_keep)
    if "scrape" in pests:
        # Gonipterus (eucalyptus snout beetle) larvae graze the epidermis in a broad,
        # irregular track that widens as the larva grows, browning from its young end to
        # its old one, with discrete frass pellets, never a ruled line (UC IPM Pest Notes,
        # Eucalyptus snout beetle); it turns away from the midrib and the margin
        tr = np.full(X.shape, 9.0)
        mid = np.full(X.shape, 9.0)
        tidx = np.zeros(X.shape)
        st_ = 0.6 * mm
        for _ in range(int(rng.poisson(1.5 * dmg + 0.3))):
            if len(inn[0]) == 0:
                break
            k = int(rng.integers(len(inn[0])))
            p = np.array([X[inn[0][k], inn[1][k]], Y[inn[0][k], inn[1][k]]])
            a = rng.uniform(0, 2 * math.pi)
            pts = [p.copy()]
            for _s in range(int(rng.integers(40, 70))):
                a += math.radians(rng.uniform(-12, 12))
                q_ = p + st_ * np.array([math.cos(a), math.sin(a)])
                if sample_px(F, V["mid_d"], q_) < 2 * sample_px(F, V["w1"], q_) or sample_px(F, F["d_blade"], q_) < 2 * px:
                    a += math.pi * rng.uniform(0.6, 1.0)      # turn back
                    q_ = p + st_ * np.array([math.cos(a), math.sin(a)])
                p = q_
                pts.append(p.copy())
            pts = np.array(pts)
            w_end = min(rng.uniform(3.0, 5.0) * mm, 0.35 * W)
            for i in range(len(pts) - 1):
                a0, b0 = pts[i], pts[i + 1]
                wgrow = max(0.5 * (0.6 * mm + (w_end - 0.6 * mm) * i / len(pts)), 0.8 * px)
                sl = window(F, min(a0[0], b0[0]) - 2 * wgrow, max(a0[0], b0[0]) + 2 * wgrow,
                            min(a0[1], b0[1]) - 2 * wgrow, max(a0[1], b0[1]) + 2 * wgrow)
                xx, yy = X[sl], Y[sl]
                if xx.size == 0:
                    continue
                e = b0 - a0
                tt_ = np.clip(((xx - a0[0]) * e[0] + (yy - a0[1]) * e[1]) / max(e @ e, 1e-12), 0, 1)
                dd = np.hypot(xx - a0[0] - tt_ * e[0], yy - a0[1] - tt_ * e[1])
                wob = 1 + 0.35 * (noise.fbm(xx / (0.5 * mm) + 6.6, yy / (0.5 * mm), 2) - 0.5)
                closer = dd - wgrow * wob < tr[sl]
                tidx[sl] = np.where(closer, i / len(pts), tidx[sl])
                tr[sl] = np.minimum(tr[sl], dd - wgrow * wob)
                mid[sl] = np.minimum(mid[sl], dd / wgrow)
        win = smoothstep(0.7 * px, -0.7 * px, tr) * blade
        # frass pellets (0.1-0.2 mm) in about 30 % of 0.5 mm cells near the track's axis
        sp_c = 0.5 * mm
        f1p, _, cidp = noise.cells(X / sp_c + 23.0, Y / sp_c - 7.0)
        rp = (0.1 + 0.1 * noise.val[(cidp * 3 + 5) & 511]) * mm
        rpd = np.maximum(rp, 0.8 * px)
        pel = smoothstep(rpd + 0.5 * px, rpd - 0.5 * px, f1p * sp_c) * (noise.val[(cidp * 7 + 1) & 511] < 0.3) \
            * (mid < 0.5) * np.minimum(1.0, (rp / rpd) ** 2)
        extra["scrape"] = win
        extra["scrape_age"] = tidx * win
        extra["scrape_core"] = pel * win
    if "gall_scar" in pests and var["cls"] in ("young", "sun") and rng.random() < 0.6:
        # Cuban laurel thrips: clustered purple-brown flecks in the basal-to-middle blade
        # beside the midrib, where feeding folded the young leaf along it (UC IPM 7429)
        band = smoothstep(0.17 * W, 0.08 * W, V["mid_d"]) * (V["mid_d"] > V["w1"]) * smoothstep(0.1, 0.25, V["tc"]) \
            * smoothstep(0.75, 0.55, V["tc"])
        on_b = np.nonzero(blade & (band > 0.5))
        fl = np.zeros(X.shape)
        for _ in range(int(rng.integers(1, 4)) if len(on_b[0]) else 0):
            k = int(rng.integers(len(on_b[0])))
            c0 = np.array([X[on_b[0][k], on_b[1][k]], Y[on_b[0][k], on_b[1][k]]])
            for _f in range(int(rng.integers(4, 13))):
                cf = c0 + rng.normal(0.0, 1.5 * mm, 2)
                rf = rng.uniform(0.3, 0.8) * mm
                sl = window(F, cf[0] - 2 * rf, cf[0] + 2 * rf, cf[1] - 2 * rf, cf[1] + 2 * rf)
                if X[sl].size == 0:
                    continue
                dd = np.hypot(X[sl] - cf[0], Y[sl] - cf[1]) * (1 + 0.7 * (noise.fbm(X[sl] / rf + 3, Y[sl] / rf, 2) - 0.5))
                fl[sl] = np.maximum(fl[sl], smoothstep(rf, rf - max(1.5 * px, 0.2 * rf), dd))
        extra["gall"] = fl * blade
        extra["gall_band"] = band * blade
    if "frass" in pests:
        fr = np.zeros(X.shape)
        on_v = np.nonzero(blade & (V["mid_d"] < 2.5 * V["w1"]) & (V["mid_d"] > 1.1 * V["w1"]))
        nd = int(rng.poisson(40 * age + 5))
        if len(on_v[0]):
            ks = rng.integers(len(on_v[0]), size=nd)
            rad = max(1, int(round(0.2 * mm / px)))
            for dy in range(-rad, rad + 1):
                for dx in range(-rad, rad + 1):
                    if dx * dx + dy * dy <= rad * rad + 0.5:
                        fr[np.clip(on_v[0][ks] + dy, 0, H - 1), np.clip(on_v[1][ks] + dx, 0, Wd - 1)] = 1.0
        extra["frass"] = box_blur(fr, 1) * blade
    if "tufts" in pests:
        extra["tufts"] = 1
    return {"removed": removed, "wound": wound, "wound_t": wound_t, "wound_age": rim_age, "halo": halo,
            "spot": spot * blade,
            "spot_rim": spot_rim * blade, "fruit": fruit * blade, "zon": zon * blade,
            "cut": cut_all, "extra": extra, "age": age, "dmg": dmg}


# ---------------------------------------------------------------------------
# one leaf
# ---------------------------------------------------------------------------

CLASS_SHIFT = {  # Oklab (dL, dhue deg, chroma x): modelling values for leaf-to-leaf spread
    "young": (0.05, -8.0, 1.10), "sun": (0.01, -3.0, 1.0), "shade": (-0.02, 3.0, 0.95), "old": (-0.02, 0.0, 0.85)}
L_MAX = 0.479  # Oklab L of a neutral 11 % reflectance: LOPEX93 upper-face luminance ceiling


def push_pull(img, w):
    """Fill texels of weight 0 from the weighted pyramid (mip-safe dilation of colours
    into the transparent border)."""
    H, Wd = w.shape
    n = 1 << int(math.ceil(math.log2(max(H, Wd))))
    if (H, Wd) != (n, n):
        img = np.pad(img, ((0, n - H), (0, n - Wd)) + ((0, 0),) * (img.ndim - 2))
        w = np.pad(w, ((0, n - H), (0, n - Wd)))
    sq = img.ndim == 2
    if sq:
        img = img[..., None]
    levels = [(img * w[..., None], w)]
    while levels[-1][1].shape[0] > 1:
        c, ww = levels[-1]
        h = c.shape[0] // 2
        levels.append((c.reshape(h, 2, h, 2, -1).sum((1, 3)), ww.reshape(h, 2, h, 2).sum((1, 3))))
    c, ww = levels[-1]
    fill = c / np.maximum(ww[..., None], 1e-12)
    for c, ww in reversed(levels[:-1]):
        fill = fill.repeat(2, 0).repeat(2, 1)
        own = c / np.maximum(ww[..., None], 1e-12)
        k = np.clip(ww, 0, 1)[..., None]
        fill = own * k + fill * (1 - k)
    out = fill[:H, :Wd]
    return out[..., 0] if sq else out


def lum(c):
    return c[..., 0] * 0.2126 + c[..., 1] * 0.7152 + c[..., 2] * 0.0722


def blade_dome(sp, F, form_k, cup_in_geometry):
    """The blade's dome: a membrane over the outline (Q. agrifolia "strongly cupped",
    Prigge & Gibson), scaled to the species' sagitta, with its paraboloid fit exported for
    a card baker. Returns the unit dome, the height (mm) it adds to the normal map and the
    stats record."""
    X, Y, px_mm = F["X"], F["Y"], F["px_mm"]
    fm = sp["form"]
    blade_mask = F["d_blade"] > 0
    dome = box_blur(box_blur(membrane_dome(blade_mask), 4), 4) * blade_mask
    width_mm = float(blade_mask.sum(1).max()) * px_mm
    cup_sign, cup_sag = fm.get("cup", (0, 0.0))
    sag_mm = cup_sign * cup_sag * width_mm
    xs_mm, ys_mm = X * sp["L_mm"], Y * sp["L_mm"]
    sel = blade_mask[::4, ::4]
    xs_, ys_ = xs_mm[::4, ::4][sel], ys_mm[::4, ::4][sel]
    A_ = np.stack([np.ones(sel.sum()), xs_, ys_, xs_ ** 2, xs_ * ys_, ys_ ** 2], -1)
    coef = np.linalg.lstsq(A_, sag_mm * dome[::4, ::4][sel], rcond=None)[0] if sel.sum() > 10 else np.zeros(6)
    para = coef[0] + coef[1] * xs_mm + coef[2] * ys_mm + coef[3] * xs_mm ** 2 + coef[4] * xs_mm * ys_mm \
        + coef[5] * ys_mm ** 2
    resid = (sag_mm * dome - para)[blade_mask]
    cup = {"sign": int(cup_sign), "sagitta_mm": round(float(sag_mm), 3), "width_mm": round(width_mm, 2),
           "paraboloid_mm": [round(float(c), 6) for c in coef], "paraboloid_frame": "x, y in mm of the leaf frame",
           "residual_rms_mm": round(float(np.sqrt(np.mean(resid ** 2))) if resid.size else 0.0, 4),
           "in_normal_map": "residual" if cup_in_geometry else ("full" if fm.get("dome_n", 0) > 0 else "none")}
    dome_n = fm.get("dome_n", 0.0) * form_k
    h_dome = dome_n * (sag_mm * dome - (para * blade_mask if cup_in_geometry else 0.0)) if dome_n > 0 else 0.0
    return dome, h_dome, cup


def sooty_mould(F, V, cls, soot_k, dome, g, noise, rng):
    """Sooty mould (UC IPM Pest Notes 74108): Capnodium and allies grow on honeydew dripped
    by scale insects or aphids feeding above, as a velvety film that is thick and near-
    black where the honeydew pooled, thin and olive-grey at its feathered edge, with a
    spatter of drops of many sizes beyond it. On a convex blade the run-off pools on the
    downhill flank (one gravity direction per leaf) and toward the tip, so the film is
    never mirrored about the midrib; it flakes off in patches. Returns the film density
    0..1, zero on a leaf whose shoot carries no honeydew feeders."""
    X, Y, px, mm = F["X"], F["Y"], F["px"], F["mm"]
    S = np.zeros(X.shape)
    if soot_k <= 0.1 or rng.random() >= min(1.0, 2.0 * soot_k):
        return S
    in_blade = F["d_blade"] > 0
    th = math.atan2(g[1], g[0])
    gy, gx = np.gradient(dome)
    slope_g = gx * g[0] - gy * g[1]               # rows run toward -Y
    downhill = np.clip(-slope_g / max(np.percentile(np.abs(slope_g[in_blade]), 95), 1e-9), 0, 1)
    c_, s_ = math.cos(th + 0.6), math.sin(th + 0.6)   # a rotated domain: no axis-aligned bands
    reg = noise.fbm((c_ * X + s_ * Y) / (12 * mm) + 11, (-s_ * X + c_ * Y) / (12 * mm), 4)
    lvl = reg + 0.25 * (0.6 * downhill + 0.4 * smoothstep(0.6, 1.0, V["tc"]))
    # a continuous density with a feathered edge over a drawn share of the blade: 5 % up
    # to a quarter (a third on old leaves), less where honeydew is scarce (UC IPM: a shoot
    # that carries mould has 5-40 % of a leaf covered)
    cap = 0.35 if cls == "old" else 0.25
    target = rng.uniform(0.05, cap) * min(1.0, soot_k / 0.3)
    off = float(np.quantile(lvl[in_blade], 1 - target))
    S = 1 - np.exp(-28 * np.maximum(lvl - off, 0) / max(float(np.ptp(lvl[in_blade])), 1e-6))
    # spatter: drops of lognormal size, densest near the film, a little drawn out downhill
    idx = np.nonzero(in_blade)
    n = int(rng.poisson(0.15 * len(idx[0]) * F["px_mm"] ** 2))
    ks = rng.integers(len(idx[0]), size=n)
    keep = rng.random(n) < 0.7 * smoothstep(-0.2, 0.0, lvl[idx][ks] - off)
    for k in ks[keep]:
        c0 = np.array([X[idx[0][k], idx[1][k]], Y[idx[0][k], idx[1][k]]])
        rad = max(float(np.clip(0.12 * mm * rng.lognormal(0.0, 0.6), 0.05 * mm, 0.5 * mm)), 0.7 * px)
        sl = window(F, c0[0] - 1.6 * rad, c0[0] + 1.6 * rad, c0[1] - 1.6 * rad, c0[1] + 1.6 * rad)
        dx, dy = X[sl] - c0[0], Y[sl] - c0[1]
        dd = np.hypot((dx * g[0] + dy * g[1]) / 1.4, -dx * g[1] + dy * g[0])
        S[sl] = np.maximum(S[sl], smoothstep(rad, rad - max(px, 0.25 * rad), dd) * rng.uniform(0.3, 0.9))
    flake = smoothstep(0.62, 0.74, noise.fbm(X / (2.5 * mm) + 3, Y / (2.5 * mm), 3)) * smoothstep(0.5, 0.7, S)
    S = S * (1 - 0.85 * flake)
    S = box_blur(S, max(1, int(round(0.15 * mm / px))))
    return np.clip(S, 0, 1) * in_blade


def cuticle_fields(sp, F, V, cls, d_mg, marg_w, groove, noise, rng):
    """The wax film over the upper face. A glossy evergreen leaf carries a smooth wax film
    (Barthlott et al. 1998, Bot. J. Linn. Soc. 126:237) that erodes and collects
    pollutants as the leaf ages, so gloss falls on older leaves (Neinhuis & Barthlott 1998,
    New Phytol. 138:91); wind-driven contact with neighbouring leaves and twigs abrades the
    wax at the margin and in arcs (van Gardingen, Grace & Jeffree 1991, Plant Cell Environ.
    14:185, on needles; the same mechanism assumed for broadleaves). Returns, as 0..1
    fields: wear (abraded or polluted wax: margin, apex, base and rubbed patches), bloom
    (residual glaucous wax, kept in sheltered grooves and at the base, gone where worn) and
    scratch (abrasion arcs round the swing of a neighbouring leaf). Amounts are modelling
    values."""
    X, Y, px, mm = F["X"], F["Y"], F["px"], F["mm"]
    tc = V["tc"]
    gloss = float(smoothstep(0.55, 0.25, sp["rough"]))
    wear_k = {"old": 1.5, "young": 0.3}.get(cls, 1.0)
    # rubbed patches are faint: contact wear is carried by the margin and the arcs, not by
    # free-floating clouds
    rub = smoothstep(0.55, 0.8, noise.fbm(X / (8 * mm) + 31.0, Y / (8 * mm), 3))
    wear = np.clip(wear_k * (0.6 * smoothstep(1.5 * mm, 0.0, d_mg) * marg_w + 0.4 * smoothstep(0.25, 0.0, tc)
                             + 0.4 * smoothstep(0.85, 1.0, tc) + 0.1 * rub), 0, 1)
    # on a glossy blade the bloom is not lined up along the veins (no pale piping)
    shelter = np.clip(groove * (1 - 0.5 * gloss) + smoothstep(0.3, 0.0, tc), 0, 1)
    bloom_k = sp.get("bloom", 0.0) * {"young": 1.6, "old": 0.5}.get(cls, 1.0)
    bloom = np.clip(bloom_k * (0.45 + 0.55 * shelter) * (1 - wear)
                    * (0.6 + 0.8 * (noise.fbm(X / (3 * mm) + 5.5, Y / (3 * mm), 3) - 0.5)), 0, 1)
    scratch = np.zeros(X.shape)
    inn = np.nonzero(F["d_blade"] > 2 * mm)
    for _ in range(int(rng.poisson(2.5 * wear_k * gloss)) if len(inn[0]) else 0):
        k = int(rng.integers(len(inn[0])))
        c = np.array([X[inn[0][k], inn[1][k]], Y[inn[0][k], inn[1][k]]])
        R0 = rng.uniform(15, 45) * mm
        th = rng.uniform(0, 2 * math.pi)
        pv = c - R0 * np.array([math.cos(th), math.sin(th)])
        for _a in range(int(rng.integers(2, 7))):
            R = R0 + rng.normal(0.0, 1.2 * mm)
            half = rng.uniform(1.5, 7.0) * mm / R
            a0 = th + rng.normal(0.0, 0.6 * half)
            angs = a0 + np.linspace(-half, half, 9)
            pts = pv + R * np.stack([np.cos(angs), np.sin(angs)], -1)
            sl = window(F, pts[:, 0].min() - 3 * px, pts[:, 0].max() + 3 * px,
                        pts[:, 1].min() - 3 * px, pts[:, 1].max() + 3 * px)
            xs, ys = X[sl], Y[sl]
            if xs.size == 0:
                continue
            da = (np.arctan2(ys - pv[1], xs - pv[0]) - a0 + math.pi) % (2 * math.pi) - math.pi
            # a broken line: the contact skips along the arc
            brk = smoothstep(0.42, 0.58, noise.fbm1(da * R / (1.2 * mm) + 97.0 * rng.random(), 2, 0.3))
            line = vein_line(np.abs(np.hypot(xs - pv[0], ys - pv[1]) - R), rng.uniform(0.02, 0.06) * mm, px) \
                * smoothstep(half, 0.6 * half, np.abs(da)) * brk * rng.uniform(0.2, 0.6)
            scratch[sl] = np.maximum(scratch[sl], line)
    scratch = scratch * (F["d_blade"] > 0) * (1 - F["pet_w"])
    return wear, bloom, scratch


def make_leaf(sp, size, var, cup_in_geometry=False):
    timings = {}
    t_0 = time.time()
    F = make_fields(sp, var, size)
    X, Y, px, mm, px_mm = F["X"], F["Y"], F["px"], F["mm"], F["px_mm"]
    geo = F["geo"]
    noise = Noise(var["seed"])
    timings["outline"] = time.time() - t_0
    V = vein_fields(sp, var, F)
    Tt = tertiary_fields(sp, F, V, noise)
    timings["veins"] = time.time() - t_0
    Dm = damage_fields(sp, var, F, V, Tt, noise)
    timings["damage"] = time.time() - t_0
    d = F["d"]
    d_in = V["d_in"]
    tc, rel = V["tc"], V["rel"]
    blade_m = smoothstep(-px, px, d)
    # distance to the composite outline, and a weight that keeps margin features off the
    # petiole and off the blade's base edge where it lies inside the petiole
    d_mg = np.maximum(d, 0.0)
    marg_w = blade_m * (1 - F["pet_zone"])
    W = geo.get("W", 0.25)
    fm = sp["form"]
    form_k = var["form_k"]
    thick = sp["thick"]
    hair = sp.get("hair")
    hden = hair[1] if hair is not None else 0.0
    cls = var["cls"]
    fan = sp["type"] == "fan"
    rng_d = np.random.default_rng(var["seed"] + 11)     # surface draws: dust, mould, wax

    # ---------------- margin roll: a rolled-under edge whose band width (lognormal) and
    # angle wander along the margin at 5-15 mm, fade toward base and apex (strongest at
    # mid-blade) and lie flat along some stretches, so the rolled edge never reads as a
    # constant-offset bevel (NZPCN: margins recurved; FNA)
    rev = fm.get("revolute", (0.0, 0.02))
    rev_deg0 = min(rev[0] * form_k, 40.0)
    rev_b0 = rev[1] * W
    if len(rev) > 2:
        rev_b0 = min(rev_b0, max(rev[2] * mm, 2 * px))
    u_arc = F["Uarc"] if F["Uarc"] is not None else X + Y
    wander = noise.fbm1(u_arc / (8 * mm), 2, 0.9) - 0.5
    w_ln = np.exp(1.7 * (noise.fbm1(u_arc / (10 * mm) + 2.2, 2, 0.6) - 0.5))      # sigma about 0.5
    rev_b = np.maximum(rev_b0 * w_ln * (0.35 + 0.65 * np.sin(np.pi * np.clip(tc, 0, 1)) ** 0.6), 2 * px)
    rev_on = smoothstep(0.3, 0.45, noise.fbm1(u_arc / (15 * mm) + 8.1, 2, 2.3))
    rev_deg = np.clip(rev_deg0 * (1 + 1.2 * (noise.fbm1(u_arc / (8 * mm) + 5.3, 2, 1.7) - 0.5)), 0.0, 40.0) * rev_on

    # ---------------- alpha: true-distance anti-aliasing; a curled edge pulls the projected
    # outline in by b (1 - cos(roll))
    gy, gx = np.gradient(d)
    gn = np.maximum(np.hypot(gx, gy), 0.25 * px)
    shrink = rev_b * (1 - np.cos(np.radians(rev_deg)))
    alpha = np.clip((d - shrink * (1 - F["pet_w"])) / gn + 0.5, 0.0, 1.0)
    awn_w = np.zeros(X.shape)
    if geo.get("awns"):
        add_awns(geo["awns"], F, alpha, awn_w)
    alpha = alpha * (1 - Dm["removed"])
    # one piece of tissue: no detached specks (sub-pixel tip rounds, chew cuts), soft or not
    lab_c, cnt_c = label_components(alpha > 0.02)
    if cnt_c.size > 1:
        alpha = alpha * (lab_c == int(np.argmax(cnt_c)))

    # ---------------- vein weights
    mid_line = vein_line(V["mid_d"], V["w1"], px) * V["mid_ok"]
    sec_line = vein_line(V["sec_d"], V["w2"], px) * np.clip(V["sec_str"], 0, 1)
    if fan:
        sec_line = sec_line * smoothstep(2 * px, 4 * px, V["spacing"])
    loop_line = np.zeros(X.shape)
    if sp.get("loop") == "festoon":
        loop_line = np.maximum(vein_line(V["loop_d"], V["w_loop"], px),
                               0.5 * vein_line(V["loop2_d"], 0.5 * V["w_loop"], px)) * V["loop_ok"]
    elif sp.get("loop") == "intramarginal":
        loop_line = vein_line(V["loop_d"], V["w_loop"], px) * V["loop_ok"]
    inter_line = np.zeros(X.shape)
    if "inter_d" in V:
        inter_line = vein_line(V["inter_d"], 0.5 * V["w2"], px) * V["inter_ok"] * 0.7
    sec_all = np.clip(np.maximum(np.maximum(sec_line, 0.8 * loop_line), inter_line), 0, 1)
    tert_line = Tt["tert_line"]
    quat_line = Tt["quat_line"]
    net_line = np.clip(np.maximum(tert_line, 0.5 * quat_line), 0, 1)
    in_blade = (d_in > 0) * 1.0
    # secondaries come and go along their course and fade before the margin above (only
    # the midrib is consistently pale): their colour weight, not their relief
    sec_col = sec_all if fan else sec_all * (0.55 + 0.45 * noise.fbm1(V["along_v"] / (6 * mm) + 13.0 * V["vein_j"], 2)) \
        * smoothstep(0.95, 0.6, rel)

    # ---------------- leaf class
    dL, dh, cm = sp["young"] if (cls == "young" and sp.get("young")) else CLASS_SHIFT[cls]
    up_lab = lin_to_oklab(np.array(sp["upper"]))
    L_new = min(up_lab[0] + dL, max(L_MAX, up_lab[0]))
    up_lab = lch_shift(up_lab, L_new - up_lab[0], dh, cm)
    up_lin = oklab_to_lin(up_lab)

    # ---------------- upper albedo (Oklab). Colour follows anatomy: a per-panel offset
    # between secondaries (each intercostal area its own chlorophyll content), vein
    # clearing next to the secondaries, darker panel middles, a paler base and margin and a
    # gentle sun-side gradient across the blade; free-floating clouds are kept faint
    # (pigment does not form clouds within a mature blade; Givnish 1988 puts the large
    # differences between sun and shade leaves, not inside one). Per-panel differences
    # show through a thin mesophytic blade, hardly through a thick hypodermis (k_thin).
    gloss = float(smoothstep(0.55, 0.25, sp["rough"]))      # 1 on waxy glossy blades
    k_thin = float(np.clip((0.8 - thick) / 0.5, 0.2, 1.0))
    lab = np.broadcast_to(up_lab, X.shape + (3,)).copy()
    m1 = noise.fbm(X / (25 * mm) + 3.1, Y / (25 * mm), 4) - 0.5
    m2 = noise.fbm(X / (6 * mm) + 7.7, Y / (6 * mm), 3) - 0.5
    cellv = Tt["cellv"]
    panel = np.zeros(X.shape)
    if "gap_id" in V and not fan:
        panel = box_blur(noise.val[(V["gap_id"] * 31 + 7) & 511] - 0.5, max(1, int(round(0.5 * mm / px))))
    th_g = rng_d.uniform(0, 2 * math.pi)
    grad = ((X - X.mean()) * math.cos(th_g) + (Y - Y.mean()) * math.sin(th_g)) / (0.5 * (X.max() - X.min()))
    anat = np.zeros(X.shape) if fan else \
        (0.03 * smoothstep(4 * V["w2"], V["w2"], V["sec_d"]) * np.clip(V["sec_str"], 0, 1)
         - 0.03 * np.sin(np.pi * V["gap_u"]) ** 2 * (1 - rel))
    ck = 0.04 if fan else 0.05 * (1 - thick)
    Lm = (1 + 0.03 * m1 + 0.02 * m2 + ck * (cellv - 0.5) * (Tt["areole_fade"] if not fan else 1.0)
          + (0.05 * panel + anat) * k_thin + 0.02 * grad
          + 0.04 * smoothstep(5 * V["w1"], 1.2 * V["w1"], V["mid_d"]) * V["mid_ok"]
          + 0.025 * smoothstep(0.82, 1.0, rel))
    lab[..., 0] *= Lm
    lab = lch_shift(lab, 0.0, -6.0 * tc ** 2 - 0.8 * m1, 1 + 0.03 * m1 + 0.05 * panel * k_thin + 0.04 * (cellv - 0.5))
    pet_col = sp["pet_col"]
    if hair is not None and hden >= 0.5:
        # tomentose petiole, like the lower blade (FNA, Landcare NZ), but greyed by age and
        # grime: never a clean white rod (modelling mix)
        pet_col = tuple(0.5 * np.array(hair[0]) + 0.5 * np.array(sp["pet_col"]) * 0.6)
    pet_lab = lin_to_oklab(np.array(pet_col))
    # on a glossy coriaceous face the secondaries are nearly the lamina's colour and carry
    # the same cuticle: they show as glints on the channel walls, not as pale piping
    vein_lab = lch_shift(up_lab, 0.10 * (1 - 0.6 * gloss) * up_lab[0], -7.0, 0.85)
    pet_top = lerp(pet_lab, vein_lab, 0.5)
    mid_lab = lerp(pet_top, vein_lab, smoothstep(0.0, 0.35, tc))
    vw = sp["vw"]
    lab = lerp(lab, mid_lab, np.clip(vw[0] * mid_line, 0, 1))
    lab = lerp(lab, vein_lab, np.clip(np.maximum(vw[1] * sec_col, vw[2] * net_line), 0, 1))
    # cartilaginous rim (oak, magnolia, Metrosideros): a paler, yellower edge line
    rl = sp["relief"]
    rim_mm = rl.get("rim", 0.0)
    rim_band = np.exp(-((d - 2 * px) / max(0.18 * mm, 1.2 * px)) ** 2) * marg_w * (0.6 + 0.8 * wander)
    if rim_mm > 0:
        lab = lerp(lab, lch_shift(lab, 0.03, -10.0, 1.05), np.clip(rim_band, 0, 1))
    # felted lower face showing at a rolled-under edge (Metrosideros: NZPCN), a broken line
    if rev_deg0 >= 15 and hden > 0.5:
        hl_w = smoothstep(max(0.25 * mm, 1.5 * px), 0.0, d_mg) * marg_w
        hl_w = hl_w * (0.35 + 0.25 * 2 * (noise.fbm(X / (2 * mm) + 1.3, Y / (2 * mm), 2) - 0.5) + 0.1)
        lab = lerp(lab, lin_to_oklab(np.array(hair[0])), np.clip(hl_w, 0, 0.6))
    # awns: stiff, straw to yellow-brown spines continuing the tooth (Prigge & Gibson);
    # the tooth itself stays green
    awn_k = smoothstep(0.1, 0.7, awn_w)
    if awn_w.any():
        lab = lerp(lab, lin_to_oklab(np.array(AWN_STRAW)), awn_k)
    # petiole: the midrib's colour runs on into it (no seam, the top of the petiole still
    # green like the midrib base); fibrous striation along it, darker and browner toward
    # the abscission end (modelling values)
    pal = np.clip(F["pet_along"] / max(geo["petiole"]["len"], 1e-6), 0, 1)
    stri = noise.fbm(F["pet_across"] / (0.25 * mm) + 2.2, F["pet_along"] / (3 * mm), 2) - 0.5
    pet_f = lerp(np.broadcast_to(pet_top, X.shape + (3,)), np.broadcast_to(pet_lab, X.shape + (3,)),
                 smoothstep(0.0, 0.6, pal))
    pet_f[..., 0] *= 1 + 0.24 * stri
    pet_f = lerp(pet_f, lch_shift(pet_f, -0.08, -25.0, 0.8), smoothstep(0.85, 1.0, pal))
    lab = lerp(lab, pet_f, F["pet_w"])

    # ---------------- necrosis: scorch and anthracnose advance from the margin (lobe and
    # tooth apices first) as interveinal wedges and tongues that stop at the larger veins,
    # mottled tan to grey-brown inside a ragged, broken darker front, with a diffuse,
    # patchy chlorosis ahead of it that leaves the veins green (UC IPM 7420; University of
    # Minnesota Extension on leaf scorch). Shallow browning runs along stretches of the
    # margin; deep lesions come from one in three peaks. On ginkgo the browning streaks
    # between the parallel veins, each vein strip advancing its own way.
    age = Dm["age"]
    edge_n = noise.fbm(X / (12 * mm) + 5, Y / (12 * mm), 4)
    edge_n2 = noise.fbm(X / (5 * mm) + 2, Y / (5 * mm) - 3, 3)
    lv = 0.7 * edge_n + 0.3 * edge_n2
    nw = age * W * np.maximum(0.08 * smoothstep(0.50, 0.70, lv), 0.24 * smoothstep(0.66, 0.82, lv))
    if sp["type"] == "palmate":
        tips = geo["V"][[i for i, k in enumerate(geo["vkind"]) if k == "tip"]]
        d_tip = np.min([np.hypot(X - t_[0], Y - t_[1]) for t_ in tips], axis=0)
        nw = nw * (0.5 + 0.9 * np.exp(-d_tip / 0.15))
    hw_loc = V["mid_d"] + np.maximum(F["d_blade"], 0)
    nw = nw * np.clip(hw_loc / np.maximum(4 * nw, 1e-6), 0, 1)
    vband = np.clip(vein_line(V["sec_d"], 4 * V["w2"], px) * np.clip(V["sec_str"], 0, 1) + 2 * mid_line, 0, 1)
    fr = noise.fbm(X / ((4 if fan else 3) * mm) + 5, Y / ((4 if fan else 3) * mm), 4)
    f = nw * np.clip(1.6 * (fr - 0.15), 0, 1.7) * (1 + 1.6 * tc ** 3)
    if fan:
        n_ve = geo["R0"] * geo["spread"] * 2 * sp["L_mm"]
        vid = np.round(V["fan_pos"] * 4096).astype(np.int64)
        f = f * (0.4 + 0.6 * noise.fbm1(V["fan_pos"] * n_ve / 3 + 1.7, 3)) \
            * np.exp(1.7 * (noise.val[(vid * 5 + 1) & 511] - 0.5)) * smoothstep(0.8, 0.9, rel)
    else:
        f = f * (0.3 + 0.7 * np.sin(np.pi * np.clip(V["gap_u"], 0, 1)) ** 0.6) * (1 - 0.4 * vband)
    f = box_blur(f, max(1, int(round(0.4 * mm / px))))
    f_min = max(0.4 * mm, 2 * px)           # a lesion or none: no hairline brown outline
    f = f * smoothstep(0.5 * f_min, f_min, f)
    off_pet = 1 - smoothstep(0.2, 0.6, F["pet_zone"])
    dn = d + 0.5 * mm * (noise.fbm(X / (0.8 * mm) + 3.7, Y / (0.8 * mm), 2) - 0.5)     # a ragged front
    necro = smoothstep(f, f - 1.5 * px, dn) * (f > 1e-5) * off_pet * (d > -2 * px)
    nm = necro > 0.5
    island = nm & ~keep_touching(nm, nm & (d < 2 * px))
    necro = necro * ~(box_blur(island.astype(float), 2) > 1e-6)
    on_patch = smoothstep(1.0 * px, 4.0 * px, f)   # no front or halo where there is no lesion
    front = np.clip(smoothstep(f + 3 * px, f, dn) - necro, 0, 1) * on_patch * off_pet \
        * np.clip(0.5 + noise.fbm(X / (1.0 * mm) + 6.2, Y / (1.0 * mm), 2) - 0.5, 0, 1) * 1.6
    cb_mm, cb_k = (3.0, 0.45) if fan else ((2.5, 0.45) if sp.get("deciduous") else (1.5, 0.45))
    chl_band = smoothstep(f + cb_mm * mm, f + 0.3 * mm, dn) * (1 - necro) * on_patch * off_pet \
        * smoothstep(0.35, 0.65, noise.fbm(X / (2 * mm) + 0.9, Y / (2 * mm), 3)) * (1 - 0.6 * vband)
    spot, spot_rim = Dm["spot"], Dm["spot_rim"]
    dead_lab = lerp(lin_to_oklab(np.array(NECRO_TAN)), lin_to_oklab(np.array(NECRO_GREY)),
                    smoothstep(0.6 * f, 0.0, d))
    dead_lab = lch_shift(dead_lab, 0.0, 0.0, 1 + 0.1 * (noise.fbm(X / px / 6, Y / px / 6, 2) - 0.5))
    dead_lab[..., 0] *= 1 + 0.15 * (noise.fbm(X / (0.7 * mm) + 2.4, Y / (0.7 * mm), 3) - 0.5)      # mottled
    chl_lab = lin_to_oklab(np.array(CHLOROSIS))
    lab = lerp(lab, chl_lab, cb_k * chl_band)
    lab = lerp(lab, chl_lab, 0.3 * Dm["halo"])
    lab = lerp(lab, dead_lab, necro)
    lab = lerp(lab, lin_to_oklab(np.array(NECRO_RIM)), np.clip(0.8 * front, 0, 0.8))
    # fungal spot: tan dead centre inside a purple-brown margin (vein-following, soft edge),
    # faint zonation and dark fruiting bodies in older spots
    spot_lab = lin_to_oklab(np.array(SPOT_CENTRE))
    srim_lab = lin_to_oklab(np.array(sp.get("spot_rim", SPOT_RIM)))
    lab = lerp(lab, srim_lab, np.clip(0.9 * spot_rim, 0, 1))
    lab = lerp(lab, spot_lab, np.clip(spot - spot_rim, 0, 1))
    lab = lerp(lab, srim_lab, np.clip(Dm["zon"], 0, 1))
    lab = lerp(lab, lin_to_oklab(np.array(FRASS)), 0.85 * Dm["fruit"])
    # chewed edge: a browned band that darkens with the wound's age (fresh: tan-brown; an
    # old leaf's old wounds: dark brown at the cut)
    w_old = lin_to_oklab(np.array(NECRO_RIM)) if cls == "old" else lin_to_oklab(np.array(WOUND))
    w_new = lerp(lin_to_oklab(np.array(NECRO_TAN)), lin_to_oklab(np.array(WOUND)), 0.5)
    wcol = lerp(lerp(w_new, w_old, Dm["wound_age"]), w_new, 0.5 * Dm["wound_t"])
    lab = lerp(lab, wcol, Dm["wound"])
    ex = Dm["extra"]
    if "skeleton" in ex:
        # papery window, tan to brown (browner on old leaves), the dried vein net still in
        # it, a browned rim round it
        sk, skv = ex["skeleton"], ex["skel_veins"]
        # fresh windows a translucent whitish buff, browning on old leaves (UC IPM)
        tone = np.clip(noise.fbm(X / (0.5 * mm) + 8.1, Y / (0.5 * mm), 2) - 0.25, 0, 1) if cls == "old" else 0.0
        win_lab = lerp(lch_shift(lin_to_oklab(np.array(SKELETON)), 0.10, 0.0, 0.6),
                       lin_to_oklab(np.array(NECRO_TAN)), tone)
        lab = lerp(lab, win_lab, 0.85 * sk * (1 - skv))
        lab = lerp(lab, lerp(lab, lin_to_oklab(np.array(NECRO_RIM)), 0.75), np.clip(1.5 * skv, 0, 1))
        lab = lerp(lab, lin_to_oklab(np.array(WOUND)), 0.5 * ex["skel_rim"])
    blotch = ex.get("blotch", 0.0)
    if "blotch" in ex:
        lab = lerp(lab, lerp(lin_to_oklab(np.array(NECRO_TAN)), lin_to_oklab(np.array(NECRO_RIM)), 0.3), blotch)
        b_front = smoothstep(0.05, 0.5, blotch) * smoothstep(0.95, 0.55, blotch)
        lab = lerp(lab, lin_to_oklab(np.array(NECRO_RIM)), 0.6 * b_front)
    if "stipple" in ex:      # emptied areoles: bleached and yellowed, read from the street
        lab = lerp(lab, lch_shift(lab, 0.17, -15.0, 0.5), ex["stipple"])
    if "scrape" in ex:       # grazed track, green-buff at the young end, brown at the old
        tr_lab = lerp(lin_to_oklab(np.array(SKELETON)), lin_to_oklab(np.array(NECRO_TAN)), ex["scrape_age"])
        lab = lerp(lab, tr_lab, 0.8 * ex["scrape"])
        lab = lerp(lab, lin_to_oklab(np.array(FRASS)), 0.85 * ex["scrape_core"])
    if "gall" in ex:         # dark purple-brown scars in a mildly chlorotic fold (modelling
        # colour inside the LOPEX93 dried-leaf range, desaturated: no pink)
        lab = lerp(lab, chl_lab, 0.2 * ex["gall_band"])
        lab = lerp(lab, lch_shift(lin_to_oklab(np.array([0.06, 0.03, 0.03])), -0.05, 0.0, 0.5), 0.6 * ex["gall"])
    # one dead-tissue field, so overlapping lesions never stack two outlines
    dead = np.clip(np.maximum(np.maximum(necro, spot), blotch), 0, 1)

    # ---------------- the cuticle's wax: residual bloom in sheltered spots (a faint blue-grey
    # haze), worn and scratched where leaves rub
    groove = np.clip(mid_line * 1.0 + 0.7 * sec_all + 0.3 * net_line, 0, 1)
    wear, bloom, scratch = cuticle_fields(sp, F, V, cls, d_mg, marg_w, groove, noise, rng_d)
    bloom = bloom * (1 - dead)
    lab = lerp(lab, lch_shift(lab, 0.05, 25.0, 0.6), 0.6 * bloom)
    lab[..., 0] += 0.01 * scratch * lab[..., 0]
    albedo = oklab_to_lin(lab)

    # ---------------- dust and sooty mould (linear mixes)
    # Urban particulate matter is a near-continuous film that dulls the wax in proportion
    # to load, heavier at the base and in the vein channels, at dried-droplet rims and in
    # rain-run streaks along the leaf's own downhill direction (one per leaf, shared with
    # the mould); a leaf that lay under another keeps a sharp-edged cleaner shadow (Saebo
    # et al. 2012, Sci. Total Environ. 427-428; Popek et al. 2013). It dulls and darkens
    # locally rather than greying the whole lamina.
    dust_k = sp["dust"] * (1.6 if cls == "old" else (0.4 if cls == "young" else 1.0))
    soot_k = sp["soot"] * (1.6 if cls == "old" else (0.3 if cls == "young" else 1.0))
    th_down = rng_d.uniform(0, 2 * math.pi)
    g_dn = np.array([math.cos(th_down), math.sin(th_down)])
    ua, ub = X * g_dn[0] + Y * g_dn[1], -X * g_dn[1] + Y * g_dn[0]
    run = 0.65 + 0.7 * (noise.fbm(ua / (18 * mm) + 3.3, ub / (3 * mm), 3) - 0.5)     # 6:1 along the run
    wash = 1 - 0.6 * smoothstep(0.7, 1.0, tc)
    base_g = 0.7 + 0.3 * smoothstep(0.9, 0.1, tc)
    Dload = dust_k * 0.16 * (0.5 * run * (1 + (4 - 2.5 * gloss) * groove) * wash * base_g
                             + 0.35 * smoothstep(0.12, 0.0, tc))
    # dried droplets: a coffee ring (a soft, partly deposited rim, an almost clean inside)
    tide = np.zeros(X.shape)
    inn = np.nonzero(d_in > 2 * mm)
    for _ in range(int(rng_d.poisson(8 * dust_k))):
        if not len(inn[0]):
            break
        k = int(rng_d.integers(len(inn[0])))
        c0 = np.array([X[inn[0][k], inn[1][k]], Y[inn[0][k], inn[1][k]]])
        rd = rng_d.uniform(1.0, 4.0) * mm
        sl = window(F, c0[0] - 1.3 * rd, c0[0] + 1.3 * rd, c0[1] - 1.3 * rd, c0[1] + 1.3 * rd)
        xs_, ys_ = X[sl], Y[sl]
        dist = np.hypot(xs_ - c0[0], ys_ - c0[1]) * (1 + 0.45 * (noise.fbm(xs_ / rd * 1.2 + 3 + k, ys_ / rd * 1.2, 3) - 0.5))
        part = smoothstep(0.35, 0.6, noise.fbm(xs_ / rd * 1.5 + 7.7, ys_ / rd * 1.5 + k, 2))
        ring = np.exp(-((dist - rd) / max(0.3 * mm, 1.5 * px)) ** 2) * part + 0.05 * smoothstep(rd, 0.6 * rd, dist)
        tide[sl] = np.maximum(tide[sl], ring)
    # run-off streaks: 1-3 thin bands down the leaf's slope
    streak = np.zeros(X.shape)
    for _ in range(int(rng_d.integers(1, 4)) if len(inn[0]) else 0):
        k = int(rng_d.integers(len(inn[0])))
        c0 = np.array([X[inn[0][k], inn[1][k]], Y[inn[0][k], inn[1][k]]])
        Ls_, ws_ = rng_d.uniform(10, 30) * mm, rng_d.uniform(0.5, 1.5) * mm
        al = (X - c0[0]) * g_dn[0] + (Y - c0[1]) * g_dn[1]
        cr = -(X - c0[0]) * g_dn[1] + (Y - c0[1]) * g_dn[0]
        cr = cr + 0.6 * mm * (noise.fbm1(al / (4 * mm) + 9.0 * k, 2) - 0.5)
        streak = np.maximum(streak, np.exp(-(cr / ws_) ** 2) * smoothstep(0.0, 2 * mm, al) * smoothstep(Ls_, 0.4 * Ls_, al))
    Dload = Dload + dust_k * (0.1 * tide + 0.12 * streak)
    # cleaner shadows where another leaf lay over this one for a while (offset copies of
    # the outline, a 1 mm soft edge)
    if rng_d.random() < 0.6:
        H_, W_ = X.shape
        cx_, cy_ = float(X.mean()), float(Y.mean())
        for _ in range(int(rng_d.integers(1, 3))):
            an = rng_d.uniform(-0.6, 0.6)
            off = np.array([rng_d.uniform(-1, 1) * W, rng_d.choice([-1, 1]) * rng_d.uniform(0.25, 0.6)])
            sc_ = rng_d.uniform(0.8, 1.1)
            qx, qy = X - cx_ - off[0], Y - cy_ - off[1]
            xq = cx_ + (qx * math.cos(an) + qy * math.sin(an)) / sc_
            yq = cy_ + (-qx * math.sin(an) + qy * math.cos(an)) / sc_
            ci = np.round((xq - F["x_left"]) / px - 0.5).astype(np.int64)
            ri = np.round((F["y_top"] - yq) / px - 0.5).astype(np.int64)
            ok = (ci >= 0) & (ci < W_) & (ri >= 0) & (ri < H_)
            dq = np.where(ok, d[np.clip(ri, 0, H_ - 1), np.clip(ci, 0, W_ - 1)], -1.0)
            Dload = Dload * (1 - 0.6 * smoothstep(-0.5 * mm, 0.5 * mm, dq))
    # felt traps grime on a tomentose petiole; a smooth one holds less
    Dload = Dload * (1 - (0.0 if hden >= 0.5 else 0.4) * F["pet_w"])
    cov = 1 - np.exp(-Dload)
    albedo = albedo * (1 - cov[..., None]) + np.array(DUST) * cov[..., None]
    # tyre and brake particles: occasional aggregates of uneven size lodged in the vein
    # channels and at droplet rims (single particles are below sight at hero distance);
    # one drawn smaller than 1.25 px keeps its mean, not its size
    sk_cell = max(0.35 * mm, 3 * px)
    sf1, _, sid = noise.cells(X / sk_cell + 41.0, Y / sk_cell)
    r_true = 0.08 * mm * np.exp(1.7 * (noise.val[(sid * 9 + 1) & 511] - 0.5))
    r_dr = np.maximum(r_true, 1.25 * px)
    clump = smoothstep(0.55, 0.7, noise.fbm(X / (4 * mm) + 2, Y / (4 * mm), 3)) * (groove + tide)
    speck = smoothstep(r_dr + 0.5 * px, r_dr - 0.5 * px, sf1 * sk_cell) \
        * (noise.val[(sid * 5 + 3) & 511] < 0.008 * dust_k * clump) * in_blade * np.minimum(1.0, (r_true / r_dr) ** 2)
    albedo = albedo * (1 - 0.6 * speck[..., None]) + 0.6 * speck[..., None] * np.array([0.025, 0.024, 0.022])
    dome, h_dome, cup = blade_dome(sp, F, form_k, cup_in_geometry)
    S = sooty_mould(F, V, cls, soot_k, dome, g_dn, noise, rng_d)
    s_op = 0.9 * S
    soot_col = lerp(np.array(SOOT_THIN), np.array(SOOT), smoothstep(0.3, 0.9, S))
    albedo = albedo * (1 - s_op[..., None]) + soot_col * s_op[..., None]
    timings["colour"] = time.time() - t_0

    # ---------------- relief (mm) of the upper face
    # Upper-face vein channels are shallow swales, a fraction of the lamina's thickness;
    # the veins project mainly below (Ellis et al. 2009). A thick waxy cuticle and
    # hypodermis smooth over the minor venation on coriaceous blades (VT Dendrology on
    # M. grandiflora): the net shows in transmission and below, hardly as relief above.
    # On thin mesophytic blades the veins read impressed because the lamina between them
    # bulges (the costal relief): there the channel may run deeper against the lamina.
    lam_mm = sp.get("lam_mm", 0.3)
    thin_k = float(np.clip((0.5 - thick) / 0.2, 0.0, 1.0))
    D1 = min(rl["d1"], (0.4 + 1.2 * thin_k) * lam_mm)
    D2 = min(rl["d2"], (0.2 + 0.5 * thin_k) * lam_mm)
    D3 = rl["d3"]
    D3u = D3 * float(np.clip((0.75 - thick) / 0.4, 0.1, 1.0))
    w1_0 = sp["w1_mm"] * mm
    w1h = np.maximum(V["w1"], px)
    w2h = np.maximum(V["w2"], 1.5 * px)       # the secondary groove holds to mip 1
    # the tissue over a vein smooths its channel over about half the lamina's thickness:
    # no knife-cut grooves on a thick blade
    sm2 = (0.5 * lam_mm * mm) ** 2
    w1u, w2u = np.sqrt(w1h ** 2 + sm2), np.sqrt(w2h ** 2 + sm2)
    h = -D1 * (V["w1"] / w1_0) * swale(V["mid_d"], w1u) * V["mid_ok"]
    sec_prof = swale(V["sec_d"], w2u) * np.clip(V["sec_str"], 0, 1)
    if fan:   # every vein keeps its relief down to 2 px spacing (the forks must read)
        sec_prof = sec_prof * smoothstep(1.5 * px, 3 * px, V["spacing"])
    else:     # a channel deepens and fades along its course, never stamped at one depth
        sec_prof = sec_prof * (0.6 + 0.5 * noise.fbm1(V["along_v"] / (4 * mm) + 13.0 * V["vein_j"], 2))
    h = h - D2 * (V["w2"] / (0.4 * w1_0)) * sec_prof
    if sp.get("loop") in ("festoon", "intramarginal"):
        h = h - 0.6 * D2 * swale(V["loop_d"], math.sqrt(max(V["w_loop"], 1.5 * px) ** 2 + sm2)) * V["loop_ok"]
    if "inter_d" in V:
        h = h - 0.4 * D2 * swale(V["inter_d"], np.sqrt((0.5 * w2h) ** 2 + sm2)) * V["inter_ok"]
    h = h - D3u * Tt["tert_h"]
    if thick < 0.5:
        h = h - 0.5 * D3 * Tt["quat_h"]
    # areole pillows on thin blades only (slightly bullate lamina): soft quilting, strongest
    # mid-panel and in patches, uneven per areole and absent on about a third, never an
    # even millimetre pebble
    hf = rl.get("hf", 1.0 if thick < 0.5 else 0.0)
    aid = Tt["areole_id"]
    a_amp = np.where(noise.val[(aid * 13 + 3) & 511] < 0.3, 0.0, np.exp(1.7 * (noise.val[(aid * 5 + 9) & 511] - 0.5)))
    k_pil = 0.15 * D3 * hf * (not fan)
    if k_pil > 0:
        h = h + k_pil * a_amp * Tt["areole_pillow"] * Tt["areole_fade"] * np.sin(np.pi * np.clip(V["gap_u"], 0, 1)) \
            * (0.3 + 0.7 * smoothstep(0.4, 0.7, noise.fbm(X / (6 * mm) + 1.1, Y / (6 * mm), 2)))
    # costal relief between the secondaries: puckering on thin blades, low cushions with
    # broad shoulders on coriaceous ones (veins flush to impressed, Ellis et al. 2009), each
    # panel its own height
    if rl.get("costal", 0) > 0:
        ex_c = 0.7 if thick >= 0.5 else 2.0
        h = h + rl["costal"] * np.sin(np.pi * np.clip(V["gap_u"], 0, 1)) ** ex_c * (1 - rel ** 2) \
            * (0.6 + 0.8 * (panel + 0.5)) * smoothstep(1.2 * V["w1"], 4 * V["w1"], V["mid_d"]) * V.get("own_fade", 1.0)
    # broad undulation: glossy sheets of sheen move over it
    if rl.get("lf", 0) > 0:
        h = h + rl["lf"] * 2 * (noise.fbm(X / (0.18 * W * 4) * 0.25 + 9, Y * 4 + 2, 2) - 0.5)
    # millimetre lamina waviness and bulging between minor veins: the edge of a highlight
    # wobbles on a real glossy leaf, never a perfect gradient (modelling amplitude)
    rip = 0.004 + 0.016 * smoothstep(0.35, 0.6, thick)
    h = h + rip * 2 * (0.25 * (noise.fbm(X / (1.5 * mm) + 2.7, Y / (1.5 * mm), 2) - 0.5)
                       + 0.75 * (noise.fbm(X / (5 * mm) + 3, Y / (5 * mm) - 1.3, 3) - 0.5)) * (1 - groove)
    # the cuticle over the epidermis: a fine, uneven orange peel (0.5 mm) that breaks a
    # highlight into glints; faded below 5 texels, its slope variance goes to roughness
    peel_a = 0.001 + 0.002 * gloss
    peel_f = float(smoothstep(2.0, 5.0, 0.5 / px_mm))
    h = h + peel_a * peel_f * 2 * (noise.fbm(X / (0.5 * mm) + 6.1, Y / (0.5 * mm), 1 if 0.5 / px_mm < 6 else 2) - 0.5)
    if rim_mm > 0:
        h = h + rim_mm * np.exp(-((d - 2 * px) / max(0.15 * mm, 1.2 * px)) ** 2) * (0.6 + 0.8 * wander) * (1 - F["pet_zone"])
    # wound callus: a slightly raised, curled lip (UC IPM pest notes)
    h = h + 0.015 * Dm["wound"] * (1 - 0.5 * Dm["wound_t"])
    # dead lesion tissue dries papery and collapses by tens of micrometres, finely
    # crinkled, inside a slightly raised margin; fruiting bodies are erumpent pinpoint
    # bumps (UC IPM 7420; Hunter et al. 2011: raised spot margins)
    crinkle = noise.fbm(X / (0.3 * mm) + 4.4, Y / (0.3 * mm), 2) - 0.5
    h = h - (min(0.04, 0.2 * lam_mm) - 0.02 * crinkle) * dead + 0.02 * spot_rim + 0.03 * Dm["fruit"]
    if "gall" in ex:   # the thrips fold: a shallow V-crease along the midrib (6-12 deg), raised scars
        h = h + math.tan(math.radians(rng_d.uniform(6, 12))) * np.clip((V["mid_d"] - V["w1"]) / mm, 0, 4) \
            * smoothstep(0.0, 0.5, ex["gall_band"]) + 0.01 * ex["gall"]
    h = h + h_dome
    # petiole: rounded (terete), channelled above on magnolia and fig (FNA; Flora of China)
    pa = np.clip(F["pet_across"] / np.maximum(F["pet_pw"], 1e-6), 0, 1)
    # rises out of the blade over the first few millimetres (no step at the join)
    h_pet = 0.5 * F["pet_pw"] / mm * np.sqrt(1 - pa ** 2) * 0.6 * smoothstep(-0.005, 0.04, F["pet_along"])
    if sp["key"] in ("southern-magnolia", "indian-laurel-fig"):
        h_pet = h_pet * (1 - 0.3 * np.exp(-(pa / 0.3) ** 2))
    h = h * (1 - F["pet_w"]) + h_pet * F["pet_w"]
    gy, gx = np.gradient(h)
    sx = gx / px_mm
    sy = -gy / px_mm
    # margin form as slopes along the outward normal N: positive = the surface falls
    # outward (revolute roll, teeth bent down with it); undulation either way
    Nx, Ny = F["Nout"][..., 0], F["Nout"][..., 1]
    tilt = np.radians(rev_deg) * np.clip(1 - d_mg / rev_b, 0, 1) ** 1.6 * marg_w
    slope_n = np.tan(np.clip(tilt, 0, np.radians(75)))
    bend_deg = fm.get("bend", 0.0)
    if bend_deg > 0:
        tA = F["tooth_A"]
        tb = F["tooth_bend"] * smoothstep(-0.3 * tA, 0.2 * tA, F["v_base"]) * (tA > 0)
        slope_n = slope_n + np.tan(np.radians(bend_deg)) * tb
    und = fm.get("undulate", 0.0)
    if und > 0:
        lam = 0.18
        if F["Uarc"] is not None:
            ph = F["Uarc"] / lam * 2 * np.pi + noise.fbm1(F["Uarc"] * 3, 2) * 4
        else:
            ph = (X + Y) / lam * 2 * np.pi
        slope_n = slope_n + np.tan(np.radians(und)) * np.sin(ph) * np.clip(1 - d_mg / (0.12 * W), 0, 1) * marg_w
    sx = sx - slope_n * Nx
    sy = sy - slope_n * Ny
    smag = np.hypot(sx, sy)
    lim = np.tan(np.radians(72))
    k = np.minimum(1.0, lim / np.maximum(smag, 1e-9))
    sx, sy = sx * k, sy * k
    n = np.stack([-sx, -sy, np.ones_like(sx)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    # awns: cylinder normals across the awn axis are not resolved (<= 8 px); keep flat

    # ---------------- slope variance too fine for the normal map -> roughness
    a_mm = Tt["a_mm"]
    lost = (1 - Tt["areole_fade"]) * 0.15 * D3 * hf
    sig2 = (lost / (0.5 * a_mm)) ** 2 * 0.5 * (not fan)
    # 3rd-order channels faded out of the normal map: depth / half width, over their area share
    lost_t = (1 - Tt["tert_fade_n"]) * D3u * 0.5
    sig2 = sig2 + (lost_t / 0.06) ** 2 * min(1.0, 2 * 0.06 / max(Tt["cell_mm"], 0.1)) * (sp.get("tert", "none") != "none")
    sig2 = sig2 + (1 - peel_f) * (2 * math.pi * 0.2 * peel_a / 0.5) ** 2
    sig2 = np.broadcast_to(np.asarray(sig2, float), X.shape)

    # ---------------- transmission
    t_up = up_lin * T_OVER_R * sp["t_scale"]
    # veins carry little chlorophyll: they pass more light (a bounded gain per order,
    # secondaries well above the net; less on felted blades, whose veins lie under hair).
    # Heterobaric blades pipe light along their bundle-sheath extensions, so their minor
    # veins glow too; on thick homobaric blades the net stays faint, and under dense felt
    # the secondaries are no light-guides at all: they show neutral to dark (Vogelmann 1993;
    # Terashima 1992; Karabourniotis et al. 2000)
    het = bool(sp.get("heterobaric"))
    felt_thick = hden >= 0.5 and thick >= 0.6 and not het
    g_mid = (0.2 + 0.8 * (1 - thick)) * (1 - 0.5 * hden)
    g_sec = 0.0 if felt_thick else max(0.25, 0.1 + 0.8 * (1 - thick)) * (1 - 0.6 * hden)
    g_ter = (0.03 + 0.5 * (1 - thick)) * (1.5 if het else 1.0) * (1 - hden)
    if thick >= 0.6 and not het:
        g_ter = min(g_ter, 0.1)
    gain = 1 + g_mid * mid_line + g_sec * sec_all + g_ter * (tert_line + 0.8 * quat_line)
    # ... but are thicker: extra tissue attenuated over the vein path length T_VEIN_MM,
    # floored, except the thick midrib base next to the petiole
    extra_mm = mid_line * (1.5 + 2.5 * thick) * (1 - tc) ** 1.2 \
        + sec_line * (0.3 * thick if felt_thick else 0.1) * (1 - 0.7 * rel)
    if fan:
        extra_mm = mid_line * 0.5
    struct_t = np.maximum(np.exp(-extra_mm / T_VEIN_MM), (0.5 - 0.3 * thick) * smoothstep(0.04, 0.12, tc))
    # the blade thins toward the margin and passes more light there
    struct_t = struct_t * (1 + (0.15 + 0.2 * (1 - thick)) * smoothstep(1.5 * mm, 0.0, d_in))
    # pigment follows the albedo's anatomy-locked variation (more chlorophyll: darker in
    # reflection and in transmission), plus the areole mottle
    pig = (1 - 0.12 * chl_band) * (1 + 0.10 * (cellv - 0.5)) \
        * (1 - 1.5 * (0.03 * m1 + 0.02 * m2 + (0.05 * panel + 0.5 * anat) * k_thin))
    if fan:
        # ginkgo: the forking veins pass more light; the blade thins from base to margin
        gain = 1 + 0.35 * sec_line
        struct_t = struct_t * np.exp(-0.3 * (1 - rel)) * (1 + 0.08 * smoothstep(1.0 * mm, 0.0, d_in))
    # less pigment = more light in every band alike (keeps the LOPEX band ratios); the
    # chlorotic band additionally yellows
    trans = t_up * (t_up[1] ** (pig - 1))[..., None] * (gain * struct_t)[..., None]
    trans = trans * lerp(np.ones(3), VEIN_T_TINT, np.clip(mid_line + 0.6 * sec_line, 0, 1))
    trans = lerp(trans, trans * np.array([1.2, 1.05, 0.55]), 0.35 * chl_band)
    if fan:
        # elongate secretory canals between the veins (FNA vol. 2, Ginkgoaceae): fine,
        # discontinuous dark lines, subordinate to the paler veins and not in every
        # interval; dash length lognormal per vein (median 2.5 mm), a third of them drawn,
        # gone before the veins blur at mip 1 (density and contrast are modelling values)
        sp_ = np.maximum(V["spacing"], 1e-6)
        off = np.abs(V["fan_eta"] - V["fan_pos"]) * geo["spread"] * V["fan_r"]
        dc = np.abs(off - 0.5 * sp_)
        vid = np.round(V["fan_pos"] * 4096).astype(np.int64)
        cl = 2.5 * mm * np.exp(1.7 * (noise.val[(vid * 17 + 5) & 511] - 0.5))
        rr = V["fan_r"] / cl + noise.val[(vid * 3) & 511]
        seg = np.floor(rr).astype(np.int64)
        on = noise.val[(vid * 7 + seg * 13) & 511] < 0.35
        frac = rr - seg
        dash = smoothstep(0.0, 0.12, frac) * smoothstep(0.8, 0.66, frac)
        canal = vein_line(dc, max(0.05 * mm, 1.5 * px), px) * on * dash * smoothstep(4 * px, 8 * px, sp_) \
            * smoothstep(0.1, 0.25, rel)
        canal = box_blur(canal, 1)
        trans = trans * (1 - 0.25 * canal)[..., None]
        albedo = albedo * (1 - 0.04 * canal)[..., None]
    # glands: pellucid dots, subepidermal cavities without chloroplasts in the mesophyll
    # between the veins, of uneven size and depth (VicFlora; PlantNET NSW)
    glands = np.zeros(X.shape)
    if sp.get("glands"):
        gd, gv = sp["glands"]
        sgl = 1.0 / (Tt["a_mm"] * mm)
        f1g, f2g, gid = noise.cells(X * sgl + 13.1, Y * sgl - 4.2)
        rg_true = 0.12 * mm * sgl * np.exp(0.6 * (noise.val[(gid * 23 + 4) & 511] - 0.5))   # 0.2-0.3 mm (modelling)
        rg = np.maximum(rg_true, 1.5 * px * sgl)  # never drawn below 3 px across
        glands = smoothstep(rg, 0.6 * rg, f1g) * (noise.val[(gid * 11) & 511] < gd) * in_blade
        glands = glands * (rg_true / rg) ** 2     # unresolved dots keep their mean, not their size
        glands = glands * (0.4 + 0.6 * noise.val[(gid * 17 + 3) & 511]) \
            * (1 - np.clip(sec_all + mid_line + 0.5 * net_line, 0, 1))
        # a chlorophyll-free cavity transmits up to ~0.9 - R (modelling bound)
        trans = np.minimum(trans * (1 + 2.5 * gv * glands[..., None]), 0.9 - albedo)
        albedo = albedo * (1 + 0.04 * gv * glands[..., None])
    # dead tissue: dense oxidised phenolics, dark warm brown in transmission (darker than
    # the green lamina; only thin, dried, papery tissue glows amber)
    dcol = np.array(NECRO_TAN) * np.array([1.0, 0.6, 0.25])
    dcol = dcol / lum(dcol)
    dcol = lerp(np.full(3, 1.0), dcol, 0.6)
    dead_T = float(lum(t_up)) * 0.45 * (1 - 0.5 * thick) * dcol
    trans = trans * (1 - dead[..., None]) + dead_T * dead[..., None]
    trans = trans * (1 - 0.85 * np.clip(front + 0.8 * spot_rim + Dm["wound"] * (1 - 0.5 * Dm["wound_t"]), 0, 1))[..., None]
    if "skeleton" in ex:   # the bare epidermis glows a pale, near-neutral buff between the veins
        buff = np.array([0.9, 0.8, 0.55])
        buff = buff * 2.5 * float(lum(t_up)) / float(lum(buff))
        trans = lerp(trans, buff, ex["skeleton"] * (1 - ex["skel_veins"]))
        trans = trans * (1 - 0.8 * ex["skel_veins"] - 0.5 * ex["skel_rim"])[..., None]
    if "scrape" in ex:     # the grazed track lets more light through; the pellets block it
        trans = trans * (1 + 0.6 * ex["scrape"][..., None]) * (1 - 0.8 * ex["scrape_core"][..., None])
    if "stipple" in ex:    # emptied areoles hold no chlorophyll and glow pale
        trans = trans * (1 + 0.8 * ex["stipple"])[..., None]
    trans = trans * (1 - 0.6 * Dm["fruit"])[..., None]
    trans = trans * (1 - 0.85 * S)[..., None]
    trans = trans * (1 - 0.3 * cov)[..., None]
    trans = trans * (1 - 0.92 * F["pet_w"])[..., None]

    # ---------------- roughness: the wax film's own micro-variation, worn and scratched
    # wax, dust dulling in proportion to load (no islands), the matte mould and lesions
    # An intact wax film is uniformly glossy at the mm-cm scale: its own variation is kept
    # small, and gloss changes come from the structured fields (wear, arcs, tidelines, dust
    # load), the dust dulling linearly with load up to a cap
    rough = sp["rough"] + 0.02 * (m1 * 2) + 0.04 * sec_all * (1 - gloss)
    rough = rough + gloss * (0.012 * (2 * noise.fbm(X / (5 * mm) + 21, Y / (5 * mm), 3) - 1)
                             + 0.012 * (2 * noise.fbm(X / (1.2 * mm) - 4, Y / (1.2 * mm), 2) - 1)
                             + 0.02 * peel_f * (2 * noise.fbm(X / (0.5 * mm) + 9, Y / (0.5 * mm), 1) - 1))
    rough = rough + (0.03 + 0.09 * gloss) * wear + 0.12 * bloom + 0.2 * gloss * scratch
    rough = rough + 0.25 * np.clip(dead + Dm["wound"], 0, 1)
    rough = rough + np.minimum(0.35, 1.5 * cov) * (1 - sp["rough"]) + 0.1 * S
    if "skeleton" in ex:
        rough = rough + 0.3 * ex["skeleton"]
    rough = lerp(rough, 0.35, awn_k)        # horny spine
    alpha_r = np.clip(rough, 0.05, 1.0) ** 2
    alpha_r = np.sqrt(alpha_r ** 2 + box_blur(sig2, 4))
    rough = np.clip(np.sqrt(alpha_r), 0.05, 1.0)
    pet_rough = 0.9 if hden >= 0.5 else min(1.0, sp["rough"] + 0.15)
    rough = rough * (1 - F["pet_w"]) + F["pet_w"] * pet_rough

    # ---------------- lower face
    lower = None
    if sp.get("lower") is not None:
        lo_lab0 = lin_to_oklab(np.array(sp["lower"]))
        lo_lab0 = lch_shift(lo_lab0, 0.5 * (L_new - lin_to_oklab(np.array(sp["upper"]))[0]), 0.5 * dh, cm)
        llab = np.broadcast_to(lo_lab0, X.shape + (3,)).copy()
        fibre = noise.fbm(X / (0.15 * mm) + 3.3, Y / (0.15 * mm), 2) - 0.5
        llab[..., 0] *= 1 + 0.05 * m1 + 0.03 * m2 + 0.04 * panel + 0.03 * (cellv - 0.5) * Tt["areole_fade"]
        vein_lo = lch_shift(lo_lab0, 0.12 * lo_lab0[0], -5.0, 0.9)
        llab = lerp(llab, lerp(pet_lab, vein_lo, smoothstep(0.0, 0.3, tc)), np.clip(mid_line * 1.2, 0, 1))
        ind = np.zeros(X.shape)
        if hair is not None and hair[1] > 0:
            hcol, hden_ = hair
            # felt thinner toward the margin and uneven at 3 mm, so the tissue shows through
            # in places (FNA Magnoliaceae: rusty tomentose beneath, rubbed on old leaves)
            ind = hden_ * (0.65 + 0.35 * noise.fbm(X / (3 * mm), Y / (3 * mm), 3)) \
                * (0.85 + 0.15 * noise.fbm(X / (0.8 * mm), Y / (0.8 * mm), 2)) * (0.7 + 0.3 * smoothstep(0, 4 * mm, d_in))
            # denser on the midrib, thinner over the raised secondaries
            ind = ind * (1 + 0.25 * mid_line - 0.3 * sec_all)
            if cls == "old":   # felt rubbed off in patches on old leaves
                ind = ind * (1 - 0.8 * smoothstep(0.55, 0.75, noise.fbm(X / (4 * mm) + 4, Y / (4 * mm), 3)))
            ind = np.clip(ind, 0, 1)
            sec_w_lo = 0.7 * (1 - 0.8 * hden_)
            llab = lerp(llab, vein_lo, np.clip(sec_w_lo * sec_all + 0.3 * net_line * (1 - hden_), 0, 1))
            hlab = lin_to_oklab(np.array(hcol))
            hcol_v = lch_shift(hlab, 0.04 * hlab[0], -5.0, 1.2)        # appressed hairs on the veins: richer, satin
            hl = lerp(np.broadcast_to(hlab, X.shape + (3,)), hcol_v, np.clip(mid_line + sec_all, 0, 1))
            llab = lerp(llab, hl, ind * 0.85)
        else:
            llab = lerp(llab, vein_lo, np.clip(0.7 * sec_all + 0.35 * net_line, 0, 1))
        llab[..., 0] *= 1 + 0.08 * fibre * (0.3 + 0.7 * ind)
        if "tufts" in ex:
            # hair tufts in the axils of the secondaries (Q. agrifolia, Jepson key)
            ax_d = np.hypot(V["mid_d"] - 1.8 * V["w1"], V["sec_d"])
            tr_ = max(0.6 * mm, 3 * px)
            tuft = smoothstep(tr_, 0.5 * tr_, ax_d) * (V["sec_str"] > 0.6) * (V["mid_d"] < 3 * V["w1"]) * in_blade
            tuft = tuft * (0.6 + 0.4 * noise.fbm(X / (0.15 * mm), Y / (0.15 * mm), 2))
            llab = lerp(llab, lin_to_oklab(np.array([0.10, 0.075, 0.045])), np.clip(tuft, 0, 1))
        if "frass" in ex:
            llab = lerp(llab, lin_to_oklab(np.array(FRASS)), ex["frass"])
        if "stipple" in ex:
            llab = lch_shift(llab, 0.0, 0.0, 1 - 0.5 * np.clip(ex["stipple"], 0, 1))
        llab = lerp(llab, lerp(pet_f, pet_lab, 0.5), F["pet_w"])
        # shared through-damage: dead tissue, spots, wounds
        llab = lerp(llab, lch_shift(dead_lab, 0.04, 0, 0.8), necro)
        llab = lerp(llab, lin_to_oklab(np.array(NECRO_RIM)), 0.6 * front)
        llab = lerp(llab, lch_shift(spot_lab, 0.03, 0, 0.8), np.clip(spot + 0.5 * spot_rim, 0, 1))
        llab = lerp(llab, wcol, Dm["wound"])
        if "skeleton" in ex:
            llab = lerp(llab, lin_to_oklab(np.array(SKELETON)), 0.9 * ex["skeleton"])
        lalb = oklab_to_lin(llab)
        # dust under the crown: little, but felt traps it (Saebo et al. 2012)
        cl = 1 - np.exp(-(1.0 if hden >= 0.5 else 0.25) * Dload)
        lalb = lalb * (1 - cl[..., None]) + np.array(DUST) * cl[..., None]
        rlo = sp["rough_lower"] + 0.03 * m1 * 2
        if hair is not None:
            rlo = rlo * (1 - ind) + lerp(0.9, 0.65, np.clip(mid_line + sec_all, 0, 1) * (hden >= 0.5)) * ind
        rlo = np.clip(rlo + 0.2 * np.clip(dead + Dm["wound"], 0, 1), 0.05, 1.0)
        if "frass" in ex:   # varnish-like frass spots
            rlo = np.clip(rlo - 0.3 * ex["frass"], 0.05, 1.0)
        rlo = rlo * (1 - F["pet_w"]) + F["pet_w"] * (0.9 if hden >= 0.5 else min(1.0, sp["rough"] + 0.2))
        # lower relief: raised midrib and secondaries, softer net (hidden under felt)
        hl_ = rl["B1"] * (V["w1"] / w1_0) * swale(V["mid_d"], 1.15 * w1h) * V["mid_ok"] \
            + rl["B2"] * (V["w2"] / (0.4 * w1_0)) * swale(V["sec_d"], w2h) * np.clip(V["sec_str"], 0, 1)
        hl_ = hl_ + (0.5 * D3 * Tt["tert_h"] + 0.3 * D3 * Tt["quat_h"]) * (1 - hden)
        hl_ = hl_ * (1 - F["pet_w"]) + h_pet * F["pet_w"]
        # written as the height along the upper normal: raised below = negative; the
        # blade's dome is the same sheet
        hz = -hl_ + h_dome * (1 - F["pet_w"])
        gyl, gxl = np.gradient(hz)
        sxl, syl = gxl / px_mm, -gyl / px_mm
        # the same margin roll, seen from below (the sheet bends as one)
        sxl, syl = sxl - slope_n * Nx, syl - slope_n * Ny
        kl = np.minimum(1.0, lim / np.maximum(np.hypot(sxl, syl), 1e-9))
        nl = np.stack([-sxl * kl, -syl * kl, np.ones_like(sxl)], -1)
        nl /= np.linalg.norm(nl, axis=-1, keepdims=True)
        # felt scatters and absorbs blue on the way through (transmission is reciprocal)
        if hair is not None and hair[1] > 0:
            hc = np.array(hair[0]) / max(np.array(hair[0]).max(), 1e-6)
            trans = trans * (1 - 0.35 * ind[..., None]) * (1 - 0.3 * ind[..., None] * (1 - hc))
        lower = {"albedo": lalb, "rough": rlo, "normal": nl}

    # ---------------- edge fill so mips do not bleed the background into the edge
    wts = (alpha > 0.5).astype(float)
    albedo = push_pull(albedo, wts)
    trans = push_pull(trans, wts)
    rough = push_pull(rough, wts)
    n = push_pull(n, wts)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    if lower:
        lower["albedo"] = push_pull(lower["albedo"], wts)
        lower["rough"] = push_pull(lower["rough"], wts)
        lower["normal"] = push_pull(lower["normal"], wts)
        lower["normal"] /= np.linalg.norm(lower["normal"], axis=-1, keepdims=True)
    timings["total"] = time.time() - t_0
    op = alpha > 0.5
    nop = max(op.sum(), 1)
    cover = {"necro": float((necro * op).sum() / nop),
             "spot": float((spot * op).sum() / nop),
             "holes": float((Dm["removed"] * (d > 0)).sum() / max((d > 0).sum(), 1)),
             "dust": float((cov * op).sum() / nop),
             "soot": float((S * op).sum() / nop),
             "wear": float((wear * op).sum() / nop),
             "bloom": float((bloom * op).sum() / nop),
             "scratch": float((scratch * op).sum() / nop)}
    for k in ex:
        if isinstance(ex[k], np.ndarray):
            cover[k] = float((ex[k] * op).sum() / nop)
    tilt_deg = np.degrees(np.arccos(np.clip(n[..., 2], -1, 1)))
    blade_only = op & (F["pet_w"] < 0.5)
    lam = blade_only & (dead < 0.05) & (S < 0.05) & (Dm["wound"] < 0.05) & (glands < 0.05) & (chl_band < 0.05)
    tl_all = lum(trans)
    tl_ = tl_all[lam]
    t_ratio = float(np.percentile(tl_, 95) / max(np.median(tl_), 1e-9)) if tl_.size else 0.0
    # back-lit vein hierarchy: secondaries against the open lamina, and the net's own
    # contrast between them
    open_ = lam & (sec_all < 0.05) & (mid_line < 0.05) & (d_in > 2 * mm)
    sec_m = lam & (sec_line > 0.5) & (mid_line < 0.05)
    med_open = float(np.median(tl_all[open_])) if open_.any() else 1.0
    t_sec = float(np.median(tl_all[sec_m]) / max(med_open, 1e-9)) if sec_m.sum() > 20 else 0.0
    t_net = float(np.percentile(tl_all[open_], 95) / max(med_open, 1e-9)) if open_.any() else 0.0
    # open-lamina chroma (C1): dust and mould must not grey the living blade
    ol = lin_to_oklab(albedo[open_ & (cov < 1.0)])
    c_open = float(np.median(np.hypot(ol[:, 1], ol[:, 2]))) if len(ol) else 0.0
    # sooty mould mirrored about the leaf's centre column (a Rorschach pattern if high)
    sm = (S > 0.3) & op
    soot_iou = float((sm & sm[:, ::-1]).sum() / max((sm | sm[:, ::-1]).sum(), 1)) if sm.any() else 0.0
    return {"albedo": albedo, "alpha": alpha, "normal": n, "trans": trans, "rough": rough, "lower": lower,
            "cover": cover, "timings": timings, "cls": cls, "px_mm": px_mm,
            "tilt_mean": float(tilt_deg[blade_only].mean()), "t_target": t_up, "t_p95_med": t_ratio,
            "t_sec": t_sec, "t_net": t_net, "c_open": c_open, "c_species": float(np.hypot(*up_lab[1:])),
            "soot_iou": soot_iou, "height": dome, "cup": cup, "l_over_w": geo.get("l_over_w")}


# ---------------------------------------------------------------------------
# statistics
# ---------------------------------------------------------------------------

def oklab_stats(lin, alpha):
    m = alpha > 0.5
    lab = lin_to_oklab(lin[m])
    C = np.hypot(lab[:, 1], lab[:, 2])
    h = np.degrees(np.arctan2(lab[:, 2], lab[:, 1]))
    return {"L": float(lab[:, 0].mean()), "L_sd": float(lab[:, 0].std()), "C": float(C.mean()),
            "h_deg": float(np.median(h)), "opaque": float(m.mean())}


def leaf_stats(leaf, sp):
    a = leaf["alpha"]
    m = a > 0.5
    st = {"class": leaf["cls"], "upper": oklab_stats(leaf["albedo"], a), "trans": oklab_stats(leaf["trans"], a)}
    ta = leaf["trans"][m].mean(0) / np.maximum(leaf["albedo"][m].mean(0), 1e-6)
    target = T_OVER_R * sp["t_scale"]
    st["t_over_a"] = [round(float(x), 3) for x in ta]
    st["t_over_a_target"] = [round(float(x), 3) for x in target]
    # against the mesophyll colour (the albedo includes dust, veins and damage)
    tm = leaf["trans"][m].mean(0) / np.maximum(leaf["t_target"] / (T_OVER_R * sp["t_scale"]), 1e-6)
    st["t_over_r_err"] = float(np.max(np.abs(tm / target - 1)))
    # mip-3 edge bleed: edge texels against the interior, box mips of alpha-free maps
    f = 8
    am = box_down(a, f)
    alb = box_down(leaf["albedo"], f)
    edge = (am > 0.5) & (am < 0.8)
    inner = am > 0.98
    if edge.any() and inner.any():
        le, li = lin_to_oklab(alb[edge]).mean(0), lin_to_oklab(alb[inner]).mean(0)
        st["edge_bleed_mip3"] = float(np.linalg.norm(le - li))
        tr = box_down(leaf["trans"], f)
        te, ti = lin_to_oklab(tr[edge]).mean(0), lin_to_oklab(tr[inner]).mean(0)
        st["edge_bleed_mip3_trans"] = float(np.linalg.norm(te - ti))
    n = leaf["normal"]
    st["n_len"] = {}
    for f in (4, 8, 16):
        nm = box_down(n, f)
        am = box_down(a, f)
        st["n_len"][f"/{f}"] = round(float(np.linalg.norm(nm, axis=-1)[am > 0.98].mean()), 4)
    st["tilt_mean_deg"] = round(leaf["tilt_mean"], 2)
    st["cover"] = {k: round(v, 4) for k, v in leaf["cover"].items()}
    if leaf["lower"] is not None:
        st["lower"] = oklab_stats(leaf["lower"]["albedo"], a)
    else:
        st["lower_shares_upper"] = True
    # silhouette mirror symmetry about the petiole column
    st["mirror_iou"] = float((m & m[:, ::-1]).sum() / max((m | m[:, ::-1]).sum(), 1))
    st["px_mm"] = round(leaf["px_mm"], 4)
    # back-lit contrast of the vein net: p95 / median transmitted luminance over living
    # lamina; target 1.15-1.4 on thin blades, <= 1.15 on coriaceous or felted ones (T2)
    st["trans_p95_over_median"] = round(leaf["t_p95_med"], 3)
    thin = sp["thick"] < 0.5 and (sp.get("hair") is None or sp["hair"][1] < 0.5)
    st["trans_p95_target"] = [1.15, 1.4] if thin else [1.0, 1.15]
    # the vein hierarchy against light: median of the secondaries over the open lamina
    # (they should clearly glow, less under felt) and p95 / median of the open lamina
    # itself (the net between them: faint, fainter on thick homobaric blades)
    felted = sp.get("hair") is not None and sp["hair"][1] >= 0.5
    st["trans_sec_over_open"] = round(leaf["t_sec"], 3)
    st["trans_sec_target"] = [1.0, 1.25] if felted else [1.12, 1.6]
    st["trans_net_p95"] = round(leaf["t_net"], 3)
    st["trans_net_target"] = [1.0, 1.12] if (sp["thick"] >= 0.6 and not sp.get("heterobaric")) or felted \
        else [1.04, 1.3]
    # front albedo chroma floor (C1): dust must not grey the blade into a lower face; the
    # open lamina's median chroma against the species' own upper colour
    st["albedo_C_min"] = 0.05 if sp["thick"] < 0.5 else 0.04
    st["open_C"] = round(leaf["c_open"], 4)
    st["open_C_ratio"] = round(leaf["c_open"] / max(leaf["c_species"], 1e-6), 3)
    st["soot_mirror_iou"] = round(leaf["soot_iou"], 3)
    if leaf.get("l_over_w") is not None:
        st["blade_l_over_w"] = leaf["l_over_w"]
    st["cup"] = leaf["cup"]
    st["timings_s"] = {k: round(v, 2) for k, v in leaf["timings"].items()}
    return st


# ---------------------------------------------------------------------------
# previews
# ---------------------------------------------------------------------------

def preview(leaf, mode, bg):
    a = leaf["alpha"][..., None]
    n = leaf["normal"]
    if mode in ("front", "lower"):
        alb = leaf["albedo"] if mode == "front" else leaf["lower"]["albedo"]
        rgh = leaf["rough"] if mode == "front" else leaf["lower"]["rough"]
        if mode == "lower":
            n = leaf["lower"]["normal"] * np.array([1, 1, 1])
        L = np.array([-0.45, 0.55, 0.70])
        L /= np.linalg.norm(L)
        ndl = np.clip(n @ L, 0, 1)[..., None]
        H = L + np.array([0, 0, 1.0])
        H /= np.linalg.norm(H)
        r2 = rgh[..., None] ** 4
        ndh = np.clip(n @ H, 0, 1)[..., None]
        ggx = r2 / (math.pi * (ndh ** 2 * (r2 - 1) + 1) ** 2)
        col = alb * (0.30 + 2.6 * ndl) + 0.04 * ggx * ndl * 0.8
        col = col * 1.6
    elif mode == "back":
        col = leaf["trans"] * 9.0
    else:
        col = n * 0.5 + 0.5
        return col * a + bg * (1 - a)
    col = col / (1 + col * 0.25)  # mild shoulder
    return srgb(col) * a + bg * (1 - a)


def distance_view(leaf, bg, T, px=32):
    f = max(1, T // px)
    pv = preview(leaf, "front", bg)
    sm = box_down(pv, f)
    return np.repeat(np.repeat(sm, f, 0), f, 1)[:T, :T]


def variant_seed(key, vi):
    return np.random.default_rng(np.random.SeedSequence([SEED, zlib.crc32(key.encode()), vi]))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--size", type=int, default=1024)
    ap.add_argument("--variants", type=int, default=2)
    ap.add_argument("--species", nargs="*")
    ap.add_argument("--cup-in-geometry", action="store_true",
                    help="the card baker bends the blade by the fitted paraboloid: draw only the residual "
                         "dome into the normal map")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    species = [s for s in SPECIES if not args.species or s["key"] in args.species]
    T = args.size
    cols = args.variants + 4
    sheet = np.zeros((len(species) * T, cols * T, 3))
    stats = {"version": VERSION, "seed": SEED, "size": T, "species": {}}
    t_all = time.time()
    for si, sp in enumerate(species):
        stats["species"][sp["key"]] = {"leaves": [], "cup": {"sign": sp["form"]["cup"][0],
                                                            "sagitta_share_of_width": sp["form"]["cup"][1]},
                                       "L_mm": sp["L_mm"]}
        masks = []
        classes = variant_classes(sp, args.variants)
        for vi in range(args.variants):
            var = variant_params(variant_seed(sp["key"], vi), sp, classes[vi], vi)
            leaf = make_leaf(sp, T, var, args.cup_in_geometry)
            st = leaf_stats(leaf, sp)
            masks.append(leaf["alpha"] > 0.5)
            stats["species"][sp["key"]]["leaves"].append(st)
            stem = os.path.join(args.out, f"{sp['key']}_{vi}")
            write_png(stem + "_albedo.png", np.dstack([srgb(leaf["albedo"]), leaf["alpha"]]))
            write_png(stem + "_normal.png", leaf["normal"] * 0.5 + 0.5)
            write_png(stem + "_trans.png", srgb(leaf["trans"]))
            write_png(stem + "_rough.png", np.repeat(leaf["rough"][..., None], 3, -1))
            write_png16(stem + "_height.png", leaf["height"])
            if leaf["lower"] is not None:
                write_png(stem + "_albedo_lower.png", np.dstack([srgb(leaf["lower"]["albedo"]), leaf["alpha"]]))
                write_png(stem + "_rough_lower.png", np.repeat(leaf["lower"]["rough"][..., None], 3, -1))
                write_png(stem + "_normal_lower.png", leaf["lower"]["normal"] * 0.5 + 0.5)
            bg = np.array([0.80, 0.80, 0.78])
            if vi < 2:
                sheet[si * T:(si + 1) * T, vi * T:(vi + 1) * T] = preview(leaf, "front", bg)
            if vi == 0:
                c = args.variants
                sheet[si * T:(si + 1) * T, c * T:(c + 1) * T] = preview(leaf, "back", np.array([0.95, 0.95, 0.92]))
                sheet[si * T:(si + 1) * T, (c + 1) * T:(c + 2) * T] = preview(leaf, "normal", np.array([0.5, 0.5, 1.0]))
                if leaf["lower"] is not None:
                    sheet[si * T:(si + 1) * T, (c + 2) * T:(c + 3) * T] = preview(leaf, "lower", bg)
                sheet[si * T:(si + 1) * T, (c + 3) * T:(c + 4) * T] = distance_view(leaf, bg, T)
                write_png(os.path.join(args.out, f"closeup_{sp['key']}.png"), preview(leaf, "front", bg))
            u = st["upper"]
            print(f"{sp['key']:<20} v{vi} {leaf['cls']:<5} L {u['L']:.3f} sd {u['L_sd']:.3f} C {u['C']:.3f} "
                  f"Copen/sp {st['open_C_ratio']:.2f}  T/A {st['t_over_a']}  bleed {st.get('edge_bleed_mip3', 0):.3f}  "
                  f"tilt {st['tilt_mean_deg']:.1f}  |n|/16 {st['n_len']['/16']:.3f}  Tp95 {st['trans_p95_over_median']:.2f}  "
                  f"Tsec {st['trans_sec_over_open']:.2f} Tnet {st['trans_net_p95']:.2f}  "
                  f"dust {st['cover']['dust']:.2f} soot {st['cover']['soot']:.2f}  {leaf['timings']['total']:.1f}s",
                  flush=True)
            for key, val in (("trans_sec_over_open", "trans_sec_target"), ("trans_net_p95", "trans_net_target")):
                lo_t, hi_t = st[val]
                if st[key] and not lo_t <= st[key] <= hi_t:
                    print(f"  note: {key} {st[key]:.2f} outside {lo_t}-{hi_t}", flush=True)
            if st["open_C_ratio"] < 0.85:
                print(f"  note: open-lamina chroma {st['open_C_ratio']:.2f} of the species colour (< 0.85: greyed)",
                      flush=True)
            if st["soot_mirror_iou"] > 0.4:
                print(f"  note: sooty mould mirrored about the midrib (IoU {st['soot_mirror_iou']:.2f})", flush=True)
            lo_t, hi_t = st["trans_p95_target"]
            if not lo_t - 0.05 <= st["trans_p95_over_median"] <= hi_t + 0.05:
                print(f"  note: back-lit vein contrast p95/median {st['trans_p95_over_median']:.2f} "
                      f"outside {lo_t}-{hi_t}", flush=True)
            if st["t_over_r_err"] > 0.15:
                print(f"  warning: mean transmission {st['t_over_r_err']:.0%} off LOPEX T/R x t_scale "
                      f"(expected where felt, dust, soot or dead tissue cut it)", flush=True)
            if st.get("edge_bleed_mip3", 0) > 0.02:
                print(f"  warning: mip-3 edge colour differs from the blade by dE {st['edge_bleed_mip3']:.3f} "
                      f"(margin necrosis / rim, or bleed)", flush=True)
        if len(masks) >= 2 and masks[0].shape == masks[1].shape:
            stats["species"][sp["key"]]["v0_v1_iou"] = float((masks[0] & masks[1]).sum() / max((masks[0] | masks[1]).sum(), 1))
    stats["seconds"] = round(time.time() - t_all, 1)
    sm = sheet if T <= 512 else box_down(sheet, T // 512)
    write_png(os.path.join(args.out, "sheet.png"), sm)
    with open(os.path.join(args.out, "stats.json"), "w") as f:
        json.dump(stats, f, indent=1)
    print(f"total {stats['seconds']} s")


if __name__ == "__main__":
    main()
