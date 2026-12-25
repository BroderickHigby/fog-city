import { fareDirection } from './fare-arrows.mjs';
import { createReceiptLine } from './fare-receipt.mjs';
import { withKey } from './key-names.mjs';
import { createStreetMap } from './street-map.js';
import { distanceText } from './units.mjs';
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const formatDistance = (m) => distanceText(m).replace(' ', '\u00a0'); // (a narrow card never breaks between a number and its unit)
const marinaPickup = 'Pick up on Marina Boulevard';
const parkDrop = 'Drop off at Fort Point';
const streetNames = {
  'The Embarcadero': 'The Embarcadero',
  'Beach St': 'Beach Street',
  'Mason St': 'Mason Street',
  'Bay St': 'Bay Street',
  'Laguna St': 'Laguna Street',
  'Marina Blvd': 'Marina Boulevard',
};
// "Green in 5 s", behind the note of the drive when there is one (a shift's drop-off has none).
export const greenNote = (note, seconds) => [note, 'Green in ' + seconds + ' s'].filter(Boolean).join(' · ');
// The card under the small map for the player's own goal: how far, the place, and the next turn.
const goalText = ({ label, metres, side }) => ({ dir: formatDistance(metres), name: label, arrow: side > 0 ? '↱' : side < 0 ? '↰' : '↑' });
export function createInstruments(outbound, geography) {
  let route=outbound, turns;
  function setRoute(next) {
    route=next;
    turns=next.streets.filter((seg,i)=>i>0 && seg.name!==next.streets[i-1].name);
  }
  setRoute(outbound);
  const receiptLine = createReceiptLine();
  const el = (id) => document.getElementById(id),
    canvas = el('map'),
    ctx = canvas.getContext('2d');
  const map = createStreetMap(geography);
  const gate = outbound.districts.find((d) => d.name === 'Presidio · Marina Gate')?.s;
  const southern=outbound.districts.at(-1).name==='Oracle Park';
  function drawMap(car, position, target, ownGoal = false) {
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
  /** `goal`: the point the player set on the city map, while it leads: { label, metres, side } (playground/index.js goal()). */
  function paint(car, pos, gear, rpm, mode, fare, target, finished, riderState, receipt, signalWait, openingRace = null, goal = null) {
    const next = turns.find((e) => e.s > pos.s + 3),
      s = pos.s,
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
    let dir = 'TO ' + destination.toUpperCase(),
      name = streetNames[street.name] ?? street.name,
      arrow = '↑';
    if (detached) {
      const join = route.at(pos.s),
        a = Math.atan2(join.x - car.x, car.z - join.z) - car.heading,
        angle = Math.atan2(Math.sin(a), Math.cos(a));
      dir = (target ? 'FARE ROUTE · ' : 'NEARBY STREET · ') + formatDistance(pos.dist);
      name = map.streetAt(car) ?? place;
      arrow = Math.abs(angle) < 0.36 ? '↑' : Math.abs(angle) > 2.6 ? '↶' : angle > 0 ? '↱' : '↰';
    } else if (next && next.s - s < 175) {
      const delta = route.at(next.s + 12).heading - route.at(next.s - 12).heading;
      const sign = Math.atan2(Math.sin(delta), Math.cos(delta));
      arrow = sign > 0 ? '↱' : '↰';
      dir = 'TURN IN ' + formatDistance(next.s - s);
      name = streetNames[next.name] ?? next.name;
    } else if (route.length - s < 150) {
      dir = destination.toUpperCase();
      name = finished ? 'Arrived' : formatDistance(route.length - s) + ' ahead';
    }
    let note = '';
    if (target) {
      const { metres: distance, bearing: turn } = fareDirection(route, target, car, pos);
      const pickup = fare.phase === 'pickup';
      const boarding = pickup && ['approaching','boarding'].includes(riderState);
      const close = distance < (fare.manual ? 8 : 5);
      note = pickup ? (boarding ? 'Passenger boarding · stay stopped'
        : close ? 'Stop beside the rider' : fare.parkRide ? marinaPickup : '')
        : 'Drop off passenger · '+Math.ceil(fare.left)+' s';
      dir = boarding ? 'PASSENGER BOARDING' : close ? 'HOLD THE BRAKE'
        : (pickup ? 'PICKUP' : 'DROPOFF') + ' ' + formatDistance(distance);
      // (the card has one distance, to the stop: not a second one to the end of the drawn route)
      if (name.endsWith(' ahead')) name = streetNames[route.street(target.s).name] ?? route.street(target.s).name;
      arrow = close ? '●' : Math.abs(turn)>2.35 ? '↶' : Math.abs(turn)<.35 ? '↑' : turn>0 ? '↱' : '↰';
      if (!close && !boarding && !detached && next && next.s < target.s && next.s - s < 175) {
        const delta = route.at(next.s + 8).heading - route.at(next.s - 8).heading;
        const corner = Math.atan2(Math.sin(delta),Math.cos(delta));
        if (Math.abs(corner) > .3) {
          arrow = corner > 0 ? '↱' : '↰';
          dir = 'TURN IN ' + formatDistance(next.s - s);
          name = streetNames[next.name] ?? next.name;
        }
      }
      if (!pickup && fare.tripId) note = close ? 'Pull over to let your passenger out' : fare.parkRide ? parkDrop + ' · ' + Math.ceil(fare.left) + ' s' : '';
      // (owner, 2026-12-24: two hints under the car were too much; the drop-off arrow and the map card already say where)
    } else if (receipt) note = receiptLine(receipt, performance.now() / 1000);
    else if (fare?.depleted) note = 'Fare ran out · passenger getting out';
    else if (riderState==='exiting' || riderState==='alighting') note = 'Passenger getting out';
    else if (finished) note = 'Arrived at ' + destination;
    else if (fare?.phase === 'complete') note = 'Fare complete';
    else if (fare?.phase === 'expired') note = 'Fare expired';
    else if (mode === 'tour') note = 'Riding along · steer to take over';
    if (goal) ({ dir, name, arrow } = goalText(goal));
    if(signalWait && !(receipt && note)) note = greenNote(fare?.phase==='drop' ? note : '', signalWait);
    el('turn').textContent = arrow;
    el('street').textContent = name;
    el('direction').textContent = dir;
    // Only generic directions repeat the arrow. Keep braking, boarding and traffic signals.
    el('notice').classList.toggle('marina-pickup', note === marinaPickup);
    el('notice').classList.toggle('park-drop', note === parkDrop);
    el('notice').classList.toggle('fare-receipt', Boolean(receipt && !target));
    el('notice').hidden = !note;
    el('notice').textContent = note;
    drawMap(car, pos, target, Boolean(goal));
  }
  function walking(player, cab, canEnter, place, goal = null) {
    const distance = Math.hypot(player.x - cab.x, player.z - cab.z);
    el('place').textContent = place ?? map.placeAt(player);
    const { dir, name, arrow } = goal ? goalText(goal) : { dir: 'ON FOOT', name: map.streetAt(player) ?? el('place').textContent, arrow: '●' };
    el('direction').textContent = dir;
    el('street').textContent = name;
    el('turn').textContent = arrow;
    el('notice').classList.remove('marina-pickup', 'park-drop', 'fare-receipt');
    el('notice').hidden = false;
    el('notice').textContent = canEnter ? withKey('Get back in', 'F') : 'Your car · ' + formatDistance(distance);
    drawMap(player, route.nearest(player.x, player.z), cab, Boolean(goal));
  }
  return { paint, walking, setRoute, placeAt: map.placeAt, refreshWorld: map.refresh, info: map.info };
}
