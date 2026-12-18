"""Bake the paired Ferry kiosk's scanned walkway, counter, joinery and local light."""
import numpy as np
from PIL import Image


def save_reviewed_plate(image, path, quality):
    """Preserve the original authored sampling of these materials in a lossless PNG.

    DCT quantization is part of the reviewed finish. All pixels come from the
    procedural bake; the intermediate codec buffer never enters the asset tree.
    """
    from io import BytesIO
    with BytesIO() as buffer:
        image.save(buffer, format="JPEG", quality=quality, subsampling=0, optimize=True)
        buffer.seek(0)
        with Image.open(buffer) as decoded:
            decoded.save(path, format="PNG", compress_level=7)


def bake_kiosk(base, out):
    """Use the approved seating atlas and protect the sidewalk's data-map registration."""
    out.mkdir(parents=True, exist_ok=True)
    size = (1536, 1024)
    backgrounds = {'day': (45, 39, 33), 'arm': (255, 165, 8), 'normal': (128, 128, 255), 'night': (0, 0, 0)}
    atlas = {name: Image.new('RGB', size, value) for name, value in backgrounds.items()}
    rng = np.random.default_rng(23862)


    def plate(region, maps):
        left, top, width, height = region
        for name, rgb in maps.items():
            rgb = np.broadcast_to(rgb, (height, width, 3))
            padded = np.pad(np.clip(rgb, 0, 255).astype('uint8'), ((6, 6), (6, 6), (0, 0)), mode='edge')
            atlas[name].paste(Image.fromarray(padded), (left-6, top-6))


    def uv(width, height):
        j, i = np.mgrid[:height, :width]
        return (i+.5)/width, 1-(j+.5)/height


    def relief(surface, strength):
        dy, dx = np.gradient(surface)
        return np.stack((128-dx*strength, 128+dy*strength, np.full_like(dx, 252)), axis=2)


    def grain(x, y):
        return (.47*np.sin(9*x+2.7*y)*np.cos(7*y-1.3*x)+.25*np.sin(29*x+21*y)
                +.13*np.cos(76*x-59*y)+.16*rng.normal(size=x.shape))


    def warm(level):
        return level[..., None]*[1, .82, .60]


    # Retain the seventh-bay survey texture, scale, normal and roughness. Shade
    # the paired bays' floor near the raised plinths and under the actual stall.
    r = (8, 8, 640, 1008)
    u, v = uv(*r[2:])
    x, d = 5.921667*u, -.035+11.135*v
    near_pier = np.exp(-(np.maximum(0, np.minimum(x, 5.921667-x)-.87)/.44)**2
                       -(np.maximum(0, d-.83)/.68)**2)
    edge = np.clip(d/4.8, 0, 1)
    shelter = .92-.28*edge-.24*near_pier-.045*np.exp(-((d-4.8)/.38)**2)
    floor = {}
    for name in atlas:
        original = Image.open(base/(name+'.png')).convert('RGB')
        # The former atlas shares normalized UVs across full-size diffuse,
        # half-size normal/roughness and quarter-size emissive images.
        sx, sy = original.width/2048, original.height/1344
        crop = tuple(round(p*scale) for p, scale in zip((8, 8, 648, 1288), (sx, sy, sx, sy)))
        source = original.crop(crop).resize(r[2:], Image.Resampling.LANCZOS)
        values = np.asarray(source, dtype=float)
        if name=='day':
            values *= shelter[..., None]*[1, .985, .964]
        if name=='night':
            values *= (.73-.12*edge)[..., None]
        floor[name] = values
    plate(r, floor)

    # The building survey shows narrow framed metal joinery and pale service
    # edges. Rolled bronze finish, rubbed panel centres, screws and a kicked base.
    r = (664, 8, 864, 266)
    u, v = uv(*r[2:])
    x, h = 9.28*u, -.08+1.51*v
    n = grain(x, h)
    pitch = 1.13
    bay = np.floor((x+.16)/pitch)
    offset = np.mod(x+.16, pitch)
    joint = np.minimum(offset, pitch-offset)
    seam = np.exp(-(joint/.009)**2)
    bead = np.exp(-((joint-.025)/.010)**2)
    weather = np.exp(-((h-.43)/.18)**2)
    rub = np.sin(np.pi*np.clip(joint/.56, 0, 1))**2*np.exp(-((h-.95)/.42)**2)
    metal = 3.2*n + 5*rub - 12*seam + 7*bead + 2.2*np.sin(7*bay)
    screws = (np.minimum(abs(offset-.05),abs(offset-(pitch-.05)))<.008)&((abs(h-.63)<.010)|(abs(h-1.33)<.010))
    metal -= 13*screws
    day = np.array([65, 59, 50])+metal[...,None]-weather[...,None]*[9,8,5]
    rough = 164+12*weather+6*n-12*rub
    mr = np.stack((np.full_like(h, 255),rough,142+9*bead-28*weather),axis=2)
    lit = (6+13*np.exp(-((x-6.65)/2.25)**4)*np.exp(-((h-1.30)/.50)**2))*(1-.65*seam)
    plate(r, {'day':day,'night':warm(lit),'arm':mr,'normal':relief(4*bead-4*seam+n*.11,6)})

    # Smoked, matte glazed tiles behind the two shelves. Small downlights strike
    # separate patches and fall away before the upper framing; the surface stays dark.
    r = (664, 290, 480, 312)
    u, v = uv(*r[2:])
    x, h = 2.79*u, 1.42+1.75*v
    row=np.floor(h/.16)
    ux=np.mod(x/.31+np.mod(row,2)*.5,1)
    vy=np.mod(h/.16,1)
    groove=np.minimum(np.minimum(ux,1-ux)*.31,np.minimum(vy,1-vy)*.16)
    joint=np.exp(-(groove/.005)**2)
    n=grain(x,h)
    patch=2*np.sin(np.floor(x/.31+np.mod(row,2)*.5)*8+row*4.4)
    glaze=37+4*n+patch-8*joint
    day=glaze[...,None]+[6,4,1]
    lit=np.full_like(x,5.)
    for cx,cy,sx,sy,power in ((.62,1.86,.48,.21,43),(1.85,2.45,.53,.23,38),(.31,2.39,.45,.15,24)):
        lit+=power*np.exp(-((x-cx)/sx)**2-((h-cy)/sy)**2)
    lit*=1-.38*joint
    mr=np.stack((np.full_like(h,255),137+34*joint+4*n,np.full_like(h,12)),axis=2)
    plate(r,{'day':day,'night':warm(lit),'arm':mr,'normal':relief(-joint+.13*n,12)})

    # Brushed work steel. The balcony shelf noses stay readable in grazing light,
    # with light falling off towards the public side and the ends of the ledge.
    r=(1160,290,368,312)
    u,v=uv(*r[2:])
    x=u*4.8
    n=grain(x,v)
    brush=2*np.sin(v*1840)+1.4*rng.normal(size=x.shape)
    light=(35+57*np.exp(-((x-1.4)/.69)**2)+37*np.exp(-((x-3.15)/.60)**2))*(.73+.27*v)
    day=np.array([145,143,128])+(brush+2.7*n)[...,None]
    mr=np.stack((np.full_like(v,255),116+6*n+brush,111+3*n),axis=2)
    plate(r,{'day':day,'night':warm(light),'arm':mr,'normal':relief(.08*brush+.09*n,5)})

    # Six small material plates keep the existing merchandise silhouettes, labels
    # and finishes while giving their fronts bounced light from the work shelf.
    base_colors=((188,174,141),(137,94,58),(93,60,33),(153,142,105),(123,91,56),(197,177,128))
    light_levels=(128,69,59,105,85,121)
    roughness=(94,138,63,87,170,177)
    metals=(18,3,55,130,4,3)
    for i,(base_color,lum) in enumerate(zip(base_colors,light_levels)):
        r=(664+(i%3)*286,622+(i//3)*188,270,172)
        u,v=uv(*r[2:])
        n=grain(u,v)
        shoulder=.63+.27*np.exp(-((u-.35)/.37)**2)+.09*v
        value=(shoulder*lum)*(1+.02*n)
        plate(r,{'day':np.array(base_color)+(n*2)[...,None],'night':warm(value),
                 'arm':(255,roughness[i],metals[i]),'normal':(128,128,255)})

    for name, picture in atlas.items():
        save_reviewed_plate(picture,out/('pair-'+name+'.png'),90 if name == 'day' else 86)
