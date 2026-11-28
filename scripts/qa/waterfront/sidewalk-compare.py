"""Compare frozen citywide sidewalk poses. Use Python 3 with Pillow and numpy."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

def read(path):
    return json.loads(path.read_bytes())

def digest(path):
    return sha256(path.read_bytes()).hexdigest()

def font(size):
    for path in ["/System/Library/Fonts/Supplemental/Arial.ttf","DejaVuSans.ttf"]:
        try:
            return ImageFont.truetype(path,size)
        except OSError:
            pass
    return ImageFont.load_default()

def mask_for(view, polygons, size):
    mask = Image.new("L", size)
    draw = ImageDraw.Draw(mask)
    for polygon in polygons.get(view["id"], []):
        draw.polygon([tuple(p) for p in polygon], fill=255)
    if view["site"] == "pier39":
        box=next(iter(view["regions"].values()))
        draw.rectangle(tuple(int(v*size[i%2]) for i,v in enumerate(box)),fill=255)
    if not mask.getbbox():
        raise ValueError("No pavement mask for "+view["id"])
    return mask.filter(ImageFilter.MinFilter(3))

def contrast(img, selected):
    # Mean horizontal and vertical absolute luminance gradients within the same surface.
    data=np.asarray(img.convert("L"),dtype=float)
    valid_x=selected[:,1:] & selected[:,:-1]; valid_y=selected[1:] & selected[:-1]
    dx=np.abs(np.diff(data,axis=1))[valid_x];dy=np.abs(np.diff(data,axis=0))[valid_y]
    return round(float((dx.sum()+dy.sum())/(dx.size+dy.size)),3)

def comparison(root,after,report):
    cameras=read(root/"cameras.json"); polys=read(root/"pavement-masks.json")
    sides=[root/"before",after]
    manifests=[read(s/"capture.json") for s in sides]
    for m in manifests:
        if m["recipe"] != digest(root/"cameras.json"):
            raise ValueError("Camera recipe changed")
    records=[]; thumbs=[]
    for view in cameras:
        key=view["id"]; images=[];timings=[];metadata=[]
        for side,manifest in zip(sides,manifests):
            p=side/(key+".png");v=manifest["views"][key]
            if not (v["requestedPose"]==view["pose"] and digest(p)==v["pngSha256"]):
                raise ValueError("Pose or image digest changed for "+key)
            im=Image.open(p).convert("RGB");images.append(im)
            timings.append(v["frameMs"]);metadata.append([v["draws"],v["triangles"]])
        selected=np.asarray(mask_for(view,polys,images[0].size))>0
        old,new=[np.asarray(im,dtype=np.int16) for im in images]
        rgb=np.abs(old-new).max(axis=2)[selected]
        lumas=[np.asarray(im.convert("L"),dtype=float)[selected] for im in images]
        records.append(dict(id=key,site=view["site"],pixels=int(rgb.size),
            medianLumaBeforeAfter=[round(float(np.median(a)),2) for a in lumas],
            meanLumaBeforeAfter=[round(float(a.mean()),2) for a in lumas],
            meanAbsoluteChannelMax=round(float(rgb.mean()),3),
            changedByAtLeast4=round(float((rgb>=4).mean()),4),
            fineContrastBeforeAfter=[contrast(im,selected) for im in images],
            drawCountsBeforeAfter=metadata, frameMsBeforeAfter=timings))
        if view["type"] in ("curb","protected-plaza"):
            # Keep the identical projection and scale for both copies on each row.
            thumbs.append((view,images))
    report.mkdir(parents=True,exist_ok=True)
    for name,rows in [('ordinary',thumbs[:6]),('special',thumbs[6:])]:
        sheet=Image.new("RGB",(1100,len(rows)*200+36),'#14232a');d=ImageDraw.Draw(sheet)
        d.text((8,8),"Baseline",font=font(18),fill="white")
        d.text((555,8),"Candidate",font=font(18),fill="white")
        for row,(view,ims) in enumerate(rows):
            y=36+row*200
            for col,im in enumerate(ims):
                # Dashboard references are captured at 1120x660. This lower middle crop
                # preserves curb, road and rear edge at normal display magnification.
                im=im.crop((260,250,1060,556)).resize((515,174),Image.Resampling.LANCZOS)
                sheet.paste(im,(col*550+8,y))
            d.text((8,y+175),view.get("label",view["id"]),font=font(15),fill="white")
        sheet.save(report/(name+".jpg"),quality=92)
    result=dict(entries=[m["entry"] for m in manifests],cameraRecipe=manifests[0]["recipe"],views=len(records),
        measurement="Inside projected raised sidewalk top, with inset edges; two Pier 39 image regions selected in its existing protected recipe. Foreground occlusion can appear within a projected mask. Luminance differences establish change, not automatic visual quality.",records=records)
    (report/"metrics.json").write_text(json.dumps(result,indent=2)+'\n')

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("survey",type=Path);p.add_argument("after",type=Path);p.add_argument("report",type=Path);a=p.parse_args()
    comparison(a.survey,a.after,a.report)
