// Behind the loading photo nothing stops the page for a graphics program (2026-12-25).
//
// On a player's first visit a Mac makes the chip's version of each program at its first draw, one after the other in the
// graphics process, some 55 ms each. Right before that draw three.js asks this process for the program's uniforms, and the
// answer waits for every program that was drawn before. So the page stood still for 11 of the 23 seconds behind the photo,
// and the city was built after that instead of beside it.
//
// While the photo is up nobody sees a picture, so a picture may leave things out:
//   - a program's uniforms are read ahead, when no other program is on its way: then the answer comes at once;
//   - a picture draws only with programs that were read, and only as many new ones as the pace allows (first-draw-pace.mjs).
//     It leaves out the rest, in the shadow map too, and never waits;
//   - when those are made, the next picture brings the next ones. Until then the page builds the city.
// The photo goes when the view lacks nothing (look-around.js createLeftOut) and no shadow is missing.
//
// three.js asks for the uniforms in its own setProgram, before it has changed anything for the draw: there, and only there, it
// is known which program an object needs (a material has several: for one car and for a row of them, for its shadow). So
// the question itself is answered with NOT_YET, and draw() catches it.

/** The answer to a draw whose program is not ready. */
export const NOT_YET = new Error('the program of this object is not ready yet (air-perf/behind-photo.mjs)');

/** may(kind): the pace lets one more new program out (it counts it), for a draw of this kind (see draw). note(): one went out without asking. */
export function createPhotoPrograms({ may, note = () => {}, now = () => performance.now() }) {
  const own = new Map(); // a program that no draw has used -> its own way to its uniforms
  const read = new Set(); // of those: read ahead
  let asking = null, reading = false; // asking: what the draw that runs now is for (see draw)
  let lacks = { view: new Set(), shadow: new Set() }, next = { view: new Set(), shadow: new Set() }; // what the last picture left out, and this one
  const stats = { drawn: 0, leftOut: 0, read: 0, pictures: 0 };
  const used = (program) => { program.getUniforms = own.get(program); own.delete(program); read.delete(program); stats.drawn++; };
  const gone = (program) => program.program === undefined || program.usedTimes === 0; // (three let it go with its last material)
  return {
    stats,
    /** A new program: from now on a draw has to ask for it. */
    watch(program) {
      if (own.has(program)) return;
      const uniforms = program.getUniforms;
      own.set(program, uniforms);
      program.getUniforms = function () {
        if (!own.has(program)) return uniforms.call(this);
        if (!reading) {
          if (asking === null) note(); // (a picture of its own, a photograph for a far tree: that one cannot leave it out)
          else if (!read.has(program) || !may(asking)) { next[asking]?.add(program); throw NOT_YET; }
          used(program);
        }
        return uniforms.call(this);
      };
    },
    /** A draw of the game's own scene: 'view', 'shadow', or for its program only 'needed' (a start waits for it) or 'aside'. False: left out, its program is not ready. */
    draw(kind, run) {
      const was = asking;
      asking = kind;
      try { run(); return true; } catch (error) {
        if (error !== NOT_YET) throw error;
        stats.leftOut++;
        return false;
      } finally { asking = was; }
    },
    /** Nothing is on its way: the uniforms of the linked programs are read, what the last picture left out first, then the `others`. skip(program): somebody else sees to it. */
    readAhead(budgetMs, skip = () => false, others = own.keys()) {
      const t0 = now();
      reading = true;
      try {
        for (const program of new Set([...lacks.view, ...lacks.shadow, ...others])) {
          if (!own.has(program) || read.has(program)) continue;
          if (gone(program)) { own.delete(program); continue; }
          if (skip(program) || !program.isReady()) continue;
          program.getUniforms(); program.getAttributes();
          read.add(program); stats.read++;
          if (now() - t0 >= budgetMs) break;
        }
      } finally { reading = false; }
    },
    /** Is there a linked one that nobody has read yet? */
    asks(skip = () => false) {
      for (const program of own.keys()) if (!read.has(program) && !gone(program) && !skip(program) && program.isReady()) return true;
      return false;
    },
    isRead: (program) => !own.has(program) || read.has(program),
    /** It was drawn elsewhere (ready-made.mjs): no draw has to ask for it any more. */
    known(program) { if (own.has(program)) { program.getUniforms = own.get(program); own.delete(program); read.delete(program); } },
    /** A picture is over. */
    picture() {
      [lacks, next] = [next, lacks];
      next.view.clear(); next.shadow.clear();
      stats.pictures++;
    },
    /** Would another picture bring something that the last one left out? (Of those made elsewhere, known(): once all of them are.) */
    ready() {
      let left = 0, made = 0;
      for (const kind of [lacks.view, lacks.shadow]) for (const program of kind) { if (read.has(program)) return true; if (gone(program)) continue; if (own.has(program)) left++; else made++; }
      return made > 0 && left === 0;
    },
    lacksShadows() { for (const program of lacks.shadow) if (own.has(program) && !gone(program)) return true; return false; },
    get left() { return own.size; },
    /** The photo goes: each program answers for itself again. */
    end() { for (const [program, uniforms] of own) program.getUniforms = uniforms; own.clear(); read.clear(); },
  };
}

/** So long (ms) a picture behind the start menu may draw what no picture had before. */
export const FIRST_LOOKS_MS = 20;
/**
 * Behind the start menu, before the press, the page is wanted between two pictures: somebody may press. What a picture draws for the first time
 * costs it most, because its shapes and pictures go to the chip then (60 ms in the first picture at the Ferry Building). So when that took `most`
 * ms, the rest of what is new is left out, and the next picture goes on. off(): the photo is in front, and the page may stand still.
 */
export function createFirstLooks({ off, most = FIRST_LOOKS_MS, now = () => performance.now() }) {
  const had = new WeakSet();
  let spent = 0, leaves = false, left = false; // (leaves, left: something was left out of this picture, of the last one)
  const isNew = (object) => !off() && !had.has(object);
  return {
    /** Does this picture have time for the object? */
    may(object) { if (!isNew(object) || spent < most) return true; leaves = true; return false; },
    /** run(): draws it, and says whether it could be drawn. */
    draw(object, run) {
      if (!isNew(object)) return run();
      const from = now(), drawn = run();
      spent += now() - from;
      if (drawn) had.add(object);
      return drawn;
    },
    /** A picture is over. */
    picture() { left = leaves; leaves = false; spent = 0; },
    /** Did the last picture have no time for something? */
    get left() { return left; },
  };
}
