// Traffic signals and stop signs from the pipeline's street-furniture.json
// (pipeline/lib/street-furniture.ts), as instances per street-detail cell: in the layer's shared
// instance pool (instance-pool.ts), or the cell's own instanced meshes. Render-only.
//
// Supplied signal controls use the same phase plan as the cars. The legacy two-axis plan
// remains available for standalone fixtures without controls.
// Models face -z; the renderer sets rotation.y = -heading.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { TICK_HZ } from "../sim/contract.ts";
import { signalPhase, type TrafficSignalControls } from "../sim/traffic-signals.ts";
import { LocalInstances, type InstanceBlock, type InstanceSink } from "./instance-pool.ts";

export interface SignalRecord {
  id: string;
  node: string;
  x: number;
  z: number;
  heading: number;
  group: 0 | 1;
  arm: number;
  ped: number | null;
  /** Approach controlled by a repeat signal on the far side of a crossing. */
  approach?: string;
  /** Name on the green plate that hangs under the arm ("/" starts a second line). */
  armLabel?: string;
  /** Heads on the arm: one at the tip, or a second one a little over a quarter of the way in. */
  armHeads?: 1 | 2;
  /** The arm reaches to the driver's right, from a pole on the left (a median). */
  armRight?: boolean;
  /** Only the arm's heads: this pole has none of its own. */
  bare?: boolean;
  /** Painted the waterfront's muted blue; the city's other poles are bare gray. */
  blue?: boolean;
  /** A crossing that no road of the graph meets: the traffic there never stops, so it rests in green. */
  rest?: boolean;
}

export interface StopSignRecord {
  id: string;
  node: string;
  x: number;
  z: number;
  heading: number;
  allWay: boolean;
}

export const SIGNAL_CYCLE_S = 60;
const GREEN_S = 27;
const YELLOW_S = 3;
const WALK_S = 20;

