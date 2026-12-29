# Build the reel: python3 -I edit.py <plan.json> <clipsdir> <out.mp4> [wide|vertical]
import json, subprocess, sys, os
# usage: python3 build-reel.py <plan.json> <clips dir> <out.mp4> <wide|vertical> <trailer-x-v4.mp4> <overlay dir> <scratch dir>
plan=json.load(open(sys.argv[1])); clips=sys.argv[2]; out=sys.argv[3]; mode=sys.argv[4]
V4=sys.argv[5]; OV=sys.argv[6]
TMP=os.path.join(sys.argv[7],'seg-'+mode); os.makedirs(TMP,exist_ok=True)
FPS=30
# recorded 16:9 trailer shots ({"src": "file", "path": ..., "in": s}): $SHOTS, else shots/ beside the clips dir
SHOTS=os.environ.get('SHOTS') or os.path.join(os.path.dirname(os.path.abspath(clips)),'shots')
segs=plan['segments']; total_frames=round(plan['montage_end']*FPS)
# frame counts that add up exactly
t=0.0; acc=0; frames=[]
for s in segs:
    t+=s['dur']; f=round(t*FPS)-acc; frames.append(f); acc+=f
scale=(total_frames)/acc
assert abs(acc-total_frames)<=2, (acc,total_frames)
frames[-1]+=total_frames-acc
files=[]
for i,(s,n) in enumerate(zip(segs,frames)):
    o=f'{TMP}/{i:03d}.mp4'; files.append(o)
    if os.path.exists(o) and not plan.get('force'): continue
    if s['src']=='v4': inp=['-ss',str(s['in']),'-i',V4]; native=False
    elif s['src']=='file': inp=['-ss',str(s.get('in',0)),'-i',os.path.join(SHOTS,s['path'])]; native=False
    else:
        path=f"{clips}/{s['src']}.mp4"
        dur=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',path]))
        start=max(0,(dur-n/FPS)/2); inp=['-ss',f'{start:.3f}','-i',path]; native=(mode=='vertical')
    sec=f"{OV}/sec-{s['sec']}.png"; lab=f"{OV}/lab-{s['label']}.png" if s.get('label') else None
    ins=inp+['-i',sec]+(['-i',lab] if lab else [])
    if native:
        g="[0:v]scale=1080:1920:flags=lanczos,setsar=1[v0]"
    else:
        fy=600 if mode=='wide' else 656
        g=(f"[0:v]scale=1920:1080,setsar=1,split[a][b];[a]scale=-2:1920,crop=1080:1920,boxblur=36:2,eq=brightness=-0.10:saturation=1.15[bg];"
           f"[b]scale=1080:608:flags=lanczos[fg];[bg][fg]overlay=0:{fy}[v0]")
    g+=";[v0][1:v]overlay=0:0[v1]"
    last='v1'
    if lab:
        ly = 1138 if mode=='wide' else (1194 if not native else 1180)
        g+=f";[v1][2:v]overlay=0:{ly}[v2]"; last='v2'
    g+=f";[{last}]fps={FPS},format=yuv420p[v]"
    cmd=['ffmpeg','-v','error','-y']+ins+['-filter_complex',g,'-map','[v]','-frames:v',str(n),'-an','-c:v','libx264','-crf','14','-preset','medium','-r',str(FPS),o]
    subprocess.run(cmd,check=True)
# end card
o=f'{TMP}/end.mp4'; files.append(o)
ec=plan['endcard']
ein=['-ss',str(ec['in']),'-i',V4,'-i',f"{OV}/sec-{ec['sec']}.png"]
fy=600 if mode=='wide' else 656
g=(f"color=c=0x0d0a1e:s=1080x1920:r={FPS}[bg];[0:v]setsar=1,scale=1080:608:flags=lanczos[fg];[bg][fg]overlay=0:{fy}:shortest=1[v0];[v0][1:v]overlay=0:0,fps={FPS},format=yuv420p[v]")
nend=round(ec['dur']*FPS)
subprocess.run(['ffmpeg','-v','error','-y']+ein+['-filter_complex',g,'-map','[v]','-frames:v',str(nend),'-an','-c:v','libx264','-crf','14','-r',str(FPS),o],check=True)
lst=f'{TMP}/list.txt'; open(lst,'w').write(''.join(f"file '{os.path.abspath(f)}'\n" for f in files))
au=plan['audio']
subprocess.run(['ffmpeg','-v','error','-y','-f','concat','-safe','0','-i',lst,'-ss',str(au['in']),'-t',str(au['dur']),'-i',V4,
  '-map','0:v','-map','1:a','-c:v','libx264','-crf','17','-preset','slow','-profile:v','high','-pix_fmt','yuv420p','-movflags','+faststart',
  '-af',f"afade=t=out:st={au['dur']-0.6}:d=0.6",'-c:a','aac','-b:a','192k','-shortest',out],check=True)
print('wrote',out, (acc+nend)/FPS,'s')
