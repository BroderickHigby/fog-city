import * as T from 'three';

// Fallback display planes in the interior frame (centre and size in metres; the plane faces +Z).
const CLUSTER = { position: [-.37, 1.006, -.542], size: [.34, .108] };
const METER = { position: [.12, 1.021, -.623], size: [.19, .061] };
const numbers = (value, n) => Array.isArray(value) && value.length === n && value.every(Number.isFinite) ? value : null;

// A cab model may place its own displays: cab.extras.displays = { cluster: {...}, meter: {...} }, each
// { position: [x, y, z] (glTF model frame), size: [w, h] (optional), rotation: [rx, ry, rz] (optional,
// radians, XYZ Euler, plane faces +Z before it) }. Missing or malformed fields keep the numbers above.
// The canvas keeps its 3.15 aspect, so a size far from that stretches the drawing.
function display(body, spec, fallback, origin, aspect) {
  const canvas = document.createElement('canvas');
  canvas.width = 384; canvas.height = Math.round(canvas.width / aspect);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const position = numbers(spec?.position, 3), size = numbers(spec?.size, 2), rotation = numbers(spec?.rotation, 3);
  const [width, height] = size && size[0] > 0 && size[1] > 0 ? size : fallback.size;
  const mesh = new T.Mesh(new T.PlaneGeometry(width, height), new T.MeshBasicMaterial({map:texture, toneMapped:false}));
  if (position) mesh.position.fromArray(position).sub(origin);
  else mesh.position.fromArray(fallback.position);
  if (rotation) mesh.rotation.set(...rotation);
  body.add(mesh);
  return { texture, ctx: canvas.getContext('2d'), canvas };
}

export function createCabInterior(body, displays, origin = new T.Vector3()) {
  const cluster = display(body,displays?.cluster,CLUSTER,origin,3.15);
  const meter = display(body,displays?.meter,METER,origin,3.15);
  let shownSpeed = -1, shownFare;
  function instruments(mph) {
    const { ctx, canvas, texture } = cluster;
    ctx.fillStyle='#101619'; ctx.fillRect(0,0,canvas.width,canvas.height);
    for (const [cx, value, max, legend] of [[106,mph,120,'MPH'],[278,Math.min(75,12+mph*.58),80,'RPM × 100']]) {
      const cy=78, r=61;
      const angle = n => Math.PI * (.80 + 1.40*n/max);
      ctx.textAlign='center'; ctx.fillStyle='#b8cabe'; ctx.font='12px sans-serif';
      for(let n=0;n<=max;n+=max/12){
        const a=angle(n), dx=Math.cos(a),dy=Math.sin(a);
        ctx.strokeStyle='#b8cabe'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(cx+dx*(r-5),cy+dy*(r-5)); ctx.lineTo(cx+dx*r,cy+dy*r);ctx.stroke();
      }
      for(let n=0;n<=max;n+=max/4)ctx.fillText(String(n),cx+Math.cos(angle(n))*(r-17),cy+Math.sin(angle(n))*(r-17)+4);
      ctx.fillText(legend,cx,cy+22);
      ctx.strokeStyle='#f27848';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(cx,cy);ctx.lineTo(cx+Math.cos(angle(value))*(r-9),cy+Math.sin(angle(value))*(r-9));ctx.stroke();
    }
    texture.needsUpdate=true;
  }
  const eye = new T.Vector3(), target = new T.Vector3(), up = new T.Vector3(), q = new T.Quaternion(), lookRotation = new T.Euler(0,0,0,'YXZ');
  return {
    update(speed, fare) {
      const mph=Math.min(120,Math.round(Math.abs(speed)*2.237));
      if (mph!==shownSpeed) { instruments(mph); shownSpeed=mph; }
      if (fare===shownFare) return;
      shownFare=fare;
      const {ctx,canvas,texture}=meter;
      ctx.fillStyle='#161917';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle='#dd924d';ctx.textAlign='center';ctx.font='bold 63px monospace';
      ctx.fillText(fare,canvas.width/2,canvas.height*.73);texture.needsUpdate=true;
    },
    view(camera, look) {
      body.getWorldQuaternion(q);
      eye.set(.27,1.34,.21); body.localToWorld(eye);
      lookRotation.set(-.095-look.pitch,-look.yaw,0,'YXZ');
      target.set(0,0,-1).applyEuler(lookRotation).applyQuaternion(q).add(eye);
      camera.position.copy(eye);camera.up.copy(up.set(0,1,0).applyQuaternion(q));camera.lookAt(target);
      if(camera.fov!==71){camera.fov=71;camera.updateProjectionMatrix();}
    },
  };
}
