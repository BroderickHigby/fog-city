"""Build the San Francisco street-tree species table (eo-props `--species-table`).

Writes native/eo-props/data/sf-tree-species-v1.json and its NOTICE from:

* public/data/sf/sf-tree-sizes.json.gz (DataSF Street Tree List tkzw-k3nq, PDDL 1.0, built by
  build-sf-tree-sizes.py): its 658 raw species names and how many trees carry each;
* cited botanical traits for the commonest taxa (`TAXA`, every field with its source and a
  REF or INFERRED tag, in the style of eo-props eztree/coastal.rs), and genus and family
  habits for the rest (`GENERA`, `FAMILIES`: INFERRED);
* the DataSF "San Francisco Plant Finder Data" (vmnk-skih, PDDL 1.0) CSV export
  (`--plant-finder FILE`, its SHA-256 pinned in `PLANT_FINDER_SHA256`): a row it names takes its
  plant type, bloom time, flower colour and size class (REF); a row with no cited flowers takes
  its flowers from it, a tail row its evergreen or deciduous habit, and a tail name no genus or
  family entry covers its plant type's archetype.

Every raw name maps to one row: cultivars, synonyms, misspellings and garbled records merge
into their taxon (`NAME_FIXES`, `GENUS_SPELLING`, `SYNONYMS`); a record that names no taxon
maps to one of the `SPECIAL` rows. Each row has one of the twelve archetypes the later tree
generator draws (`ARCHETYPES`) and the street form (one of today's twelve, eo-props
`eztree::street_tree_species`) it draws as under `--species-table` until then.

Python standard library only; deterministic for the same inputs.

  python3 scripts/world-data/build-sf-tree-species.py --plant-finder San_Francisco_Plant_Finder_Data.csv

(the export: https://data.sf.gov/api/views/vmnk-skih/rows.csv?accessType=DOWNLOAD, retrieved
2026-11-28; `--no-plant-finder` builds without it, for a check only).
"""
import argparse
import csv
import gzip
import hashlib
import io
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SIZES = ROOT / "public/data/sf/sf-tree-sizes.json.gz"
OUT = ROOT / "native/eo-props/data/sf-tree-species-v1.json"
NOTICE = ROOT / "native/eo-props/data/sf-tree-species-v1.NOTICE.txt"
VERSION = "sf-tree-species-v1"
READ = "2026-11-28"
FT = 0.3048
IN = 2.54

# ---------------------------------------------------------------------------------------------
# names
# ---------------------------------------------------------------------------------------------

# Genus misspellings in the list.
GENUS_SPELLING = {
    "Gingko": "Ginkgo", "Plantanus": "Platanus", "Patanus": "Platanus", "Crateagus": "Crataegus",
    "Pistachia": "Pistacia", "Casurina": "Casuarina", "Angohpora": "Angophora", "Tibochina": "Tibouchina",
    "Michaelia": "Magnolia", "Michelia": "Magnolia", "Chorisia": "Ceiba", "Arecastrum": "Syagrus",
    "Chitalpatashkentensis": "Chitalpa",
}
# Epithet misspellings and spelling variants, after the genus is fixed.
EPITHET_SPELLING = {
    ("Acer", "buergeranum"): "buergerianum", ("Pistacia", "chinesis"): "chinensis",
    ("Lagunaria", "patersonii"): "patersonia", ("Lagunaria", "pattersonia"): "patersonia",
    ("Chionanthus", "retusa"): "retusus", ("Prunus", "serralata"): "serrulata", ("Prunus", "ilicifoia"): "ilicifolia",
    ("Podocarpus", "gracilor"): "gracilior", ("Olea", "europea"): "europaea", ("Magnolia", "soulangiana"): "soulangeana",
    ("Eucalyptus", "lehmanni"): "lehmannii", ("Melia", "azerdarach"): "azedarach", ("Melaleuca", "styphelliodes"): "styphelioides",
    ("Metasequoia", "glyplostroboides"): "glyptostroboides", ("Syagrus", "romanzoffianum"): "romanzoffiana",
    ("Cercis", "canandensis"): "canadensis", ("Metrosideros", "excelsus"): "excelsa", ("Magnolia", "champaca"): "champaca",
    ("Lyonothamnus", "floribundus"): "floribundus", ("Carya", "illinoensis"): "illinoinensis", ("Solanum", "rantonnetti"): "rantonnetii",
    ("Xylosma", "congestum"): "congesta", ("Tilia", "americana"): "americana",
}
# Former names and synonyms -> the row's name (the brief's merges, and accepted names).
SYNONYMS = {
    "Ficus nitida": "Ficus microcarpa", "Ficus retusa": "Ficus microcarpa",
    "Podocarpus gracilior": "Afrocarpus gracilior",
    "Tristania laurina": "Tristaniopsis laurina",
    "Platanus acerifolia": "Platanus x hispanica", "Platanus hispanica": "Platanus x hispanica", "Platanus x acerifolia": "Platanus x hispanica",
    "Eucalyptus citriodora": "Corymbia citriodora", "Eucalyptus ficifolia": "Corymbia ficifolia",
    "Sophora japonica": "Styphnolobium japonicum", "Ceiba speciosa": "Ceiba speciosa",
    "Arecastrum romanzoffiana": "Syagrus romanzoffiana", "Casuarina stricta": "Allocasuarina verticillata",
    "Sapium sebiferum": "Triadica sebifera", "Lithocarpus densiflorus": "Notholithocarpus densiflorus",
    "Sambucus mexicana": "Sambucus nigra", "Cupressocyparis leylandii": "Cupressus x leylandii",
    "Ulmus carpinifolia": "Ulmus", "Ulmus propinqua": "Ulmus", "Ulmus davidiana": "Ulmus",
    "Fraxinus oxycarpa": "Fraxinus angustifolia", "Callistemon viminalis": "Callistemon viminalis",
    "Leptospermum quinquenervia": "Leptospermum", "Eucalyptus leucoxylon": "Eucalyptus leucoxylon",
    "Laurus x": "Laurus nobilis", "Laurel saratoga": "Laurus nobilis", "Citrus x": "Citrus",
    "Prunus x": "Prunus", "Pyrus x": "Pyrus", "Lagerstroemia x": "Lagerstroemia indica", "Chitalpa tashkentensis": "x Chitalpa tashkentensis",
    "Chitalpa": "x Chitalpa tashkentensis", "Robinia x": "Robinia x ambigua", "Juglans": "Juglans",
}
# Whole raw names that need a decision of their own (garbled joins of two records, a cultivar
# filed under the wrong species, a first-named of two): name -> (row, cultivar or None, why).
NAME_FIXES = {
    "Quercus tomentellaocarpa nitida 'Green Gem' :: Indian Laurel Fig Tree 'Green Gem'": ("Ficus microcarpa", "'Green Gem'", "a garbled join of 'Quercus tomentella' and 'Ficus microcarpa nitida'; the common name is the laurel fig's"),
    "Parrotia persicaum flavum :: Sweetshade": ("Hymenosporum flavum", None, "a garbled join of 'Parrotia persica' and 'Hymenosporum flavum'; the common name is sweetshade's"),
    "Zelkova serrata ‘JFS-KW1’ confertus :: Brisbane Box": ("Lophostemon confertus", None, "a garbled join of a zelkova and 'Lophostemon confertus'; the common name is Brisbane box's"),
    "Lophostemon confertusersica": ("Lophostemon confertus", None, "a garbled 'Lophostemon confertus'"),
    "Lophostemon confertusting Site": ("Lophostemon confertus", None, "a garbled 'Lophostemon confertus'"),
    "Geijera parviflora / Agonis flexuosa 'Burgendy'": ("Geijera parviflora", None, "two species named; the first"),
    "Platanus 'Colombia' or Platanus racemosa": ("Platanus x hispanica", "'Columbia'", "two named; the first ('Columbia' is a London plane cultivar)"),
    "Prunus serrulata 'Akebono' :: 'Akebono' Cherry": ("Prunus x yedoensis", "'Akebono'", "'Akebono' is a Yoshino cherry cultivar, filed under P. serrulata"),
    "New Zealand Tea Tree :: New Zealand Tea Tree": ("Leptospermum scoparium", None, "the common name only"),
    "Privet ::": ("Ligustrum", None, "the common name only"),
    "Olea \"Majestic Beauty\" ::": ("Olea europaea", "'Majestic Beauty'", "an olive cultivar without its species"),
    "Rhaphiolepis \"Majestic Beauty\" :: Indian Hawthorn  'Majestic Beau'": ("Rhaphiolepis", "'Majestic Beauty'", "a hybrid Rhaphiolepis cultivar"),
    "Laurel Saratoga": ("Laurus nobilis", "'Saratoga'", "the hybrid bay laurel 'Saratoga'"),
    "Eucalyptus conferruminata (bushy yate)": ("Eucalyptus conferruminata", None, "a parenthesised common name"),
    "Palm (unknown Genus) :: Palm Spp": ("Unidentified palm", None, "a palm of no recorded genus"),
    "Magnolia Little Gem": ("Magnolia grandiflora", "'Little Gem'", "'Little Gem' is a southern magnolia cultivar"),
}
# Records that name no taxon: name prefix (case-insensitive, after stripping) -> special row.
SPECIAL_NAMES = [
    ("", "Unidentified tree"), ("::", "Unidentified tree"), (":: to be determine", "Unidentified tree"),
    ("tree(s) ::", "Unidentified tree"), ("tree :: tree", "Unidentified tree"), ("other :: other", "Unidentified tree"),
    ("landscape plants", "Unidentified shrub"), ("shrub :: shrub", "Unidentified shrub"), ("private shrub", "Unidentified shrub"),
    ("ornamental not tree", "Unidentified shrub"),
    ("basin(s)", "Site record"), ("paved temp", "Site record"), ("pavedtemp", "Site record"), ("pave :: paved", "Site record"),
]
SPECIAL = {
    "Unidentified tree": {"common": "street tree, species not recorded", "archetype": "dome", "why": "the list names no species ('Tree(s)', 'Other', blank, 'To Be Determine'); drawn as the commonest street archetype"},
    "Unidentified palm": {"common": "palm, genus not recorded", "archetype": "palm", "why": "the list records a palm of no genus"},
    "Unidentified shrub": {"common": "shrub or landscape planting, not recorded", "archetype": "multi-stem", "why": "the list records a shrub or a planting, not a tree"},
    "Site record": {"common": "a planting basin or paved site, no tree recorded", "archetype": "dome", "why": "the list's record is a basin or a paved site (the tree builds keep it as a tree; NOT_TREES in build-sf-tree-sizes.py does not catch these names)"},
}
QUALIFIERS = ("var.", "ssp.", "subsp.", "cv.", "spp.", "spp", "sp.", "sps", "species")
# A cultivar recorded without its species (or under a hybrid "x"), by (row, cultivar) -> its row.
CULTIVAR_ROWS = {
    ("Arbutus", "'Marina'"): "Arbutus 'Marina'",
    ("Platanus", "'Columbia'"): "Platanus x hispanica",
    ("Zelkova", "'Village Green'"): "Zelkova serrata",
    ("Magnolia", "'Samuel Sommer'"): "Magnolia grandiflora",
    ("Prunus", "'Amanogawa'"): "Prunus serrulata",
}
# Cultivar spellings in the list -> the cultivar's name.
CULTIVAR_SPELLING = {"'Colombia'": "'Columbia'", "'Vannessa'": "'Vanessa'", "'Wonderfu'": "'Wonderful'", "'Fastigata'": "'Fastigiata'",
                     "'Wilsoni'": "'Wilsonii'", "'Dr Hurd'": "'Dr. Hurd'", "'Amanagawa'": "'Amanogawa'"}


def parse(raw):
    """A raw list name -> (genus, binomial or genus, cultivar or None)."""
    sci = raw.split("::")[0].strip()
    sci = sci.replace("‘", "'").replace("’", "'").replace("“", '"').replace("”", '"')
    sci = re.sub(r"\(.*?\)", "", sci).strip()
    cultivar = None
    q = re.search(r"['\"]", sci)
    if q:
        inner = re.split(r"['\"]", sci[q.end():])[0].strip()
        cultivar = "'" + " ".join(w if w.isupper() else w.capitalize() for w in inner.split()) + "'" if inner else None
        sci = sci[:q.start()].strip()
    words = [w for w in sci.split() if w]
    if not words:
        return "", "", cultivar
    genus = words[0].capitalize()
    genus = GENUS_SPELLING.get(genus, genus)
    rest = []
    for w in words[1:]:
        if w.lower() in QUALIFIERS:
            break
        rest.append(w)
    if rest and rest[0].lower() in ("x", "×"):
        name = f"{genus} x {rest[1].lower()}" if len(rest) > 1 else f"{genus} x"
        if len(rest) > 1:
            name = f"{genus} x {EPITHET_SPELLING.get((genus, rest[1].lower()), rest[1].lower())}"
    elif rest:
        ep = rest[0].lower()
        if not ep.isalpha():
            ep = re.sub(r"[^a-z]", "", ep)
        name = f"{genus} {EPITHET_SPELLING.get((genus, ep), ep)}" if ep else genus
    else:
        name = genus
    return genus, name, cultivar


def special_of(raw):
    s = raw.strip().lower()
    for prefix, row in SPECIAL_NAMES:
        if (prefix == "" and s == "") or (prefix and s.startswith(prefix)):
            return row
    return None

# ---------------------------------------------------------------------------------------------
# archetypes, colours, bark
# ---------------------------------------------------------------------------------------------

