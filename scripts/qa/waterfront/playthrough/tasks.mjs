// The team's task board has pass or fail tests on each task. A step (or a whole scenario) that plays one of them names the
// task, `s.step(name, fn, { task: 'FOG-72' })` or `task` in the scenario, and a failed one prints it with the thread that
// repairs it: whoever reads the night's report knows where the fault goes. Only the board's words: this repository is public.
export const TASKS = Object.freeze({
  'FOG-4': { task: 'Sharp turning, strong brakes, real drift', thread: 'Make races and driving more fun' },
  'FOG-9': { task: 'City map: M opens it and all buttons work', thread: 'Add better game loops and fun activities' },
  'FOG-10': { task: 'Never stuck in a mission; pickups end by themselves', thread: 'Polish the full game experience' },
  'FOG-16': { task: 'Higher top speed and eight boost bottles that work', thread: 'Make races and driving more fun' },
  'FOG-22': { task: 'Get out of the car while it moves', thread: 'Add skateboard hill bombing' },
  'FOG-37': { task: 'Sound: music over engine, strong top end, real boost bang', thread: 'Improve the game\'s sound and voices' },
  'FOG-45': { task: 'Robots play the whole game in Chrome and Safari', thread: 'Automate full playthroughs of the game' },
  'FOG-60': { task: 'Cars flip or get boxed in at known street corners', thread: 'Stop cars flipping at street corners' },
  'FOG-62': { task: 'Controller, landscape and engine sound checked by hand and robot', thread: 'Automate full playthroughs of the game' },
  'FOG-69': { task: 'Ten-minute loop from the Ferry Building to the Presidio', thread: 'Polish the full game experience' },
  'FOG-70': { task: '24 close rivals in every race', thread: 'Make races and driving more fun' },
  'FOG-71': { task: 'Rockets on his car that blow up other cars', thread: 'Make races and driving more fun' },
  'FOG-72': { task: '0 to 60 in under 2 seconds', thread: 'Make races and driving more fun' },
  'FOG-73': { task: 'Shorter red lights, free to run', thread: 'Make races and driving more fun' },
  'FOG-75': { task: 'Traffic lights that hang over the road', thread: 'Improve how streets and buildings look' },
  'FOG-79': { task: 'Food carts move when hit', thread: 'Make jumps and crashes feel fun' },
  'FOG-80': { task: 'Miles and feet, less text on the screen', thread: 'Polish the full game experience' },
});

/** FOG-72 "0 to 60 in under 2 seconds", thread "Make races and driving more fun". A task that this list does not know is an error of the scenario. */
export function taskLine(id) {
  const t = TASKS[id];
  if (!t) throw new Error(`No task ${id} in tasks.mjs`);
  return `${id} "${t.task}", thread "${t.thread}"`;
}
