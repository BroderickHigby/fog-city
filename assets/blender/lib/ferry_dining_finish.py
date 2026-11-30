"""Original brushed zinc, timber, and clipped myrtle finishes for the north terrace."""
import math
import struct
import zlib

import numpy as np


def texture():
    rng=np.random.default_rng(948)
    image=np.full((512,512,3),255,dtype=np.uint8)
    h,w=502,246
    yy,xx=np.mgrid[:h,:w]
    broad=.55*np.sin(xx/33+np.sin(yy/22))+.45*np.cos(yy/37-xx/52)
    leaves=np.clip(np.array([35,50,27])+broad[:,:,None]*np.array([9,12,7]),0,255).astype('uint8')
    # Individual leaves overlap in shaded groups. Their tapered blades and
    # off-center midribs remain visible close to the planter at walking height.
    for i in range(10000):
        x=rng.uniform(0,w);y=rng.uniform(0,h)
        angle=rng.uniform(0,math.tau)
        length=rng.uniform(2.3,6.9);width=length*rng.uniform(.28,.52)
        xmin=max(0,int(x-length)-1);xmax=min(w,int(x+length)+2)
        ymin=max(0,int(y-length)-1);ymax=min(h,int(y+length)+2)
        dx=xx[ymin:ymax,xmin:xmax]-x;dy=yy[ymin:ymax,xmin:xmax]-y
        u=(dx*math.cos(angle)+dy*math.sin(angle))/length
        v=(-dx*math.sin(angle)+dy*math.cos(angle))/width
        shape=np.maximum(0,1-np.abs(u)**1.45)
        mask=np.abs(v)<shape
        brightness=rng.uniform(.68,1.15)+.14*broad[int(y),int(x)]
        base=np.array([66,88,44])*brightness+rng.uniform(-4,4,3)
        rib=.18*np.exp(-((v-.12*u)/.16)**2)
        tone=1+.12*(v>0)+rib-.10*np.abs(u)
        local=leaves[ymin:ymax,xmin:xmax]
        local[mask]=np.clip(base*tone[mask,None],0,255).astype('uint8')
    image[4:4+h,4:4+w]=leaves
    n=244
    y,x=np.mgrid[:n,:n]
    wave=x+2.6*np.sin(y/73+x/20)+.55*np.sin(y/11+x/37)
    grain=4.2*np.sin(wave*1.40)+1.9*np.sin(wave*4.1)+2.8*np.sin(wave*.19)
    weather=1.5*np.sin(y/35)+rng.normal(0,1.4,(n,n))
    timber=np.array([169,126,86])+((grain+weather)[:,:,None])*[1.,.84,.60]
    image[4:248,260:504]=np.clip(timber,0,255).astype('uint8')
    mineral=3*np.sin(x/19+y/9)*np.cos(y/11)+rng.normal(0,3.1,(n,n))
    shoe=np.maximum(0,(y/n-.72)/.28)**2
    band=12*np.exp(-((y-39)/1.7)**2)-12*np.exp(-((y-41)/1.35)**2)
    zinc=np.array([166,169,163])+((mineral-23*shoe+band)[:,:,None])*[.91,1.,.96]
    image[260:504,260:504]=np.clip(zinc,0,255).astype('uint8')
    def block(tag,data):
        return struct.pack('>I',len(data))+tag+data+struct.pack('>I',zlib.crc32(tag+data))
    rows=b''.join(bytes([0])+r.tobytes() for r in image)
    return (b'\x89PNG\r\n\x1a\n'+block(b'IHDR',struct.pack('>IIBBBBB',512,512,8,2,0,0,0))
            +block(b'IDAT',zlib.compress(rows,9))+block(b'IEND',b''))


# UVs are mapped after Blender export, in glTF (downward image-v) convention.
# The broad white swatch is deliberately outside all three plates.
def coordinates(name,uv):
    plates={"dining_myrtle":(5,5,243,500),"dining_oiled_oak":(262,6,240,240),
            "dining_galvanized_tub":(262,262,240,240)}
    if name not in plates:
        return np.broadcast_to([.986,.019],(len(uv),2))
    x,y,w,h=plates[name]
    return (np.clip(uv,0,1)*[w,h]+[x,y])/512
