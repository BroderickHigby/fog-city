import { fareDirection } from './fare-arrows.mjs';
import { cardArrow, realTurns } from './turn-ahead.mjs';
import { createReceiptLine } from './fare-receipt.mjs';
import { withKey } from './key-names.mjs';
import { createStreetMap } from './street-map.js';
import { distanceText } from './units.mjs';
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const formatDistance = (m) => distanceText(m).replace(' ', '\u00a0'); // (a narrow card never breaks between a number and its unit)
const marinaPickup = 'Pick up on Marina Boulevard';
const parkDrop = 'Drop off at Fort Point';
// "Green in 5 s", behind the note of the drive when there is one (a shift's drop-off has none).
export const greenNote = (note, seconds) => [note, 'Green in ' + seconds + ' s'].filter(Boolean).join(' · ');
export function createInstruments(outbound, geography) {
  let route=outbound, turns;
  function setRoute(next) {
    route=next;
    turns=realTurns(next); // (not each bend, and not each new street name: turn-ahead.mjs)
  }
  setRoute(outbound);
  const receiptLine = createReceiptLine();
  const el = (id) => document.getElementById(id),
    canvas = el('map'),
    ctx = canvas.getContext('2d');
  const map = createStreetMap(geography);
  const gate = outbound.districts.find((d) => d.name === 'Presidio · Marina Gate')?.s;
  const southern=outbound.districts.at(-1).name==='Oracle Park';
  // (letters of 12 px on the screen, whatever the size of the map there; its size is read now and then, a read costs layout)
  let letters = 22, tall = 1, namesMost = 4, lettersAt = -Infinity, keep = [];
  function sizeLetters() {
    const now = performance.now();
    if (now - lettersAt < 2000) return;
    lettersAt = now;
    const shown = canvas.clientWidth;
    if (shown) { letters = 12 * canvas.width / shown; tall = (canvas.height / canvas.clientHeight) / (canvas.width / shown); namesMost = shown > 150 ? 4 : 2; }
    // (the Map button stands on the map: no street name beneath it)
    const box = canvas.getBoundingClientRect(), button = document.getElementById('pg-open')?.getBoundingClientRect(), kx = canvas.width / box.width, ky = canvas.height / box.height;
    keep = button?.width && box.width ? [{ x0: (button.left - box.left) * kx, x1: (button.right - box.left) * kx, y0: (button.top - box.top) * ky, y1: (button.bottom - box.top) * ky }] : [];
  }
  function drawMap(car, position, target, street = null) {
    const w = canvas.width,
      h = canvas.height,
      scale = 1.12,
      heading = car.heading;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#203134';
    ctx.fillRect(0, 0, w, h);
    ctx.translate(w * 0.5, h * 0.7);
    ctx.scale(scale, scale);
    ctx.rotate(-heading);
    map.draw(ctx, car);
    ctx.beginPath();
    const from = Math.max(0, position.s - 260),
      to = Math.min(route.length, position.s + 290);
    for (let s = from; s <= to; s += 3) {
      const p = route.at(s);
      if (s === from) ctx.moveTo(p.x - car.x, p.z - car.z);
      else ctx.lineTo(p.x - car.x, p.z - car.z);
    }
    ctx.strokeStyle = '#e4ba69';
    ctx.lineWidth = 4;
    ctx.stroke();
    if (target) {
      ctx.beginPath();
      ctx.arc(target.x - car.x, target.z - car.z, 6, 0, Math.PI * 2);
      ctx.strokeStyle = '#96f3d1';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    sizeLetters();
    map.names(ctx, car, { w, h, scale, cx: w * 0.5, cy: h * 0.7, tall, keep }, letters, street, namesMost);
    ctx.rotate(heading);
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 5);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fillStyle = '#fff2cd';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = '#16272b';
    ctx.stroke();
  }
  function paint(car, pos, gear, rpm, mode, fare, target, finished, riderState, receipt, signalWait, openingRace = false) {
    const next = turns.find((e) => e.s > pos.s + 3),
      s = pos.s,
      street = route.street(s);
    const detached = pos.dist > Math.max(25, street.width * 0.5 + 10);
    const districtMetres=route===outbound ? s : outbound.nearest(car.x,car.z).s;
    // The road runs on past the finish to let the field slow down.
    const destination = openingRace ? 'Marina Blvd' : route.districts.at(-1).name;
    const place = detached || route!==outbound
      ? map.placeAt(car)
      : southern
        ? outbound.districts.findLast(d => districtMetres >= d.s - 220)?.name ?? 'Ferry Building'
      : districtMetres < 470
        ? 'Ferry Building'
        : districtMetres < 1600
          ? 'North piers'
          : districtMetres < 2870
            ? 'Fisherman’s Wharf'
            : districtMetres < 3970
              ? 'North Beach'
              : districtMetres < 4900
                ? 'Fort Mason'
                : districtMetres < gate - 120
                  ? 'Marina Green'
                  : districtMetres < outbound.length - 250
                    ? 'Presidio'
                    : 'Crissy Field';
    el('place').textContent = openingRace && !detached && s < 470 ? 'Ferry Building' : place;
    el('speed').textContent = Math.round(Math.hypot(car.speed, car.lateral) * 2.23694);
    el('trans').textContent = car.speed < -0.2 ? 'R' : 'D' + (gear + 1);
    el('rev').style.width = clamp((rpm / 4900) * 100, 0, 100) + '%';
    // The card says where the player is, always: the street, large, and above it what comes next: a turn with its
    // street, else the stop of the fare, else the next cross street (owner, 2026-12-24: "I don't have what street I'm
    // coming up on"). The district has its own line, district-name/.
    const { here, ahead } = map.streets(car, !target);
    const turning = !detached && next && next.s - s < 175 ? next : null;
    let dir = ahead ? 'Next: ' + ahead.name : place,
      arrow = '↑';
    if (turning) {
      arrow = cardArrow({ turn: next, metres: next.s - s });
      dir = next.name + ' · ' + formatDistance(next.s - s);
    } else if ((finished || openingRace || mode === 'tour') && route === outbound && !detached && route.length - s < 150) dir = finished ? 'Arrived' : destination + ' · ' + formatDistance(route.length - s);
    let note = '';
    if (target) {
      const { metres: distance, bearing: turn } = fareDirection(route, target, car, pos);
      const pickup = fare.phase === 'pickup';
      const boarding = pickup && ['approaching','boarding'].includes(riderState);
      const close = distance < (fare.manual ? 8 : 5);
      note = pickup ? (boarding ? 'Passenger boarding · stay stopped'
        : close ? 'Stop beside the rider' : fare.parkRide ? marinaPickup : '')
        : 'Drop off passenger · '+Math.ceil(fare.left)+' s';
      if (!turning || close || boarding || next.s >= target.s) {
        dir = boarding ? 'Passenger boarding' : close ? 'Hold the brake' : (pickup ? 'Pickup' : 'Drop-off') + ' · ' + formatDistance(distance);
        // (on the route the car's own angle is not a turn: the arrow is for the road)
        arrow = close ? '●' : detached ? (Math.abs(turn)>2.35 ? '↶' : Math.abs(turn)<.35 ? '↑' : turn>0 ? '↱' : '↰') : cardArrow({ facing: turn });
      }
      if (!pickup && fare.tripId) note = close ? 'Pull over to let your passenger out' : fare.parkRide ? parkDrop + ' · ' + Math.ceil(fare.left) + ' s' : '';
      // (owner, 2026-12-24: two hints under the car were too much; the drop-off arrow and the map card already say where)
    } else if (receipt) note = receiptLine(receipt, performance.now() / 1000);
    else if (fare?.depleted) note = 'Fare ran out · passenger getting out';
    else if (riderState==='exiting' || riderState==='alighting') note = 'Passenger getting out';
    else if (finished) note = 'Arrived at ' + destination;
    else if (fare?.phase === 'complete') note = 'Fare complete';
    else if (fare?.phase === 'expired') note = 'Fare expired';
    else if (mode === 'autopilot') note = 'Driving you to the waypoint · steer to take over';
    else if (mode === 'tour') note = 'Riding along · steer to take over';
    if(signalWait && !(receipt && note)) note = greenNote(fare?.phase==='drop' ? note : '', signalWait);
    el('turn').textContent = arrow;
    el('street').textContent = here ?? place;
    // (a phone hides the map in a race: the street stands by the speed there, style.css)
    if (el('meter').dataset.street !== (here ?? place)) el('meter').dataset.street = here ?? place;
    el('direction').textContent = dir;
    // Only generic directions repeat the arrow. Keep braking, boarding and traffic signals.
    el('notice').classList.toggle('marina-pickup', note === marinaPickup);
    el('notice').classList.toggle('park-drop', note === parkDrop);
    el('notice').classList.toggle('fare-receipt', Boolean(receipt && !target));
    el('notice').hidden = !note;
    el('notice').textContent = note;
    drawMap(car, pos, target, here);
  }
  function walking(player, cab, canEnter, place) {
    const distance = Math.hypot(player.x - cab.x, player.z - cab.z);
    el('place').textContent = place ?? map.placeAt(player);
    el('direction').textContent = 'On foot';
    const { here } = map.streets(player, false);
    el('street').textContent = here ?? el('place').textContent;
    el('turn').textContent = '●';
    el('notice').classList.remove('marina-pickup', 'park-drop', 'fare-receipt');
    el('notice').hidden = false;
    el('notice').textContent = canEnter ? withKey('Get back in', 'F') : 'Your car · ' + formatDistance(distance);
    drawMap(player, route.nearest(player.x, player.z), cab, here);
  }
  return { paint, walking, setRoute, placeAt: map.placeAt, districtAt: map.districtAt, refreshWorld: map.refresh, info: map.info };
}
