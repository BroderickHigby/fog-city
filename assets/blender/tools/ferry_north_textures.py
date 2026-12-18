"""Generate the north Ferry Building seating and kiosk PBR atlases.

Reads the shared Ferry material bake (licensed stone and concrete scans), plus
the building's circulation survey. The RGB daylight and light plates, grouting,
weathering, glazing, PBR correspondence and display joinery are authored here.
"""
from pathlib import Path
import argparse
import json

import numpy as np
from PIL import Image

from ferry_north_kiosk_textures import bake_kiosk, save_reviewed_plate


def srgb_to_linear(v):
    return np.where(v<.04045,v/12.92,((v+.055)/1.055)**2.4)


def linear_to_srgb(v):
    return np.where(v<.0031308,v*12.92,1.055*v**(1/2.4)-.055)


def rgb_image(values):
    return Image.fromarray(np.rint(255*np.clip(values,0,1)).astype('uint8'))


def bake_seating(south, seating, dest):
    dest.mkdir(parents=True, exist_ok=True)
    start=seating["startX"]
    width=seating["endX"]-start
    back=seating["backDepth"]
    plates={}

    def scan(filename,u,v):
        with Image.open(south/filename) as img:
            # The reviewed bake samples raw 8-bit stone and concrete swatches.
            data=np.asarray(img.convert('RGB'),dtype=np.float32) * np.float32(1/255)
        h,w=data.shape[:2]
        # Blender's historic UV sampling starts at the bottom of the plate.
        return data[h-1-((v*h).astype(int)%h),(u*w).astype(int)%w]

    def record(role,day,night):
        plates[role]=(rgb_image(linear_to_srgb(np.clip(day,0,1))),
                      rgb_image(linear_to_srgb(np.clip(night,0,1))))

    t=np.array([1.0,.89,.74])
    # The apron still sees the sky. Interior paving loses most of that
    # illumination by the back wall; mortar and darker footsteps remain visible.
    iy,ix=np.mgrid[:1280,:640]
    x=width*(ix+.5)/640
    d=(1-(iy+.5)/1280)*(back+.085)-.035
    paving=scan("portico-paving.png",(start+x)/2.65,-(2.1+d)/1.72)
    daylight=.115+.685*np.exp(-np.maximum(0,d)/3.45)
    center=np.exp(-((x-width*.52)/2.17)**4)
    daylight*=.78+.22*center
    path=np.exp(-((x-width*.50+.12*np.sin(d))/.69)**2-(d/9.)**2)
    wear=1+.075*path+.025*np.sin(2.21*x+.84*d)*np.cos(.95*d-.24*x)
    joint=(np.minimum((x/1.52)%1,1-(x/1.52)%1)<.004)|(np.minimum((d/.94)%1,1-(d/.94)%1)<.007)
    color=paving*(daylight*wear*(1-.22*joint))[:,:,None]*np.array([1.0,.94,.87])
    light=.006+.25*np.exp(-((x-width/2)/1.52)**2-((d-1.48)/1.48)**2)
    light+=.21*np.exp(-((x-width/2)/1.83)**2-((d-9.55)/1.50)**2)
    record("floor",color,light[:,:,None]*t)

    # A real scanned stone swatch, with the long returns mapped horizontally
    # along the aisle. The darker splash at the feet stays narrow and irregular.
    iy,ix=np.mgrid[:640,:1536]
    along=(ix+.5)/1536*(back+width)
    height=(1-(iy+.5)/640)*5.84
    d=np.minimum(along,back)
    across=np.maximum(0.,along-back)
    stone=scan("colusa-stone.png",along/2.7,height/2.7)
    foot=np.exp(-np.maximum(0,height-.14-.035*np.sin(2.1*along))/.31)
    shelter=.125+.41*np.exp(-d/3.25)
    rear=along>back
    shelter+=rear*.08*np.exp(-((height-4.1)/1.33)**2-((across-width/2)/2.34)**2)
    # Large dressed blocks turn the corner and stay in scale below eye level.
    row=np.floor(height/.53)
    u=((along+(row%2)*.60)/1.24)%1
    v=(height/.53)%1
    joint=(np.minimum(u,1-u)<.007)|(np.minimum(v,1-v)<.011)
    color=stone*(shelter*(1-.27*foot)*(1-.20*joint))[:,:,None]*np.array([1.0,.90,.77])
    light=.007+.105*np.exp(-((d-1.48)/2.)**2-((height-3.9)/1.8)**2)
    light+=.13*np.exp(-((d-9.55)/1.64)**2-((height-3.75)/1.94)**2)
    light+=rear*.14*np.exp(-((across-width/2)/2.15)**2-((height-2.65)/1.83)**2)
    record("wall",color,light[:,:,None]*t)

    # Broad, dim, non-repeating reflections in the back glazing. They catch
    # the entrance's pale vertical edges and the warm linear fixture at night.
    iy,ix=np.mgrid[:384,:512]
    x=(ix+.5)/512*width
    h=(1-(iy+.5)/384)*5.84
    brightness=.44+.38*np.exp(-((x-4.2-.21*h)/.93)**2)+.11*np.sin(x*2.27+.22*h)
    reflection=.14*np.exp(-((x-.27*h-1.58)/.19)**2)+.055*np.exp(-((x-.13*h-4.26)/.30)**2)
    color=brightness[:,:,None]*np.array([.077,.093,.086])+reflection[:,:,None]*np.array([.41,.34,.26])
    light=.004+.025*np.exp(-((h-2.61)/1.15)**2-((x-3.40)/1.68)**2)
    light+=.070*np.exp(-((h-3.58+.034*x)/.058)**2-((x-3.0)/1.2)**4)
    record("glass",color,light[:,:,None]*t)

    # Eight-pixel replicated borders remain between physically different finishes.
    W,H=2048,1344
    boxes={'floor':(8,8,640,1280),'wall':(672,8,1360,640),'glass':(672,672,512,384)}
    atlases={k:Image.new('RGB',(W,H),v) for k,v in [('day',(90,79,73)),('night',(8,7,5)),('normal',(128,128,255)),('arm',(255,188,0))]}
    normal=Image.open(south/'concrete-normal.png').convert('RGB')
    arm=Image.open(south/'concrete-arm.png').convert('RGB')
    def tile(im,u,v):
        arr=np.asarray(im)
        return arr[np.floor((1-v)*im.height).astype(int)%im.height,np.floor(u*im.width).astype(int)%im.width]
    def insert(key,img,box):
        x,y,w,h=box
        p=np.pad(np.asarray(img),((8,8),(8,8),(0,0)),mode='edge')
        atlases[key].paste(Image.fromarray(p),(x-8,y-8))

    for role,box in boxes.items():
        _,_,w,h=box
        day=plates[role][0].resize((w,h),Image.Resampling.LANCZOS)
        night=plates[role][1].resize((w,h),Image.Resampling.LANCZOS)
        iy,ix=np.mgrid[:h,:w]
        u,v=(ix+.5)/w,1-(iy+.5)/h
        if role=='floor':
            x=u*width
            d=v*(back+.085)-.035
            # Exterior pier shade and foot-traffic discoloration extend over the mouth.
            # Distress follows the real pavement grain; the deep aisle keeps its C2 shade.
            patch=np.exp(-np.maximum(d,0)/2.5)
            shadow=.36+.06*np.sin(x*2.2+.65*d)+.025*np.cos(19*x+23*d)
            grain=tile(normal,(start+x)/2.65,-(2.10+d)/1.72)[:,:,0]/255.-.5
            shade=1-patch*(shadow-.14*grain)
            col=srgb_to_linear(np.asarray(day,dtype=float)/255)
            day=rgb_image(linear_to_srgb(col*shade[:,:,None]*np.array([1.,.987,.971])))
            su,sv=(start+x)/2.65,-(2.10+d)/1.72
            scale=.50
        elif role=='wall':
            along=u*(back+width)
            d=np.minimum(back,along)
            x=np.maximum(0,along-back)
            # Tangent coordinates increase into the gallery and then along the rear wall.
            # A reflected normal X restores the C2 world-metre sampling on the returns.
            su=np.where(along>back,(start+x)/1.8,-(2.1+d)/1.8)
            sv=v*5.84/1.8
            scale=.31
        if role=='glass':
            bump=Image.new('RGB',(w,h),(128,128,255))
            mr=Image.new('RGB',(w,h),(255,59,107))
        else:
            actual=tile(normal,su,sv).astype(float)/255*2-1
            actual[:,:,:2]*=scale
            if role=='wall':
                actual[:,:,0]*=np.where(along>back,1.,-1.)
            elif role=='floor':
                actual[:,:,1]*=-1.
            actual/=np.maximum(.001,np.linalg.norm(actual,axis=2))[:,:,None]
            bump=rgb_image(actual*.5+.5)
            mr=Image.fromarray(tile(arm,su,sv))
        for key,im in [('day',day),('night',night),('normal',bump),('arm',mr)]: insert(key,im,box)
    sizes={"day":(2048,1344),"normal":(1024,672),"arm":(1024,672),"night":(512,336)}
    for name, image in atlases.items():
        size=sizes[name]
        if image.size!=size:
            image=image.resize(size,Image.Resampling.LANCZOS)
        quality={"day":93,"normal":94,"arm":96,"night":97}[name]
        save_reviewed_plate(image,dest/(name+".png"),quality)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("south",type=Path,help="Prepared south arcade material directory")
    parser.add_argument("seating",type=Path,help="North seating survey JSON")
    parser.add_argument("output",type=Path,help="Temporary generated-image directory")
    args=parser.parse_args()
    seating=args.output/"north-seating-atlas"
    bake_seating(args.south,json.loads(args.seating.read_text()),seating)
    bake_kiosk(seating,args.output/"north-kiosk-finish")


if __name__=="__main__":
    main()