# The twelve forms the tree generator (vegetation plan V4) draws, and the street form of today's
# twelve (`eztree::street_tree_species`) each draws as under --species-table until then. The
# street forms are the nearest by habit (INFERRED); a row may name its own (`form`).
ARCHETYPES = {
    "dome": ("street-full", "broad, dense, rounded evergreen crown"),
    "oval": ("street-oak", "upright oval or pyramidal crown, taller than wide"),
    "flowering-deciduous": ("street-round", "small deciduous flowering tree, rounded to vase crown"),
    "multi-stem": ("street-round", "several stems from low down, small rounded crown"),
    "columnar": ("street-ash", "narrow upright crown, much taller than wide"),
    "round-deciduous": ("street-oak", "medium to large deciduous tree, round to oval crown"),
    "vase": ("street-elm", "limbs rising and arching out from a short trunk"),
    "weeping": ("street-round", "rounded crown with pendulous branchlets"),
    "palm": (None, "a single (or clumped) unbranched stem with a terminal head of fronds or leaves"),
    "conifer": ("street-high", "a conifer's crown: conic young, rounded or flat-topped old"),
    "eucalypt": ("street-high", "a gum's open, irregular crown held high on a pale trunk"),
    "umbrella": ("street-canopy", "an open crown spreading wider than tall, flat-topped"),
}
# Named leaf colours as sRGB (INFERRED). The greens are held to the vegetation plan's measured
# San Francisco foliage range (HSV saturation 0.18-0.32, blue/green 0.7-0.9); the colour track's
# measurements replace them.
LEAF_COLOURS = {
    "dark-green": "#344232", "glossy-dark-green": "#2e3e2c", "mid-green": "#465840", "bright-green": "#5c7050",
    "yellow-green": "#626e4e", "grey-green": "#566250", "blue-green": "#4c5e52", "silver-grey": "#68725f",
    "olive-green": "#505a42", "dull-green": "#4a5444", "purple": "#4a3236", "bronze-green": "#5a5440",
}
# Bark groups (the later generator's bark materials).
BARK = {
    "smooth-grey": "smooth grey", "smooth-peeling": "smooth, shedding in patches to a mottled under-bark",
    "papery": "thick, spongy, shedding in papery layers", "fibrous": "rough, fibrous or stringy",
    "furrowed-dark": "dark, deeply furrowed or blocky", "furrowed-grey": "grey, ridged and furrowed",
    "scaly": "scaly plates", "corky": "thick, corky, grooved", "smooth-red": "smooth red-brown, peeling thin",
    "shaggy-red": "red-brown, fibrous, shredding in strips", "palm-stem": "a palm or monocot stem: leaf bases, rings or fibre",
    "smooth-green": "smooth, green to grey-green",
}
SEASON = {"winter": [12, 1, 2], "spring": [3, 4, 5], "summer": [6, 7, 8], "fall": [9, 10, 11]}

# ---------------------------------------------------------------------------------------------
# sources (read 2026-11-28; facts only are used)
# ---------------------------------------------------------------------------------------------

def _st(slug):
    return ("SelecTree (Urban Forest Ecosystems Institute, Cal Poly San Luis Obispo)", f"https://selectree.calpoly.edu/tree-detail/{slug}")


def _ifas(st):
    return (f"UF/IFAS Extension Fact Sheet {st} (Gilman and Watson; first published by the USDA Forest Service)", f"https://ask.ifas.ufl.edu/publication/{st}/pdf")


def _ncsu(slug):
    return ("NC State Extension Gardener Plant Toolbox", f"https://plants.ces.ncsu.edu/plants/{slug}/")


SOURCES = {
    "plant-finder": ("DataSF, San Francisco Plant Finder Data (vmnk-skih), San Francisco Public Works and the Planning Department, PDDL 1.0", "https://data.sf.gov/d/vmnk-skih"),
    "ncsu-platanus": _ncsu("platanus-x-acerifolia"), "usu-platanus": ("Utah State University Extension Tree Browser", "https://extension.usu.edu/treebrowser/catalog/planetree-london"),
    "lcr-metrosideros": ("Landcare Research (Manaaki Whenua), Key to the Myrtaceae of New Zealand", "https://keys.landcareresearch.co.nz/nzmyrtaceae/key/nzmyrtaceae/Media/Html/entities/Metrosideros_excelsa.htm"),
    "rhs-metrosideros": ("Royal Horticultural Society, plant 11097", "https://www.rhs.org.uk/Plants/11097/wd/Details"),
    "lcr-lophostemon": ("Landcare Research (Manaaki Whenua), Key to the Myrtaceae of New Zealand", "https://keys.landcareresearch.co.nz/nzmyrtaceae/key/nzmyrtaceae/Media/Html/entities/Lophostemon_confertus.htm"),
    "stanford-lophostemon": ("Stanford University, Trees of Stanford", "https://trees.stanford.edu/ENCYC/TRIcon.htm"),
    "st-tristaniopsis": _st("tristaniopsis-laurina"),
    "lcr-tristaniopsis": ("Landcare Research (Manaaki Whenua), Key to the Myrtaceae of New Zealand", "https://keys.landcareresearch.co.nz/nzmyrtaceae/key/nzmyrtaceae/Media/Html/entities/Tristaniopsis_laurina.htm"),
    "anbg-tristaniopsis": ("Australian National Botanic Gardens", "https://anbg.gov.au/gnp/gnp10/tristaniopsis-laurina.html"),
    "ncsu-ficus": _ncsu("ficus-microcarpa"),
    "st-pittosporum": _st("pittosporum-undulatum"), "stanford-pittosporum": ("Stanford University, Trees of Stanford", "https://trees.stanford.edu/ENCYC/PITTund.htm"),
    "ncsu-magnolia": _ncsu("magnolia-grandiflora"), "usu-magnolia": ("Utah State University Extension Tree Browser", "https://extension.usu.edu/treebrowser/catalog/magnolia-southern"),
    "ncsu-cerasifera": _ncsu("prunus-cerasifera"), "usu-cerasifera": ("Utah State University Extension Tree Browser", "https://extension.usu.edu/treebrowser/catalog/plum-purpleleaf-cherry-myrobalan"),
    "ncsu-kwanzan": _ncsu("prunus-serrulata-kwanzan"), "st-kwanzan": _st("1181"),
    "rhs-marina": ("Royal Horticultural Society, Arbutus x reyorum 'Marina'", "https://www.rhs.org.uk/plants/312433/arbutus-reyorum-marina/details"),
    "ncsu-olea": _ncsu("olea-europaea"),
    "st-acacia": _st("acacia-melanoxylon"), "st-maytenus": _st("maytenus-boaria"), "st-callistemon": _st("callistemon-citrinus"),
    "ifas-ginkgo": _ifas("ST273"), "ifas-ginkgo-sentry": _ifas("ST278"), "st-ginkgo": _st("ginkgo-biloba"),
    "ifas-corymbia": _ifas("ST239"), "st-corymbia": _st("corymbia-ficifolia"),
    "ifas-pyrus": _ifas("ST537"), "st-pyrus": _st("pyrus-calleryana"),
    "ifas-ulmus": _ifas("ST652"), "st-ulmus": _st("ulmus-parvifolia"),
    "st-eriobotrya": _st("eriobotrya-deflexa"),
    "ifas-cupressus": _ifas("ST224"), "st-cupressus": _st("cupressus-macrocarpa"),
    "ifas-ligustrum": _ifas("ST354"), "st-ligustrum": _st("ligustrum-lucidum"),
    "st-pinus": _st("pinus-radiata"),
    "nzpcn-cordyline": ("New Zealand Plant Conservation Network", "https://www.nzpcn.org.nz/flora_details.asp?ID=1744"), "ncsu-cordyline": _ncsu("cordyline-australis"),
    "ncsu-juniperus": _ncsu("juniperus-chinensis"),
    "nzpcn-pittosporum": ("New Zealand Plant Conservation Network", "https://www.nzpcn.org.nz/flora/species/pittosporum-crassifolium/"),
    "csus-kawakamii": ("California State University Stanislaus, Campus Tree Story Map", "https://www.csustan.edu/campus-tree-story-map/evergreen-pear-pyrus-kawakamii"),
    "ncsu-laurus": _ncsu("laurus-nobilis"),
    "ifas-melaleuca": ("UF/IFAS Center for Aquatic and Invasive Plants, Plant Directory", "https://plant-directory.ifas.ufl.edu/plant-directory/melaleuca-quinquenervia"),
    "ncsu-liquidambar": _ncsu("liquidambar-styraciflua"),
    "vt-lagunaria": ("Virginia Tech Dendrology, fact sheet 732", "https://dendro.cnre.vt.edu/dendrology/syllabus/factsheet.cfm?ID=732"),
    "ncsu-agonis": ("NC State Extension Gardener Plant Toolbox", "https://plants.ces.ncsu.edu/plants/agonis-flexuosa/common-name/peppermint/"),
    "nzpcn-myoporum": ("New Zealand Plant Conservation Network", "https://www.nzpcn.org.nz/flora/species/myoporum-laetum/"),
    "ncsu-jacaranda": _ncsu("jacaranda-mimosifolia"),
    "asu-afrocarpus": ("Arizona State University, Arid Zone Trees (camartin)", "https://www.asu.edu/lib/camartin/plants/Plant%20html%20files/afrocarpusgracilior.html"),
    "st-polyanthemos": _st("eucalyptus-polyanthemos"), "asu-polyanthemos": ("Arizona State University, Arid Zone Trees (camartin)", "https://www.asu.edu/lib/camartin/plants/Plant%20html%20files/eucalyptuspolyanthemos.html"),
    "vt-polyanthemos": ("Virginia Tech Dendrology, fact sheet 747", "https://dendro.cnre.vt.edu/dendrology/syllabus/factsheet.cfm?ID=747"),
    "ifas-schinus": ("UF/IFAS Center for Aquatic and Invasive Plants, Plant Directory", "https://plant-directory.ifas.ufl.edu/plant-directory/schinus-terebinthifolia"),
    "vt-schinus": ("Virginia Tech Dendrology, fact sheet 704", "https://dendro.cnre.vt.edu/dendrology/syllabus/factsheet.cfm?ID=704"),
    "ifas-viminalis": ("UF/IFAS Extension Fact Sheet ST111", "https://ask.ifas.ufl.edu/en/publication/ST111"),
    "ifas-rubrum": ("UF/IFAS Extension Fact Sheet ST041", "https://ask.ifas.ufl.edu/en/publication/ST041"),
    "ifas-buergerianum": ("UF/IFAS Extension Fact Sheet ST009", "https://ask.ifas.ufl.edu/en/publication/ST009"),
    "usda-lyonothamnus": ("USDA NRCS Plant Guide, Lyonothamnus floribundus", "https://plants.usda.gov/DocumentLibrary/plantguide/pdf/pg_LYFL2.pdf"),
    "stanford-lyonothamnus": ("Stanford University, Trees of Stanford", "https://trees.stanford.edu/ENCYC/LYONfl.htm"),
    "asu-ceratonia": ("Arizona State University, Arid Zone Trees (camartin)", "https://www.asu.edu/lib/camartin/plants/Plant%20html%20files/ceratoniasiliqua.html"),
    "usfs-ceratonia": ("USDA Forest Service, Woody Plant Seed Manual, Ceratonia", "https://www.fs.usda.gov/nsl/Wpsm/Ceratonia.pdf"),
    "feis-quercus": ("USDA Forest Service, Fire Effects Information System, Quercus agrifolia", "https://www.fs.usda.gov/database/feis/plants/tree/queagr/all.html"),
    "vt-quercus": ("Virginia Tech Dendrology, fact sheet 548", "https://dendro.cnre.vt.edu/dendrology/syllabus/factsheet.cfm?ID=548"),
    "ifas-crataegus": ("UF/IFAS Extension Fact Sheet ST212", "https://ask.ifas.ufl.edu/en/publication/ST212"),
    "asu-sideroxylon": ("Arizona State University, Arid Zone Trees (camartin)", "https://www.asu.edu/lib/camartin/plants/Plant%20html%20files/eucalyptussideroxylon.html"),
    "vt-sideroxylon": ("Virginia Tech Dendrology, fact sheet 746", "https://dendro.cnre.vt.edu/dendrology/syllabus/factsheet.cfm?ID=746"),
}

# ---------------------------------------------------------------------------------------------
# the commonest taxa: cited traits
# ---------------------------------------------------------------------------------------------
# Each value is as its source states it (sizes in its unit), cited by `src` (field -> source ids,
# REF). The archetype, the street form, the pruning, the leaf colour's sRGB, the bark group and the
# months of a deciduous tree's leaf-out and leaf-fall are INFERRED from those statements (and named
# so in `src`). Months: a northern-hemisphere source's months or seasons are kept (REF); a southern-
# hemisphere source's are moved by six months for San Francisco (INFERRED).


def T(key, common, family, arch, **f):
    return {"key": key, "common": common, "family": family, "archetype": arch, **f}


