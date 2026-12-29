# Quality rules

These rules keep the game from getting worse while many people and agents change it at once. They hold for every
change and every tool. The tasks, in order, are in
[issue 531](https://github.com/BroderickHigby/fog-city/issues/531). How to work in the repository is in the
[agent guide](../AGENTS.md).

1. **Tests first.** Write the pass or fail tests before the code, on the task's GitHub issue.
2. **Done means seen.** A task is done when it was seen working in the running game, with a picture or a film.
   Passing code tests alone is not done.
3. **Keep what is good.** The things the owner already likes are in the
   [keep list](https://github.com/BroderickHigby/fog-city/issues/529), each with a test. A change that breaks one
   does not merge.
4. **Compare before and after.** For a change to how something looks, moves or sounds, compare both at the same
   place. If the new one is not clearly better, do not ship it.
5. **No slower.** No loss of frame rate on a Mac, no new stops, and no errors in the game.
6. **Merge only when every GitHub check is green, "CI gate" included.** Wait for the checks of the last commit to
   finish; a check that has not run yet is not green. Do not weaken, skip or delete a test to get there.
7. **Check joined work.** After work from several branches is joined, drive the joined game and compare it with the
   copy before it.
8. **The owner's newest word wins** over older notes. Fun comes before realism in driving.
9. **Check the live site after a release.** If something got worse, repair it or take the change back before new work.

Two exceptions must be written in the pull request's text, where a check on GitHub reads them:

- **A test that is skipped, deleted or emptied** needs a line under the heading `## Tests changed on purpose`, with the
  file's name and the reason. "To make the checks green" is not a reason (rule 6).
- **A frame that takes over 5 percent more work** needs a line under the heading `## Slower on purpose`, and the numbers
  before and after under the heading `## Frame rate on the Mac`. Rule 5 still holds: the Mac must not lose frame rate.

**Memory in Safari's engine.** Safari's engine ends a page that uses more than 8,192 MB, and the player loses the game.
A change that adds things to the city (houses, people, trees, streets, models, pictures) therefore shows its highest
memory against main in the pull request's text:

- Start the measurement with "Run workflow" on the
  [measurement's page](https://github.com/BroderickHigby/fog-city/actions/workflows/waterfront-memory.yml), or with the
  command at the top of [its file](../.github/workflows/waterfront-memory.yml). It visits the built game three times
  with the change and three times without it, and writes a table with the result.
- The change stays under 8,192 MB in every visit.
- When main itself is over 8,192 MB, the change is not blocked for that, but it must not add to it. Two visits to one
  build differ by about 200 MB, so only a larger difference counts.
- Do not raise the limit, and do not take Safari's engine out of a check: the limit is the browser's, not ours.

The [testing guide](testing.md) explains how each check counts, from the pull request on that adds the check.

Pull requests say "Part of #number", never "Fixes" or "Closes": a merge must not close a task that nobody has seen
working (rule 2).

## How to prove it

A merged pull request, a passing unit test and a checked public game are three different things. Say which one you have.

1. **Before the change,** write down the platform, commit, graphics setting, browser or device, start place, controls,
   route and seed. Show the fault first.
2. **For each test,** write the expected result beside it. Run it on the changed commit and compare with a known earlier
   result. Include failures, skips and open ends. A failing case stays visible until it is repaired.
3. **In the packed game,** repeat the scenario with real inputs. Check the nearest thing that should not have changed.
   For loading or cache changes, test a clean start and a second visit. Keep results from a real device, a simulator
   and software rendering apart.
4. **Attach the evidence** with the measurements: a picture or film for looks, a sound sample with the events that
   started it for audio, the key or button sequence for controls. Never upload private or restricted pictures.
5. **After any repair,** run it again on the last commit. For a web release, check that
   [the public revision](https://fogcity.fun/release.json) holds the change, and repeat the steps on
   [the live site](https://fogcity.fun/). A platform stays open until it was tried on that platform.

### Before and after at the same place

- Show three pictures, each at least 700 pixels wide: a dated and credited reference, the build before, and the new
  build. Use the same camera, weather, time, field of view and quality. If there is no reference, say so. Without the
  build before, the comparison cannot pass.
- For a landmark add every visible side, a view from 100 meters up, and night.
- Give the triangles and draw calls. More than 5,000 extra triangles or one extra draw call in a view needs a written
  reason.
- Hold the change if an existing view loses detail, a path becomes blocked, or the speed budget gets worse.
