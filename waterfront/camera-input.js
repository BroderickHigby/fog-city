const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export function createCameraInput(canvas, enabled) {
  let yaw = 0, pitch = 0, drag = null, held = 0, lookBack = false;
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', event => {
    if (!enabled() || drag || event.button !== 0) return;
    drag = { id:event.pointerId, x:event.clientX, y:event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    const scale = Math.PI / Math.max(300,Math.min(900,canvas.clientWidth));
    yaw = wrap(yaw - (event.clientX-drag.x)*scale*1.8);
    pitch = clamp(pitch + (event.clientY-drag.y)*scale, -.15, .68);
    drag.x = event.clientX; drag.y = event.clientY;
    held = .9;
  });
  function release(event) {
    if (event.pointerId === drag?.id) drag = null;
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('lostpointercapture', release);
  function clear() { drag=null; held=0; yaw=0; pitch=0; lookBack=false; }
  addEventListener('blur', clear);
  return {
    /** Set by whoever aims with the mouse and the stick (robot-uprising/): its look, or null for the player's own. */
    aim: null,
    clear,
    setRear(pressed) { lookBack=pressed; },
    sample(dt, pad) {
      const aimed = this.aim?.();
      if (aimed) { drag = null; held = 0; yaw = pitch = 0; return lookBack ? { ...aimed, yaw: Math.PI } : aimed; }
      const axis = i => {
        const v = pad?.axes[i] ?? 0;
        return Math.abs(v)>.16 ? Math.sign(v)*(Math.abs(v)-.16)/.84 : 0;
      };
      const x = axis(2), y = axis(3);
      if (x || y) {
        yaw = wrap(yaw-x*dt*2.55);
        pitch = clamp(pitch+y*dt*1.50,-.15,.68);
        held = .9;
      } else if (!drag) {
        held = Math.max(0,held-dt);
        if (held===0) { yaw*=Math.exp(-dt*3.6); pitch*=Math.exp(-dt*3.6); }
      }
      const rear=lookBack || !!pad?.buttons[10]?.pressed;
      return {yaw:rear?Math.PI:yaw, pitch, userLooking:!!drag || held>0 || rear || Math.abs(yaw)>.05};
    }
  };
}