TAXA = [
    T("Platanus x hispanica", "London plane", "Platanaceae", "round-deciduous", form="street-canopy",
      h=(70, 100, "ft"), w=(60, 75, "ft"), shape="pyramidal when young, open and spreading with age", pers="D", leaf="broad", leaf_len=(6, 7, "in"),
      colour="mid-green", colour_said="medium to dark green", fall="yellow-brown", bark="smooth-peeling",
      bark_said="light brown outer bark exfoliating to creamy olive inner bark", fl="male yellow, female reddish, not showy", fl_m=[4],
      fr="fuzzy bristly ball about 1 in, ripening brown, persisting through winter", fr_m=[10, 11, 12, 1, 2], out=[3, 4], drop=[11, 12],
      src={"size": ["ncsu-platanus"], "shape": ["ncsu-platanus"], "leaf": ["ncsu-platanus"], "bark": ["ncsu-platanus"], "flower": ["usu-platanus", "ncsu-platanus"], "fruit": ["ncsu-platanus"]}),
    T("Metrosideros excelsa", "New Zealand Christmas tree", "Myrtaceae", "dome", form="street-full",
      h=(12, 21, "m"), w=(8, None, "m"), shape="broad crown, often multi-trunked from the base", trunk="multi", pers="E", leaf="broad", leaf_len=(25, 120, "mm"),
      colour="glossy-dark-green", colour_said="upper surface dark green and glossy, paler below", bark="furrowed-grey", bark_said="grey to grey-brown, slightly corky, firm",
      fl="crimson (also pink, orange, yellow, white forms)", fl_m=[5, 6, 7], fl_tag="INFERRED", fr="dry densely hairy capsule 7-8 mm",
      src={"size": ["lcr-metrosideros", "rhs-metrosideros"], "shape": ["lcr-metrosideros"], "leaf": ["lcr-metrosideros", "rhs-metrosideros"], "bark": ["lcr-metrosideros"], "flower": ["lcr-metrosideros"], "fruit": ["lcr-metrosideros"]},
      notes="New Zealand flowering (late spring to early summer there) moved six months; SF plantings flower in early summer (INFERRED)"),
    T("Lophostemon confertus", "Brisbane box", "Myrtaceae", "oval", form="street-oak",
      h=(None, 30, "m"), shape=None, pers="E", leaf="broad", leaf_len=(90, 180, "mm"), colour="glossy-dark-green", colour_said="upper surface glossy dark green, paler below",
      bark="smooth-peeling", bark_said="rough fibrous brown on the lower trunk, smooth pinkish-brown above and on the branches", fl="white", fl_m=[6],
      fr="woody hemispherical capsule about 11 mm", src={"size": ["lcr-lophostemon"], "leaf": ["lcr-lophostemon"], "bark": ["lcr-lophostemon"], "flower": ["stanford-lophostemon", "lcr-lophostemon"], "fruit": ["lcr-lophostemon"]},
      notes="height is the native-range maximum; leaves in false whorls of 4-5 at the branch tips"),
    T("Tristaniopsis laurina", "water gum", "Myrtaceae", "oval", form="street-ash",
      h=(None, 40, "ft"), w=(None, 30, "ft"), shape="rounded", pers="E", leaf="broad", leaf_len=(65, 120, "mm"), colour="glossy-dark-green",
      colour_said="upper surface dark glossy green, paler below", bark="smooth-peeling", bark_said="pale, smooth, papery, shedding in strips; cream, brown and red-brown",
      fl="yellow", fl_m=[3, 4, 5, 6, 7, 8], fr="small brown or red capsule", fr_m=[6, 7, 8, 9, 10, 11],
      src={"size": ["st-tristaniopsis"], "shape": ["st-tristaniopsis"], "leaf": ["lcr-tristaniopsis", "st-tristaniopsis"], "bark": ["lcr-tristaniopsis", "st-tristaniopsis"], "flower": ["st-tristaniopsis", "anbg-tristaniopsis"], "fruit": ["st-tristaniopsis"]},
      cultivars={"'Elegant'": {"note": "a narrower, small-leaved selection (no fetched source gives its size)"}}),
    T("Ficus microcarpa", "Indian laurel fig", "Moraceae", "dome", form="street-full",
      h=(None, 40, "ft"), w=(None, 40, "ft"), shape="rounded", density="dense", trunk="multi", pers="E", leaf="broad", leaf_len=(2, 2.5, "in"),
      colour="glossy-dark-green", colour_said="green, glossy", bark="smooth-grey", bark_said="smooth gray", fr="fig, green ripening reddish",
      src={"size": ["ncsu-ficus"], "shape": ["ncsu-ficus"], "leaf": ["ncsu-ficus"], "bark": ["ncsu-ficus"], "fruit": ["ncsu-ficus"]},
      notes="the list's Ficus nitida, F. retusa nitida and F. microcarpa nitida 'Green Gem' merged here; SF's laurel figs are clipped to a dense block crown (INFERRED)", pruning="clipped"),
    T("Pittosporum undulatum", "Victorian box", "Pittosporaceae", "dome", form="street-round",
      h=(None, 40, "ft"), w=(None, 40, "ft"), shape="rounded; a dome-shaped canopy", pers="E", leaf="broad", leaf_len=(4, 6, "in"), colour="mid-green", colour_said="green, glossy, wavy-edged",
      bark="smooth-grey", fl="white, fragrant", fl_m=[3, 4, 5], fr="yellow-orange capsule opening to orange seeds",
      src={"size": ["st-pittosporum"], "shape": ["st-pittosporum", "stanford-pittosporum"], "leaf": ["stanford-pittosporum"], "flower": ["stanford-pittosporum"], "fruit": ["stanford-pittosporum"]}),
    T("Magnolia grandiflora", "southern magnolia", "Magnoliaceae", "dome", form="street-full",
      h=(60, 80, "ft"), w=(20, 50, "ft"), shape="pyramidal to rounded", density="dense", trunk="single", pers="E", leaf="broad", leaf_len=(5, 10, "in"),
      colour="glossy-dark-green", colour_said="glossy dark green above, pale with rusty fuzz beneath", bark="scaly", bark_said="brown to gray, smooth young, in plates or scales old",
      fl="creamy white", fl_m=[5, 6], fr="cone-like cluster 3-5 in with red-coated seeds", fr_m=[9, 10],
      src={"size": ["ncsu-magnolia"], "shape": ["ncsu-magnolia"], "leaf": ["ncsu-magnolia"], "bark": ["ncsu-magnolia"], "flower": ["ncsu-magnolia", "usu-magnolia"], "fruit": ["ncsu-magnolia"]},
      cultivars={"'Little Gem'": {"form": "street-dome", "h": (None, 30, "ft"), "src": ["ncsu-magnolia"], "note": "semi-dwarf, can still reach 30 ft"},
                 "'Saint Mary'": {"form": "street-dome", "note": "a compact cultivar (no fetched source gives its size)"}}),
    T("Prunus cerasifera", "cherry plum, purple-leaf plum", "Rosaceae", "flowering-deciduous", form="street-round",
      h=(15, 30, "ft"), w=(15, 25, "ft"), shape="rounded to vase-shaped", density="dense", pers="D", leaf="broad", leaf_len=(1.5, 3, "in"),
      colour="purple", colour_said="species green; cultivars purple, reddish-purple or coppery-red", fall="no significant fall colour", bark="smooth-red",
      bark_said="smooth red-brown to dark gray, splitting vertically with age", fl="white (species), pale pink (cultivars)", fl_m=[2, 3, 4],
      fr="round drupe up to 1.25 in, yellow, red or dark purple", fr_m=[7, 8], out=[3], drop=[11, 12],
      src={"size": ["ncsu-cerasifera"], "shape": ["ncsu-cerasifera"], "leaf": ["ncsu-cerasifera"], "bark": ["ncsu-cerasifera"], "flower": ["ncsu-cerasifera"], "fruit": ["usu-cerasifera"]},
      notes="the list's plain 'Prunus cerasifera' drawn purple-leaved, as its cultivars are (INFERRED: no source says what SF plants)"),
    T("Prunus serrulata", "Japanese flowering cherry ('Kwanzan')", "Rosaceae", "flowering-deciduous", form="street-round",
      h=(25, 36, "ft"), w=(25, 30, "ft"), shape="vase-shaped young, rounded and spreading at maturity", pers="D", leaf="broad", leaf_len=(3, 6, "in"),
      colour="mid-green", colour_said="green; reddish-brown to bronze as leaves unfold", fall="yellow to orange", bark="smooth-red",
      bark_said="reddish-brown young, later grey, with horizontal lenticels", fl="deep pink, double", fl_m=[3, 4], fr="black drupe", fr_m=[7, 8], out=[4], drop=[11],
      src={"size": ["ncsu-kwanzan", "st-kwanzan"], "shape": ["ncsu-kwanzan"], "leaf": ["ncsu-kwanzan"], "bark": ["ncsu-kwanzan"], "flower": ["ncsu-kwanzan"], "fruit": ["ncsu-kwanzan"]},
      cultivars={"'Amanogawa'": {"form": "street-ash", "archetype": "columnar", "note": "a narrow columnar cherry (INFERRED)"}}),
    T("Arbutus 'Marina'", "hybrid strawberry tree", "Ericaceae", "dome", form="street-dome",
      h=(4, 8, "m"), w=(4, 8, "m"), pers="E", leaf="broad", leaf_len=(None, 12, "cm"), colour="glossy-dark-green", colour_said="dark green, glossy; bronzed when young",
      bark="smooth-red", bark_said="red-brown, peeling", fl="white urn-shaped, flushed deep pink", fl_m=[8, 9, 10, 11], fr="spherical, yellow then red", fr_m=[9, 10, 11],
      src={"size": ["rhs-marina"], "leaf": ["rhs-marina"], "bark": ["rhs-marina"], "flower": ["rhs-marina"], "fruit": ["rhs-marina"]}),
    T("Olea europaea", "olive", "Oleaceae", "dome", form="street-round",
      h=(20, 30, "ft"), w=(15, 25, "ft"), shape="rounded", trunk="gnarled", pers="E", leaf="broad", leaf_len=(1, 3, "in"), colour="silver-grey",
      colour_said="grayish-green above, silver beneath", bark="furrowed-grey", bark_said="smooth gray young; gnarled, furrowed, twisted with age", fl="white, fragrant", fl_m=[6, 7, 8],
      fr="oval drupe 1.5 in, green ripening purplish-black", fr_m=[9, 10, 11],
      src={"size": ["ncsu-olea"], "shape": ["ncsu-olea"], "leaf": ["ncsu-olea"], "bark": ["ncsu-olea"], "flower": ["ncsu-olea"], "fruit": ["ncsu-olea"]},
      notes="the fruitless cultivars ('Swan Hill', 'Wilsonii', 'Majestic Beauty') merged here bear little or no fruit"),
    T("Acacia melanoxylon", "blackwood acacia", "Fabaceae", "oval", form="street-high",
      h=(None, 50, "ft"), w=(None, 20, "ft"), shape="conical or rounded", pers="E", leaf="phyllode", colour="blue-green", colour_said="bluish green, silver or gray green",
      bark="furrowed-dark", bark_said="black or dark brown, furrowed", fl="cream or white", fl_m=SEASON["winter"] + SEASON["spring"], fr="very large brown or purple legume", fr_m=SEASON["winter"] + SEASON["summer"],
      src={"size": ["st-acacia"], "shape": ["st-acacia"], "leaf": ["st-acacia"], "bark": ["st-acacia"], "flower": ["st-acacia"], "fruit": ["st-acacia"]}),
    T("Maytenus boaria", "mayten", "Celastraceae", "weeping", form="street-round",
      h=(None, 50, "ft"), w=(None, 30, "ft"), shape="rounded or weeping", pers="E", leaf="fine", colour="mid-green", colour_said="green",
      bark="furrowed-dark", bark_said="dark brown and dark gray; furrowed and blocky", fl="yellow-green, inconspicuous, fragrant", fl_m=SEASON["spring"], fr="very small orange-red capsule", fr_m=SEASON["summer"],
      src={"size": ["st-maytenus"], "shape": ["st-maytenus"], "leaf": ["st-maytenus"], "bark": ["st-maytenus"], "flower": ["st-maytenus"], "fruit": ["st-maytenus"]}),
    T("Callistemon citrinus", "lemon bottlebrush", "Myrtaceae", "multi-stem", form="street-round",
      h=(None, 30, "ft"), w=(None, 25, "ft"), shape="rounded", trunk="multi", pers="E", leaf="fine", colour="mid-green", colour_said="green",
      bark="fibrous", bark_said="light green or light gray; exfoliating and striated", fl="red bottlebrush spikes, showy", fl_m=SEASON["spring"] + SEASON["summer"], fr="small brown capsule", fr_m=SEASON["fall"],
      src={"size": ["st-callistemon"], "shape": ["st-callistemon"], "leaf": ["st-callistemon"], "bark": ["st-callistemon"], "flower": ["st-callistemon"], "fruit": ["st-callistemon"]}),
    T("Ginkgo biloba", "maidenhair tree", "Ginkgoaceae", "oval", form="street-ash",
      h=(50, 75, "ft"), w=(50, 60, "ft"), shape="round, pyramidal; irregular", density="open", pers="D", leaf="fan", leaf_len=(2, 3, "in"), colour="bright-green",
      colour_said="bright green", fall="yellow, showy", bark="furrowed-grey", bark_said="furrowed", fl="green, not showy", fr="fleshy naked seed 0.75-1.5 in, tan to orange", fr_m=SEASON["fall"],
      out=[3, 4], drop=[11, 12], src={"size": ["ifas-ginkgo"], "shape": ["ifas-ginkgo"], "leaf": ["ifas-ginkgo"], "bark": ["st-ginkgo"], "flower": ["ifas-ginkgo"], "fruit": ["ifas-ginkgo"]},
      notes="SF's young street ginkgos are upright and sparse; the mature spread is an old tree's",
      cultivars={"'Princeton Sentry'": {"form": "street-ash", "archetype": "columnar", "h": (50, 65, "ft"), "w": (15, 20, "ft"), "src": ["ifas-ginkgo-sentry"], "note": "columnar, single-trunked"},
                 "'Autumn Sentinel'": {"form": "street-ash", "archetype": "columnar", "note": "a columnar selection (no fetched source gives its width)"}}),
    T("Corymbia ficifolia", "red flowering gum", "Myrtaceae", "eucalypt", form="street-full",
      h=(30, 40, "ft"), w=(15, 25, "ft"), shape="rounded; irregular", density="moderate", trunk="single", pers="E", leaf="broad", leaf_len=(2, 4, "in"), colour="dark-green",
      colour_said="green (SelecTree: dark green)", bark="furrowed-grey", bark_said="light gray or red-brown; exfoliating and furrowed", fl="red (orange, pink or rose forms)",
      fl_m=[6, 7, 8, 9], fr="woody urn-shaped capsule 1-3 in, brown", fr_m=SEASON["fall"] + SEASON["spring"] + SEASON["summer"],
      src={"size": ["ifas-corymbia", "st-corymbia"], "shape": ["ifas-corymbia", "st-corymbia"], "leaf": ["ifas-corymbia"], "bark": ["st-corymbia"], "flower": ["ifas-corymbia", "st-corymbia"], "fruit": ["ifas-corymbia", "st-corymbia"]},
      notes="SelecTree gives flowering in every season and a 60 ft spread against UF/IFAS's 15-25 ft; the summer peak is INFERRED"),
    T("Pyrus calleryana", "ornamental (Callery) pear", "Rosaceae", "flowering-deciduous", form="street-oak",
      h=(30, 50, "ft"), w=(20, 30, "ft"), shape="oval, round", density="dense", trunk="multi", pers="D", leaf="broad", leaf_len=(1.5, 3, "in"), colour="glossy-dark-green",
      colour_said="dark green and shiny above", fall="yellow, red, orange, purple; showy", bark="furrowed-grey", bark_said="light to reddish brown and smooth, becoming grayish brown with shallow furrows",
      fl="white", fl_m=[2, 3, 4], fr="round pome 0.5-1 in, golden brown", fr_m=SEASON["summer"], out=[3, 4], drop=[11, 12],
      src={"size": ["ifas-pyrus"], "shape": ["ifas-pyrus"], "leaf": ["ifas-pyrus"], "bark": ["ifas-pyrus"], "flower": ["ifas-pyrus", "st-pyrus"], "fruit": ["ifas-pyrus", "st-pyrus"]},
      notes="sizes are UF/IFAS's 'Bradford'; the list's 'Aristocrat', 'Chanticleer' and other cultivars merged here",
      cultivars={"'Chanticleer'": {"archetype": "columnar", "form": "street-ash", "note": "a narrow pyramidal selection (INFERRED)"}}),
    T("Ulmus parvifolia", "Chinese elm", "Ulmaceae", "vase", form="street-elm",
      h=(40, 50, "ft"), w=(35, 50, "ft"), shape="vase, round", density="moderate", trunk="multi", pers="S", leaf="broad", leaf_len=(1, 2.5, "in"), colour="glossy-dark-green",
      colour_said="dark green and shiny above, paler below", fall="yellow, red, purple", bark="smooth-peeling", bark_said="mottled olive green, brown and tan, in thinly flaking plates",
      fl="light green, not showy", fl_m=[8, 9], fr="papery winged samara 0.5 in, light brown", fr_m=SEASON["fall"], out=[3], drop=[12, 1],
      src={"size": ["ifas-ulmus"], "shape": ["ifas-ulmus"], "leaf": ["ifas-ulmus", "st-ulmus"], "bark": ["ifas-ulmus"], "flower": ["st-ulmus"], "fruit": ["ifas-ulmus"]},
      notes="partly deciduous in SF (SelecTree); flowers in late summer to fall (SelecTree), unlike most elms"),
    T("Eriobotrya deflexa", "bronze loquat", "Rosaceae", "dome", form="street-dome",
      h=(None, 30, "ft"), w=(None, 25, "ft"), shape="rounded or vase", pers="E", leaf="broad", colour="mid-green", colour_said="green; new growth bronze (its common name)",
      bark="smooth-green", bark_said="light green; exfoliating and smooth", fl="white, showy", fl_m=SEASON["spring"], fr="medium yellow or green pome", fr_m=SEASON["summer"],
      src={"size": ["st-eriobotrya"], "shape": ["st-eriobotrya"], "leaf": ["st-eriobotrya"], "bark": ["st-eriobotrya"], "flower": ["st-eriobotrya"], "fruit": ["st-eriobotrya"]}),
    T("Cupressus macrocarpa", "Monterey cypress", "Cupressaceae", "conifer", form="street-high",
      h=(40, 70, "ft"), w=(30, 40, "ft"), shape="rounded or vase (SelecTree); columnar, pyramidal young (UF/IFAS)", density="moderate", trunk="single", pers="E", leaf="scale",
      leaf_len=(None, 2, "in"), colour="dark-green", colour_said="green", bark="shaggy-red", bark_said="dark gray or red-brown; furrowed and scaly", fl="pollen cones, not showy", fl_m=SEASON["fall"],
      fr="round woody cone 0.5-1 in, brown", src={"size": ["ifas-cupressus", "st-cupressus"], "shape": ["st-cupressus", "ifas-cupressus"], "leaf": ["ifas-cupressus"], "bark": ["st-cupressus"], "flower": ["st-cupressus"], "fruit": ["ifas-cupressus"]}),
    T("Ligustrum lucidum", "glossy privet", "Oleaceae", "dome", form="street-round",
      h=(25, 40, "ft"), w=(25, 35, "ft"), shape="round, vase", density="dense", trunk="multi", pers="E", leaf="broad", leaf_len=(2, 8, "in"), colour="dark-green",
      colour_said="green (SelecTree: dark green)", bark="smooth-grey", bark_said="light gray; smooth", fl="white to cream, showy", fl_m=SEASON["spring"] + SEASON["summer"],
      fr="berry-like drupe under 0.5 in, purple-blue", fr_m=SEASON["fall"] + SEASON["winter"],
      src={"size": ["ifas-ligustrum"], "shape": ["ifas-ligustrum"], "leaf": ["ifas-ligustrum"], "bark": ["st-ligustrum"], "flower": ["ifas-ligustrum", "st-ligustrum"], "fruit": ["ifas-ligustrum", "st-ligustrum"]}),
    T("Pinus radiata", "Monterey pine", "Pinaceae", "conifer", form="street-high",
      h=(None, 90, "ft"), w=(None, 35, "ft"), shape="conical, rounded or vase", pers="E", leaf="needle", colour="dark-green", colour_said="dark green",
      bark="furrowed-dark", bark_said="light gray or red-brown; furrowed", fl="pollen cones", fl_m=SEASON["fall"] + SEASON["winter"], fr="very large brown cone",
      src={"size": ["st-pinus"], "shape": ["st-pinus"], "leaf": ["st-pinus"], "bark": ["st-pinus"], "flower": ["st-pinus"], "fruit": ["st-pinus"]}),
    T("Cordyline australis", "New Zealand cabbage tree ('Dracena Palm')", "Asparagaceae", "palm",
      h=(None, 20, "m"), shape="many-branched bushy crown after first flowering", trunk="multi", pers="E", leaf="strap", leaf_len=(30, 100, "cm"), colour="grey-green",
      colour_said="gray-green to dark green", bark="palm-stem", bark_said="pale to dark grey, corky, fissured", fl="white, fragrant panicles", fl_m=[5, 6],
      fr="small white berries", fr_m=SEASON["fall"], src={"size": ["nzpcn-cordyline"], "shape": ["nzpcn-cordyline"], "leaf": ["nzpcn-cordyline", "ncsu-cordyline"], "bark": ["ncsu-cordyline"], "flower": ["ncsu-cordyline"], "fruit": ["ncsu-cordyline"]},
      pruning="natural", notes="a branched monocot drawn by the palm archetype (a head of strap leaves on each stem)"),
    T("Juniperus chinensis", "Chinese juniper", "Cupressaceae", "columnar", form="street-ash",
      h=(50, 60, "ft"), w=(10, 20, "ft"), shape="conical and bushy; cultivars prostrate to narrow columnar", pers="E", leaf="scale", colour="dark-green",
      colour_said="dark green adult foliage, bluish-green juvenile", bark="shaggy-red", bark_said="light brown, ridged and fissured, peeling in thin strips",
      fr="blue berry-like cones ripening violet-brown to black", src={"size": ["ncsu-juniperus"], "shape": ["ncsu-juniperus"], "leaf": ["ncsu-juniperus"], "bark": ["ncsu-juniperus"], "fruit": ["ncsu-juniperus"]},
      notes="SF's street junipers are mostly the twisted Hollywood juniper ('Torulosa', INFERRED)"),
    T("Pittosporum crassifolium", "karo", "Pittosporaceae", "oval", form="street-ash",
      h=(1, 10, "m"), shape="bushy small tree with erect branches", trunk="multi", pers="E", leaf="broad", leaf_len=(30, 100, "mm"), colour="grey-green",
      bark="smooth-grey", bark_said="stout trunk, grey-black, lenticel-dotted", fl="red-pink to purple", fl_m=[2, 3, 4], fl_tag="INFERRED", fr="woody three-valved capsule 10-30 mm",
      src={"size": ["nzpcn-pittosporum"], "shape": ["nzpcn-pittosporum"], "leaf": ["nzpcn-pittosporum"], "bark": ["nzpcn-pittosporum"], "flower": ["nzpcn-pittosporum"], "fruit": ["nzpcn-pittosporum"]},
      notes="New Zealand flowering (August to October there) moved six months"),
    T("Pyrus kawakamii", "evergreen pear", "Rosaceae", "umbrella", form="street-round",
      h=(15, 30, "ft"), w=(15, 30, "ft"), shape="rounded or umbrella-shaped", pers="S", leaf="broad", colour="glossy-dark-green", colour_said="glossy medium green",
      fall="no seasonal colour change", bark="furrowed-dark", bark_said="dark brown or light green, blocky or furrowed", fl="white, showy", fl_m=[1, 2, 3],
      fr="very small pome under 0.25 in", fr_m=SEASON["spring"] + SEASON["summer"],
      src={"size": ["csus-kawakamii"], "shape": ["csus-kawakamii"], "leaf": ["csus-kawakamii"], "bark": ["csus-kawakamii"], "fruit": ["csus-kawakamii"]},
      notes="evergreen to partly deciduous; winter flowering INFERRED (the source gives no months)"),
    T("Laurus nobilis", "sweet bay", "Lauraceae", "oval", form="street-dome",
      h=(None, 60, "ft"), w=(8, 30, "ft"), shape="conical, pyramidal or oval", density="dense", pers="E", leaf="broad", leaf_len=(1, 3, "in"), colour="dark-green",
      colour_said="blue-green to silvery gray-green (NC listing); dark green", bark="smooth-grey", bark_said="fissured, dark to light gray", fl="green, white or yellow", fl_m=[3, 4, 5],
      fr="black or purple drupe 0.25-0.5 in (female plants)", src={"size": ["ncsu-laurus"], "shape": ["ncsu-laurus"], "leaf": ["ncsu-laurus"], "bark": ["ncsu-laurus"], "flower": ["ncsu-laurus"], "fruit": ["ncsu-laurus"]},
      notes="the hybrid 'Saratoga' merged here; the 60 ft height is the native range's"),
    T("Melaleuca quinquenervia", "cajeput, paperbark", "Myrtaceae", "oval", form="street-ash",
      h=(None, 80, "ft"), pers="E", leaf="broad", leaf_len=(None, 5, "in"), colour="grey-green", bark="papery", bark_said="whitish, spongy, peeling in many layers",
      fl="white bottlebrush spikes", fl_m=[9, 10, 11], fl_tag="INFERRED", fr="short woody capsules", src={"size": ["ifas-melaleuca"], "leaf": ["ifas-melaleuca"], "bark": ["ifas-melaleuca"], "flower": ["ifas-melaleuca"], "fruit": ["ifas-melaleuca"]},
      notes="the 80 ft height is Florida's wild trees'; flowering months not given (fall INFERRED)"),
    T("Liquidambar styraciflua", "American sweetgum", "Altingiaceae", "oval", form="street-high",
      h=(60, 100, "ft"), w=(40, 50, "ft"), shape="pyramidal and spreading", pers="D", leaf="broad", leaf_len=(3, 6, "in"), colour="glossy-dark-green", colour_said="deep green, glossy",
      fall="red, purple, yellow or orange", bark="corky", bark_said="light gray; corky scales young, deeply furrowed mature", fl="yellow-green, not showy", fl_m=[4, 5],
      fr="spiny capsule balls 1-3 in, dark brown, persisting in winter", fr_m=[10, 11, 12, 1, 2], out=[3, 4], drop=[11, 12, 1],
      src={"size": ["ncsu-liquidambar"], "shape": ["ncsu-liquidambar"], "leaf": ["ncsu-liquidambar"], "bark": ["ncsu-liquidambar"], "flower": ["ncsu-liquidambar"], "fruit": ["ncsu-liquidambar"]}),
    T("Lagunaria patersonia", "primrose tree", "Malvaceae", "oval", form="street-oak",
      h=(None, 50, "ft"), pers="E", leaf="broad", colour="olive-green", colour_said="shiny olive-green above, pale and hairy beneath", bark="corky",
      bark_said="smooth gray-brown, developing warty ridges", fl="dark pink fading to nearly white", fl_m=SEASON["summer"] + SEASON["fall"],
      fr="fuzzy brown capsule splitting to red seeds; itchy seed hairs", src={"size": ["vt-lagunaria"], "leaf": ["vt-lagunaria"], "bark": ["vt-lagunaria"], "flower": ["vt-lagunaria"], "fruit": ["vt-lagunaria"]}),
    T("Agonis flexuosa", "peppermint willow", "Myrtaceae", "weeping", form="street-round",
      h=(25, 35, "ft"), w=(15, 30, "ft"), shape="rounded or vase-shaped, weeping in maturity", pers="E", leaf="fine", leaf_len=(3, 6, "in"), colour="olive-green",
      colour_said="green above, copper underside", bark="fibrous", bark_said="coarse, reddish-brown, peeling on mature trees", fl="small white clusters", fl_m=SEASON["spring"],
      fr="small three-valved capsules", fr_m=SEASON["summer"], src={"size": ["ncsu-agonis"], "shape": ["ncsu-agonis"], "leaf": ["ncsu-agonis"], "bark": ["ncsu-agonis"], "flower": ["ncsu-agonis"], "fruit": ["ncsu-agonis"]},
      cultivars={"'After Dark'": {"colour": "purple", "note": "dark burgundy foliage (INFERRED from its name and the NCSU burgundy cultivar note)"}}),
    T("Myoporum laetum", "myoporum, ngaio", "Scrophulariaceae", "dome", form="street-dome",
      h=(None, 10, "m"), shape="spreading tree", pers="E", leaf="broad", leaf_len=(100, 120, "mm"), colour="bright-green", colour_said="yellow-green to dark green, gland-dotted",
      bark="corky", bark_said="thick, corky, pale grey-brown, deeply grooved", fl="white with purple spots", fl_m=[4, 5, 6, 7], fl_tag="INFERRED", fr="egg-shaped drupe 6-9 mm, white to reddish-purple",
      src={"size": ["nzpcn-myoporum"], "shape": ["nzpcn-myoporum"], "leaf": ["nzpcn-myoporum"], "bark": ["nzpcn-myoporum"], "flower": ["nzpcn-myoporum"], "fruit": ["nzpcn-myoporum"]},
      notes="New Zealand flowering (October to January there) moved six months"),
    T("Jacaranda mimosifolia", "jacaranda", "Bignoniaceae", "umbrella", form="street-canopy",
      h=(25, 50, "ft"), w=(15, 25, "ft"), shape="vase-shaped, can look irregular", pers="S", leaf="compound", leaf_len=(6, None, "in"), colour="bright-green", colour_said="green, fern-like",
      bark="furrowed-dark", bark_said="dark gray, rough with fine vertical fissures", fl="lavender to purple-blue", fl_m=[5, 6], fr="flat round woody capsule 1-3 in", fr_m=SEASON["fall"],
      out=[4, 5], drop=[2, 3], src={"size": ["ncsu-jacaranda"], "shape": ["ncsu-jacaranda"], "leaf": ["ncsu-jacaranda"], "bark": ["ncsu-jacaranda"], "flower": ["ncsu-jacaranda"], "fruit": ["ncsu-jacaranda"]},
      notes="drops its leaves briefly before flowering; SF's bloom is late spring to early summer (INFERRED)", fl_tag="INFERRED"),
    T("Afrocarpus gracilior", "fern pine", "Podocarpaceae", "oval", form="street-ash",
      h=(None, 60, "ft"), shape="upright and stiffly rounded to pendulous; spreading with age", pers="E", leaf="fine", leaf_len=(2, 4, "in"), colour="dull-green", colour_said="dull green",
      bark="smooth-grey", fr="small round single-seeded, green to yellow", src={"size": ["asu-afrocarpus"], "shape": ["asu-afrocarpus"], "leaf": ["asu-afrocarpus"], "fruit": ["asu-afrocarpus"]},
      notes="the list's Podocarpus gracilior merged here"),
    T("Washingtonia robusta", "Mexican fan palm", "Arecaceae", "palm", pers="E", leaf="palm-fan", colour="bright-green", bark="palm-stem", pruning="fronds-trimmed",
      src={}, notes="palms keep the game's palm model; traits not researched for this table"),
    T("Syagrus romanzoffiana", "queen palm", "Arecaceae", "palm", pers="E", leaf="palm-feather", colour="mid-green", bark="palm-stem", pruning="fronds-trimmed",
      src={}, notes="the list's Arecastrum romanzoffianum merged here"),
    T("Eucalyptus polyanthemos", "silver dollar gum", "Myrtaceae", "eucalypt", form="street-full",
      h=(None, 80, "ft"), w=(None, 45, "ft"), shape="rounded", density="dense", pers="E", leaf="broad", leaf_len=(None, 3, "in"), colour="blue-green", colour_said="bluish green, silver or gray green",
      bark="smooth-peeling", bark_said="peels in strips to a smooth, cream surface; mottled", fl="white", fl_m=SEASON["spring"] + SEASON["summer"], fr="small brown capsule", fr_m=SEASON["fall"] + SEASON["summer"],
      src={"size": ["st-polyanthemos", "asu-polyanthemos"], "shape": ["st-polyanthemos"], "leaf": ["st-polyanthemos", "vt-polyanthemos"], "bark": ["st-polyanthemos", "vt-polyanthemos"], "flower": ["st-polyanthemos"], "fruit": ["st-polyanthemos"]}),
    T("Schinus terebinthifolius", "Brazilian pepper", "Anacardiaceae", "umbrella", form="street-canopy",
      h=(9, 33, "ft"), shape="spreading crown, branch tips drooping", density="dense", pers="E", leaf="compound", leaf_len=(3, 12, "in"), colour="glossy-dark-green",
      colour_said="shiny green to yellow-green above", bark="furrowed-grey", bark_said="smooth gray-brown, later furrowed with reddish splits", fl="white with yellow centres",
      fl_m=[8, 9, 10, 11], fr="red berry-like drupe 1/8-1/4 in", fr_m=[11, 12, 1],
      src={"size": ["ifas-schinus"], "shape": ["vt-schinus"], "leaf": ["ifas-schinus", "vt-schinus"], "bark": ["vt-schinus"], "flower": ["ifas-schinus", "vt-schinus"], "fruit": ["ifas-schinus"]}),
    T("Callistemon viminalis", "weeping bottlebrush", "Myrtaceae", "weeping", form="street-round",
      h=(15, 20, "ft"), w=(15, 20, "ft"), shape="weeping, round", density="open", trunk="multi", pers="E", leaf="fine", leaf_len=(3, 4, "in"), colour="bright-green",
      colour_said="pale green", bark="fibrous", bark_said="dark gray, furrowed, shaggy or exfoliating in vertical strips", fl="bright red bottlebrushes", fl_m=[3, 4, 5, 6, 7],
      fr="cup-like woody capsule under 0.5 in", src={"size": ["ifas-viminalis"], "shape": ["ifas-viminalis"], "leaf": ["ifas-viminalis"], "bark": ["ifas-viminalis"], "flower": ["ifas-viminalis"], "fruit": ["ifas-viminalis"]}),
    T("Phoenix canariensis", "Canary Island date palm", "Arecaceae", "palm", pers="E", leaf="palm-feather", colour="mid-green", bark="palm-stem", pruning="fronds-trimmed",
      src={}, notes="palms keep the game's palm model; traits not researched for this table"),
    T("Acer rubrum", "red maple", "Sapindaceae", "round-deciduous", form="street-oak",
      h=(60, 75, "ft"), w=(25, 35, "ft"), shape="oval, round, upright", density="moderate", trunk="single", pers="D", leaf="broad", leaf_len=(2, 5, "in"), colour="mid-green",
      colour_said="medium to dark green on top; grayish to silver underneath", fall="yellow, red, purple; showy", bark="smooth-grey", bark_said="light gray and smooth, becoming dark gray and furrowed",
      fl="red or pink", fl_m=[2, 3], fr="two-winged samara 0.75-1 in, red", fr_m=SEASON["spring"], out=[3, 4], drop=[11, 12],
      src={"size": ["ifas-rubrum"], "shape": ["ifas-rubrum"], "leaf": ["ifas-rubrum"], "bark": ["ifas-rubrum"], "flower": ["ifas-rubrum"], "fruit": ["ifas-rubrum"]},
      cultivars={"'Armstrong'": {"archetype": "columnar", "form": "street-ash", "h": (50, 60, "ft"), "w": (15, 25, "ft"), "src": ["ifas-rubrum"], "note": "columnar"},
                 "'October Glory'": {"h": (40, 50, "ft"), "w": (25, 35, "ft"), "src": ["ifas-rubrum"]}}),
    T("Acer buergerianum", "trident maple", "Sapindaceae", "round-deciduous", form="street-oak",
      h=(30, 45, "ft"), w=(25, 30, "ft"), shape="oval, round", density="moderate", trunk="multi", pers="D", leaf="broad", leaf_len=(2, 4, "in"), colour="glossy-dark-green",
      colour_said="glossy green above, paler underneath", fall="red, orange, yellow; showy", bark="smooth-peeling", bark_said="orange-brown, peeling", fl="yellow", fl_m=SEASON["spring"],
      fr="dry samara 0.5-1 in, red", out=[3, 4], drop=[11, 12],
      src={"size": ["ifas-buergerianum"], "shape": ["ifas-buergerianum"], "leaf": ["ifas-buergerianum"], "bark": ["ifas-buergerianum"], "flower": ["ifas-buergerianum"], "fruit": ["ifas-buergerianum"]}),
    T("Lyonothamnus floribundus", "Santa Cruz Island ironwood", "Rosaceae", "columnar", form="street-ash",
      h=(None, 50, "ft"), w=(15, 25, "ft"), shape="narrow, upright", density="dense", trunk="multi", pers="E", leaf="compound", leaf_len=(4, 6, "in"), colour="glossy-dark-green",
      colour_said="shiny dark green above, grey below", bark="shaggy-red", bark_said="gray or reddish-brown, peeling in strips", fl="creamy white", fl_m=[5, 6, 7],
      fr="paired brown woody follicles, persisting", src={"size": ["usda-lyonothamnus"], "shape": ["stanford-lyonothamnus"], "leaf": ["usda-lyonothamnus"], "bark": ["usda-lyonothamnus"], "flower": ["usda-lyonothamnus"], "fruit": ["stanford-lyonothamnus"]},
      notes="the street trees are subsp. aspleniifolius (fern-leaved); sizes are the species'"),
    T("Ceratonia siliqua", "carob", "Fabaceae", "dome", form="street-dome",
      h=(20, 40, "ft"), shape="rounded, spreading, wider than tall", density="dense", pers="E", leaf="compound", leaf_len=(4, 6, "in"), colour="glossy-dark-green", bark="furrowed-grey",
      fl="yellowish green to red", fl_m=[9, 10, 11, 12], fr="legume pod 10-30 cm, green maturing dark brown", fr_m=[9, 10, 11],
      src={"size": ["asu-ceratonia"], "shape": ["asu-ceratonia"], "leaf": ["asu-ceratonia", "usfs-ceratonia"], "flower": ["usfs-ceratonia"], "fruit": ["usfs-ceratonia"]}),
    T("Quercus agrifolia", "coast live oak", "Fagaceae", "dome", form="street-full",
      h=(19, 82, "ft"), shape="broad, spreading; crown often wider than tall", density="dense", trunk="short, with large crooked spreading limbs", pers="E", leaf="broad", leaf_len=(1, 2.5, "in"),
      colour="dark-green", colour_said="shiny green above, duller below", bark="furrowed-grey", bark_said="smooth gray-brown young; broad lighter gray ridges with age",
      fl="yellow-green catkins", fl_m=[3, 4], fr="acorn 1-1.5 in, light brown", fr_m=[9, 10],
      src={"size": ["feis-quercus"], "shape": ["feis-quercus", "vt-quercus"], "leaf": ["vt-quercus"], "bark": ["vt-quercus"], "flower": ["feis-quercus", "vt-quercus"], "fruit": ["vt-quercus", "feis-quercus"]}),
    T("Crataegus phaenopyrum", "Washington hawthorn", "Rosaceae", "flowering-deciduous", form="street-round",
      h=(20, 35, "ft"), w=(20, 25, "ft"), shape="wide pyramidal", density="moderate", trunk="single", pers="D", leaf="broad", leaf_len=(2, 4, "in"), colour="mid-green",
      fall="orange to red", bark="smooth-grey", fl="white", fl_m=[5], fr="round orange to red pome under 0.5 in", fr_m=[9, 10, 11, 12, 1], out=[3, 4], drop=[11, 12],
      src={"size": ["ifas-crataegus"], "shape": ["ifas-crataegus"], "leaf": ["ifas-crataegus"], "flower": ["ifas-crataegus"], "fruit": ["ifas-crataegus"]}),
    T("Eucalyptus sideroxylon", "red ironbark", "Myrtaceae", "eucalypt", form="street-high",
      h=(None, 60, "ft"), shape="upright, open canopy", density="open", pers="E", leaf="broad", leaf_len=(4, 8, "in"), colour="grey-green", colour_said="dull green, bluish bloom beneath",
      bark="furrowed-dark", bark_said="deeply ridged and furrowed, hard, dark red to black, not shed", fl="red to pink (sometimes white)", fl_m=[11, 12, 1, 2, 3],
      fr="urn-shaped capsule 3/8 in", src={"size": ["asu-sideroxylon"], "shape": ["asu-sideroxylon"], "leaf": ["vt-sideroxylon"], "bark": ["vt-sideroxylon"], "flower": ["vt-sideroxylon", "asu-sideroxylon"], "fruit": ["vt-sideroxylon"]},
      notes="ASU gives to 110 ft in coastal California"),
]

