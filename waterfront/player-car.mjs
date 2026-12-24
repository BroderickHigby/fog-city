// The player's own car: the one fares ride in. Two to choose from, in the garage: the
// Foschia Spider (the default) and the open taxi. The page loads only the chosen one, so the other costs no memory and no start time; a new
// choice starts the page again. `?cab=taxi`, `?cab=foschia-spider` and `?cab=sedan` (the closed taxi) override it.

export const PLAYER_CARS = Object.freeze(['taxi', 'foschia-spider']);
export const DEFAULT_CAR = 'foschia-spider';
export const CAR_KEY = 'fog-city-car.v1';

const pageStorage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** The id of the car the player drives: 'taxi' or a sports car's id. */
export function playerCar(params = new URLSearchParams(globalThis.location?.search ?? ''), storage = pageStorage()) {
  const asked = params.get('cab');
  if (PLAYER_CARS.includes(asked)) return asked;
  // (any other ?cab= is the closed taxi, or a parked car the player starts in with the taxi behind it)
  if (asked) return 'taxi';
  let saved = null;
  try { saved = storage?.getItem(CAR_KEY); } catch { /* private window */ }
  return PLAYER_CARS.includes(saved) ? saved : DEFAULT_CAR;
}

/** Keep the choice. Returns the address that starts the game in it (null for an unknown car). */
export function chooseCar(id, href = globalThis.location?.href, storage = pageStorage()) {
  if (!PLAYER_CARS.includes(id)) return null;
  const url = new URL(href);
  url.searchParams.delete('cab');
  try { storage.setItem(CAR_KEY, id); } catch { url.searchParams.set('cab', id); } // (no storage: the address carries it)
  return url.href;
}
