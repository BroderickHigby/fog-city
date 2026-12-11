// The current mission's place in the world: a ring on the ground at the trigger's own radius
// (stepping inside it is what starts the step) and a light column you can see over the
// buildings. Before this, Demo Day's 25 m plaza trigger was invisible.
import * as THREE from "three";
import type { SimState } from "../sim/contract.ts";
import { missionMarker, type MissionMarker } from "../presentation/mission-marker.ts";
import { retireRenderTree } from "./renderer-warmup.ts";

export { missionMarker, type MissionMarker } from "../presentation/mission-marker.ts";

const SEGMENTS = 96;
/** The ring's band, metres inside the trigger's edge. */
const BAND = 0.7;
const BEAM_HEIGHT = 60, BEAM_RADIUS = 0.9;
const COLOUR = 0xffbb35;

/** A ground ring that follows the terrain (SF's hills): each vertex sits on the ground under it. */
export function missionRingGeometry(marker: Pick<MissionMarker, "x" | "z" | "radius">, ground: (x: number, z: number) => number): THREE.BufferGeometry {
  const positions = new Float32Array((SEGMENTS + 1) * 2 * 3), index: number[] = [];
  const outer = Math.max(1, marker.radius), inner = Math.max(.5, outer - BAND);
  for (let i = 0; i <= SEGMENTS; i++) {
    const angle = (i / SEGMENTS) * Math.PI * 2, s = Math.sin(angle), c = Math.cos(angle);
    for (let j = 0; j < 2; j++) {
      const r = j === 0 ? inner : outer, x = marker.x + s * r, z = marker.z + c * r, y = ground(x, z);
      positions.set([x - marker.x, (Number.isFinite(y) ? y : 0) + .12, z - marker.z], (i * 2 + j) * 3);
    }
    if (i < SEGMENTS) { const a = i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

export class MissionMarkerLayer {
  readonly root = new THREE.Group();
  private readonly ground: (x: number, z: number) => number;
  private ring: THREE.Mesh | null = null;
  private beam: THREE.Mesh | null = null;
  private key = "";
  private current: MissionMarker | null = null;
  private disposed = false;

  constructor(scene: THREE.Scene, ground: (x: number, z: number) => number) {
    this.ground = ground;
    this.root.name = "mission-marker";
    this.root.visible = false;
    scene.add(this.root);
  }

  private allocate(): void {
    if (this.ring) return;
    const ringMaterial = new THREE.MeshBasicMaterial({ color: COLOUR, transparent: true, opacity: .7, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.ring = new THREE.Mesh(new THREE.BufferGeometry(), ringMaterial);
    this.ring.name = "mission-marker-ring"; this.ring.renderOrder = 2; this.ring.frustumCulled = false;
    const beamMaterial = new THREE.MeshBasicMaterial({ color: COLOUR, transparent: true, opacity: .28, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(BEAM_RADIUS, BEAM_RADIUS, BEAM_HEIGHT, 16, 1, true).translate(0, BEAM_HEIGHT / 2, 0), beamMaterial);
    this.beam.name = "mission-marker-beam"; this.beam.renderOrder = 2;
    for (const mesh of [this.ring, this.beam]) { mesh.castShadow = false; mesh.receiveShadow = false; this.root.add(mesh); }
  }

  update(state: Readonly<SimState>, playerId: string): void {
    if (this.disposed) return;
    const marker = missionMarker(state, playerId);
    this.current = marker;
    this.root.visible = marker !== null;
    if (!marker) return;
    this.allocate();
    const key = `${marker.missionId}:${marker.stepId}:${marker.x}:${marker.z}:${marker.radius}`;
    if (key === this.key) return;
    this.key = key;
    this.ring!.geometry.dispose();
    this.ring!.geometry = missionRingGeometry(marker, this.ground);
    this.root.position.set(marker.x, 0, marker.z);
    const y = this.ground(marker.x, marker.z);
    this.beam!.position.set(0, Number.isFinite(y) ? y : 0, 0);
  }

  /** For tests (window.__fogcity.missionMarker): what is drawn now, in world metres. */
  info(): (MissionMarker & { visible: true }) | { visible: false } {
    return !this.disposed && this.root.visible && this.current ? { ...this.current, visible: true } : { visible: false };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.root.visible = false;
    void retireRenderTree(this.root, () => {
      for (const mesh of [this.ring, this.beam]) {
        if (!mesh) continue;
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
      this.root.removeFromParent(); this.root.clear(); this.ring = null; this.beam = null;
    });
  }
}