# ---------------------------------------------------------------------------------------------
# the tail: genus and family habits (INFERRED)
# ---------------------------------------------------------------------------------------------
# genus -> (family, archetype, persistence, leaf type, leaf colour, bark), or (family,) alone, in
# which case the family's habit (`FAMILIES`) applies. Persistence: E evergreen, D deciduous, S partly.
GENERA = {
    # genera of the cited taxa (for their other species)
    "Platanus": ("Platanaceae", "round-deciduous", "D", "broad", "mid-green", "smooth-peeling"),
    "Metrosideros": ("Myrtaceae", "dome", "E", "broad", "glossy-dark-green", "furrowed-grey"),
    "Lophostemon": ("Myrtaceae", "oval", "E", "broad", "glossy-dark-green", "smooth-peeling"),
    "Tristaniopsis": ("Myrtaceae", "oval", "E", "broad", "glossy-dark-green", "smooth-peeling"),
    "Ficus": ("Moraceae", "dome", "E", "broad", "glossy-dark-green", "smooth-grey"),
    "Pittosporum": ("Pittosporaceae", "dome", "E", "broad", "mid-green", "smooth-grey"),
    "Magnolia": ("Magnoliaceae", "dome", "E", "broad", "glossy-dark-green", "smooth-grey"),
    "Prunus": ("Rosaceae", "flowering-deciduous", "D", "broad", "mid-green", "smooth-red"),
    "Arbutus": ("Ericaceae", "dome", "E", "broad", "glossy-dark-green", "smooth-red"),
    "Olea": ("Oleaceae", "dome", "E", "broad", "silver-grey", "furrowed-grey"),
    "Acacia": ("Fabaceae", "dome", "E", "phyllode", "grey-green", "furrowed-dark"),
    "Pyrus": ("Rosaceae", "flowering-deciduous", "D", "broad", "glossy-dark-green", "furrowed-grey"),
    "Maytenus": ("Celastraceae", "weeping", "E", "fine", "mid-green", "furrowed-dark"),
    "Callistemon": ("Myrtaceae", "multi-stem", "E", "fine", "mid-green", "fibrous"),
    "Ginkgo": ("Ginkgoaceae", "oval", "D", "fan", "bright-green", "furrowed-grey"),
    "Corymbia": ("Myrtaceae", "eucalypt", "E", "broad", "dark-green", "smooth-peeling"),
    "Ulmus": ("Ulmaceae", "vase", "D", "broad", "dark-green", "furrowed-grey"),
    "Eriobotrya": ("Rosaceae", "dome", "E", "broad", "dark-green", "smooth-grey"),
    "Cupressus": ("Cupressaceae", "conifer", "E", "scale", "dark-green", "shaggy-red"),
    "Ligustrum": ("Oleaceae", "dome", "E", "broad", "dark-green", "smooth-grey"),
    "Pinus": ("Pinaceae", "conifer", "E", "needle", "dark-green", "furrowed-dark"),
    "Cordyline": ("Asparagaceae", "palm", "E", "strap", "grey-green", "palm-stem"),
    "Juniperus": ("Cupressaceae", "columnar", "E", "scale", "dark-green", "shaggy-red"),
    "Laurus": ("Lauraceae", "oval", "E", "broad", "dark-green", "smooth-grey"),
    "Melaleuca": ("Myrtaceae", "oval", "E", "fine", "grey-green", "papery"),
    "Liquidambar": ("Altingiaceae", "oval", "D", "broad", "glossy-dark-green", "corky"),
    "Lagunaria": ("Malvaceae", "oval", "E", "broad", "olive-green", "corky"),
    "Agonis": ("Myrtaceae", "weeping", "E", "fine", "olive-green", "fibrous"),
    "Myoporum": ("Scrophulariaceae", "dome", "E", "broad", "bright-green", "corky"),
    "Jacaranda": ("Bignoniaceae", "umbrella", "S", "compound", "bright-green", "furrowed-dark"),
    "Afrocarpus": ("Podocarpaceae", "oval", "E", "fine", "dull-green", "smooth-grey"),
    "Washingtonia": ("Arecaceae", "palm", "E", "palm-fan", "bright-green", "palm-stem"),
    "Syagrus": ("Arecaceae", "palm", "E", "palm-feather", "mid-green", "palm-stem"),
    "Eucalyptus": ("Myrtaceae", "eucalypt", "E", "broad", "blue-green", "smooth-peeling"),
    "Schinus": ("Anacardiaceae", "umbrella", "E", "compound", "mid-green", "furrowed-grey"),
    "Phoenix": ("Arecaceae", "palm", "E", "palm-feather", "mid-green", "palm-stem"),
    "Acer": ("Sapindaceae", "round-deciduous", "D", "broad", "mid-green", "smooth-grey"),
    "Lyonothamnus": ("Rosaceae", "columnar", "E", "compound", "glossy-dark-green", "shaggy-red"),
    "Ceratonia": ("Fabaceae", "dome", "E", "compound", "glossy-dark-green", "furrowed-grey"),
    "Quercus": ("Fagaceae", "dome", "E", "broad", "dark-green", "furrowed-grey"),
    "Crataegus": ("Rosaceae", "flowering-deciduous", "D", "broad", "mid-green", "smooth-grey"),
    # the tail's commoner genera
    "Fraxinus": ("Oleaceae", "round-deciduous", "D", "compound", "mid-green", "furrowed-grey"),
    "Leptospermum": ("Myrtaceae", "multi-stem", "E", "fine", "grey-green", "fibrous"),
    "Ceanothus": ("Rhamnaceae", "multi-stem", "E", "broad", "glossy-dark-green", "smooth-grey"),
    "Syzygium": ("Myrtaceae", "oval", "E", "broad", "glossy-dark-green", "smooth-grey"),
    "Pistacia": ("Anacardiaceae", "umbrella", "D", "compound", "mid-green", "scaly"),
    "Rhaphiolepis": ("Rosaceae", "dome", "E", "broad", "glossy-dark-green", "smooth-grey"),
    "Yucca": ("Asparagaceae", "palm", "E", "strap", "blue-green", "palm-stem"),
    "Geijera": ("Rutaceae", "weeping", "E", "fine", "olive-green", "furrowed-grey"),
    "Dodonaea": ("Sapindaceae", "multi-stem", "E", "fine", "purple", "fibrous"),
    "Rhamnus": ("Rhamnaceae", "columnar", "E", "broad", "glossy-dark-green", "smooth-grey"),
    "Koelreuteria": ("Sapindaceae", "umbrella", "D", "compound", "mid-green", "furrowed-grey"),
    "Taxus": ("Taxaceae", "columnar", "E", "needle", "dark-green", "shaggy-red"),
    "Populus": ("Salicaceae", "columnar", "D", "broad", "bright-green", "furrowed-grey"),
    "Sequoia": ("Cupressaceae", "conifer", "E", "needle", "dark-green", "shaggy-red"),
    "Trachycarpus": ("Arecaceae", "palm", "E", "palm-fan", "dark-green", "palm-stem"),
    "Cercis": ("Fabaceae", "flowering-deciduous", "D", "broad", "mid-green", "smooth-grey"),
    "Aesculus": ("Sapindaceae", "round-deciduous", "D", "compound", "mid-green", "smooth-grey"),
    "Photinia": ("Rosaceae", "dome", "E", "broad", "glossy-dark-green", "smooth-grey"),
    "Malus": ("Rosaceae", "flowering-deciduous", "D", "broad", "mid-green", "scaly"),
    "Robinia": ("Fabaceae", "round-deciduous", "D", "compound", "bright-green", "furrowed-dark"),
    "Betula": ("Betulaceae", "oval", "D", "broad", "bright-green", "smooth-peeling"),
    "Zelkova": ("Ulmaceae", "vase", "D", "broad", "mid-green", "smooth-peeling"),
    "Podocarpus": ("Podocarpaceae", "columnar", "E", "fine", "dark-green", "fibrous"),
    "Chamaerops": ("Arecaceae", "palm", "E", "palm-fan", "grey-green", "palm-stem"),
    "Liriodendron": ("Magnoliaceae", "oval", "D", "broad", "bright-green", "furrowed-grey"),
    "Celtis": ("Cannabaceae", "round-deciduous", "D", "broad", "mid-green", "smooth-grey"),
    "Tilia": ("Malvaceae", "oval", "D", "broad", "dark-green", "furrowed-grey"),
    "Cedrus": ("Pinaceae", "conifer", "E", "needle", "blue-green", "furrowed-dark"),
    "Cupaniopsis": ("Sapindaceae", "dome", "E", "compound", "glossy-dark-green", "smooth-grey"),
    "Cotoneaster": ("Rosaceae", "multi-stem", "E", "fine", "dark-green", "smooth-grey"),
    "Ilex": ("Aquifoliaceae", "oval", "E", "broad", "glossy-dark-green", "smooth-grey"),
    "Carpinus": ("Betulaceae", "oval", "D", "broad", "dark-green", "smooth-grey"),
    "Citrus": ("Rutaceae", "dome", "E", "broad", "glossy-dark-green", "smooth-green"),
    "Thuja": ("Cupressaceae", "columnar", "E", "scale", "bright-green", "shaggy-red"),
    "Chitalpa": ("Bignoniaceae", "multi-stem", "D", "broad", "mid-green", "furrowed-grey"),
    "Hymenosporum": ("Pittosporaceae", "columnar", "E", "broad", "glossy-dark-green", "smooth-grey"),
    "Araucaria": ("Araucariaceae", "conifer", "E", "needle", "dark-green", "scaly"),
    "Cinnamomum": ("Lauraceae", "dome", "E", "broad", "glossy-dark-green", "furrowed-grey"),
    "Cassia": ("Fabaceae", "umbrella", "S", "compound", "mid-green", "smooth-grey"),
    "Lagerstroemia": ("Lythraceae", "multi-stem", "D", "broad", "mid-green", "smooth-peeling"),
    "Brahea": ("Arecaceae", "palm", "E", "palm-fan", "blue-green", "palm-stem"),
    "Ceiba": ("Malvaceae", "umbrella", "S", "compound", "bright-green", "smooth-green"),
    "Persea": ("Lauraceae", "dome", "E", "broad", "dark-green", "furrowed-grey"),
    "Brugmansia": ("Solanaceae", "multi-stem", "E", "broad", "mid-green", "smooth-grey"),
    "Elaeocarpus": ("Elaeocarpaceae", "oval", "E", "broad", "glossy-dark-green", "smooth-grey"),
    "Grevillea": ("Proteaceae", "oval", "E", "compound", "grey-green", "furrowed-grey"),
    "Gleditsia": ("Fabaceae", "umbrella", "D", "compound", "bright-green", "furrowed-dark"),
    "Heteromeles": ("Rosaceae", "multi-stem", "E", "broad", "dark-green", "smooth-grey"),
    "Morus": ("Moraceae", "umbrella", "D", "broad", "bright-green", "furrowed-grey"),
    "Hakea": ("Proteaceae", "multi-stem", "E", "fine", "grey-green", "furrowed-grey"),
    "Salix": ("Salicaceae", "weeping", "D", "fine", "bright-green", "furrowed-grey"),
    "Parrotia": ("Hamamelidaceae", "oval", "D", "broad", "mid-green", "smooth-peeling"),
    "Alnus": ("Betulaceae", "oval", "D", "broad", "dark-green", "smooth-grey"),
    "Calocedrus": ("Cupressaceae", "columnar", "E", "scale", "bright-green", "shaggy-red"),
    "Casuarina": ("Casuarinaceae", "columnar", "E", "needle", "grey-green", "furrowed-dark"),
    "Allocasuarina": ("Casuarinaceae", "weeping", "E", "needle", "grey-green", "furrowed-dark"),
    "Albizia": ("Fabaceae", "umbrella", "D", "compound", "bright-green", "smooth-grey"),
    "Tibouchina": ("Melastomataceae", "multi-stem", "E", "broad", "dark-green", "smooth-grey"),
    "Cornus": ("Cornaceae", "flowering-deciduous", "D", "broad", "mid-green", "scaly"),
    "Brachychiton": ("Malvaceae", "oval", "S", "broad", "glossy-dark-green", "smooth-green"),
    "Cotinus": ("Anacardiaceae", "multi-stem", "D", "broad", "purple", "scaly"),
    "Archontophoenix": ("Arecaceae", "palm", "E", "palm-feather", "bright-green", "palm-stem"),
    "Styphnolobium": ("Fabaceae", "round-deciduous", "D", "compound", "mid-green", "furrowed-grey"),
    "Dracaena": ("Asparagaceae", "palm", "E", "strap", "blue-green", "palm-stem"),
    "Picea": ("Pinaceae", "conifer", "E", "needle", "blue-green", "scaly"),
    "Pseudotsuga": ("Pinaceae", "conifer", "E", "needle", "dark-green", "furrowed-dark"),
    "Bambusa": ("Poaceae", "multi-stem", "E", "strap", "bright-green", "smooth-green"),
    "Dicksonia": ("Dicksoniaceae", "palm", "E", "compound", "bright-green", "palm-stem"),
    "Metasequoia": ("Cupressaceae", "conifer", "D", "needle", "bright-green", "shaggy-red"),
    "Sequoiadendron": ("Cupressaceae", "conifer", "E", "scale", "blue-green", "shaggy-red"),
    "Taxodium": ("Cupressaceae", "conifer", "S", "needle", "bright-green", "shaggy-red"),
    "Cryptomeria": ("Cupressaceae", "conifer", "E", "needle", "dark-green", "shaggy-red"),
    "Chamaecyparis": ("Cupressaceae", "columnar", "E", "scale", "dark-green", "shaggy-red"),
    "Howea": ("Arecaceae", "palm", "E", "palm-feather", "dark-green", "palm-stem"),
    "Butia": ("Arecaceae", "palm", "E", "palm-feather", "blue-green", "palm-stem"),
    "Jubaea": ("Arecaceae", "palm", "E", "palm-feather", "dark-green", "palm-stem"),
    "Livistona": ("Arecaceae", "palm", "E", "palm-fan", "bright-green", "palm-stem"),
    "Rhopalostylis": ("Arecaceae", "palm", "E", "palm-feather", "dark-green", "palm-stem"),
    "Dypsis": ("Arecaceae", "palm", "E", "palm-feather", "mid-green", "palm-stem"),
    "Caryota": ("Arecaceae", "palm", "E", "palm-feather", "dark-green", "palm-stem"),
    "Wodyetia": ("Arecaceae", "palm", "E", "palm-feather", "bright-green", "palm-stem"),
    "Musa": ("Musaceae", "palm", "E", "strap", "bright-green", "palm-stem"),
    "Beaucarnea": ("Asparagaceae", "palm", "E", "strap", "mid-green", "palm-stem"),
    "Cycas": ("Cycadaceae", "palm", "E", "palm-feather", "glossy-dark-green", "palm-stem"),
    "Aloe": ("Asphodelaceae", "palm", "E", "strap", "grey-green", "palm-stem"),
    "Cussonia": ("Araliaceae", "palm", "E", "compound", "blue-green", "corky"),
    "Euphorbia": ("Euphorbiaceae", "multi-stem", "E", "strap", "mid-green", "smooth-green"),
    # the rarest: their family's habit
    "Azara": ("Salicaceae",), "Xylosma": ("Salicaceae",), "Pyracantha": ("Rosaceae",), "Cercocarpus": ("Rosaceae",),
    "Nerium": ("Apocynaceae",), "Quillaja": ("Quillajaceae",), "Nyssa": ("Nyssaceae",), "Juglans": ("Juglandaceae",), "Carya": ("Juglandaceae",),
    "Rhus": ("Anacardiaceae",), "Mangifera": ("Anacardiaceae",), "Umbellularia": ("Lauraceae",), "Fremontodendron": ("Malvaceae",),
    "Chiranthodendron": ("Malvaceae",), "Abutilon": ("Malvaceae",), "Banksia": ("Proteaceae",), "Leucodendron": ("Proteaceae",), "Leucadendron": ("Proteaceae",),
    "Macadamia": ("Proteaceae",), "Stenocarpus": ("Proteaceae",), "Chionanthus": ("Oleaceae",), "Syringa": ("Oleaceae",), "Fagus": ("Fagaceae",),
    "Notholithocarpus": ("Fagaceae",), "Psidium": ("Myrtaceae",), "Acca": ("Myrtaceae",), "Angophora": ("Myrtaceae",), "Ailanthus": ("Simaroubaceae",),
    "Arctostaphylos": ("Ericaceae",), "Myrica": ("Myricaceae",), "Solanum": ("Solanaceae",), "Schefflera": ("Araliaceae",), "Meryta": ("Araliaceae",),
    "Pseudopanax": ("Araliaceae",), "Viburnum": ("Viburnaceae",), "Sambucus": ("Viburnaceae",), "Punica": ("Lythraceae",), "Triadica": ("Euphorbiaceae",),
    "Paulownia": ("Paulowniaceae",), "Diospyros": ("Ebenaceae",), "Cedrela": ("Meliaceae",), "Melia": ("Meliaceae",), "Chilopsis": ("Bignoniaceae",),
    "Tecoma": ("Bignoniaceae",), "Radermachera": ("Bignoniaceae",), "Escallonia": ("Escalloniaceae",), "Fortunella": ("Rutaceae",), "Ziziphus": ("Rhamnaceae",),
    "Corylus": ("Betulaceae",), "Corynocarpus": ("Corynocarpaceae",), "Erythrina": ("Fabaceae",), "Garrya": ("Garryaceae",), "Griselinia": ("Griseliniaceae",),
    "Styrax": ("Styracaceae",), "Auranticarpa": ("Pittosporaceae",), "Cercidiphyllum": ("Cercidiphyllaceae",), "Elaeagnus": ("Elaeagnaceae",),
    "Moringa": ("Moringaceae",), "Torreya": ("Taxaceae",), "Hibiscus": ("Malvaceae",),
}
# family -> (archetype, persistence, leaf type, leaf colour, bark): the habit most of its street trees share.
FAMILIES = {
    "Salicaceae": ("oval", "E", "broad", "glossy-dark-green", "smooth-grey"), "Rosaceae": ("flowering-deciduous", "D", "broad", "mid-green", "smooth-grey"),
    "Apocynaceae": ("multi-stem", "E", "broad", "dark-green", "smooth-grey"), "Quillajaceae": ("oval", "E", "broad", "glossy-dark-green", "smooth-grey"),
    "Nyssaceae": ("oval", "D", "broad", "glossy-dark-green", "furrowed-dark"), "Juglandaceae": ("round-deciduous", "D", "compound", "mid-green", "furrowed-dark"),
    "Anacardiaceae": ("umbrella", "E", "compound", "mid-green", "furrowed-grey"), "Lauraceae": ("dome", "E", "broad", "dark-green", "smooth-grey"),
    "Malvaceae": ("multi-stem", "E", "broad", "mid-green", "smooth-grey"), "Proteaceae": ("multi-stem", "E", "fine", "grey-green", "furrowed-grey"),
    "Oleaceae": ("dome", "E", "broad", "dark-green", "smooth-grey"), "Fagaceae": ("dome", "E", "broad", "dark-green", "furrowed-grey"),
    "Myrtaceae": ("oval", "E", "broad", "glossy-dark-green", "smooth-peeling"), "Simaroubaceae": ("umbrella", "D", "compound", "mid-green", "smooth-grey"),
    "Ericaceae": ("multi-stem", "E", "broad", "glossy-dark-green", "smooth-red"), "Myricaceae": ("multi-stem", "E", "broad", "glossy-dark-green", "smooth-grey"),
    "Solanaceae": ("multi-stem", "E", "broad", "mid-green", "smooth-grey"), "Araliaceae": ("palm", "E", "compound", "glossy-dark-green", "smooth-grey"),
    "Viburnaceae": ("multi-stem", "D", "broad", "mid-green", "furrowed-grey"), "Lythraceae": ("multi-stem", "D", "broad", "mid-green", "smooth-peeling"),
    "Euphorbiaceae": ("round-deciduous", "D", "broad", "mid-green", "furrowed-grey"), "Paulowniaceae": ("umbrella", "D", "broad", "mid-green", "smooth-grey"),
    "Ebenaceae": ("round-deciduous", "D", "broad", "glossy-dark-green", "furrowed-dark"), "Meliaceae": ("umbrella", "D", "compound", "mid-green", "furrowed-grey"),
    "Bignoniaceae": ("umbrella", "D", "compound", "mid-green", "furrowed-grey"), "Escalloniaceae": ("multi-stem", "E", "broad", "glossy-dark-green", "smooth-grey"),
    "Rutaceae": ("dome", "E", "broad", "glossy-dark-green", "smooth-green"), "Rhamnaceae": ("multi-stem", "E", "broad", "glossy-dark-green", "smooth-grey"),
    "Betulaceae": ("oval", "D", "broad", "dark-green", "smooth-grey"), "Corynocarpaceae": ("dome", "E", "broad", "glossy-dark-green", "smooth-grey"),
    "Fabaceae": ("umbrella", "D", "compound", "mid-green", "furrowed-grey"), "Garryaceae": ("multi-stem", "E", "broad", "dark-green", "smooth-grey"),
    "Griseliniaceae": ("dome", "E", "broad", "glossy-dark-green", "smooth-grey"), "Styracaceae": ("flowering-deciduous", "D", "broad", "mid-green", "smooth-grey"),
    "Pittosporaceae": ("dome", "E", "broad", "mid-green", "smooth-grey"), "Cercidiphyllaceae": ("oval", "D", "broad", "blue-green", "furrowed-grey"),
    "Elaeagnaceae": ("multi-stem", "D", "fine", "silver-grey", "furrowed-dark"), "Moringaceae": ("umbrella", "D", "compound", "bright-green", "corky"),
    "Taxaceae": ("columnar", "E", "needle", "dark-green", "shaggy-red"),
}
# The last fallback: a name with no genus or family entry (and no Plant Finder habit).
DEFAULT_HABIT = ("dome", "E", "broad", "mid-green", "smooth-grey")
# The SF Plant Finder export this table is built from (rowsUpdatedAt 2025-07-10, 629 rows).
PLANT_FINDER_URL = "https://data.sf.gov/api/views/vmnk-skih/rows.csv?accessType=DOWNLOAD"
PLANT_FINDER_SHA256 = "ed79628c7c3f3154986607601b9df0a6d763837d6c427ea4fdcf3e5eb815f15b"
PLANT_FINDER_RETRIEVED = "2026-11-28"
# Plant Finder `plant_type` words -> archetype (a tail name no genus or family entry covers).
PLANT_FINDER_TYPES = [("palm", "palm"), ("shrub", "multi-stem"), ("conifer", "conifer"), ("tree", "dome")]
DEFAULT_PRUNING = "crown-raised"
# An archetype's crown/height clamp needs this many cited taxa with a height and a spread.
CLAMP_MIN_TAXA = 2

