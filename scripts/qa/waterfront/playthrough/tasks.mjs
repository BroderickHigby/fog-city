// The team's tasks are GitHub issues of this repository, each with its pass or fail tests. A step (or a whole scenario) that plays
// one of them names the issue, `s.step(name, fn, { task: '#502' })` or `task` in the scenario, and a failed one prints it with the
// thread that repairs it: whoever reads the night's report knows where the fault goes. No personal details: this repository is public.
export const TASKS = Object.freeze({
  '#411': { task: 'Ten-minute loop from the Ferry Building to the Presidio', thread: 'Polish the full game experience' },
  '#416': { task: 'Controller, landscape and engine sound checked by hand and robot', thread: 'Automate full playthroughs of the game' },
  '#417': { task: 'Robots play the whole game in Chrome and Safari', thread: 'Automate full playthroughs of the game' },
  '#418': { task: 'Cars flip or get boxed in at known street corners', thread: 'Stop cars flipping at street corners' },
  '#421': { task: 'Faster start of the website game', thread: 'Load the web game in under ten seconds' },
  '#435': { task: 'Sound: music over engine, strong top end, real boost bang', thread: 'Improve the game\'s sound and voices' },
  '#444': { task: 'Traffic lights that hang over the road', thread: 'Improve how streets and buildings look' },
  '#453': { task: 'Big wrecks crumple for real, then the car blinks back', thread: 'Make jumps and crashes feel fun' },
  '#458': { task: 'The driver comes out of the car in jumps and big crashes', thread: 'Add skateboard hill bombing' },
  '#459': { task: 'The Alcatraz heist: boat, gold, patrol boats, then the bridge', thread: 'Build the Alcatraz heist mission' },
  '#461': { task: 'Robots come in waves, with a kill count and a wave count', thread: 'Build Robot night with guns' },
  '#463': { task: 'The player falls down when too many robots reach them', thread: 'Build Robot night with guns' },
  '#464': { task: 'A clear warning before the robots attack', thread: 'Build Robot night with guns' },
  '#465': { task: 'Floating battery packs for the ray gun', thread: 'Build Robot night with guns' },
  '#469': { task: 'Ray gun on foot: draw it, hold to fire, people turn into robots', thread: 'Build Robot night with guns' },
  '#470': { task: 'Shorter red lights, free to run', thread: 'Make races and driving more fun' },
  '#474': { task: 'Rockets on the player\'s car that blow up other cars', thread: 'Make races and driving more fun' },
  '#475': { task: '24 close rivals in every race', thread: 'Make races and driving more fun' },
  '#476': { task: 'Higher top speed and eight boost bottles that work', thread: 'Make races and driving more fun' },
  '#483': { task: 'Start in a random iconic race', thread: 'Start in iconic races across the city' },
  '#488': { task: 'Small faults found while checking the game', thread: 'Automate full playthroughs of the game' },
  '#489': { task: 'Miles and feet, less text on the screen', thread: 'Polish the full game experience' },
  '#491': { task: 'Never stuck in a mission; pickups end by themselves', thread: 'Polish the full game experience' },
  '#493': { task: 'City map: M opens it and all buttons work', thread: 'Add better game loops and fun activities' },
  '#502': { task: 'Sharp turning, strong brakes, real drift', thread: 'Make races and driving more fun' },
  '#518': { task: 'Controller: the right stick, the guide and the layout', thread: 'Automate full playthroughs of the game' },
  '#520': { task: 'Real players see each other drive, with names', thread: 'Automate full playthroughs of the game' },
  '#559': { task: 'Something fun happens near the car every minute of a free drive', thread: 'Automate full playthroughs of the game' },
  '#573': { task: 'One story from the first race to the last', thread: 'Polish the full game experience' },
  '#617': { task: 'A rider gets in, also when the car rolled on a little', thread: 'Automate full playthroughs of the game' },
  '#920': { task: 'Out of a moving car in a highway tunnel, the driver stays on the road', thread: 'Automate full playthroughs of the game' },
  '#947': { task: 'Dax\'s chase box stands clear of the row of controls', thread: 'Automate full playthroughs of the game' },
  '#948': { task: 'On a phone the gnome count covers no call of a mission', thread: 'Automate full playthroughs of the game' },
  '#951': { task: 'A car that the player bumps rolls through people who cross the street', thread: 'Automate full playthroughs of the game' },
  '#965': { task: 'Smart trainer: after a fall from the bike the rider sits on the bike again', thread: 'Automate full playthroughs of the game' },
  // (a finished task has no open issue of its own: a robot that sees it broken names the keep list, issue 529)
  'keep 0 to 60': { issue: '#529', task: '0 to 60 in under 2 seconds', thread: 'Make races and driving more fun' },
  'keep food carts': { issue: '#529', task: 'Food carts move when hit', thread: 'Make jumps and crashes feel fun' },
  // The keep list line by line (issue 529), with the thread that repairs a line that got worse. ../keep.mjs measures them.
  'keep 1': { issue: '#529', task: 'line 1, drifting', thread: 'Make races and driving more fun' },
  'keep 2': { issue: '#529', task: 'line 2, turning', thread: 'Make races and driving more fun' },
  'keep 3': { issue: '#529', task: 'line 3, knocking cars away', thread: 'Make jumps and crashes feel fun' },
  'keep 4': { issue: '#529', task: 'line 4, scratches', thread: 'Improve cars and driving effects' },
  'keep 5': { issue: '#529', task: 'line 5, fog', thread: 'Make night driving look amazing' },
  'keep 6': { issue: '#529', task: 'line 6, kites', thread: 'Raise parks, trees and people to AAA' },
  'keep 7': { issue: '#529', task: 'line 7, the grass of Crissy Field', thread: 'Raise parks, trees and people to AAA' },
  'keep 8': { issue: '#529', task: 'line 8, people doing random things', thread: 'Raise parks, trees and people to AAA' },
  'keep 9': { issue: '#529', task: 'line 9, the game\'s own robots', thread: 'Build Robot night with guns' },
  'keep 10': { issue: '#529', task: 'line 10, burning robots', thread: 'Build Robot night with guns' },
  'keep 11': { issue: '#529', task: 'line 11, the heavy ray gun', thread: 'Build Robot night with guns' },
  'keep 12': { issue: '#529', task: 'line 12, night driving', thread: 'Make night driving look amazing' },
  'keep 13': { issue: '#529', task: 'line 13, cars close up', thread: 'Improve cars and driving effects' },
  'keep 14': { issue: '#529', task: 'line 14, taking a car from the street', thread: 'Make every car drive its own way' },
  'keep 15': { issue: '#529', task: 'line 15, drift smoke', thread: 'Improve cars and driving effects' },
  'keep 16': { issue: '#529', task: 'line 16, City Hall, the smile sculpture and the Cliff House', thread: 'Improve how streets and buildings look' },
  'keep 17': { issue: '#529', task: 'line 17, Dax wins about 7 of 10, and horns', thread: 'Make races and driving more fun' },
});

/** #502 "Sharp turning, strong brakes, real drift", thread "Make races and driving more fun". A task that this list does not know is an error of the scenario. */
export function taskLine(id) {
  const t = TASKS[id];
  if (!t) throw new Error(`No task ${id} in tasks.mjs`);
  return `${t.issue ?? id} "${t.task}", thread "${t.thread}"`;
}
