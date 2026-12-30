import { goalDirection, mapArrow } from './goal-arrow.mjs';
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
// The line of the map card for the player's own goal: the place and how far, in a straight line as the arrow points.
const goalLine = ({ label, metres }) => label + ' · ' + formatDistance(metres);
export function createInstruments(outbound, geography) {
  let route=outbound;
  function setRoute(next) {
    route=next;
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
    // (the button of the city map lies over the whole card, playground/index.js: only its sign, "M Map" in the corner, hides anything. No street name beneath that)
    const box = canvas.getBoundingClientRect(), sign = document.getElementById('pg-open')?.firstElementChild?.getBoundingClientRect(), kx = canvas.width / box.width, ky = canvas.height / box.height;
    keep = sign?.width && box.width ? [{ x0: (sign.left - box.left) * kx, x1: (sign.right - box.left) * kx, y0: (sign.top - box.top) * ky, y1: (sign.bottom - box.top) * ky }] : [];
  }
  function drawMap(car, position, target, street = null, ownGoal = false) {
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
    // (the player's own goal has its purple line over this map, playground/index.js: no second line then)
    ctx.beginPath();
    const from = ownGoal ? Infinity : Math.max(0, position.s - 260),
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
  /** `goal`: the point the player set on the city map, while it leads: { label, metres, bearing } (playground/index.js goal()). */
  function paint(car, pos, gear, rpm, mode, fare, target, finished, riderState, receipt, signalWait, openingRace = null, goal = null) {
    const s = pos.s,
      street = route.street(s);
    const detached = pos.dist > Math.max(25, street.width * 0.5 + 10);
    const districtMetres=route===outbound ? s : outbound.nearest(car.x,car.z).s;
    // The road runs on past the finish to let the field slow down.
    const destination = openingRace ? openingRace.to : route.districts.at(-1).name;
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
    el('place').textContent = openingRace && !detached && s < 470 ? openingRace.place : place;
    el('speed').textContent = Math.round(Math.hypot(car.speed, car.lateral) * 2.23694);
    el('trans').textContent = car.speed < -0.2 ? 'R' : 'D' + (gear + 1);
    el('rev').style.width = clamp((rpm / 4900) * 100, 0, 100) + '%';
    // The card says where the player is, always: the street, large, and above it what comes next: the stop of the
    // fare, straight ahead of the arrow, else the next cross street (owner, 2026-12-24: "I don't have what street I'm
    // coming up on"). No turn is told: the player finds the way (owner, 2026-12-25, goal-arrow.mjs). The district has its own line, district-name/.
    const { here, ahead } = map.streets(car, !target);
    let dir = ahead ? 'Next: ' + ahead.name : place,
      arrow = '↑';
    if ((finished || openingRace || mode === 'tour') && route === outbound && !detached && route.length - s < 150) dir = finished ? 'Arrived' : destination + ' · ' + formatDistance(route.length - s);
    let note = '';
    if (target) {
      const { metres: distance, bearing: turn } = goalDirection(target, car);
      const pickup = fare.phase === 'pickup';
      const boarding = pickup && ['approaching','boarding'].includes(riderState);
      const close = distance < (fare.manual ? 8 : 5);
      note = pickup ? (boarding ? 'Passenger boarding · stay stopped'
        : close ? 'Stop beside the rider' : fare.calm ? 'Pick up at ' + fare.pickup.label : fare.parkRide ? marinaPickup : '')
        : 'Drop off passenger · '+Math.ceil(fare.left)+' s';
      // (the calm ride's card says how to stop, sticky/pickup-card.mjs: one instruction at a time, MacBook test of 577ad66c)
      if (fare.calm) note = boarding ? 'Passenger boarding' : '';
      dir = boarding ? 'Passenger boarding' : close && !fare.calm ? 'Hold the brake' : (pickup ? 'Pickup' : 'Drop-off') + ' · ' + formatDistance(distance);
      arrow = close ? '●' : mapArrow(turn);
      if (!pickup && fare.tripId && !fare.calm) note = close ? 'Pull over to let your passenger out' : fare.parkRide ? parkDrop + ' · ' + Math.ceil(fare.left) + ' s' : '';
      // (owner, 2026-12-24: two hints under the car were too much; the drop-off arrow and the map card already say where)
    } else if (receipt) note = receiptLine(receipt, performance.now() / 1000);
    else if (fare?.depleted) note = 'Fare ran out · passenger getting out';
    else if (riderState==='exiting' || riderState==='alighting') note = 'Passenger getting out';
    else if (finished) note = 'Arrived at ' + destination;
    else if (fare?.phase === 'complete') note = 'Fare complete';
    else if (fare?.phase === 'expired') note = 'Fare expired';
    else if (mode === 'tour') note = 'Riding along · steer to take over';
    if (goal) { dir = goalLine(goal); arrow = mapArrow(goal.bearing); }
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
    drawMap(car, pos, target, here, Boolean(goal));
  }
  function walking(player, cab, canEnter, place, goal = null) {
    const distance = Math.hypot(player.x - cab.x, player.z - cab.z);
    el('place').textContent = place ?? map.placeAt(player);
    el('direction').textContent = goal ? goalLine(goal) : 'On foot';
    const { here } = map.streets(player, false);
    el('street').textContent = here ?? el('place').textContent;
    el('turn').textContent = goal ? mapArrow(goal.bearing) : '●';
    el('notice').classList.remove('marina-pickup', 'park-drop', 'fare-receipt');
    el('notice').hidden = false;
    el('notice').textContent = canEnter ? withKey('Get back in', 'F') : 'Your car · ' + formatDistance(distance);
    drawMap(player, route.nearest(player.x, player.z), cab, here, Boolean(goal));
  }
  return { paint, walking, prepare: map.prepare, setRoute, placeAt: map.placeAt, districtAt: map.districtAt, refreshWorld: map.refresh, info: map.info };
}