# ---------------------------------------------------------------------------------------------
# build
# ---------------------------------------------------------------------------------------------

PERSISTENCE = {"E": "evergreen", "D": "deciduous", "S": "semi-evergreen"}
UNIT_M = {"ft": FT, "m": 1.0, "in": IN / 100, "cm": 0.01, "mm": 0.001}


def metres(r):
    """(lo, hi, unit) -> [lo, hi] metres (None kept)."""
    if not r:
        return None
    lo, hi, unit = r
    f = UNIT_M[unit]
    return [None if lo is None else round(lo * f, 2), None if hi is None else round(hi * f, 2)]


def centimetres(r):
    m = metres(r)
    return None if m is None else [None if v is None else round(v * 100, 1) for v in m]


def resolve(raw):
    """A raw name -> (row key, cultivar or None, why it maps there or None)."""
    if raw in NAME_FIXES:
        return NAME_FIXES[raw]
    sp = special_of(raw)
    if sp:
        return sp, None, SPECIAL[sp]["why"]
    genus, name, cv = parse(raw)
    cv = CULTIVAR_SPELLING.get(cv, cv)
    key = SYNONYMS.get(name, name)
    why = None if key == name else f"{name} is {key}"
    if cv and (key, cv) in CULTIVAR_ROWS:
        key, why = CULTIVAR_ROWS[(key, cv)], f"the cultivar {cv} is {CULTIVAR_ROWS[(key, cv)]}"
    return key, cv, why


