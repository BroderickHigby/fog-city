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

/** The dials are drawn again at most this often (ms): seen from the seat, and seen from outside through the glass. A moving
 *  needle drew and uploaded them nearly every frame; in Safari's engine each upload copies the picture back first. */
export const DIALS_INSIDE_MS = 40, DIALS_OUTSIDE_MS = 250;

export function createCabInterior(body, displays, origin = new T.Vector3(), now = () => performance.now()) {
  const cluster = display(body,displays?.cluster,CLUSTER,origin,3.15);
  // (`meter: false`: a car with no taxi meter)
  const meter = displays?.meter === false ? null : display(body,displays?.meter,METER,origin,3.15);
  let shownSpeed = -1, shownRpm = -1, shownFare, drawnAt = -Infinity, seatAt = -Infinity;
  // Both dials sweep 240 degrees. Keep the lower marks inside the 122 px display.
  const angle = fraction => Math.PI * (5 + 8 * fraction) / 6;
  function instruments(mph, rpm) {
    const { ctx, canvas, texture } = cluster;
    ctx.fillStyle = '#090c0e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const [cx, fraction, step, legend] of [[106, mph / 120, 20, 'MPH'], [278, rpm / 6000, 1, '×1000 RPM']]) {
      ctx.save();
      ctx.translate(cx, 70);
      const face = ctx.createRadialGradient(0, 0, 0, 0, 0, 64);
      face.addColorStop(0, '#273037');
      face.addColorStop(.88, '#0e1216');
      face.addColorStop(.94, '#040607');
      face.addColorStop(.96, '#859096');
      face.addColorStop(1, '#20262b');
      ctx.fillStyle = face;
      ctx.beginPath();
      ctx.arc(0, 0, 64, 0, 2 * Math.PI);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#d8ede6';
      ctx.font = 'bold 12px sans-serif';
      for (let tick = 0; tick <= 24; tick++) {
        const a = angle(tick / 24), dx = Math.cos(a), dy = Math.sin(a);
        const major = tick % 4 === 0;
        const inner = major ? 49 : 54;
        ctx.strokeStyle = major ? '#eaf7ed' : '#889e9d';
        ctx.lineWidth = major ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(dx * inner, dy * inner);
        ctx.lineTo(dx * 58, dy * 58);
        ctx.stroke();
        if (major) ctx.fillText(String(step * tick / 4), dx * 37, dy * 37 + 4);
      }
      ctx.font = '10px sans-serif';
      ctx.fillText(legend, 0, 35);
      ctx.rotate(angle(fraction));
      ctx.fillStyle = '#ff6840';
      ctx.beginPath();
      ctx.moveTo(-11, -2.5);
      ctx.lineTo(54, 0);
      ctx.lineTo(-11, 2.5);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, 2 * Math.PI);
      ctx.fillStyle = '#222930';
      ctx.fill();
      ctx.strokeStyle = '#879398';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
    texture.needsUpdate = true;
  }
  const eye = new T.Vector3(), target = new T.Vector3(), up = new T.Vector3(), q = new T.Quaternion(), lookRotation = new T.Euler(0,0,0,'YXZ');
  return {
    update(speed, fare, rpm = 850) {
      const mph=Math.min(120,Math.round(Math.abs(speed)*2.237));
      // Ignore sub-pixel needle movements to avoid uploading a texture every frame.
      const revs = T.MathUtils.clamp(Math.round(rpm / 25) * 25, 0, 6000);
      const t = now();
      if ((mph !== shownSpeed || revs !== shownRpm) && t - drawnAt >= (t - seatAt < 200 ? DIALS_INSIDE_MS : DIALS_OUTSIDE_MS)) {
        drawnAt = t;
        instruments(mph, revs);
        shownSpeed = mph;
        shownRpm = revs;
      }
      if (!meter || fare===shownFare) return;
      shownFare=fare;
      const {ctx,canvas,texture}=meter;
      ctx.fillStyle='#161917';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle='#dd924d';ctx.textAlign='center';ctx.font='bold 63px monospace';
      ctx.fillText(fare,canvas.width/2,canvas.height*.73);texture.needsUpdate=true;
    },
    /** Someone is reading the dials from a seat this frame. */
    watched() { seatAt = now(); },
    view(camera, look) {
      seatAt = now();
      body.getWorldQuaternion(q);
      eye.set(.27,1.34,.21); body.localToWorld(eye);
      lookRotation.set(-.095-look.pitch,-look.yaw,0,'YXZ');
      target.set(0,0,-1).applyEuler(lookRotation).applyQuaternion(q).add(eye);
      camera.position.copy(eye);camera.up.copy(up.set(0,1,0).applyQuaternion(q));camera.lookAt(target);
      if(camera.fov!==71){camera.fov=71;camera.updateProjectionMatrix();}
    },
  };
}
