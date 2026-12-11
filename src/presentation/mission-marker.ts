import { MISSIONS } from "../content/catalog.ts";
import type { SimState } from "../sim/contract.ts";
import { gameplaySnapshot } from "../sim/player/adapter.ts";
import { missionPlace } from "../sim/missions/system.ts";

/** Where the current mission wants the founder to go, drawn in the world (render/mission-marker.ts). */
export interface MissionMarker {
  missionId: string;
  stepId: string;
  label: string;
  x: number;
  z: number;
  /** The trigger's own radius: stepping inside the ring is what starts the step. */
  radius: number;
}

/**
 * The active mission's place to walk into: an enterArea trigger (Demo Day's plaza) or a goto
 * target. Nothing while a step needs no place, or while the mission waits on "Try again".
 */
export function missionMarker(state: Readonly<SimState>, playerId: string): MissionMarker | null {
  const progress = gameplaySnapshot({ state }).missions.players[playerId];
  if (!progress || progress.status !== "active") return null;
  const mission = MISSIONS.find(value => value.id === progress.missionId);
  const step = mission?.steps.find(value => value.id === progress.stepId);
  if (!mission || !step) return null;
  const place = step.type === "trigger" && step.event.kind === "enterArea" ? step.event.place : step.type === "goto" ? step.target : undefined;
  if (!place) return null;
  const at = missionPlace(place);
  return { missionId: mission.id, stepId: step.id, label: place.label ?? mission.title, x: at.x, z: at.z, radius: place.radiusM ?? 25 };
}
