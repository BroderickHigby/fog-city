#!/usr/bin/env python3
"""Measure a built Fog City site in stock macOS Safari via the W3C WebDriver protocol.
Run only on a hosted macOS VM with Safari automation enabled. Standard library only.
The test uses the public build's ordinary readiness policy, starts at the Wharf, and
collects measured HUD motion and a 45 degree moving turn. See proof.json for limits.
"""
import argparse
import base64
from collections import deque
import functools
import hashlib
import http.server
import json
import os
import platform
import re
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

# Installed before the game module so first movement is measured relative to navigation.
# The input follows the same window event handlers as a normal drive. Do not request ?perf.
PROBE = r"""(() => {
  const report = window.__fcHostedProof = {
    page: location.pathname + location.search, userAgent: navigator.userAgent,
    viewport: [innerWidth,innerHeight], devicePixelRatio, errors: [], hidden: false,
    timing: {}, state: "starting", input: "DOM click and W/D through normal game handlers"
  };
  const t = report.timing, frames = [], movingFrames = [];
  let last, lastMoving=false, inputHeading, start, pressingGas=false, pressingSteer=false;
  function key(k,down){window.dispatchEvent(new KeyboardEvent(down?"keydown":"keyup",{key:k,code:"Key"+k.toUpperCase(),bubbles:true,cancelable:true}));}
  function stats(a){if(!a.length)return null;const sorted=[...a].sort((x,y)=>x-y);return {frames:a.length,p95Ms:Math.round(sorted[Math.ceil(.95*a.length)-1]),worstMs:Math.round(sorted.at(-1)),over100:a.filter(x=>x>100).length};}
  function quality(){const q=window.__airPerf?.info?.();return q?{level:q.level,source:q.source,step:q.step,pixelRatio:q.pixelRatio,watching:q.watching}:null;}
  function gpu(){const canvas=document.querySelector('#world canvas');if(!canvas)return null;
    const gl=canvas.getContext('webgl2')||canvas.getContext('webgl');if(!gl)return null;
    const dbg=gl.getExtension('WEBGL_debug_renderer_info');
    return {vendor:gl.getParameter(gl.VENDOR),renderer:gl.getParameter(gl.RENDERER),
      unmaskedVendor:dbg?gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL):null,
      unmaskedRenderer:dbg?gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL):null,version:gl.getParameter(gl.VERSION)};
  }
  // Read the game canvas only after the game attaches its initialized WebGL renderer.
  // Events reach the same-origin fixture server even if a WebDriver JS read times out.
  let rafCount=0, lastRaf=null, worstRaf=0, seq=0, timer;
  function publish(kind){
    const now=performance.now(), canvas=document.querySelector('#world canvas');
    if(canvas && !report.gpu)try{report.gpu=gpu();}catch(e){report.gpuWarning=String(e).slice(0,160);}
    const q=window.__airPerf?.info?.(), r=q?.ready, ds=r?.driveStart;
    report.progress={seq:++seq,kind,ms:Math.round(now),rafCount,lastRafMs:lastRaf,
      gapSinceRafMs:lastRaf===null?null:Math.round(now-lastRaf),worstRafMs:worstRaf,
      documentState:document.readyState,canvas:canvas?[canvas.width,canvas.height]:null,
      status:document.getElementById('load-status')?.textContent?.trim()?.slice(0,220),
      driveButton:document.getElementById('drive')?.textContent?.trim()?.slice(0,90),
      driveDisabled:document.getElementById('drive')?.disabled??null,
      recovery:document.querySelector('#game-recovery')?.open?document.getElementById('recovery-message')?.textContent:null,
      ready:r?{cityReady:r.cityReady,waitingFor:r.waitingFor,hold:r.hold,driveReason:ds?.reason,draws:ds?.draws,
        driveReady:ds?.ready,landmarksWaiting:r.landmarkLoads?.waiting,landmarksActive:r.landmarkLoads?.active}:null};
    if(navigator.sendBeacon)navigator.sendBeacon('/__hosted-progress',JSON.stringify(report));
  }
  function garage(){const scene=window.__fcHostedScene;if(!scene)return {checked:false};
    const obj=scene.getObjectByName('landmark:pier39-garage'); let visible=!!obj;
    for(let p=obj;p;p=p.parent) if(!p.visible)visible=false;
    return {checked:true,attached:!!obj?.parent,visibleFlags:visible,pixelOcclusion:"not measured"};}
  function finish(reason){
    if(report.done)return;
    if(pressingSteer)key("d",false);if(pressingGas)key("w",false);
    report.done=true;report.reason=reason;report.qualityEnd=quality();report.cornerFrames=stats(frames);report.movingCornerFrames=stats(movingFrames);
    report.endMs=Math.round(performance.now());clearInterval(timer);publish("finished");
  }
  document.addEventListener("visibilitychange",()=>{if(document.hidden){report.hidden=true;finish("page became hidden");}});
  function error(msg){if(report.errors.length<12)report.errors.push(String(msg).slice(0,240));publish("error");}
  addEventListener("error",e=>{if(e.target===window || e.message)error(e.message||e.type);});
  document.addEventListener("webglcontextlost",()=>error("webglcontextlost"),true);
  addEventListener("unhandledrejection",e=>error(e.reason));
  function frame(now){if(report.done)return;
    rafCount++;if(lastRaf!==null)worstRaf=Math.max(worstRaf,Math.round(now-lastRaf));lastRaf=Math.round(now);
    const mph=+(document.getElementById('speed')?.textContent)||0, car=window.__fcHostedCar?.(), driver=document.getElementById('hud');
    const carSpeed=car?Math.hypot(car.speed,car.lateral):0, moving=carSpeed>=1.34;
    if(report.state==='starting'){const b=document.getElementById('drive'); if(b && !b.disabled) {
      t.buttonEnabledMs=Math.round(now);report.qualityStart=quality();report.state='waiting for driver';publish('before drive click');b.click();publish('after drive click');}}
    if(report.state==='waiting for driver' && driver && !driver.hidden && car) {
      t.driverMs=Math.round(now);start={x:car.x,z:car.z,heading:car.heading};report.startPose=start;
      report.garageAtUnlock=garage();report.state='driving';key('w',true);pressingGas=true;publish('gas');}
    if(report.state==='driving' && car){
      if(!t.firstMotionMs && mph>0 && Math.hypot(car.x-start.x,car.z-start.z)>=.15) {
        t.firstMotionMs=Math.round(now);report.firstHudMph=mph;report.startArea=document.getElementById('place')?.textContent;
        report.weather=document.getElementById('weather')?.value;}
      if(t.firstMotionMs && Math.hypot(car.x-start.x,car.z-start.z)>=25 && moving){
        t.steerMs=Math.round(now);inputHeading=car.heading;report.turnStart={x:car.x,z:car.z};
        report.state='steering';key('d',true);pressingSteer=true;publish('steer');}}
    else if(report.state==='steering' && car){
      if(last!=null){frames.push(now-last);if(moving&&lastMoving)movingFrames.push(now-last);}
      const d=car.heading-inputHeading;report.cornerDegrees=Math.abs(Math.atan2(Math.sin(d),Math.cos(d))*180/Math.PI);
      report.turnDistanceM=Math.hypot(car.x-report.turnStart.x,car.z-report.turnStart.z);
      if(report.cornerDegrees>=45 && report.turnDistanceM>=3 && moving) {t.cornerDoneMs=Math.round(now);finish("completed moving turn");return;}
      if(now-t.steerMs>20000){finish("turn stalled in traffic or failed to reach 45 degrees");return;}}
    if(document.querySelector('#game-recovery')?.open){finish("recovery dialog opened");return;}
    last=now;lastMoving=moving;requestAnimationFrame(frame);
  }
  // The game appends its initialized renderer before awaiting the startup assets.
  const observeCanvas=new MutationObserver(()=>{if(document.querySelector('#world canvas')){
    observeCanvas.disconnect();publish("game canvas attached");}});
  observeCanvas.observe(document,{subtree:true,childList:true});
  publish("installed");timer=setInterval(()=>publish("heartbeat"),1000);requestAnimationFrame(frame);
})();"""