def load_plant_finder(path):
    """The Plant Finder CSV export -> {latin name or former latin name (lower case): row}."""
    out, former = {}, {}
    with open(path, newline="", encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            r = {k.strip().lower().replace(" ", "_"): (v or "").strip() for k, v in r.items()}
            name = r.get("latin_name", "")
            if name:
                out[name.lower()] = r
            for old in r.get("former_latin_name", "").split(","):
                if old.strip():
                    former.setdefault(old.strip().lower(), r)
    for k, v in former.items():
        out.setdefault(k, v)
    return out


def plant_finder_months(bloom):
    """'Spring;Summer' -> [3, 4, 5, 6, 7, 8]."""
    months = []
    for s in bloom.split(";"):
        months += SEASON.get(s.strip().lower(), [])
    return sorted(set(months))


def with_plant_finder(row, pf):
    """A row the Plant Finder names: its facts (REF), its flowers where none are cited, and for a
    tail row its evergreen or deciduous habit."""
    row["plantFinder"] = {"latinName": pf.get("latin_name"), "plantType": pf.get("plant_type"), "bloomTime": pf.get("bloom_time") or None,
                          "flowerColor": pf.get("flower_color") or None, "sizeAtMaturity": pf.get("size_at_maturity") or None,
                          "streetTreeList": pf.get("street_tree_list") == "Yes"}
    row["src"]["plantFinder"] = ["REF", ["plant-finder"]]
    months = plant_finder_months(pf.get("bloom_time", ""))
    if row["flowers"] is None and (pf.get("flower_color") or months):
        row["flowers"] = {"said": (pf.get("flower_color") or "").lower() or None, "months": months}
        row["phenology"]["flower"] = months
        row["src"]["flowers"] = ["REF", ["plant-finder"]]
    kind = (pf.get("plant_type") or "").lower()
    if row.get("fallback") and ("(evergreen)" in kind or "(deciduous)" in kind):
        pers = "deciduous" if "(deciduous)" in kind else "evergreen"
        if row["leaf"]["persistence"] != pers:
            row["leaf"]["persistence"] = pers
            row["phenology"]["leafOut"], row["phenology"]["leafDrop"] = ([3, 4], [11, 12]) if pers == "deciduous" else ([], [])
        row["src"]["leaf.persistence"] = ["REF", ["plant-finder"]]
    return row


def tail_habit(key, plant_finder):
    """A row no cited taxon covers: its habit from its genus, its family, the Plant Finder, or the default."""
    genus = key.split()[0] if not key.startswith("x ") else key.split()[1]
    g = GENERA.get(genus)
    if g and len(g) == 6:
        return {"family": g[0], "habit": g[1:], "from": "genus", "why": f"the genus {genus}'s habit as street trees (GENERA)"}
    family = g[0] if g else None
    pf = plant_finder.get(key.lower()) if plant_finder else None
    if not family and pf and pf.get("family_name"):
        family = pf["family_name"].split()[0].capitalize()
    if family in FAMILIES:
        return {"family": family, "habit": FAMILIES[family], "from": "family", "why": f"the family {family}'s habit (FAMILIES)"}
    if pf:
        kind = (pf.get("plant_type") or "").lower()
        for word, arch in PLANT_FINDER_TYPES:
            if word in kind:
                return {"family": family, "habit": (arch,) + DEFAULT_HABIT[1:], "from": "plant-finder", "why": f"the SF Plant Finder's plant type '{pf.get('plant_type')}'"}
    return {"family": family, "habit": DEFAULT_HABIT, "from": "default", "why": "no genus, family or Plant Finder entry: the default habit"}


def taxon_row(t):
    """A cited taxon's row."""
    arch = t["archetype"]
    pers = t.get("pers", "E")
    src = t.get("src", {})
    ref = lambda field: ["REF", src[field]] if src.get(field) else None
    out, drop = t.get("out"), t.get("drop")
    if pers == "D" and out is None:
        out, drop = [3, 4], [11, 12]
    row = {
        "key": t["key"], "common": t["common"], "family": t["family"], "archetype": arch,
        "streetForm": t.get("form", ARCHETYPES[arch][0]) if arch != "palm" else None,
        "habit": {"heightM": metres(t.get("h")), "spreadM": metres(t.get("w")), "shape": t.get("shape"), "density": t.get("density"), "trunk": t.get("trunk")},
        "pruning": t.get("pruning", DEFAULT_PRUNING),
        "leaf": {"persistence": PERSISTENCE[pers], "type": t.get("leaf"), "lengthCm": centimetres(t.get("leaf_len")), "colour": t.get("colour", "mid-green"),
                 "srgb": LEAF_COLOURS[t.get("colour", "mid-green")], "said": t.get("colour_said"), "fall": t.get("fall")},
        "bark": {"group": t.get("bark", "smooth-grey"), "said": t.get("bark_said")},
        "flowers": {"said": t["fl"], "months": t.get("fl_m", [])} if t.get("fl") else None,
        "fruit": {"said": t["fr"], "months": t.get("fr_m", [])} if t.get("fr") else None,
        "phenology": {"leafOut": out or [], "leafDrop": drop or [], "flower": t.get("fl_m", []), "fruit": t.get("fr_m", [])},
        "notes": t.get("notes"),
        "src": {
            "archetype": ["INFERRED", "from the cited shape and size"],
            "streetForm": ["INFERRED", "the nearest of today's twelve street forms" + (" (as GENUS_MODELS/SPECIES_MODELS chose)" if t.get("form") else "")],
            "habit": ref("size") or ["INFERRED", "no size found"], "shape": ref("shape"), "leaf": ref("leaf"),
            "leaf.srgb": ["INFERRED", "the named colour as sRGB (LEAF_COLOURS)"], "bark": ref("bark"), "bark.group": ["INFERRED", "the cited bark as a bark group"],
            "flowers": ref("flower"), "fruit": ref("fruit"),
            "flowers.months": [t.get("fl_tag", "REF"), "as the flower source states" if t.get("fl_tag", "REF") == "REF" else "moved or inferred (see notes)"] if t.get("fl_m") else None,
            "phenology.leafOut,leafDrop": ["INFERRED", "a deciduous tree's months in San Francisco"] if pers in "DS" and (out or drop) else None,
            "pruning": ["INFERRED", "SF street trees are crown-raised over the walk and roadway"] if t.get("pruning", DEFAULT_PRUNING) == DEFAULT_PRUNING else ["INFERRED", "see notes"],
        },
    }
    row["src"] = {k: v for k, v in row["src"].items() if v}
    cvs = {}
    for name, c in (t.get("cultivars") or {}).items():
        e = {"note": c.get("note")}
        if "form" in c:
            e["streetForm"] = c["form"]
        if "archetype" in c:
            e["archetype"] = c["archetype"]
        if "h" in c or "w" in c:
            e["habit"] = {"heightM": metres(c.get("h")), "spreadM": metres(c.get("w"))}
        if "colour" in c:
            e["leafColour"], e["srgb"] = c["colour"], LEAF_COLOURS[c["colour"]]
        e["src"] = ["REF", c["src"]] if c.get("src") else ["INFERRED", c.get("note") or "cultivar habit"]
        cvs[name] = e
    if cvs:
        row["cultivars"] = cvs
    return row


def tail_row(key, plant_finder):
    if key in SPECIAL:
        s = SPECIAL[key]
        arch = s["archetype"]
        habit = (arch,) + DEFAULT_HABIT[1:]
        fam, frm, why = None, "special", s["why"]
    else:
        h = tail_habit(key, plant_finder)
        habit, fam, frm, why = h["habit"], h["family"], h["from"], h["why"]
        arch = habit[0]
    _, pers, leaf, colour, bark = habit
    words = key.split()
    rank = "special" if key in SPECIAL else ("cultivar" if "'" in key else ("genus" if len(words) == 1 else "species"))
    return {
        "key": key, "common": SPECIAL[key]["common"] if key in SPECIAL else None, "family": fam, "rank": rank, "archetype": arch,
        "streetForm": ARCHETYPES[arch][0], "habit": None, "pruning": DEFAULT_PRUNING if arch != "palm" else "natural",
        "leaf": {"persistence": PERSISTENCE[pers], "type": leaf, "lengthCm": None, "colour": colour, "srgb": LEAF_COLOURS[colour], "said": None, "fall": None},
        "bark": {"group": bark, "said": None}, "flowers": None, "fruit": None,
        "phenology": {"leafOut": [3, 4] if pers == "D" else [], "leafDrop": [11, 12] if pers == "D" else [], "flower": [], "fruit": []},
        "notes": None, "fallback": frm,
        "src": {"habit": ["INFERRED", why], "leaf.srgb": ["INFERRED", "the named colour as sRGB (LEAF_COLOURS)"]},
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--plant-finder", type=Path, help="the DataSF SF Plant Finder (vmnk-skih) CSV export (PLANT_FINDER_SHA256)")
    ap.add_argument("--no-plant-finder", action="store_true", help="build without it (a check; the shipped table has it)")
    a = ap.parse_args()
    if not a.plant_finder and not a.no_plant_finder:
        raise SystemExit(f"--plant-finder FILE (the export of {PLANT_FINDER_URL}) or --no-plant-finder")
    if a.plant_finder:
        got = hashlib.sha256(a.plant_finder.read_bytes()).hexdigest()
        assert got == PLANT_FINDER_SHA256, f"{a.plant_finder}: sha256 {got} is not the pinned export's {PLANT_FINDER_SHA256}"
    sizes_raw = SIZES.read_bytes()
    sizes = json.loads(gzip.decompress(sizes_raw))
    allo_path = ROOT / "public/data/sf/sf-tree-allometry.json"
    allo_raw = allo_path.read_bytes()
    allo = json.loads(allo_raw)
    plant_finder = load_plant_finder(a.plant_finder) if a.plant_finder else None
    species = sizes["species"]
    counts = [0] * len(species)
    for s in sizes["sp"]:
        counts[s] += 1
    override_of = {name: o["species"] for o in allo.get("overrides", []) for name in o["applies"]}

    taxa = {t["key"]: t for t in TAXA}
    assert len(taxa) == len(TAXA)
    resolved = {raw: resolve(raw) for raw in species}
    keys = sorted({r[0] for r in resolved.values()})
    trees = {k: 0 for k in keys}
    for i, raw in enumerate(species):
        trees[resolved[raw][0]] += counts[i]
    order = sorted(keys, key=lambda k: (-trees[k], k))
    rows = []
    for k in order:
        row = taxon_row(taxa[k]) if k in taxa else tail_row(k, plant_finder)
        if k in taxa:
            row["rank"] = "cultivar" if "'" in k else ("genus" if len(k.split()) == 1 else "species")
            row["fallback"] = None
        mine = [i for i, raw in enumerate(species) if resolved[raw][0] == k]
        top = max(mine, key=lambda i: (counts[i], -i))
        row["trees"] = trees[k]
        row["names"] = [species[i] for i in sorted(mine, key=lambda i: (-counts[i], species[i]))]
        row["allometry"] = {"match": sizes["speciesMatch"][top], "override": sorted({override_of[species[i]] for i in mine if species[i] in override_of}) or None}
        pf = plant_finder.get(k.lower()) if plant_finder else None
        if pf:
            with_plant_finder(row, pf)
        # each key in the row's own field order, deterministically
        rows.append(row)
    index = {r["key"]: i for i, r in enumerate(rows)}
    names = {raw: {"row": index[resolved[raw][0]], "cultivar": resolved[raw][1], "why": resolved[raw][2]} for raw in sorted(species)}
    for raw, n in names.items():
        cv = n["cultivar"]
        if cv and cv not in (rows[n["row"]].get("cultivars") or {}):
            n["cultivar"] = cv  # kept as recorded; no habit of its own

    # archetype clamps: the crown/height of the cited taxa of each archetype, small with small
    # and large with large (spread lo / height lo, spread hi / height hi), over every such taxon.
    clamps = {}
    for arch in ARCHETYPES:
        ratios, members = [], []
        for t in TAXA:
            if t["archetype"] != arch or not t.get("src", {}).get("size") or not t.get("h") or not t.get("w"):
                continue
            (hl, hh, hu), (wl, wh, wu) = t["h"], t["w"]
            hl, hh = (hl or hh), (hh or hl)
            wl, wh = (wl or wh), (wh or wl)
            if not (hl and hh and wl and wh):
                continue
            f = UNIT_M[wu] / UNIT_M[hu]
            ratios += [wl * f / hl, wh * f / hh]
            members.append(t["key"])
        # one cited taxon is no archetype's range: at least CLAMP_MIN_TAXA.
        clamps[arch] = {"crownPerHeight": [round(min(ratios), 3), round(max(ratios), 3)] if len(members) >= CLAMP_MIN_TAXA else None, "from": members}

    identified = [r for r in rows if r["rank"] != "special"]
    total_id = sum(r["trees"] for r in identified)
    def taxa_for(share, sizes_desc):
        acc = 0
        for n, v in enumerate(sizes_desc, 1):
            acc += v
            if acc >= share * total_id:
                return n
        return len(sizes_desc)
    merged_desc = sorted((r["trees"] for r in identified), reverse=True)
    raw_desc = sorted((counts[i] for i, raw in enumerate(species) if resolved[raw][0] not in SPECIAL), reverse=True)
    coverage = {
        "identifiedTrees": total_id, "unidentifiedTrees": sum(r["trees"] for r in rows if r["rank"] == "special"),
        "rows": len(rows), "rawNames": len(species),
        "top32": {"rawNames": round(sum(raw_desc[:32]) / total_id, 4), "rows": round(sum(merged_desc[:32]) / total_id, 4)},
        "taxaFor": {f"{int(s * 100)}%": {"rows": taxa_for(s, merged_desc), "rawNames": taxa_for(s, raw_desc)} for s in (0.5, 0.75, 0.9, 0.95)},
    }
    sources = {k: {"title": v[0], "url": v[1], "read": READ} for k, v in sorted(SOURCES.items())}
    used = {s for t in TAXA for ids in t.get("src", {}).values() for s in ids} | {s for t in TAXA for c in (t.get("cultivars") or {}).values() for s in c.get("src", [])}
    if not plant_finder:
        sources.pop("plant-finder")
    assert used <= set(SOURCES), f"unknown sources {used - set(SOURCES)}"
    archetypes = {k: {"streetForm": v[0], "habit": v[1], **clamps[k], "src": {"streetForm": ["INFERRED", "the nearest of today's twelve street forms by habit"],
                  "crownPerHeight": ["REF", "the spread over the height of the archetype's cited taxa (their sources)"] if clamps[k]["crownPerHeight"] else None}}
                  for k, v in ARCHETYPES.items()}
    table = {
        "meta": {
            "version": VERSION, "generator": "scripts/world-data/build-sf-tree-species.py",
            "inputs": {"sizes": {"path": "public/data/sf/sf-tree-sizes.json.gz", "sha256": hashlib.sha256(sizes_raw).hexdigest(), "source": "DataSF tkzw-k3nq, PDDL 1.0"},
                       "allometry": {"path": "public/data/sf/sf-tree-allometry.json", "sha256": hashlib.sha256(allo_raw).hexdigest(), "read": "overrides (which rows have one)"},
                       "plantFinder": ({"path": a.plant_finder.name, "url": PLANT_FINDER_URL, "retrieved": PLANT_FINDER_RETRIEVED, "sha256": PLANT_FINDER_SHA256,
                             "source": "DataSF vmnk-skih, PDDL 1.0", "rowsNamed": sum(1 for r in rows if r.get("plantFinder"))} if a.plant_finder else None)},
            "tags": "REF: the value is as the cited source states it; INFERRED: our reading of the sources or of the genus or family, named in its note",
            "rule": "every raw list name maps to a row (names); cultivars, synonyms, misspellings and garbled records merge into their taxon; a name no cited taxon "
                    "covers takes its genus's habit (GENERA), else its family's (FAMILIES), else the SF Plant Finder's plant type (when given), else the default "
                    f"({DEFAULT_HABIT[0]}, mid-green). Under --species-table a tree draws as its row's (or its cultivar's) streetForm; a palm row keeps the game's palm.",
            "coverage": coverage,
        },
        "archetypes": archetypes,
        "leafColours": LEAF_COLOURS,
        "bark": BARK,
        "sources": sources,
        "rows": rows,
        "names": names,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(table, indent=1, ensure_ascii=False) + "\n")
    digest = hashlib.sha256(OUT.read_bytes()).hexdigest()
    by_from = {}
    for r in rows:
        f = r.get("fallback") or "cited"
        by_from.setdefault(f, [0, 0])
        by_from[f][0] += 1
        by_from[f][1] += r["trees"]
    NOTICE.write_text(
        "sf-tree-species-v1.json - San Francisco street-tree species table (eo-props --species-table)\n\n"
        "Inputs:\n"
        f"  public/data/sf/sf-tree-sizes.json.gz (sha256 {hashlib.sha256(sizes_raw).hexdigest()}): the DataSF Street Tree List\n"
        "    (tkzw-k3nq, San Francisco Public Works), Open Data Commons PDDL 1.0: its raw species names and tree counts.\n"
        f"  public/data/sf/sf-tree-allometry.json (sha256 {hashlib.sha256(allo_raw).hexdigest()}): which list species have a cited override.\n"
        + (f"  {a.plant_finder.name} (sha256 {PLANT_FINDER_SHA256}): DataSF \"San Francisco Plant Finder Data\" (vmnk-skih),\n"
           "    Open Data Commons PDDL 1.0 (the dataset's licenseId PDDL), https://data.sf.gov/d/vmnk-skih,\n"
           f"    retrieved {PLANT_FINDER_RETRIEVED} from {PLANT_FINDER_URL} (rowsUpdatedAt 2025-07-10, 629 rows):\n"
           f"    {table['meta']['inputs']['plantFinder']['rowsNamed']} rows take its plant type, bloom time, flower colour and size class.\n"
           if a.plant_finder else "  The SF Plant Finder (DataSF vmnk-skih, PDDL 1.0) was not given: its step was skipped (a check build).\n")
        + f"Botanical facts: {len(SOURCES)} pages read {READ}, each cited per field in the file's `sources` and every row's `src`\n"
        "  (SelecTree, Cal Poly UFEI; UF/IFAS Extension fact sheets; NC State Extension; Utah State Extension; USDA NRCS and\n"
        "  Forest Service; Landcare Research NZ; NZ Plant Conservation Network; Australian National Botanic Gardens; RHS;\n"
        "  Virginia Tech Dendrology; Arizona State University; Stanford; CSU Stanislaus). Only facts (sizes, forms, colours,\n"
        "  months) are recorded; no text or image of those pages is copied.\n"
        "Produced by:   scripts/world-data/build-sf-tree-species.py (" + VERSION + ")\n"
        f"Output sha256: {digest} (sf-tree-species-v1.json)\n\n"
        f"Rows: {len(rows)} for {len(species)} raw names; {len(TAXA)} cited taxa. Rows by source of habit: "
        + ", ".join(f"{k} {v[0]} ({v[1]} trees)" for k, v in sorted(by_from.items())) + ".\n"
        f"Identified trees: {coverage['identifiedTrees']} ({coverage['unidentifiedTrees']} name no taxon). The top 32 raw names cover "
        f"{coverage['top32']['rawNames'] * 100:.1f}% of them, the top 32 rows {coverage['top32']['rows'] * 100:.1f}%.\n"
        "Taxa for a share of the identified trees (rows; raw names): "
        + ", ".join(f"{k} {v['rows']}; {v['rawNames']}" for k, v in coverage["taxaFor"].items()) + ".\n")
    print(f"{len(rows)} rows for {len(species)} names; coverage {json.dumps(coverage['top32'])}; taxa for {json.dumps(coverage['taxaFor'])}")
    print("archetype clamps:", {k: v["crownPerHeight"] for k, v in clamps.items()})
    print("rows by habit source:", by_from)


if __name__ == "__main__":
    main()