/** FNV-1a of a string, 32-bit. */
export function hashId(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export type Aspect = "green" | "yellow" | "red";

/** The vehicle aspect and pedestrian WALK of a group at a node at a sim tick. */
export function signalState(node: string, group: 0 | 1, tick: number): { aspect: Aspect; walk: boolean } {
  const offset = hashId(node) % (SIGNAL_CYCLE_S * TICK_HZ);
  const t = (((tick + offset) % (SIGNAL_CYCLE_S * TICK_HZ)) / TICK_HZ + (group === 1 ? SIGNAL_CYCLE_S / 2 : 0)) % SIGNAL_CYCLE_S;
  const aspect: Aspect = t < GREEN_S ? "green" : t < GREEN_S + YELLOW_S ? "yellow" : "red";
  // People cross this leg while the other axis has its green.
  const cross = t - SIGNAL_CYCLE_S / 2;
  return { aspect, walk: cross >= 0 && cross < WALK_S };
}

const POLE_H = 4.75;
const HEAD_Y = 4.0;
/** A mast arm leaves its pole at ARM_Y and rises by ARM_RISE to a level tip; its heads hang above a truck. */
const ARM_Y = 5.0;
const ARM_RISE = 1.35;
const PED_Y = 2.75;
/** The heads of a pole stand on brackets in front of it, the walk signal's two boxes likewise. */
const HEAD_OUT = .34, PED_OUT = .26, PED_SIDE = .19;
const LENS_SPACING = .37;
const armRise = (t: number): number => ARM_Y + ARM_RISE * (1 - (1 - t) ** 2.2);

let signLettering = true;
/** False keeps the name plates under the arms plain green (phones: no lettering picture). Call it before the first cell. */
export function setArmLettering(on: boolean): void { signLettering = on; }

/** The green street name plate that hangs from an arm on two straps: [straps, plate], the plate's centre at the origin. */
const armSigns = new Map<string, { hardware: THREE.BufferGeometry; plate: THREE.BufferGeometry; face: THREE.Material }>();
function armSign(name: string) {
  const cached = armSigns.get(name);
  if (cached) return cached;
  const lines = name.split("/"), w = Math.min(2.3, Math.max(1.5, .34 + .135 * Math.max(...lines.map((l) => l.length)))), h = lines.length > 1 ? .62 : .42;
  const hardware = join([
    new THREE.BoxGeometry(w + .03, h + .03, .03),
    ...[-w * .34, w * .34].map((x) => new THREE.BoxGeometry(.035, .34, .02).translate(x, h / 2 + .16, 0)),
  ]);
  const map = signLettering ? textTexture((ctx, width, height) => {
    ctx.fillStyle = "#17573f";
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = "#eef0ea";
    ctx.lineWidth = 5;
    ctx.strokeRect(6, 6, width - 12, height - 12);
    ctx.fillStyle = "#f4f4eb";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `bold ${Math.round(height / lines.length * .62)}px Arial, Helvetica, sans-serif`;
    lines.forEach((l, i) => ctx.fillText(l, width / 2, height * (i + .5) / lines.length + 3, width - 40));
  }, 512, lines.length > 1 ? 160 : 104) : null;
  const plate = new THREE.PlaneGeometry(w, h).rotateY(Math.PI).translate(0, 0, -.03);
  const face = new THREE.MeshStandardMaterial({ color: map ? 0xffffff : 0x17573f, map, roughness: .6, name: "fc:arm-sign" });
  const result = { hardware, plate, face };
  armSigns.set(name, result);
  return result;
}

interface Protos {
  pole: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  backplate: THREE.BufferGeometry;
  arm: THREE.BufferGeometry;
  armPole: THREE.BufferGeometry;
  /** The upper coat of a blue pole and of a blue mast. */
  poleCoat: THREE.BufferGeometry;
  armPoleCoat: THREE.BufferGeometry;
  lens: THREE.BufferGeometry;
  pedHead: THREE.BufferGeometry;
  post: THREE.BufferGeometry;
  plate: THREE.BufferGeometry;
  plateBack: THREE.BufferGeometry;
  plaque: THREE.BufferGeometry;
  metal: THREE.MeshStandardMaterial;
  housing: THREE.MeshStandardMaterial;
  lensMat: THREE.MeshBasicMaterial;
  stopFace: THREE.MeshStandardMaterial;
  stopBack: THREE.MeshStandardMaterial;
  plaqueMat: THREE.MeshStandardMaterial;
}

let protos: Protos | null = null;

function textTexture(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** An octagon in the xy plane, flat top, facing +z, with UVs over its bounding square. */
function octagon(r: number): THREE.BufferGeometry {
  return new THREE.CircleGeometry(r, 8, Math.PI / 8);
}

/** Geometries as one draw batch, without an index. */
function join(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((g) => { if (!g.index) return g; const n = g.toNonIndexed(); g.dispose(); return n; });
  const out = mergeGeometries(flat, false)!;
  for (const g of flat) g.dispose();
  return out;
}

/** A 12-inch vehicle head: three sections with a seam between them, and a deep round hood cut open underneath over each lens. */
function vehicleHead(): THREE.BufferGeometry {
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [];
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, normal: THREE.Vector3): void => {
    if (b.clone().sub(a).cross(c.clone().sub(a)).dot(normal) < 0) [b, d] = [d, b];
    for (const p of [a, b, c, a, c, d]) { positions.push(p.x, p.y, p.z); normals.push(normal.x, normal.y, normal.z); uvs.push(0, 0); }
  };
  const SEG = 8, FROM = -.62, TO = Math.PI + .62, R = .176, RI = .164, BACK = -.13;
  for (const y of [LENS_SPACING, 0, -LENS_SPACING]) {
    const at = (r: number, angle: number, z: number): THREE.Vector3 => new THREE.Vector3(Math.cos(angle) * r, y + Math.sin(angle) * r, z);
    // The hood is 27 cm deep on top and falls back to 9 cm where it ends below the lens.
    const lip = (angle: number): number => BACK - .09 - .18 * Math.min(1, Math.max(0, (Math.sin(angle) + .58) / 1.1));
    for (let i = 0; i < SEG; i++) {
      const a = FROM + (TO - FROM) * i / SEG, b = FROM + (TO - FROM) * (i + 1) / SEG, mid = (a + b) / 2;
      const n = new THREE.Vector3(Math.cos(mid), Math.sin(mid), 0);
      quad(at(R, a, BACK), at(R, b, BACK), at(R, b, lip(b)), at(R, a, lip(a)), n);
      quad(at(RI, a, BACK), at(RI, b, BACK), at(RI, b, lip(b)), at(RI, a, lip(a)), n.clone().negate());
      quad(at(RI, a, lip(a)), at(RI, b, lip(b)), at(R, b, lip(b)), at(R, a, lip(a)), new THREE.Vector3(0, 0, -1));
    }
  }
  const visors = new THREE.BufferGeometry();
  visors.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  visors.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  visors.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  // (three boxes 1 cm apart show the seams; a narrower one behind closes them)
  const sections = [LENS_SPACING, 0, -LENS_SPACING].map((y) => new THREE.BoxGeometry(.36, LENS_SPACING - .012, .22).translate(0, y, -.02));
  return join([...sections, new THREE.BoxGeometry(.33, 1.09, .16).translate(0, 0, 0), visors]);
}

/** The flat black plate around a head, its corners rounded: front and back. */
function backplate(): THREE.BufferGeometry {
  const w = .31, h = .69, r = .07, shape = new THREE.Shape();
  shape.moveTo(-w + r, -h);
  shape.lineTo(w - r, -h).quadraticCurveTo(w, -h, w, -h + r).lineTo(w, h - r).quadraticCurveTo(w, h, w - r, h)
    .lineTo(-w + r, h).quadraticCurveTo(-w, h, -w, h - r).lineTo(-w, -h + r).quadraticCurveTo(-w, -h, -w + r, -h);
  return join([new THREE.ShapeGeometry(shape, 3).rotateY(Math.PI).translate(0, 0, .02), new THREE.ShapeGeometry(shape, 3).translate(0, 0, .035)]);
}

/** A thin sleeve around a tapered pole from COAT_Y to its top: the second paint of a blue pole, with no new material. */
const COAT_Y = 3.05;
function coat(top: number, foot: number, height: number, sides: number): THREE.BufferGeometry {
  const over = .006, at = foot + (top - foot) * COAT_Y / height;
  return new THREE.CylinderGeometry(top + over, at + over, height - COAT_Y, sides, 1, true).translate(0, (height + COAT_Y) / 2, 0);
}

/** Flared, many-sided skirt at the foot of a pole: [radius, height] rings from the ground. */
function skirt(rings: ReadonlyArray<readonly [number, number]>, sides = 8): THREE.BufferGeometry {
  return new THREE.LatheGeometry(rings.map(([r, y]) => new THREE.Vector2(r, y)), sides);
}

/** Brackets of a pole's own head and of its walk signal. */
function brackets(): THREE.BufferGeometry[] {
  const bar = (x: number, y: number, out: number): THREE.BufferGeometry => new THREE.BoxGeometry(.05, .05, out).translate(x, y, -out / 2);
  return [bar(0, HEAD_Y + .47, HEAD_OUT - .08), bar(0, HEAD_Y - .47, HEAD_OUT - .08)];
}

/** An arm one meter long along +x (each instance stretches it): it rises from the pole, bends to level, and thins to the tip. */
function mastArm(): THREE.BufferGeometry {
  const N = 9, R = 7, pos: number[] = [], uv: number[] = [], index: number[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, y = armRise(t) - ARM_Y, r = .092 - .045 * t;
    for (let k = 0; k <= R; k++) { const a = k / R * Math.PI * 2; pos.push(t, y + Math.cos(a) * r, Math.sin(a) * r); uv.push(0, 0); }
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < R; k++) { const a = i * (R + 1) + k, b = a + R + 1; index.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** The walk signal: two black boxes side by side, each under a short hood (the hand or the walker on the right, the count dark). */
function walkSignal(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const x of [-PED_SIDE, PED_SIDE]) {
    parts.push(new THREE.BoxGeometry(.36, .38, .17).translate(x, 0, -PED_OUT),
      new THREE.BoxGeometry(.38, .018, .13).translate(x, .195, -PED_OUT - .14),
      new THREE.BoxGeometry(.018, .26, .1).translate(x - .18, .065, -PED_OUT - .13),
      new THREE.BoxGeometry(.018, .26, .1).translate(x + .18, .065, -PED_OUT - .13));
  }
  parts.push(new THREE.BoxGeometry(.05, .05, PED_OUT).translate(0, .12, -PED_OUT / 2), new THREE.BoxGeometry(.05, .05, PED_OUT).translate(0, -.12, -PED_OUT / 2));
  return join(parts);
}

/**
 * The lit face of a lamp, on the flat disc of every lens: a field of LEDs behind a tinted, domed lens with a dark
 * gasket; and on a walk signal's disc the orange hand or the white walker. The instance color says which it is.
 */
function lampFace(material: THREE.MeshBasicMaterial): THREE.MeshBasicMaterial {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vLamp;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLamp = uv * 2. - 1.;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>
varying vec2 vLamp;
float fcBar(vec2 p, vec2 a, vec2 b, float r) { vec2 e = b - a, d = p - a; return length(d - e * clamp(dot(d, e) / dot(e, e), 0., 1.)) - r; }
float fcHand(vec2 p) {
  vec2 q = abs(p - vec2(-.04, -.32)) - vec2(.2, .2);
  float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .08;
  d = min(d, fcBar(p, vec2(-.26, -.2), vec2(-.3, .36), .062)); d = min(d, fcBar(p, vec2(-.11, -.1), vec2(-.12, .55), .064));
  d = min(d, fcBar(p, vec2(.04, -.1), vec2(.06, .52), .064)); d = min(d, fcBar(p, vec2(.18, -.2), vec2(.23, .36), .06));
  return min(d, fcBar(p, vec2(.16, -.42), vec2(.46, -.06), .07));
}
float fcWalker(vec2 p) {
  float d = length(p - vec2(.05, .62)) - .125;
  d = min(d, fcBar(p, vec2(.03, .32), vec2(-.02, -.05), .12)); d = min(d, fcBar(p, vec2(.0, -.08), vec2(.17, -.36), .075));
  d = min(d, fcBar(p, vec2(.17, -.36), vec2(.24, -.72), .065)); d = min(d, fcBar(p, vec2(-.04, -.08), vec2(-.12, -.42), .075));
  d = min(d, fcBar(p, vec2(-.12, -.42), vec2(-.4, -.66), .065)); d = min(d, fcBar(p, vec2(.06, .36), vec2(.3, .12), .055));
  return min(d, fcBar(p, vec2(.0, .36), vec2(-.26, .1), .055));
}`).replace("#include <color_fragment>", `#include <color_fragment>
{
  vec3 lamp = diffuseColor.rgb;
  float r = length(vLamp), px = max(fwidth(vLamp.x), fwidth(vLamp.y)), on = step(.2, max(lamp.r, lamp.g));
  bool walker = lamp.b > .5 && lamp.r > .5, hand = lamp.r > .5 && lamp.g > .2 && lamp.g < .5;
  vec2 led = fract(vLamp * 8.) - .5;
  float dots = mix(1., .55 + .75 * smoothstep(.46, .16, length(led)), 1. - smoothstep(.12, .4, px * 8.));
  if (walker || hand) {
    float d = walker ? fcWalker(vLamp) : fcHand(vLamp);
    diffuseColor.rgb = lamp * mix(.012, dots, 1. - smoothstep(-px * .6, px * .6, d));
  } else {
    // Lit: bright in the middle, deeper to the rim. Dark: a tinted lens that mirrors a little sky on its upper edge.
    vec3 lit = lamp * dots * (1.08 - .38 * r * r) + vec3(.16) * exp(-5. * r * r);
    vec3 dark = lamp * (1. - .4 * r) + vec3(.010, .012, .015) + vec3(.035, .045, .06) * smoothstep(.45, .95, r) * smoothstep(.1, .9, vLamp.y);
    diffuseColor.rgb = mix(dark, lit, on) * mix(1., .12, smoothstep(.92 - px, .96, r));
  }
}`);
  };
  material.customProgramCacheKey = () => "fc:signal-lens:v2";
  return material;
}

function getProtos(): Protos {
  if (protos) return protos;
  const stopTex = textTexture((ctx, w, h) => {
    const oct = (r: number): void => {
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = Math.PI / 8 + (k * Math.PI) / 4;
        ctx.lineTo(w / 2 + Math.cos(a) * r, h / 2 - Math.sin(a) * r);
      }
      ctx.closePath();
    };
    ctx.fillStyle = "#ffffff";
    oct(w / 2);
    ctx.fill();
    ctx.fillStyle = "#b5121b";
    oct(w / 2 - 8);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 74px Arial, Helvetica, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("STOP", w / 2, h / 2 + 4);
  }, 256, 256);
  const plaqueTex = textTexture((ctx, w, h) => {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#b5121b";
    ctx.fillRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 40px Arial, Helvetica, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("ALL WAY", w / 2, h / 2 + 2);
  }, 256, 80);
  const lens = new THREE.CircleGeometry(.15, 16).rotateY(Math.PI);
  protos = {
    pole: join([new THREE.CylinderGeometry(.058, .075, POLE_H, 9).translate(0, POLE_H / 2, 0),
      skirt([[.17, 0], [.17, .06], [.13, .1], [.12, .34], [.075, .42]]), new THREE.SphereGeometry(.07, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, POLE_H, 0), ...brackets()]),
    head: vehicleHead(),
    backplate: backplate(),
    arm: mastArm(),
    armPole: join([new THREE.CylinderGeometry(.1, .14, ARM_Y + .3, 10).translate(0, (ARM_Y + .3) / 2, 0),
      skirt([[.33, 0], [.33, .09], [.27, .16], [.25, .62], [.19, .72], [.145, .8]]), new THREE.SphereGeometry(.112, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, ARM_Y + .3, 0),
      new THREE.BoxGeometry(.32, .34, .27).translate(0, ARM_Y, 0), ...brackets()]),
    poleCoat: coat(.058, .075, POLE_H, 9),
    armPoleCoat: coat(.1, .14, ARM_Y + .3, 10),
    lens,
    pedHead: walkSignal(),
    post: new THREE.CylinderGeometry(0.035, 0.035, 2.45, 6).translate(0, 1.22, 0),
    plate: octagon(0.38).rotateY(Math.PI),
    plateBack: octagon(0.38),
    plaque: new THREE.PlaneGeometry(0.46, 0.15).rotateY(Math.PI),
    metal: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.1, name: "fc:signal-pole" }),
    housing: new THREE.MeshStandardMaterial({ color: 0x151816, roughness: 0.62, metalness: 0, name: "fc:signal-head" }),
    lensMat: lampFace(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, name: "fc:signal-lens" })),
    stopFace: new THREE.MeshStandardMaterial({ color: stopTex ? 0xffffff : 0xb5121b, map: stopTex, roughness: 0.5, name: "fc:stop-sign" }),
    stopBack: new THREE.MeshStandardMaterial({ color: 0x9a9d9a, roughness: 0.6, metalness: 0.5, name: "fc:sign-back" }),
    plaqueMat: new THREE.MeshStandardMaterial({ color: plaqueTex ? 0xffffff : 0xb5121b, map: plaqueTex, roughness: 0.5, name: "fc:stop-plaque" }),
  };
  return protos;
}

/** The paint of a pole and its arm, per instance. The waterfront's are dark blue, and pale blue from 10 ft up (photos). */
const GRAY_POLE = new THREE.Color(0x868c8c), BLUE_POLE = new THREE.Color(0x356787), PALE_BLUE_POLE = new THREE.Color(0x8fafce), SIGN_POST = new THREE.Color(0x6a706d);

/** Lamp colours, lit and dark (linear). */
const LAMP = {
  red: new THREE.Color(1.0, 0.025, 0.012),
  yellow: new THREE.Color(1.0, 0.65, 0.015),
  green: new THREE.Color(0.02, 0.95, 0.16),
  walk: new THREE.Color(0.95, 0.95, 0.9),
  hand: new THREE.Color(1.0, 0.35, 0.05),
};
const DARK = 0.035;

interface Lamp {
  index: number;
  node: string;
  group: 0 | 1;
  edge: string;
  signalId: string;
  rest: boolean;
  lit?: boolean;
  /** Vehicle aspect this lens shows, or "ped". */
  kind: Aspect | "ped";
}

/** One cell's signals and stop signs. */
export class FurnitureCell {
  readonly group = new THREE.Group();
  readonly signals: number;
  readonly stopSigns: number;
  private readonly sink: InstanceSink;
  private readonly blocks: InstanceBlock[] = [];
  private readonly lenses: InstanceBlock | null;
  private readonly lamps: Lamp[] = [];
  private readonly controls: TrafficSignalControls | undefined;
  private readonly phases = new Map<string, { tick: number; aspect: Aspect; walk: boolean }>();
  private readonly lampColor = new THREE.Color();
  private lastTick = -1;

  /** `sink`: where the instances go; by default this cell's own meshes in `group`. */
  constructor(signals: readonly SignalRecord[], stopSigns: readonly StopSignRecord[], ground: (x: number, z: number) => number, controls?: TrafficSignalControls, sink?: InstanceSink) {
    const p = getProtos();
    this.sink = sink ?? new LocalInstances(this.group);
    this.signals = signals.length;
    this.stopSigns = stopSigns.length;
    this.controls = controls;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3(1, 1, 1);
    const pos = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const local = new THREE.Vector3();
    const place = (x: number, z: number, heading: number, lx = 0, ly = 0, lz = 0, sx = 1): THREE.Matrix4 => {
      q.setFromAxisAngle(up, -heading);
      local.set(lx, ly, lz).applyQuaternion(q);
      pos.set(x + local.x, ground(x, z) + local.y, z + local.z);
      s.set(sx, 1, 1);
      return m.compose(pos, q, s);
    };
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], name: string, cast = true, colors = false): InstanceBlock | null => {
      const block = this.sink.add(geo, mat, mats, { name, castShadow: cast, receiveShadow: true, colors });
      if (block) this.blocks.push(block);
      return block;
    };

    const paints: Record<"pole" | "mast" | "arm", THREE.Color[]> = { pole: [], mast: [], arm: [] };
    const paint = (block: InstanceBlock | null, colors: readonly THREE.Color[]): void => { colors.forEach((c, i) => block?.setColorAt(i, c)); block?.commitColors(); };
    const poles: THREE.Matrix4[] = [], armPoles: THREE.Matrix4[] = [], arms: THREE.Matrix4[] = [];
    const poleCoats: THREE.Matrix4[] = [], armPoleCoats: THREE.Matrix4[] = [];
    const heads: THREE.Matrix4[] = [], pedHeads: THREE.Matrix4[] = [], lenses: THREE.Matrix4[] = [];
    const aspects: Aspect[] = ["red", "yellow", "green"];
    const lamp = (sig: SignalRecord, kind: Aspect | "ped"): void => {
      this.lamps.push({ index: lenses.length - 1, node: sig.node, group: sig.group, edge: sig.approach ?? sig.id.slice(`sig:${sig.node}:`.length), signalId: sig.id, rest: sig.rest === true, kind });
    };
    const addHead = (sig: SignalRecord, lx: number, ly: number, lz: number): void => {
      heads.push(place(sig.x, sig.z, sig.heading, lx, ly, lz).clone());
      aspects.forEach((a, k) => {
        lenses.push(place(sig.x, sig.z, sig.heading, lx, ly + LENS_SPACING - k * LENS_SPACING, lz - .15).clone());
        lamp(sig, a);
      });
    };
    for (const sig of signals) {
      if (sig.arm > 0) {
        // (an arm to the right is the same arm turned around: a mirrored one would show its inside)
        const side = sig.armRight ? -1 : 1, along = (t: number): number => side * sig.arm * t;
        armPoles.push(place(sig.x, sig.z, sig.heading).clone());
        paints.mast.push(sig.blue ? BLUE_POLE : GRAY_POLE);
        paints.arm.push(sig.blue ? PALE_BLUE_POLE : GRAY_POLE);
        if (sig.blue) armPoleCoats.push(armPoles[armPoles.length - 1]!);
        arms.push(place(sig.x, sig.z, sig.heading + (sig.armRight ? Math.PI : 0), 0, ARM_Y, 0, sig.arm).clone());
        const second = sig.armHeads === 2, tip = 1 - .2 / sig.arm;
        for (const t of second ? [tip, .7] : [tip]) addHead(sig, along(t), armRise(t) - .12, -.17);
        if (sig.armLabel) {
          const sign = armSign(sig.armLabel), t = second ? .42 : .55;
          const placements = [place(sig.x, sig.z, sig.heading, along(t), armRise(t) - .5, 0).clone()];
          paint(inst(sign.hardware, p.metal, placements, "arm sign straps", true, true), [GRAY_POLE]);
          inst(sign.plate, sign.face, placements, "overhead street name");
        }
      } else {
        poles.push(place(sig.x, sig.z, sig.heading).clone());
        paints.pole.push(sig.blue ? BLUE_POLE : GRAY_POLE);
        if (sig.blue) poleCoats.push(poles[poles.length - 1]!);
      }
      if (!sig.bare) addHead(sig, 0, HEAD_Y, -HEAD_OUT);
      if (sig.ped !== null) {
        pedHeads.push(place(sig.x, sig.z, sig.ped, 0, PED_Y, 0).clone());
        lenses.push(place(sig.x, sig.z, sig.ped, -PED_SIDE, PED_Y, -PED_OUT - .09).clone().scale(new THREE.Vector3(1.12, 1.12, 1)));
        lamp(sig, "ped");
      }
    }
    paint(inst(p.pole, p.metal, poles, "signal poles", true, true), paints.pole);
    paint(inst(p.armPole, p.metal, armPoles, "signal mast poles", true, true), paints.mast);
    paint(inst(p.arm, p.metal, arms, "signal mast arms", true, true), paints.arm);
    const pale = (mats: THREE.Matrix4[]): THREE.Color[] => mats.map(() => PALE_BLUE_POLE);
    paint(inst(p.poleCoat, p.metal, poleCoats, "signal pole upper paint", false, true), pale(poleCoats));
    paint(inst(p.armPoleCoat, p.metal, armPoleCoats, "signal mast upper paint", false, true), pale(armPoleCoats));
    inst(p.head, p.housing, heads, "signal heads");
    inst(p.backplate, p.housing, heads, "signal backplates", false);
    inst(p.pedHead, p.housing, pedHeads, "pedestrian heads");
    this.lenses = inst(p.lens, p.lensMat, lenses, "signal lenses", false, true);

    const posts: THREE.Matrix4[] = [], plates: THREE.Matrix4[] = [], backs: THREE.Matrix4[] = [], plaques: THREE.Matrix4[] = [];
    for (const st of stopSigns) {
      posts.push(place(st.x, st.z, st.heading).clone());
      plates.push(place(st.x, st.z, st.heading, 0, 2.15, -0.045).clone());
      backs.push(place(st.x, st.z, st.heading, 0, 2.15, -0.035).clone());
      if (st.allWay) plaques.push(place(st.x, st.z, st.heading, 0, 1.66, -0.045).clone());
    }
    paint(inst(p.post, p.metal, posts, "sign posts", true, true), posts.map(() => SIGN_POST));
    inst(p.plate, p.stopFace, plates, "stop signs");
    inst(p.plateBack, p.stopBack, backs, "stop sign backs");
    inst(p.plaque, p.plaqueMat, plaques, "all-way plaques");
  }

  /** Check the exact sim tick; upload colors only when a lamp changes aspect. */
  update(tick: number): void {
    if (!this.lenses) return;
    if (tick === this.lastTick) return;
    this.lastTick = tick;
    const c = this.lampColor;
    let changed = false;
    for (const l of this.lamps) {
      let st = this.phases.get(l.signalId);
      if (!st || st.tick !== tick) {
        const control = this.controls?.get(l.node), group = control?.approaches.get(l.edge);
        const next = l.rest ? { aspect: "green" as const, walk: false } : control ? group === undefined ? { aspect: "red" as const, walk: false } : signalPhase(l.node, group, tick, control.groupCount, control.greenSeconds)
          : signalState(l.node, l.group, tick);
        if (!st) { st = { ...next, tick }; this.phases.set(l.signalId, st); }
        else { st.tick = tick; st.aspect = next.aspect; st.walk = next.walk; }
      }
      const lit = l.kind === "ped" ? st.walk : st.aspect === l.kind;
      if (l.lit === lit) continue;
      l.lit = lit;
      if (l.kind === "ped") c.copy(st.walk ? LAMP.walk : LAMP.hand);
      else c.copy(LAMP[l.kind]).multiplyScalar(st.aspect === l.kind ? 1 : DARK);
      this.lenses.setColorAt(l.index, c);
      changed = true;
    }
    if (changed) this.lenses.commitColors();
  }

  dispose(): void {
    // Prototype geometries and materials are shared; only this cell's instances are released.
    for (const block of this.blocks) this.sink.release(block);
    this.blocks.length = 0;
    this.group.clear();
  }
}