def command(args):
    try:
        r = subprocess.run(args, capture_output=True, text=True, timeout=8, check=True)
        return r.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return None

def fixture(site):
    game, = (site / 'assets').glob('game-*.js')
    raw = game.read_bytes()
    # Only the random fallback start becomes wharf. No quality setting, URL flag, or
    # readiness condition changes. Capture real chassis pose from the module's closure.
    patched, a = re.subn(rb'(\.get\(`view`\)\?\?\(\w+\?`race-corners`:)(?:null)(\))',
                         rb'\1`wharf`\2',raw)
    def pose(m):
        car=m.group(3); return (m.group(1)+b'(window.__fcHostedCar=()=>({x:'+car+b'.x,z:'+car+b'.z,heading:'+car+
            b'.heading,speed:'+car+b'.speed,lateral:'+car+b'.lateral}),'+m.group(2)+b'),')
    patched, b = re.subn(rb'(\w+=)(\w+\.nearest\((\w+)\.x,\3\.z\)),(?=\w+=\w+\.find\(\w+=>\w+\.id===\w+\.get\(`cab`\)\))',pose,patched)
    if (a,b)!=(1,1): raise ValueError(f'Cannot uniquely locate Wharf spawn and car observer ({a}, {b}). Refusing a mislabeled test.')
    # Optional. An absent anchor is reported as unchecked, never as a visible garage.
    capture = rb'try\{(\w+)\.render\((\w+),(\w+)\)\}finally\{(?=[^{}]{0,65}__fcDriveStartHeld)'
    scene_count=len(re.findall(capture,patched))
    if scene_count==1:
        patched=re.sub(capture,rb'try{window.__fcHostedScene??=\2;\1.render(\2,\3)}finally{',patched)
    raw_page=(site/'index.html').read_bytes()
    if raw_page.count(b'</head>')!=1:raise ValueError('Missing unique HTML head')
    page=raw_page.replace(b'</head>',b'<script src="/__hosted-drive.js"></script></head>')
    return {'/':(page,'text/html'),'/index.html':(page,'text/html'),'/__hosted-drive.js':(PROBE.encode(),'text/javascript'),
            '/assets/'+game.name:(patched,'text/javascript')}, {
            'wharfPin':'Only the fallback random area is replaced by wharf. URL is query-free on entry.',
            'stockBundleSHA256':hashlib.sha256(raw).hexdigest(),'fixtureBundleSHA256':hashlib.sha256(patched).hexdigest(),
            'sceneObserver':scene_count==1,'contentEncoding':'uncompressed local HTTP on hosted VM; not production WAN timing',
            'release':json.loads((site/'release.json').read_text()) if (site/'release.json').is_file() else None}

