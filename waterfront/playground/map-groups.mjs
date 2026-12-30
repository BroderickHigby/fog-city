// The city map's chips: four groups over the map, so a player hides a whole sort of thing with one press. The key in the side
// list still shows and hides one kind at a time.

export const MAP_GROUPS = Object.freeze([
  { id: 'missions', label: 'Missions', colour: '#ff6b8a', ids: ['mission'] },
  { id: 'races', label: 'Races', colour: '#62b8ff', ids: ['trial', 'drift', 'trap', 'jump'] },
  { id: 'jobs', label: 'Jobs', colour: '#7ee8c3', ids: ['delivery', 'cargo', 'oranges', 'curb', 'loops-gigs', 'coldchain'] },
  { id: 'explore', label: 'Explore', colour: '#b99bff', ids: [] },
]);

/** The group of a kind or layer id; one nobody named is something to explore. */
export function groupOf(id) {
  return MAP_GROUPS.find((g) => g.ids.includes(id))?.id ?? 'explore';
}

const members = (group, ids) => ids.filter((id) => groupOf(id) === group);

/** true: all of the group shown; false: not all; null: the group has nothing on this map, so no chip. */
export function chipOn(group, filter, ids) {
  const m = members(group, ids);
  return m.length ? m.every((id) => filter.has(id)) : null;
}

/** A press: a group all shown is hidden, any other is shown whole. */
export function toggleGroup(group, filter, ids) {
  const m = members(group, ids), on = chipOn(group, filter, ids);
  for (const id of m) if (on) filter.delete(id); else filter.add(id);
}
