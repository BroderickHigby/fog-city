// Corona Heights as wild land: a dry hill of red-brown chert beside Buena Vista, between Roosevelt Way, Museum Way,
// States Street and Flint Street. The rules are every wild hill's (wild-hill/rules.mjs).
//
// The outline follows the streets and the backs of the houses in the city's own data. The summit crags, the trails up
// from the four sides and the trees round the museum stand where the ground allows; they are not traced from a map.
import { wildHill } from '../wild-hill/rules.mjs';
export * from '../wild-hill/rules.mjs';

/** The open space, [x, z] in game meters. Streets and houses inside it are cut out by the bake (ground.png). */
export const OUTLINE = Object.freeze([
  [-4166, 3352], [-4138, 3352], [-4082, 3306], [-4038, 3262], [-4026, 3242], [-3984, 3264], [-3952, 3276], [-3942, 3252], [-3878, 3276],
  [-3882, 3298], [-3846, 3310], [-3832, 3338], [-3842, 3352], [-3818, 3392], [-3822, 3412], [-3788, 3488], [-3850, 3494], [-3856, 3562], [-3908, 3566],
  [-3996, 3548], [-3994, 3500], [-3974, 3490], [-4070, 3440], [-4130, 3402], [-4160, 3364],
]);
export const BOUNDS = Object.freeze([-4170, 3240, -3785, 3568]);
export const PEAKS = Object.freeze([[-4020, 3384]]);

/** Foot trails (earth, with timber steps where they are steep) and the museum's drive from the end of Museum Way. */
export const TRAILS = Object.freeze([
  { kind: 'earth', width: 1.6, line: [[-4092, 3420], [-4078, 3414], [-4066, 3402], [-4052, 3400], [-4040, 3404], [-4026, 3406], [-4010, 3402]] },
  { kind: 'earth', width: 1.6, line: [[-3924, 3266], [-3932, 3284], [-3948, 3298], [-3962, 3318], [-3980, 3332], [-3994, 3350], [-4004, 3368], [-4004, 3388], [-4010, 3402]] },
  { kind: 'earth', width: 1.4, line: [[-3930, 3286], [-3912, 3306], [-3898, 3334], [-3886, 3362], [-3868, 3388], [-3846, 3408], [-3820, 3422]] },
  { kind: 'earth', width: 1.6, line: [[-3972, 3478], [-3980, 3462], [-3976, 3444], [-3984, 3426], [-3998, 3412], [-4010, 3402]] },
  { kind: 'earth', width: 1.4, line: [[-3894, 3562], [-3886, 3540], [-3872, 3520], [-3868, 3496], [-3862, 3470], [-3864, 3440], [-3868, 3412], [-3868, 3388]] },
  { kind: 'asphalt', width: 7, line: [[-3984, 3491], [-3966, 3486], [-3950, 3482], [-3942, 3476]] },
]);

/** The bare crest: great crags of chert, [x, z, radius, height, turn, shape]. The bake adds the smaller outcrops. */
export const CRAGS = Object.freeze([
  [-4022, 3380, 5.6, 4.3, 1.4, 0], [-4019, 3392.5, 4.2, 3.3, 1.9, 1], [-4025, 3368, 4.1, 3, 1.2, 2], [-4014, 3383, 2.9, 1.9, 2.3, 3], [-4031, 3388, 3, 2.1, 0.8, 1],
]);

export const { trailEdge, bankDepth, openGround, wildCover, clumpsOf } = wildHill({ outline: OUTLINE, bounds: BOUNDS, trails: TRAILS });

/** Meters a pixel of ground.png, which covers BOUNDS. */
export const MASK_M = 1;
/** maskAt(x, z) gives [r, g, b] of the ground picture there (red: open ground), or null outside it. */
export function maskReader(data, width, channels = 4) {
  const rows = data.length / channels / width, out = [0, 0, 255];
  return (x, z) => {
    const i = Math.floor((x - BOUNDS[0]) / MASK_M), k = Math.floor((z - BOUNDS[1]) / MASK_M);
    if (i < 0 || k < 0 || i >= width || k >= rows) return null;
    out[0] = data[(k * width + i) * channels];
    return out;
  };
}