class Progress:
    """Keep the newest JS observation and the bounded timeline of server arrivals."""
    def __init__(self):
        self.started=time.monotonic();self.lock=threading.Lock()
        self.last=None;self.arrival=None;self.timeline=deque(maxlen=300)
    def record(self,r):
        progress=r.get('progress') if isinstance(r,dict) else None
        if not isinstance(progress,dict) or type(progress.get('seq')) is not int:return False
        with self.lock:
            if self.last and self.last['progress']['seq']>=progress['seq']:return True
            self.last=r;self.arrival=time.monotonic()
            self.timeline.append({'receivedMs':round((self.arrival-self.started)*1000),'state':r.get('state'),**progress})
        return True
    def read(self):
        with self.lock:return self.last,self.arrival,list(self.timeline)

class Static(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_POST(self):
        expected=f'http://127.0.0.1:{self.server.server_port}'
        origin=self.headers.get('Origin')
        same_origin=origin==expected if origin else self.headers.get('Referer','').startswith(expected+'/')
        if self.path!='/__hosted-progress' or not same_origin:
            self.send_error(403);return
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=16384:raise ValueError('bad length')
            if not self.server.progress.record(json.loads(self.rfile.read(size))):raise ValueError('bad report')
        except (ValueError,UnicodeError):
            self.send_error(400);return
        self.send_response(204);self.end_headers()
    def do_GET(self):
        entry=self.server.overrides.get(urlsplit(self.path).path)
        if entry:
            body,mime=entry;self.send_response(200);self.send_header('Content-Type',mime)
            self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
        else: super().do_GET()

def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1',0));return s.getsockname()[1]

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('site',type=Path);p.add_argument('out',type=Path)
    p.add_argument('--deadline',type=int,default=120,choices=range(15,301),metavar='15..300')
    p.add_argument('--target-seconds',type=float,default=10)
    p.add_argument('--corner-limit-ms',type=float,default=100)
    p.add_argument('--enforce-targets',action='store_true')
    args=p.parse_args();out=args.out.resolve();out.mkdir(parents=True,exist_ok=True)
    report={'hardware':{'architecture':platform.machine(),'processor':command(['sysctl','-n','machdep.cpu.brand_string']),
          'model':command(['sysctl','-n','hw.model']),'memoryBytes':command(['sysctl','-n','hw.memsize']),
          'macOS':command(['sw_vers','-productVersion']),'safariDriver':command(['/usr/bin/safaridriver','--version'])},
          'runner':{'imageOS':os.getenv('ImageOS'),'imageVersion':os.getenv('ImageVersion'),'arch':os.getenv('RUNNER_ARCH')},
          'targets':{'motionSeconds':args.target_seconds,'cornerLimitMs':args.corner_limit_ms},
          'note':'Hosted VM measurements do not establish hardware acceleration, laptop equivalence, public network latency or cold OS shader caches.'}
    began=time.monotonic();deadline=began+args.deadline;progress=Progress()
    phase="fixture";report["driverReads"]=[]
    server=driver=log=None;session=None;api=None;passed=False
    try:
        if platform.system()!='Darwin':raise ValueError('A hosted macOS Safari runner is required')
        site=args.site.resolve();overrides,report['fixture']=fixture(site)
        server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Static,directory=str(site)))
        server.overrides=overrides;server.progress=progress;threading.Thread(target=server.serve_forever,daemon=True).start()
        port=free_port();url=f'http://127.0.0.1:{port}'
        log=(out/'safaridriver.log').open('w')
        driver=subprocess.Popen(['/usr/bin/safaridriver','-p',str(port)],stdout=log,stderr=subprocess.STDOUT)
        def request_value(method,path,data,timeout):
            request=urllib.request.Request(url+path, json.dumps(data).encode() if data is not None else None,
                    method=method,headers={'Content-Type':'application/json'})
            try:
                with urllib.request.urlopen(request,timeout=timeout) as r:ret=json.load(r)
            except urllib.error.HTTPError as e:
                err=e.read(1800).decode(errors='replace');raise RuntimeError(f'{method} {path}: WebDriver {e.code}: {err}') from e
            value=ret.get('value')
            if isinstance(value,dict) and value.get('error'):raise RuntimeError(str(value)[:1800])
            return value
        def req(method,path,data=None,timeout=12):
            then=time.monotonic()
            label=re.sub(r'/session/[^/]+','/session/<id>',path)
            try:
                value=request_value(method,path,data,timeout);outcome='ok';return value
            except Exception as e:
                outcome=f'{type(e).__name__}: {str(e)[:250]}';raise
            finally:
                log.write(f'{time.monotonic()-began:.3f}s {method} {label} {time.monotonic()-then:.3f}s {outcome}\n');log.flush()
        api=req
        startup=min(time.monotonic()+10,deadline)
        while True:
            if driver.poll() is not None:raise RuntimeError(f'safaridriver exited {driver.returncode}; see safaridriver.log')
            try:req('GET','/status',timeout=1);break
            except (OSError,ValueError,RuntimeError):
                if time.monotonic()>=startup:raise TimeoutError('SafariDriver did not listen in time')
                time.sleep(.2)
        phase="new Safari session"
        info=req('POST','/session',{'capabilities':{'alwaysMatch':{'browserName':'safari','pageLoadStrategy':'none'}}},timeout=25)
        session='/session/'+info['sessionId'];report['capabilities']=info.get('capabilities',{})
        req('POST',session+'/timeouts',{'pageLoad':30000,'script':10000})
        try:req('POST',session+'/window/rect',{'width':1280,'height':800,'x':0,'y':0})
        except RuntimeError as e:report['viewportWarning']=str(e)
        phase="navigate"
        req('POST',session+'/url',{'url':f'http://127.0.0.1:{server.server_port}/'},timeout=35)
        phase="wait for gameplay";last=None;nextRead=time.monotonic()+9
        # A stalled driver must not discard independent browser progress. On silence,
        # send at most two *read-only* commands, never repeat the click or keys.
        while time.monotonic()<deadline:
            event,arrival,_=progress.read()
            if event and (not last or event['progress']['seq']>last.get('progress',{}).get('seq',0)):last=event
            if last:
                report['drive']=last
                if last.get('done'):break
            now=time.monotonic()
            if now>=nextRead and (arrival is None or now-arrival>=9) and len(report['driverReads'])<2:
                attempt={'atMs':round((now-began)*1000)};report['driverReads'].append(attempt)
                try:
                    v=req('POST',session+'/execute/sync',{'script':'return window.__fcHostedProof || null','args':[]},
                          timeout=min(15,max(.1,deadline-now)))
                    if v and (not last or v.get('done') or v.get('progress',{}).get('seq',0)>=last.get('progress',{}).get('seq',0)):last=v
                    attempt['state']=v.get('state') if v else None
                except (OSError,RuntimeError,ValueError) as e:attempt['error']=str(e)
                attempt['elapsedMs']=round((time.monotonic()-now)*1000);nextRead=time.monotonic()+5
            else:time.sleep(.25)
        event,_,_=progress.read()
        if event and (not last or event['progress']['seq']>last.get('progress',{}).get('seq',0)):last=event
        if last:report['drive']=last
        if not last or not last.get('done'):raise TimeoutError('Timed out waiting for Safari gameplay. See the last drive state if available.')
        smoke=bool(last['reason']=='completed moving turn' and last['timing'].get('firstMotionMs') and not last.get('hidden') and not last['errors'])
        garage=last.get('garageAtUnlock') or {}
        timing=last['timing'].get('firstMotionMs',1e12)<=args.target_seconds*1000
        corner=bool(last.get('cornerFrames') and last['cornerFrames']['worstMs']<=args.corner_limit_ms)
        quality=last.get('qualityStart')==last.get('qualityEnd') and last.get('qualityStart') is not None
        garage_ok=garage.get('attached') is True and garage.get('visibleFlags') is True
        report['evaluations']={'functional':smoke,'motionWithinTarget':timing,'cornerWithinTarget':corner,
            'qualitySettingsUnchanged':quality,'garageAttachedAndVisibleAtUnlock':garage_ok if garage.get('checked') else None}
        passed=smoke and (not args.enforce_targets or (timing and corner and quality and garage_ok))
    except (OSError,ValueError,RuntimeError,TimeoutError,subprocess.SubprocessError,KeyError) as e:
        report['failure']=f'{phase}: {e}'
    finally:
        report['measurementElapsedMs']=round((time.monotonic()-began)*1000)
        last_event,arrival,timeline=progress.read()
        if last_event and last_event['progress']['seq']>report.get('drive',{}).get('progress',{}).get('seq',0):report['drive']=last_event
        report['browserProgress']=timeline
        report['msSinceBrowserProgressAtStop']=round((time.monotonic()-arrival)*1000) if arrival else None
        if session and api:
            try:(out/'safari.png').write_bytes(base64.b64decode(api('GET',session+'/screenshot',timeout=8),validate=True))
            except Exception as e:report['screenshotError']=str(e)
            try:api('DELETE',session,timeout=6)
            except Exception:pass
        if driver:
            driver.terminate()
            try:driver.wait(timeout=4)
            except subprocess.TimeoutExpired:driver.kill();driver.wait()
        if log:log.close()
        if server:server.shutdown();server.server_close()
        report['passed']=passed
        (out/'proof.json').write_text(json.dumps(report,indent=2)+'\n')
        print(json.dumps({'passed':passed,'failure':report.get('failure'),'timing':report.get('drive',{}).get('timing'),
              'evaluations':report.get('evaluations'),'proof':str(out/'proof.json')},indent=2))
    return 0 if passed else 1

if __name__=='__main__': sys.exit(main())
