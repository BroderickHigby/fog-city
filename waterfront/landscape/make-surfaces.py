"""Cut only open ground out of the USDA NAIP images. See SOURCES.md."""
from hashlib import sha256
from pathlib import Path
import json
import math
import sys
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance

source = Path(sys.argv[1])
destination = Path(__file__).resolve().parent
# Edge softness of the cut, as a Gaussian radius in metres. A wider edge let the city's flat
# park ground show through for about 13 m inside every outline.
BLUR_M = 1.5
# The outlines use a north-up 860-pixel-wide proof at its original aspect.
# They follow the airfield, restored wetland, beach, paths and two public lawns.
areas = {
    'west': [
        ('meadow', [(47,274),(94,286),(146,299),(207,306),(269,306),(337,299),(352,306),(363,319),(366,346),(349,366),(342,380),(331,386),(316,387),(245,378),(175,367),(102,356),(70,347),(55,335),(51,319)]),
        ('wetland', [(346,298),(390,291),(445,279),(502,272),(555,261),(591,257),(601,263),(598,285),(609,302),(603,312),(554,322),(499,331),(444,340),(404,348),(372,354),(369,332),(360,310)]),
        ('sand', [(18,180),(47,190),(70,199),(99,218),(131,237),(170,251),(214,267),(246,277),(269,273),(303,266),(343,262),(388,256),(436,247),(475,238),(501,235),(547,222),(590,209),(605,207),(598,224),(594,245),(557,256),(499,265),(444,277),(391,287),(338,296),(278,302),(213,303),(169,300),(121,290),(86,278),(72,263),(111,273),(118,262),(78,242),(49,221)]),
        ('sand', [(611,230),(634,216),(655,202),(677,199),(708,200),(732,204),(773,198),(807,192),(837,188),(851,194),(829,206),(779,216),(728,225),(682,233),(650,241),(620,251),(610,256)]),
        ('meadow', [(626,263),(655,253),(674,253),(670,278),(655,297),(636,302),(613,307),(607,293),(611,280)]),
    ],
    'marina': [
        ('meadow', [(295,218),(566,177),(572,205),(554,213),(302,253)]),
        ('meadow', [(14,234),(47,226),(55,291),(20,298),(14,287)]),
        ('meadow', [(598,227),(642,218),(650,259),(650,274),(637,269),(615,249)]),
    ]
}
# Outlines in Fog City metres (+x east, +z south), traced on the full-resolution image.
# The roadside strip at the end of Mason St runs between Mason St and the marsh. It starts 6 m
# from the DataSF centreline, under the drawn 2.35 m sidewalk, and meets the traced wetland 1 m
# inside its southern edge, where the shrubs and grasses give way to the mud of the marsh. The
# photograph decides where grass grows inside it. The optional third item gives the grass
# height range in metres (the default is a mown lawn).
world_areas = {
    'west': [
        ('meadow', [(-5346,-972.5),(-5361,-970),(-5401,-962.75),(-5441,-956.5),(-5481,-950),(-5521,-943.5),(-5561,-937.25),(-5601,-930.75),(-5636,-925.25),(-5661,-921.25),(-5701,-914.75),(-5741,-908.5),(-5773,-903.25),(-5801.5,-898.5),(-5822,-893),(-5841,-885),(-5843.5,-903.25),(-5772,-916),(-5684.25,-934),(-5563.5,-953.5),(-5442.75,-973),(-5340,-994.5)], [0.22, 0.5]),
    ],
}
# Ground shown from the photograph without a driving material or grass: the parking lot,
# plazas, planting beds and lawns south of Mason St at Crissy Field. It starts 6 m south of
# the centreline. Without it the city's park tint drew this ground as uniform lawn.
cover = {
    'west': [
        [(-5339,-961.5),(-5359,-958.25),(-5399,-951),(-5449,-943),(-5499,-935),(-5549,-927),(-5599,-919),(-5634,-913.25),(-5679,-906.25),(-5719,-899.75),(-5771,-891.5),(-5798.5,-886.75),(-5800,-840),(-5340,-840)],
    ],
}
def local(wmx, wmy):
    radius=6378137
    lon=math.degrees(wmx/radius)
    lat=math.degrees(math.atan(math.sinh(wmy/radius)))
    return [(lon+122.3937)*88075.7734,(37.7955-lat)*110992.5853]
manifest=[]
for name,regions in areas.items():
    data=(source/(name+'.jpg')).read_bytes()
    metadata=json.loads((source/(name+'.json')).read_text())
    if sha256(data).hexdigest()!=metadata['sha256']:
        raise ValueError('The image does not match its source manifest')
    extent=metadata['mapResponse']['extent']
    left,top=local(extent['xmin'],extent['ymax'])
    right,bottom=local(extent['xmax'],extent['ymin'])
    with Image.open(source/(name+'.jpg')) as photo:
        width,height=photo.size
        scale=width/860
        pixel=lambda x,z:(round((x-left)/(right-left)*width,2),round((z-top)/(bottom-top)*height,2))
        alpha=Image.new('L',photo.size,0)
        draw=ImageDraw.Draw(alpha)
        world=[]
        for kind,poly in regions:
            xy=[(round(x*scale),round(y*scale)) for x,y in poly]
            draw.polygon(xy,fill=255)
            world.append({'kind':kind,'ring':[[round(left+(right-left)*x/width,2),round(top+(bottom-top)*y/height,2)] for x,y in xy]})
        for kind,ring,*grass in world_areas.get(name,[]):
            draw.polygon([pixel(x,z) for x,z in ring],fill=255)
            area={'kind':kind,'ring':[[x,z] for x,z in ring]}
            if grass:area['grass']=grass[0]
            world.append(area)
        for ring in cover.get(name,[]):
            draw.polygon([pixel(x,z) for x,z in ring],fill=255)
        alpha=alpha.filter(ImageFilter.GaussianBlur(BLUR_M*width/(right-left)))
        crop=alpha.getbbox()
        textured=ImageEnhance.Color(photo.convert('RGB')).enhance(1.10)
        textured.putalpha(alpha)
        tile=textured.crop(crop)
        # Keep the source's 0.75 m pixels; WebGL textures stay within 4096 pixels.
        tile.thumbnail((4096,4096),Image.Resampling.LANCZOS)
        tile.save(destination/(name+'.webp'),quality=86,method=6,exact=True)
        x0=left+(right-left)*crop[0]/width
        x1=left+(right-left)*crop[2]/width
        z0=top+(bottom-top)*crop[1]/height
        z1=top+(bottom-top)*crop[3]/height
        site={'id':name,'bounds':[round(n,3) for n in (x0,z0,x1,z1)],'areas':world}
        if name in cover:site['cover']=[[[x,z] for x,z in ring] for ring in cover[name]]
        manifest.append(site)
(destination/'surfaces.json').write_text(json.dumps(manifest, separators=(',',':'))+'\n')
