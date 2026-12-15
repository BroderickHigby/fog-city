// Texture filtering by role: how sharp a texture stays at a grazing angle, and whether it holds colour or data.
//
//   import { textureRole, roleAnisotropy, applyTextureRole } from './look/texture-roles.mjs';
//   textureRole('ground', { level: 'high', anisotropy: 16, maxAnisotropy: 16 }); // pure: the settings below
//   loadSurfaceTextures(shared, bytes, { anisotropy: roleAnisotropy('ground') });  // at the running look's level
//   applyTextureRole(texture, 'ground', { colour: false });                       // before the texture's first draw
//
// Why roles. Anisotropic filtering keeps a texture sharp where a pixel's footprint on it is long and thin. A road
// 30 m ahead of a camera 2 m up is seen at about 1 in 15, a sidewalk or a pier deck as low, a wall along the
// street almost as low; a sign mostly faces the street; a sprite faces the camera (1 in 1: nothing to gain).
// At Nx the GPU follows a footprint up to N times longer than wide; past that it drops a mip level for each
// doubling, so at 8x the road from some 16 m ahead (camera 2 m up) blurs into a flat band, one mip level
// softer than at 16x. More taps only on those pixels (the hardware takes as many as the footprint needs),
// no memory, no shader or program change. The value must be set before the texture's first upload: three
// keys its GPU copy by it, so a later change uploads the picture again.
//
// Anisotropy by role (look/settings.js `anisotropy`: Low 4, Medium 8, High and up 16; the renderer's maximum
// caps every value):
//   ground   roads, sidewalks, plazas, pier decks, paint and marks on them   Low 8, Medium and up: the maximum
//   facade   walls, shopfronts and windows seen along a street              Low 8, Medium and up: the level's
//   sign     signs and lettering on poles and fronts                         the level's
//   prop     small models (furniture, fittings)                              the level's, at most 8
//   sprite   camera-facing labels, glows, markers in the world               1
//   lookup   palettes and tables read at texel centres                       1, and no mipmaps
// Low's ground and facade values are the 8 the city used before roles, so Low costs what it did. Every role but
// lookup is trilinear with mipmaps (a texture without them shimmers at a distance); `colour: false` (normal,
// roughness/ORM, masks, depth) is linear data, colour is sRGB.
//
// A site that had its own number (`t.anisotropy = 4` on a plaza, 8 on a pier shed) passes it as `before`:
//   t.anisotropy = roleAnisotropy('ground', 4);
// Low keeps exactly `before` (Low costs what it did, and loses nothing), and no level goes under it; Medium and up
// take the role's value when that is higher. So a plaza that was 4 everywhere is 16 on Medium and High, a sign
// that was 8 stays 8 on Medium and is 16 on High. The spec's audit (texture-roles.spec-node.mjs) counts the sites
// that still hard-code a number and fails when a new one appears.
import { LinearFilter, LinearMipmapLinearFilter, NoColorSpace, SRGBColorSpace } from 'three';

export const TEXTURE_ROLES = Object.freeze(['ground', 'facade', 'sign', 'prop', 'sprite', 'lookup']);
/** The levels that lift ground and facade past Low's fixed 8 (an unknown level counts as Low: the cheapest). */
export const LIFTED_LEVELS = Object.freeze(['medium', 'high', 'ultra', 'cinema']);
/** Low's ground and facade anisotropy: the value the city's surface scans and facade kit had before roles. */
export const LOW_SURFACE_ANISOTROPY = 8;
/** The ceiling of any role (WebGL implementations report 16 at most in practice). */
export const MAX_ANISOTROPY = 16;

const whole = (v, fallback) => (Number.isFinite(Number(v)) && Number(v) >= 1 ? Math.floor(Number(v)) : fallback);

function anisotropyAt(role, lifted, level, max) {
  switch (role) {
    case 'ground': return lifted ? max : LOW_SURFACE_ANISOTROPY;
    case 'facade': return lifted ? level : LOW_SURFACE_ANISOTROPY;
    case 'sign': return level;
    case 'prop': return Math.min(8, level);
    default: return 1; // sprite, lookup
  }
}

/**
 * The filtering of a texture with `role` (TEXTURE_ROLES; anything else is a sprite) at a look level.
 *   level          the look level id (look/settings.js LOOK_LEVELS)
 *   anisotropy     that level's `anisotropy` (lookSettings(level).anisotropy)
 *   maxAnisotropy  the renderer's maximum (renderer.capabilities.getMaxAnisotropy())
 *   colour         true: the texture holds colour (sRGB); false: data (linear)
 *   before         the site's own number before roles, if it had one: Low keeps it, no level goes under it
 * Returns { role, anisotropy, minFilter, magFilter, generateMipmaps, colorSpace } in three's constants.
 */
export function textureRole(role, { level = 'high', anisotropy = MAX_ANISOTROPY, maxAnisotropy = MAX_ANISOTROPY, colour = true, before } = {}) {
  const id = TEXTURE_ROLES.includes(role) ? role : 'sprite';
  const max = Math.min(MAX_ANISOTROPY, whole(maxAnisotropy, 1));
  const lifted = LIFTED_LEVELS.includes(level);
  const byRole = anisotropyAt(id, lifted, Math.min(MAX_ANISOTROPY, whole(anisotropy, 1)), max);
  const kept = Math.min(MAX_ANISOTROPY, whole(before, 0)); // 0: the site had no number of its own
  const wanted = !kept ? byRole : lifted ? Math.max(byRole, kept) : kept;
  const mipmaps = id !== 'lookup';
  return {
    role: id,
    anisotropy: Math.max(1, Math.min(max, wanted)),
    minFilter: mipmaps ? LinearMipmapLinearFilter : LinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: mipmaps,
    colorSpace: colour ? SRGBColorSpace : NoColorSpace,
  };
}

// The running look's level (look/index.js sets it in createLook and setLevel, before the city's textures load).
// Until then (Node specs, a page without a look): Low's values, which are what the city used before roles.
let current = { level: 'low', anisotropy: 4, maxAnisotropy: MAX_ANISOTROPY };

/** Record the look's settings and the renderer's maximum; returns the level's default anisotropy (Texture.DEFAULT_ANISOTROPY). */
export function useTextureLevel(settings, maxAnisotropy) {
  const max = whole(maxAnisotropy, 1);
  current = { level: settings?.level ?? 'low', anisotropy: whole(settings?.anisotropy, 1), maxAnisotropy: max };
  return Math.max(1, Math.min(max, current.anisotropy));
}

/** The anisotropy of `role` at the running look's level; `before`: the site's own number before roles (see above). */
export function roleAnisotropy(role, before) {
  return textureRole(role, { ...current, before }).anisotropy;
}

/** Give `texture` the filtering of `role` at the running look's level (before its first upload). Returns it. */
export function applyTextureRole(texture, role, { colour = true } = {}) {
  const r = textureRole(role, { ...current, colour });
  texture.anisotropy = r.anisotropy;
  texture.minFilter = r.minFilter;
  texture.magFilter = r.magFilter;
  texture.generateMipmaps = r.generateMipmaps;
  texture.colorSpace = r.colorSpace;
  return texture;
}
