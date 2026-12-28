# Fog City on Mac

Apply the repository guide first. These instructions cover Mac builds, demos, captures and ports.

## Choose the right game

- For “play Fog City on Mac” use **Fog City.app** with the [Waterfront](../waterfront/README.md) bundled in WebKit. Build with `pnpm build:waterfront`. The top-level `pnpm build` produces a separate campaign. A shell pointed at the website cannot prove offline play.
- Label the [Marina](../ios/README.md) Catalyst target by its actual coverage. The Unreal Ferry drive with the orange sports car is a **prototype**. Its map ends beyond the starting blocks. Rendering quality cannot supply the missing city or rules.
- If the user asks for Unreal, name the available map, vehicle, modes and limitations before opening it. Keep the populated Waterfront available. Never silently substitute one renderer for another or present a prototype screenshot as the shipping game.

## Verify before handing over the controls

1. Check the [open work](https://github.com/BroderickHigby/fog-city/pulls), branch tips, local changes and [live revision](https://fogcity.fun/release.json). Use separate worktrees, output paths and test processes. GitHub only shows shared work. Do not infer which laptop made a change.
2. Follow [the Mac build guide](README.md). Use a fresh Waterfront build from the intended revision. For a maximum-quality demo, run `macos/verify.sh demo` against its packaged archive. Check the bundled revision, native frame count, offline resource count, actual graphics setting and grounded movement in the receipt.
3. **Open the captured driving image.** Confirm a playable yellow taxi, lane markings, the Ferry Building, detailed façades, walkers and other cars. A menu, poster, process ID, graphics flags or car moving through empty blocks is insufficient. Reject missing textures, placeholder blocks, trees in lanes and wheels or feet below the road. Keep the first failing capture for diagnosis.
4. Open the exact verified app by path. Check the normal grid, race start and free drive. For changes to streaming, geometry or exports, inspect street-level gameplay at spawn and roughly 100, 250 and 400 metres along the route. Record the last populated point if detail disappears. For changes to a race or fare, play through that activity. Check sound after real input separately from muted verification.
5. If a check fails, fix and repeat it. Keep the last verified full build available and disclose any fallback. Record source revision, platform, renderer, quality, timing, capture and known gaps. A local test does not establish release or store availability.

## Preserve the city when porting

Use shared tiles, stable content IDs, collision heights and game rules. A single camera's visible meshes omit streamed blocks and dynamic actors. Check traffic, crossings, people, vehicle controls, races, fares, on-foot interiors, landmarks including Sutro Baths, music and dialogue on each affected target before claiming parity. Scale rendering cost independently of gameplay. Report absent or untested features explicitly.
