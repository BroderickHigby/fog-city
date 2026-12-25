// The two halls of the Japan Center beside the Peace Plaza (1968): low, wide and mostly closed, pale concrete between
// flat posts, a deep level roof edge, and glass shop fronts at the plaza. Form and sources: pier-70.mjs, README.md.
// `foot` is the level of the plaza; Geary Boulevard lies three meters lower, so the walls run down past it.

const shops = { kind: 'arches', every: 4.7, width: 3.9, height: 3.3, square: true, glazed: true };
const slots = { kind: 'steel', every: 9.4, width: 3, sill: 5, height: 1.1, frame: 'bronze' };
const hall = (s, t, eave, faces) => ({ s, t, eave, roof: 'flat', eaves: 0.9, panels: 4.7, faces });

export const JAPAN_CENTER = Object.freeze([
  { id: '201006.0000261', name: 'Japan Center, west hall', tone: 'panel', frame: [-3247.4, 1152.4, -0.9876, 0.1567], foot: 46.75, below: 5.6, blocks: [
    hall([-47.7, 47.1], [1, 28.2], 7.6, { '-s': shops, '+t': { ...shops, every: 14.1 }, '+s': slots }),
    hall([-47.7, 47.5], [-18.8, 1], 7.6, { '-s': shops, '+s': slots, '-t': slots }),
    hall([-47.7, 20.2], [-27.6, -18.8], 7.6, { '-s': shops, '+s': slots, '-t': slots }),
  ] },
  { id: '201006.0000798', name: 'Japan Center, east hall', tone: 'panel', frame: [-3120.33, 1132.08, 0.9874, -0.1582], foot: 47.3, below: 3.2, blocks: [
    hall([-33, 6.6], [-28.2, 9], 9.4, { '-s': shops, '-t': { ...shops, every: 14.1 }, '+s': slots }),
    hall([-33, 33], [9, 28.2], 9.4, { '-s': shops, '+t': slots, '+s': slots, '-t': slots }),
  ] },
]);
export const JAPAN_CENTER_PARTS = Object.freeze([{ name: 'Japan Center', x: -3180, z: 1140, holds: () => true }]);
