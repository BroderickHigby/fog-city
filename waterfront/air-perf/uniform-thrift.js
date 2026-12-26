// Graphics commands that change nothing are left out (2026-12-24).
//
// A frame of a drive at Medium sent about 9,500 commands to the graphics chip. In Safari's engine each one goes to
// another process, and on a slow computer they are a large part of the frame. Three kinds changed nothing on screen:
//   - spot lights that are off. The city always counts the same number of spot lights (light-balance.js), and three
//     sends the place and direction of each to every shader program in every frame, also with no light in it: 1,500
//     commands for four dark lights at Medium. A dark light's numbers are now sent once, then only when it is lit.
//   - arrays of matrices (the shadow's): three does not compare them with what the program has. Now it is compared.
//   - program switches. three draws solid things in the order of their materials; materials with the same program now
//     follow each other, and what other things cover comes last (UNDER). What is drawn, and the order of see-through things,
//     stay the same.
// ?thrift=0 turns all of it off.

/** A dark light's struct is skipped once the program has it as dark. `light`: three's uniform of one spot light. */
export function skipDark(light) {
  const send = light.setValue;
  let dark = false;
  light.setValue = function (gl, value, textures) {
    const c = value?.color, off = c !== undefined && c.r === 0 && c.g === 0 && c.b === 0;
    if (off && dark) return;
    dark = off;
    send.call(this, gl, value, textures);
  };
}

/** `matrices`: three's uniform of an array of 4x4 matrices. Sends it only when a number differs from the last time. */
export function sendChanged(matrices) {
  const send = matrices.setValue;
  let last = null;
  matrices.setValue = function (gl, value, textures) {
    const size = value.length * 16;
    let same = last !== null && last.length === size;
    if (!same) last = new Float64Array(size);
    for (let i = 0; i < value.length; i++) {
      const e = value[i].elements;
      for (let k = 0, at = i * 16; k < 16; k++, at++) if (last[at] !== e[k]) { last[at] = e[k]; same = false; }
    }
    if (!same) send.call(this, gl, value, textures);
  };
}

/** The changes above, for one program's uniforms. */
export function tuneUniforms(map) {
  for (const light of Object.values(map.spotLights?.map ?? {})) if (light.map?.color) skipDark(light);
  if (map.directionalShadowMatrix) sendChanged(map.directionalShadowMatrix);
}

/**
 * What lies under or behind the rest of the street is drawn last, whenever its program was made: a graphics chip leaves out the
 * pixels of a solid thing that something nearer covers already, and for each pixel the shaders of the road, the walls and the
 * ground are the most expensive ones of a street. In this order: the road hides the ground, a wall the city behind it.
 * (Until 2026-12-25 the order was that in which the programs happened to be made. A start that asks for the street first drew
 * the ground under the whole road first of all: without a graphics chip a picture took 3 seconds instead of 2.)
 */
const UNDER = [/^fc:(road|freeway)/, /^fc:building/, /^fc:ground$/, /^fc:far$/, /^fc:water$/];
/** The place of a material with this name and this program in the order of drawing. */
const placeOf = (name, program) => program + 1e6 * (1 + UNDER.findIndex((under) => under.test(name ?? '')));

/** three's own order for solid things (painterSortStable), with the program before the material (__fcProgram: placeOf). */
export function byProgram(a, b) {
  return a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder
    || (a.material.id === b.material.id ? 0 : (a.material.__fcProgram ?? 0) - (b.material.__fcProgram ?? 0) || a.material.id - b.material.id)
    || a.materialVariant - b.materialVariant || a.z - b.z || a.id - b.id;
}

export function installUniformThrift({ renderer, enabled = true, sort = true }) {
  const stats = { on: false, programs: 0 };
  if (!enabled || !renderer?.properties) return stats;
  stats.on = true;
  const props = renderer.properties, tuned = new WeakSet(), direct = renderer.renderBufferDirect;
  renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
    const out = direct.call(this, camera, scene, geometry, material, object, group);
    const program = props.get(material).currentProgram;
    if (program !== undefined && material.__fcProgramId !== program.id) {
      material.__fcProgramId = program.id;
      material.__fcProgram = placeOf(material.name, program.id);
      // (after its first draw: until then its uniforms are not read, and reading them waits for the link)
      if (!tuned.has(program)) { tuned.add(program); tuneUniforms(program.getUniforms().map); stats.programs++; }
    }
    return out;
  };
  if (sort) renderer.setOpaqueSort(byProgram);
  return stats;
}
