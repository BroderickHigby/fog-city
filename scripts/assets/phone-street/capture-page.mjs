// The part of capture.mjs that runs inside the page of the full game.

/**
 * Gives the page `window.capture`: { stop(x, z), finish() }.
 *   stop     sends each finished shape near this place of the course that it has not sent yet;
 *   finish   sends the lists: shapes.json, places.json (where the repeated things stand), materials.json, pictures.json.
 * points: [[x, z], ...] along the course; to: the address that takes the files. (It is handed over as text: nothing from outside.)
 */
export function installCapture({ points, to }) {
  const REACH = 260, FAR_REACH = 6000, PLACES = 700, CELL = 100; // metres
  // What moves, what the small race draws by itself, and the cars.
  const OUT = new RegExp(['^(Group(#\\d+)?/Group)', '^traffic/', 'promenade', 'bicycles', 'park life', 'drift:', '^race:', 'progress:', 'player-contact', 'parked:contact', 'night-lights', 'sky',
    'streetcars/(?!streetcar-(track|wire|pole|stop))', 'real-cars', 'bike-share', 'street-row-2', 'street-life:', 'deck cars', 'roof cars', 'grocery:cars', 'parked cars', 'Alamo Square', 'emitters',
    'birds?', 'gulls?', 'smoke', 'spark', 'confetti', 'route-line', 'arrows', 'marker', 'SkyStar', 'cable-car(?!-track)', 'streetcar-cabin'].join('|'), 'i');
  const CAR_PICTURE = /(_lod\d|_mid)_(base|orm|normal)|paint_ao|far_base|driver|walker|crowd|humanoid/i, CAR_MATERIAL = /^(paint(\.\d+)?$|paint_(graphite|red)$|rubber|plastic|interior|fleet_glass|fascia|tyre|rim|light_headlight|light_tail)/; // (bridges, bollards and alarm boxes have paints of other names)
  const SEEN_FROM_AFAR = /landmark|far:|bridge|Coastal|Coit|Alcatraz|island|harbor/i;

  const scene = window.seenByThree.filter((it) => it.isScene).sort((a, b) => b.children.length - a.children.length)[0];
  const shapes = new Map(), repeated = new Map(), materials = new Map(), pictures = new Map(), heads = [], spot = scene.position.clone(), matrix = scene.matrixWorld.clone();
  const send = async (name, body) => { const answer = await fetch(`${to}/${name}`, { method: 'POST', body }); if (!answer.ok) throw Error(`${name} was not taken`); };
  const listOf = (it) => [it].flat();
  const shown = (o) => { for (let at = o; at; at = at.parent) if (!at.visible) return false; return true; };
  const nameOf = (o) => { const path = []; for (let at = o; at && at !== scene; at = at.parent) path.unshift(at.name || at.type + (at.parent === scene ? '#' + scene.children.indexOf(at) : '')); return path.join('/'); };

  const cells = new Map(), cellOf = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  for (const [x, z] of points) { const key = cellOf(x, z); if (!cells.has(key)) cells.set(key, []); cells.get(key).push([x, z]); }
  /** Metres from the course, up to five cells away. */
  function fromCourse(x, z) {
    let best = 1e9;
    for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) for (const p of cells.get(cellOf(x + i * CELL, z + j * CELL)) ?? []) best = Math.min(best, Math.hypot(p[0] - x, p[1] - z));
    return best;
  }

  function pictureOf(t) {
    if (!pictures.has(t.uuid)) pictures.set(t.uuid, { t, id: 'x' + pictures.size });
    return pictures.get(t.uuid).id;
  }
  function materialOf(m) {
    if (!materials.has(m.uuid)) {
      const maps = {};
      for (const key in m) if (m[key]?.isTexture && key !== 'envMap') maps[key] = pictureOf(m[key]);
      materials.set(m.uuid, {
        id: 'm' + materials.size, name: m.name, type: m.type, color: m.color?.toArray(), rough: m.roughness, metal: m.metalness, transparent: m.transparent, opacity: m.opacity,
        alphaTest: m.alphaTest, side: m.side, vc: m.vertexColors, flat: m.flatShading, polygonOffset: m.polygonOffset, visible: m.visible, maps,
      });
    }
    return materials.get(m.uuid).id;
  }
  /** What we know of a mesh: { id, name, seen, hid: metres to the nearest place from which it was shown or hidden }, or null for what stays out. */
  function known(o) {
    if (!shapes.has(o.uuid)) {
      const name = nameOf(o), all = listOf(o.material);
      const out = OUT.test(name) || !all[0] || all.some((m) => m.isShaderMaterial || CAR_MATERIAL.test(m.name) || Object.values(m).some((t) => t?.isTexture && CAR_PICTURE.test(t.name || t.source?.data?.src || '')));
      shapes.set(o.uuid, out ? null : { name, seen: 1e9, hid: 1e9, id: 'g' + shapes.size });
    }
    return shapes.get(o.uuid);
  }
  /** Adds the places of a repeated thing near (x, z). True when this thing is new. */
  function addPlaces(o, it, x, z) {
    const key = o.geometry.uuid + listOf(o.material).map((m) => m.uuid).join(), isNew = !repeated.has(key), tint = o.instanceColor?.array;
    if (isNew) repeated.set(key, { id: it.id, list: new Map() });
    const { list } = repeated.get(key);
    for (let i = 0; i < o.count; i++) {
      const e = matrix.fromArray(o.instanceMatrix.array, i * 16).premultiply(o.matrixWorld).elements;
      if (Math.hypot(e[12] - x, e[14] - z) > PLACES || (e[0] === 0 && e[5] === 0 && e[10] === 0)) continue;
      const place = [12, 13, 14, 0, 8].map((k) => e[k].toFixed(2)).join();
      if (!list.has(place)) list.set(place, { m: Array.from(e, (v) => +v.toFixed(5)), c: tint ? [0, 1, 2].map((k) => +tint[3 * i + k].toFixed(4)) : null });
    }
    return isNew;
  }
  async function sendShape(o, it) {
    const { index, attributes, groups, drawRange } = o.geometry, attrs = {}, parts = [];
    if (index) parts.push(Uint32Array.from({ length: index.count }, (_, i) => index.getX(i)));
    for (const [name, a] of Object.entries(attributes)) {
      if (a.isInstancedBufferAttribute || (!a.array && !a.data?.array)) continue;
      const all = new Float32Array(a.count * a.itemSize);
      for (let i = 0, at = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) all[at++] = a.getComponent(i, c);
      attrs[name] = { size: a.itemSize, count: a.count }; parts.push(all);
    }
    heads.push({ it, head: {
      id: it.id, name: it.name, inst: !!o.isInstancedMesh, index: index?.count ?? 0, attrs, groups: groups?.length ? groups.map((g) => ({ ...g })) : null,
      dr: { start: drawRange.start, count: Number.isFinite(drawRange.count) ? drawRange.count : null }, mats: listOf(o.material).map(materialOf), matrix: o.isInstancedMesh ? null : o.matrixWorld.toArray(),
    } });
    await send(`shapes/${it.id}.bin`, new Blob(parts));
  }
  /** The picture as a file, or nothing for a kind that the race does not need. */
  function drawn(image) {
    const { width, height, data } = image, canvas = Object.assign(document.createElement('canvas'), { width, height }), pen = canvas.getContext('2d', { willReadFrequently: true });
    if (!data) pen.drawImage(image, 0, 0);
    else if (data instanceof Uint8Array || data instanceof Uint8ClampedArray) {
      const out = pen.createImageData(width, height), per = data.length / (width * height);
      for (let i = 0; i < width * height; i++) for (let c = 0; c < 4; c++) out.data[4 * i + c] = c < per ? data[per * i + c] : c === 3 ? 255 : data[per * i];
      pen.putImageData(out, 0, 0);
    } else return null;
    return new Promise((done) => canvas.toBlob(done, 'image/png'));
  }

  window.capture = {
    async stop(x, z) {
      scene.updateMatrixWorld(true);
      const fresh = [];
      scene.traverse((o) => {
        if (!o.isMesh || o.isSkinnedMesh || !o.geometry?.attributes?.position) return;
        const it = known(o), visible = shown(o);
        if (!it) return;
        if (o.isInstancedMesh) { if (visible && o.count && addPlaces(o, it, x, z)) fresh.push([o, it]); return; }
        if (!o.geometry.boundingSphere) try { o.geometry.computeBoundingSphere(); } catch { return; }
        const { center, radius } = o.geometry.boundingSphere, c = spot.copy(center).applyMatrix4(o.matrixWorld), away = Math.max(0, Math.hypot(c.x - x, c.z - z) - radius * o.matrixWorld.getMaxScaleOnAxis());
        it[visible ? 'seen' : 'hid'] = Math.min(it[visible ? 'seen' : 'hid'], away);
        if (visible && !it.sent && away < (SEEN_FROM_AFAR.test(it.name) ? FAR_REACH : REACH)) { it.sent = true; fresh.push([o, it]); }
      });
      for (const [o, it] of fresh) await sendShape(o, it);
      return { sent: fresh.length, meshes: shapes.size };
    },
    async finish() {
      const places = {}, list = [];
      for (const { id, list: all } of repeated.values()) places[id] = [...all.values()].map((it) => ({ ...it, n: +fromCourse(it.m[12], it.m[14]).toFixed(1) }));
      for (const { t, id } of pictures.values()) {
        const image = t.image, w = image?.width ?? 0, h = image?.height ?? 0, it = { id, w, h, wrapS: t.wrapS, wrapT: t.wrapT, repeat: t.repeat.toArray(), offset: t.offset.toArray(), flipY: t.flipY };
        try { const file = w && h ? await drawn(image) : null; if (file) { await send(`pictures/${id}.png`, file); it.file = 1; } } catch (e) { it.error = String(e).slice(0, 100); }
        list.push(it);
      }
      await send('shapes.json', JSON.stringify(heads.map(({ it, head }) => ({ ...head, seen: it.seen, hid: it.hid }))));
      await send('places.json', JSON.stringify(places)); await send('materials.json', JSON.stringify([...materials.values()])); await send('pictures.json', JSON.stringify(list));
      return { shapes: heads.length, materials: materials.size, pictures: list.length, lost: list.filter((it) => it.error).length, repeated: repeated.size };
    },
  };
}
