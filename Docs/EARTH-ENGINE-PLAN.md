# The Earth engine: the full plan

Status: draft, 2026-12-08; part 12 updated 2026-12-09. Work has started:
since 2026-12-09 the engine loop and separate sessions build steps of
this plan on unmerged branches, and part 12 holds the live state (who
owns each stream, the rung each step stands on, the next tasks and the
decisions waiting). Nothing is merged or a default yet. This is the plan
above the other plans: it sets the goal, the laws, the engine's parts, the
work of every system, the order and the tests. It takes over from two
earlier drafts, whose content is folded in here: the master-plan draft of
2026-12-03 (`Docs/AAA-PLAN.md`, untracked, in another worktree) and the
light-and-surfaces draft written earlier on 2026-12-08.

The vegetation plan is merged in as well, on the owner's word (2026-12-08):
section 5.12 carries its design, steps, budgets and decisions.
[VEGETATION-PLAN.md](VEGETATION-PLAN.md) (on `origin/main`) stays as the
long form of that section until the owner retires it.

What was read, and where:

- The ten domain plans, the README, the contributor guide and the eight
  open pull requests, at `origin/main` `798bba54`.
- The code, by three read-only audits (light; physics, simulation,
  animation and sound; world content and tools). They read the live
  checkout, `main` at `64da6ba2` plus other sessions' uncommitted work,
  which is 263 commits behind. The findings this plan leans on were
  re-checked by hand on `origin/main`. Every step still starts by
  re-reading its files there.
- Later the same day the trunk moved 195 commits to `887c7f54`: every pull
  request this plan calls open has merged, with one it never saw (#94).
  The physics chapter (5.15) and the proof ladder (part 2) were written
  from that commit. The other "today" facts, section 3 and decisions B8
  and D9 have not been re-read there yet.

Nothing was built, run or captured to write parts 1 to 11. The visual gate's
recorded verdict is **REJECT**
([VISUAL_QUALITY_GATE.md](VISUAL_QUALITY_GATE.md)), and nothing here changes
it.

"The target title" is the newest top-tier open-world game, which the owner
named as the bar. This repository never names it, or any commercial engine.

How to read the numbers:

- **Read** means read in the code or data at the commit above.
- **Cited** means taken from a named document, the README, or an earlier
  measured report, with its date.
- **Proposal** means a design figure of this plan. Each one names the step
  that replaces it with a measured value. No proposal may become a default.
- **Candidate source** means a real-world source this plan suggests. Its
  licence and coverage are checked, and the owner approves it, before
  anything is downloaded.

## What the owner asked for

From the owner's messages of 2026-12-08, with the standing instructions of
earlier weeks:

1. **An engine.** Infrastructure in the sense that the commercial game
   engines are engines, so that a world is built *in* it, not hand-fitted
   scene by scene.
2. **Everything at the top bar**: textures, physics, rendering, and anything
   else a player can see, hear or touch.
3. **Global light**: sun, sky, shadows, light that bounces many times,
   reflections in glass and water, lamps.
4. **Most important: whatever no light reaches is dark.** Nothing is
   brightened on purpose. It looks the way nature lights it.
5. **The real sun.** It sits where the sun is over San Francisco at the real
   date and time, and moves through the day and the year.
6. **Surfaces that hold up close**: 4K textures, detail, age on signs and
   walls.
7. **Vegetation is part of this plan.** The vegetation plan already exists;
   it is merged in here (5.12) and given the light, ground and data it
   needs.
8. **San Francisco now, the Earth later, without rework.** Only the city is
   built today, but nothing built for it may need rebuilding for the planet.
9. **Agents always work from real-world images and measurements.** Nothing
   is guessed.
10. **The end goal** (the owner, 2026-12-08): a capture or screenshot
    anyone takes in the game is hard to tell from real life. Everything
    else in this plan serves it. Part 1 says how it is tested.
11. **Light, shadow and shading better than the best tools'** (the
    owner, 2026-12-08): better than the leading commercial real-time
    engine's and than Blender's. Part 1 turns "better" into a test
    (claim 9).
12. **Change anything while it runs** (the owner, 2026-12-09): the
    whole world is drawn live while the game is played, so anything in
    it can be changed live, with no restart and no rebuild, and the
    player stays where they are. This is engine work (4.9).
13. **Play and prompt** (the owner, 2026-12-09): the owner plays, types
    a prompt, and wherever they are, the change is drawn live with
    everything else in the world (4.9).
14. **A side panel** (the owner, 2026-12-09): one key opens a panel at
    the side of the screen, as the leading engines' editors have, where
    the amount of light, the shadows and every other setting can be
    adjusted while playing (4.9).
15. **Rebuild only what changed** (the owner, 2026-12-09): the
    repository is laid out so anything can be found and reused. When
    only a shader changes, only shaders update, and only the part that
    changed (the shadows, say). Nothing loads everything again, and
    every update happens in the background while the game runs (4.10).

Standing instructions this plan keeps: the world before people and cars;
true 1:1 scale; aged, matte surfaces; rocks, trees and grass as first-class
work; the `hyper` tier at about 10 ms with no resolution, tier or feature
cut; every report shows its captures and numbers.

## The plan on one page

**The end goal** is one sentence: a screenshot anyone takes in the game is
hard to tell from real life. Claim 2 tests it, and the other eight claims
are what it rests on (part 1). A claim is made only after its test passes.

| # | Claim | Today |
| --- | --- | --- |
| 1 | It meets the bar (the visual gate) | REJECT; no human round has been held |
| 2 | **The end goal:** a screenshot is hard to tell from real life | Critics pick out the photograph every time |
| 3 | It is preferred to the target title | 0 of 51 blind pairs (machine critics) |
| 4 | It is true, in place and in time | 1:1 is on the trunk; the sun's date is fixed |
| 5 | It is lit by its sources only | An old light table and many floors of light |
| 6 | It runs | `medium` holds 10 ms on eight of nine paths; `hyper` does not |
| 7 | It is a game, and a place to build | No goal, no HUD in play, no platform |
| 8 | It is ready for the Earth | Place is written into code and shaders |
| 9 | Its light, shadow and shading beat the leading engine's and match a path tracer's | No such test exists; the reference tracer is not built |

**Five laws** bind every change (part 2). Each has a check a machine can
run.

| | Law | In one line |
| --- | --- | --- |
| 1 | Light only from sources | Sun, sky, moon, stars, lamps and glowing surfaces, bounced. No floors, fills or lifts |
| 2 | Nothing is guessed | Every look and every number comes from a real photograph or a measurement, with its source written down |
| 3 | Nothing knows where it is | No place name, coordinate or date in code. San Francisco is data |
| 4 | One answer per question | One clock, one sun, one shadow answer, one light field, one surface model, one ground height, one collision world |
| 5 | What is drawn exists for the whole game | Every asset is lit by the one light and moved by the one physics. It also collides, blocks light, has a material, a sound, levels of detail and a recorded source |

**Done means proven** (part 2). Every step stands on one of nine rungs,
from written to kept, and each rung has a check. A report names the rung;
half-built work shows as a low rung.

**The engine** is a kernel that knows no place, fed by data packs through a
cook, with tools and a truth set around it (part 4). Twenty-one contracts
define it. Three are for live work: anything can change while the game
runs (contract 19), by hand from a side panel or by a prompt typed in play,
drawn where the player stands (contract 20), and a change rebuilds only
what depends on it (contract 21). San Francisco is its first pack.

**The work** is 24 streams (part 5). Each has its bar, its real-world
references, what exists today, and numbered steps that each carry a switch
and a proof.

| | Stream | Detail plan | First step |
| --- | --- | --- | --- |
| EN | Engine core | [PLANET-SCALE-PLAN.md](PLANET-SCALE-PLAN.md) | One frame module; the place pack |
| DA | World data | [CITY_DATA_PIPELINE.md](CITY_DATA_PIPELINE.md) | One manifest of every layer and its builder |
| TE | Terrain, ground and rock | [HILLS-PLAN.md](HILLS-PLAN.md) | One ground height for everything |
| ST | Streets | [STREET-CREATOR-PLAN.md](STREET-CREATOR-PLAN.md) | The geometry gate citywide |
| BU | Buildings | This plan (5.5) | The building record: footprint, assessor roll, lidar |
| IN | Interiors | `VENUE-PACK-FORMAT.md` (draft) | The venue pack and the door contract |
| PR | Props, signs and wires | This plan (5.7) | Inventory against survey; stand-ins listed |
| SU | Surfaces | This plan (5.8) | One surface model and its validator |
| LI | Light | This plan (5.9) | The light ledger and `--true-dark` |
| SK | Sky, weather and air | [LAWN-SKY-PLAN.md](LAWN-SKY-PLAN.md) | The sky inside the standard clear-sky range |
| WA | Water | [SF-OCEAN-PRODUCTION-PLAN.md](SF-OCEAN-PRODUCTION-PLAN.md) | The coverage map and three baseline swims |
| VG | Vegetation | This plan (5.12); long form in [VEGETATION-PLAN.md](VEGETATION-PLAN.md) | V0: measure first, and four experiments |
| CH | Characters and animals | This plan (5.13) | One light model for skin, hair and cloth |
| VH | Vehicles and transit | [VEHICLE-PHYSICS.md](VEHICLE-PHYSICS.md) | The rail tunnel fix and the first stop |
| PH | Physics | This plan (5.15) | The motion ledger and the proving ground |
| LF | Life | [TRAFFIC-LAB.md](TRAFFIC-LAB.md) | Sourced road rules; the crossing |
| AU | Sound | This plan (5.17) | One sound scene on the shared geometry |
| CA | Camera and image | This plan (5.18) | One camera; a stability number |
| GA | Game | [GAME-VOCAB-PLAN.md](GAME-VOCAB-PLAN.md) | Fix the input bugs; the HUD in play |
| ON | Online and platform | `PLATFORM-PLAN.md` (draft) | Venue packs; tests in CI |
| TL | Tools | This plan (5.21) | The reference library and the reference tracer |
| PF | Performance and integrity | This plan (5.22) | One signed budget table; timers on every pass |
| QA | Proof | [VISUAL_QUALITY_GATE.md](VISUAL_QUALITY_GATE.md) | The gate build, the panel, a baseline round |
| RL | Release, law and business | This plan (5.24) | A licence audit of everything shipped |

**Six milestones** (part 6): M0 solid ground, M1 one corridor passes the
gate, M2 three districts, M3 the whole city, M4 open doors, M5 past the
city. The Earth-readiness steps (frame, place pack, lint, second place) are
in M0 and M1, not M5, so that nothing built on the way needs redoing.

**The first deliverable** (part 11) is the M0 status page plus the truth
tools: the light ledger with `--true-dark` boards beside real photographs,
the sun test against a published ephemeris, the reference index, the
verdict table for every open branch, and a baseline human round.

**The live state** (part 12): who owns each stream now, the rung each
step stands on, the next tasks, the tells so far and the owner decisions
waiting, with how to pick up the work; updated after every round.

---

## 1. The goal and its tests

**The end goal** (the owner, 2026-12-08): a capture or screenshot anyone
takes in the game is hard to tell from real life. It is claim 2 below. Its
test, the reality test, is set out after the table.

The other eight claims are what it rests on, or what must hold with it.
The game is the real San Francisco at the real hour. It is lit only by
its sources, and its light, shadows and shading are closer to the truth
than the best tools'. It runs. Players prefer its frames to the target
title's, enjoy playing it, and can build in it. Then the same holds for
the rest of the Earth, from the same engine.

| # | Claim | Test | Today |
| --- | --- | --- | --- |
| 1 | **It meets the bar.** | The visual gate as written: eight scene cards, five independent human reviewers, 82 of 100 with every dimension at its floor, twice in a row after a clean-build recapture. | REJECT. No round has been held on the native build (cited). |
| 2 | **The end goal: a screenshot is hard to tell from real life.** | The reality test, set out below: people see game screenshots and real photographs, shuffled, and mark each "photograph" or "game". Pass: they are right no more often than a stated margin over chance. The moving version is the 10 to 20 second Golden Gate clip beside real footage. | Machine critics pick out the photograph every time (cited, vegetation rounds). No round with people has been held (cited). |
| 3 | **It is preferred to the target title.** | A private head-to-head: blind pairs in the same scene category. Pass: ours is preferred in at least half the pairs in every category. Nothing of the target title's enters a file. | 0 of 51 pairs (cited, 2026-12-03, machine critics). |
| 4 | **It is true, in place and in time.** | The scale card at 1:1. Position error against survey control points once the true projection is in. Sun and moon within tolerance of a published ephemeris for any instant and place. Every street, building, tree, lamp and sign traced to a recorded source. | The city is drawn 1:1 on the trunk (read). The projection is short by 0.377 % north to south and 0.125 % east to west (cited). The sun's hour can follow the wall clock; its date cannot (read). |
| 5 | **It is lit by its sources only.** | The dark room renders black. The isolated light terms add up to the frame with nothing left over. The light ledger is empty or holds only deviations the owner approved by name. Shade and night luminance sit within a stated tolerance of plain-processed photographs. | An old light table is live at night, at dusk and in weather; floors hold rooms, lobbies, soffits and cloud shadows up; several tests require them (read, 5.9). |
| 6 | **It runs.** | The gate build inside its frame budget on every bench path (median, 95th percentile and worst frame) on the reference machines, with memory, load time and disk inside stated budgets. | `medium` medians 3.8 to 5.7 ms on eight paths and 10.9 ms on `city_overview`; `hyper` 7.7 to 20.0 ms (cited, README). Six tests fail, one of them the drive's worst frame. |
| 7 | **It is a game, and a place to build.** | A blind play test (proposal): five new players, twenty minutes each, one form. The platform plan's stage gates. | No goals, money or progress. `--play` draws no HUD. The platform is not started (cited). |
| 8 | **It is ready for the Earth.** | The second-place test: the engine's tests pass at other latitudes with no San Francisco pack loaded. The place lint passes. The hide-the-survey test: San Francisco drawn from global data alone is compared with the surveyed city. A second region is added as data, with no change to engine code. | The projection's constants are copied into 12 files; the sun's place and date, the fog's map and the district names are in code (read and cited). None of these tests exists. |
| 9 | **Its light, shadows and shading are closer to the truth than the leading engine's, and match a path tracer's.** | The three-way test, set out below: the same scenes in this engine, in the leading commercial real-time engine and in Blender's path tracer, each scored against a known answer. | No such test exists. The reference tracer (TL3) is not built. Traced light is opt-in and needs Metal (read). |

Claim 3 stays private, and so does claim 9's comparison with the leading
engine. Neither is part of the visual gate, whose rules reject any review
artifact that holds third-party product material. Claims 1, 2, 4 and 5
are the public ones. Claim 2 is the end goal and the strongest: real life
is a higher bar than any game, and it does not move when the target title
is patched.

### The reality test: can a screenshot be told from real life?

"Hard to tell" is measured, not felt. An earlier draft of this test used
only matched cards the builders chose. The owner's goal is wider: any
screenshot anyone takes.

- **Which frames.** Three sets, each harder than the last:
  1. *Matched cards*: the pose, date, hour and weather of a photograph
     (from M0, as a baseline).
  2. *Random views*: poses drawn by seed from the walkable network, at a
     random real hour with the weather that hour had (QA6; from M2).
     Nobody picks the view.
  3. *Players' own screenshots*, taken in normal play (from M4; until
     then the panel plays and captures).
- **What a frame is.** The frame the player was looking at, at the gate
  build's settings (QA1), with the HUD off. A photo mode that spends
  longer on one image is scored on its own line. It never stands in for
  the live frame (the owner's decision, 2026-12-08; A5).
- **Against what.** Photographs of the same place, or the same kind of
  place, at a like hour and weather, from the reference library (TL1).
  They come from ordinary cameras and phones, with source and licence
  recorded, and stay outside the repository.
- **Shown fairly.** Both sets get the same treatment: the same size, the
  same file format, metadata removed. Nothing is shrunk, blurred, grained
  or cropped to hide a difference. The game's image goes through the one
  camera (CA1), whose response is measured from a real camera (law 2).
- **Who judges.** People who did not build it (QA2), some who know the
  city and some who do not. Each image gets one answer, "photograph" or
  "game", and one line on what gave it away.
- **The pass mark** (proposal, decision A1). Over at least 200 answers the
  judges are right no more than 60 times in 100, where 50 is chance. The
  frames must include people, plants, vehicles, water, interiors, night
  and rain. A set that leaves a kind of scene out says so, and claims
  nothing about it.

| When | Set | Mark (proposals) |
| --- | --- | --- |
| M0 | Matched cards, the gate's eight | None: a baseline score and the first tell list |
| M1 | Matched cards on the corridor | One game frame in three is marked a photograph, while four photographs in five are |
| M2 | Random views in three districts | One game frame in two |
| M3 | Random views citywide | The pass mark |
| After M4 | Players' own screenshots | The pass mark. Only this is the end goal |

**The tell list** (QA13). Every time a judge picks out a game frame, the
line on what gave it away is counted. The list is ranked by how often a
tell is named, per round. After the truth tools, and inside the owner's
standing order, it sets the order of the look work: the most-named tell
first. A tell is closed only when a later round stops naming it. The
list, not anyone's opinion, says how far the end goal is.

**What the end goal does not allow.** A claim from the builders' own
favourite frames. A claim from photo mode alone. A claim from machine
critics: only people can say they were fooled (rung 8 of the proof
ladder). A look pushed away from the photograph to seem more striking.

### The three-way test: light, shadow and shading against the best tools

The owner asked (2026-12-08) for shading, light and shadows better than
the leading commercial real-time engine's and than Blender's. "Better"
needs a referee, or it is taste. The referee here is the truth: physics
with a known answer, a converged path trace, and the photograph.

**What can be true.**

- *Against a path tracer.* A converged path trace is the answer to the
  light in a scene. Nothing carries light more correctly. So Blender's
  path tracer is a referee here, not a rival. "Better" can mean three
  things only: the same answer in a live frame of about 10 ms, where it
  takes minutes; truer inputs (a real sun and sky, measured materials,
  survey data), since a trace is only as real as what it is given; and
  frames that people take for photographs at least as often as its
  renders.
- *Against the leading real-time engine.* Both work inside a frame, so
  this is a contest that can be won or lost. It is decided by error
  against the referees, not by which image is liked.

**The scenes.** Built once in an open format and loaded by all three:

- a closed white room, for energy;
- a grey ball, a mirror ball and a colour chart on a ground plane under
  the real sun;
- a post and a wire, for the shadow's edge;
- a lamp of known output in a dark room;
- glass and water at set angles; a wet patch;
- a leafy branch with the sun behind it;
- one corridor card with its photograph.

**The referees.**

1. Physics with a known answer: the energy in the closed room; the width
   of a shadow's edge from the sun's half-degree disc; fall-off with the
   square of distance; the reflectance of glass and water by angle.
2. A converged path trace: the reference tracer (TL3). It is first
   checked against Blender's path tracer on these scenes. Two independent
   tracers must agree before either is called the truth. Blender is run
   with its clamp and glossy filter off and its bounce limits raised
   until the image stops changing: its defaults trade accuracy for less
   noise (5.9).
3. The photograph with its exposure data (TL2), and the measured light
   levels of real places (5.9).

**The measures,** each a number, named with its tolerance before the
first run:

- *Light:* error in brightness and colour against the referee; the
  brightness and colour of bounced light; the size of a lamp's pool.
- *Shadow:* edge width with distance; depth of shade; contact under a
  foot, a tyre and a leaf.
- *Shading:* the size and brightness of a highlight by angle, for each
  class of material.
- *Stability:* the frame-to-frame difference on a still camera (CA2).

| Against | Mark (proposals, decision A1) |
| --- | --- |
| The known answers | Inside tolerance on every scene |
| Blender's path tracer | The live frame's error against the converged trace is inside tolerance on every scene. In the reality test, live frames are marked "photograph" at least as often as its renders of the same scenes |
| The leading real-time engine | Lower error than it on every measure and every scene, twice: with it tuned to the same frame time on the same machine, and at its highest real-time settings. People prefer this engine's frames in a blind round |

**Rules.** All three get the same geometry, materials, sun and camera.
Where one cannot load something, that is written down, not hidden. The
comparison with the engine is private, as claim 3 is: its licence terms
are read first (RL2), nothing of its output enters a file, and only the
tallies are kept (decision A6). The claim that may be made is exact:
"closer to the reference than the leading engine on these scenes, by
these measures, on this machine". Never "better" alone.

**Nobody can promise the result.** What the plan makes sure of is that
the bar is a test, that the gap is measured every round per measure, and
that the claim cannot be made without passing.

**Not in this plan:** a scripted story campaign with performance capture,
licensed music, famous voices, consoles, and large-scale destruction. The
largest studios put thousands of people on those for years. This project's
advantage is elsewhere: the real world at 1:1 and at the real hour, content
made from survey data, light that is physically honest, and a world that is
open to build in. Decision A1 confirms or changes this.

---

## 2. The laws and the working rules

The repository's rules stand above everything here
([AGENTS.md](../AGENTS.md)): the 10 ms frame and its cost per bench path; a
`--no-<feature>` switch that restores the previous output; nothing becomes a
default before matched captures and review; 4K scanned sets reused before
new ones; street values only from the standards table; one subsystem per
commit; neutral text; the gate decides, not this plan.

### Law 1: light only from sources

Every bit of light in a frame traces back to a source through a path that
could exist: the sun, the sky, the moon, the stars, the city's glow on the
sky, a lamp, or a surface that glows. Light may bounce as often as it
likes. It may never be added because a place "looked too dark".

- A constant floor on light, a fill with no source, a cap on how dark a
  shadow or a crease may get, and a camera step that lifts shade inside one
  frame are **defects**.
- Each one that exists today goes into the **light ledger** (step LI0) with
  the real term that replaces it. A step that lands the real term retires
  the stand-in in the same change.
- A stand-in the owner wants to keep is a recorded deviation, approved by
  name, the way `CALIFORNIA_STREET_DEVIATIONS` and eo-look's
  `CINEMATIC_DEVIATIONS` already work.
- **Check:** the dark room. A sealed box with no lamp and no opening renders
  black. Add one lamp and only that lamp lights it. And the sum check: the
  isolated light terms add up to the final frame, with nothing left over.

A camera is allowed. A real camera and a real eye adapt to the light they
are in; that is why a room looks dark from the street and readable once you
are inside. What the camera may not do is expose two parts of one frame
differently. Where that line sits is decision B2.

### Law 2: nothing is guessed

- Before anything a player can see or hear is built or changed, the real
  thing is found first: openly licensed photographs and recordings of the
  place or object, and measured data (survey, lidar, standards, photometric
  and spectral tables, datasheets). Where light matters the reference has a
  known date and time.
- Every number that sets a look is **read from a reference, cited, or
  fitted to the reference tracer**. Anything else is a proposal and stays
  behind an opt-in switch.
- A generated image is not a real-world reference.
  [GAME-REF-AUDIT.md](GAME-REF-AUDIT.md) shows why: its generated target and
  its real photograph disagree on brightness and colour for the same card.
- No reference found means stop and say so, not invent one.
- **Check:** a visible change's report names its references and shows the
  matched capture beside them. The rule is in [AGENTS.md](../AGENTS.md)
  ("Real-world reference, never a guess"), written with this plan and not
  yet on `origin/main`. Step TL1 builds the library it points at.

### Law 3: nothing knows where it is

- No latitude, longitude, time zone, date, place name or world coordinate
  in engine code or shaders. A place is a **place pack**: data.
- A surface is lit because light reaches it, never because the shader knows
  it is a garage, a tunnel or a park. A street is laid out by its
  jurisdiction's rulebook, never by a rule written for one city.
- The same code must give a correct result on a cell that has only global
  data. Surveyed detail makes a place better; it is never needed for the
  place to work.
- **Check:** the second place (step EN5), a lint that fails on a place name
  or a world-coordinate literal outside a pack (EN4), and the
  hide-the-survey test (DA7).

### Law 4: one answer per question

One clock. One sun vector and colour. One function that says whether a
point sees the sun. One light field for bounce. One reflection path. One
surface model. One camera. One ground height. One collision world. One lane
graph. One wind. One weather record. One model of age. Every pass, bake,
level of detail, server and tool asks the same function, so two neighbours
cannot disagree.

Today several questions have more than one answer: three copies of the GGX
code; leaves, lawn and the far layer each lit their own way; a second,
drifted copy of the market's layout in the simulation; lane topology owned
by both the street plan and the simulation; five unconnected sources of
tree placement.

- **Check:** per question, a test that lists every caller.

### Law 5: what is drawn exists for the whole game

A thing that is drawn is also solid where it should be, blocks and reflects
light, has a material that says how it looks, sounds and grips, has every
level of detail from arm's length to the horizon, sits inside a budget, and
traces to a recorded source. These are the **six registrations** (4.3). A
drawn thing with one missing is a defect, not a later task: it is the gap
that turns into rework when the world grows.

- **Check:** the inclusion test. Every draw path lists its six
  registrations or a written exemption.
- **The reverse holds too** (the owner, 2026-12-08): every asset in the
  game, the boats and vehicles above all, is lit by the actual light and
  moved by the engine. No asset brings its own light, its own shadow, its
  own wetness or its own gravity. The checks are the asset matrix (4.3)
  and the parade (LI8).

### The ten working rules

1. **One place first.** Look work is finished in the hero corridor (the
   Ferry Building and the Embarcadero, 150 to 250 m) before it goes wide.
2. **Floor everywhere, ceiling in one place.** The floor is integrity:
   geometry that joins, doors on their walks, nothing drawn as a box,
   nothing lit by a light that is not there. It is measured and fixed
   citywide. The ceiling is the gate, reached in the corridor first.
3. **Factories, not assets.** A street, a building front, a roof, an
   interior, a plant, a patch of ground, a street prop and a person each
   come from a generator that reads the world record and a seed. One-off
   models are for landmarks and for vehicles, which stay hand-built in
   Blender by the repository's rule.
4. **Structure before shading.** In every stream the order is geometry,
   then material, then light, then the camera. Each time the look stalled,
   the cause was a level below the one being tuned.
5. **Three judges, in order.** First the path tracer: if an asset looks
   made when rendered offline, no shader will save it. Then the photograph:
   measured ratios and colours from pictures of the real thing. Then
   people, in blind rounds. Machine critics steer the daily work and decide
   nothing.
6. **One gate build.** One named preset, one resolution and a named set of
   machines are what the gate, the bench and the downloadable build all
   use.
7. **A frame line for every stream.** Each stream has a budget in
   milliseconds per tier and is measured against it on matched runs. A
   stream with no line gets one before it adds cost.
8. **A way out of every switch.** A feature starts opt-in. Once it passes
   its captures, its bench and, where it changes the look, a gate review,
   it becomes the default in its tier; its `--no-` form stays and its
   opt-in form goes. A switch that has neither passed nor been dropped
   after two rounds is reviewed.
9. **One trunk, and adopt before building.** Work lands on `main` or is
   closed. Where a branch or an open pull request already does a step of
   this plan, the step starts by judging that work against the laws, not by
   writing it again.
10. **The world first.** By the owner's ranking: buildings, streets, ground
    and plants, then light, then people and cars. Surfaces are aged and
    matte.

### What done means: the proof ladder

The owner's question (2026-12-08): how is it known that something actually
works, and is not half created or half built?

A step is never just "done". It stands on a rung, and each rung has a check
that a machine or a person runs. A report names the rung reached and where
the evidence is. The words "done", "works" and "complete" with no rung are
not accepted. Half-built work then shows as a low rung; it cannot hide
behind a finished-sounding report.

| Rung | Means | The check | Who can run it |
| --- | --- | --- | --- |
| 0 Planned | It is in this document | None | |
| 1 Written | The code exists, builds, and its crate's tests pass | The contributor guide's verification matrix | A machine |
| 2 Reachable | The player's build runs it. Its switch is in the registry (EN12), and in a capture of real play a counter shows the code ran and how many things it touched | The capture's counters. A unit test or a sandbox does not count | A machine |
| 3 Effective | On and off differ where the step says they should, by more than noise. Off equals the frame before. Nothing fell back to a stand-in. The number of things it applied to, out of the number eligible, is stated, with the misses listed | The matched pair's difference map; the fallback counters at zero or listed; the coverage count | A machine |
| 4 Complete | The six registrations are filled (law 5). The second-place test passes (law 3). Its ledger rows are closed (laws 1 and 2). The capture log is clean. No new failing test. The tables generated from code show it | The inclusion test, the place lint, the ledgers, the log check (TL7) | A machine |
| 5 True | Its own proof number is inside its tolerance of the real measurement or reference | The step's Proof column: an ephemeris, a road test, a photograph's ratio, the reference tracer | A machine, from references a person approved |
| 6 Affordable | Inside its frame, memory and disk lines on matched runs on a quiet machine, and free when off | The bench per path; the default-cost guard (PF10) | A machine |
| 7 Confirmed | Someone who did not build it repeats rungs 1 to 6 from a clean clone of the commit, in the packaged build where the step ships, and tries to break it | QA11 | A second session, CI or a person. Never the builder |
| 8 Judged | People prefer it, or take it for real, in a blind round; or they play it without help | The gate (QA2 to QA6); play tests (GA6); a listening round for sound | People only |
| 9 Kept | It is the default, and a nightly card or test would catch its loss | TL8; a planted fault is found | A machine |

The rules of the ladder:

- **The target rung depends on the kind of step.** Tools and engine steps
  finish at Confirmed and are then Kept. Anything a player can see, hear or
  feel finishes at Judged and is then Kept.
- **No rung is skipped.** A step that people liked and that fails
  Affordable stays opt-in.
- **The builder's report is a claim, not evidence.** Evidence is the
  bundle: the commit, the commands, the logs, the capture pairs with their
  manifests, the counters and the bench table. The bundle is what QA11
  runs again.
- **Every check is checked.** Before a check is trusted, a fault is planted
  and the check must find it: a switch wired to nothing, a missing model, a
  removed collider, a frame made 5 % slower.
- **A step can fall.** One that regresses drops to the rung it now fails,
  on the status page, the same day.
- **What a machine cannot decide is said plainly:** whether it looks real,
  sounds right or feels right. Machine critics steer the daily work; their
  error against people is unknown until QA4.

Each rung is there because this project has already met the failure it
catches (from its own records):

| What happened | The rung that catches it |
| --- | --- |
| Switches that changed nothing when toggled | 3 Effective |
| Features with a setter in code and no command-line switch | 2 Reachable |
| Street props drawn as boxes because their models were absent | 3 Effective, by the fallback counter |
| Roof forms measured from lidar and then drawn flat on most houses | 3 Effective, by the coverage count |
| A doubled frame time behind pixel-equal defaults | 6 Affordable |
| A capture judged although the run had panicked or had not settled | 4 Complete, by the log check |
| Underground lines drawn on the surface | 5 True |
| A packaged build with no people in it | 7 Confirmed |
| Sound clips nobody had listened to | 8 Judged |
| A file header naming a guarding test that does not exist (5.15) | 4 Complete |
| Tests known to fail, and a CI that runs none | 1 Written, once ON8 and PF9 enforce it |

**Today (read at `887c7f54`).** Parts of the ladder exist: the verification
matrix and the completion report in the contributor guide; a runner for the
tests of changed crates; capture rounds, blind packs, metrics and
photograph-reference tools under `native/tools/critic`; the bench with its
worst-frame check. What a search does not find: a switch registry, a test
that a switch has an effect, fallback and coverage counters, a record of
each step's state, a check by someone other than the builder, and any test
run in CI. Those are EN12, QA10 to QA12 and ON8.

---

## 3. Where we start

One row per area. Section 5 holds the detail and the file references.

| Area | Today | Label |
| --- | --- | --- |
| Verdict | REJECT. No review round has ever been held on the native build. | Cited, gate |
| Machine critics | 31.2, then 42.9, then 48.0 of 100 over two loop rounds with 81 opt-in switches on; that branch was never merged. | Cited, 2026-11-24 |
| Against the target title | `main` in play's look lost 51 of 51 blind pairs: mean 3.09 against 8.88. | Cited, 2026-12-03 |
| Against photographs | Vegetation frames scored 35 to 44 of 100 and photographs 80 to 94. | Cited |
| Scale and frame | The city is drawn 1:1. The projection is equirectangular with fixed constants, short by 0.377 % north to south; its constants are copied into 12 files; `Frame::sf()` has 33 call sites in 21 files; positions are absolute f32. | Read; cited, planet plan |
| Engine | 22 crates; one binary of 66,000 lines; a renderer of 151,000 lines of Rust and 94,000 of shader code in 163 files; about 1,166 distinct switch strings, parsed by hand. No editor, inspector, hot reload or scripting. CI builds and packs; it runs no test. | Read |
| Data | 30 or so layers, each with a notice. The scripts that made the core files (streets, footprints, elevation, land cover, lots, storm drains, and every table exported from the earlier browser game) are not in the repository: those files cannot be rebuilt. | Read |
| Terrain | An 8 m grid built at load, with an optional 2 m relief patch cooked from the 1 m survey. The street geometry gate fails on the 1:1 plan. | Read; cited, README |
| Streets | 62,025 roads as ribbons with cleanup passes. No real median, verge or property line; junctions are trimmed ribbons; public stairs are drawn as sloped footways. The replacement core exists behind `--streetscape` and tied `main` in its fourth blind round. | Read; cited |
| Buildings | 170,072 buildings from 12 archetypes (99.8 %) and 343 hand-built exteriors clustered in a few areas. The assessor roll and the lidar roof shapes barely reach the near buildings. No middle level of detail. | Read |
| Interiors | General interiors are not drawn. Five kinds of place can be entered, all opt-in: one house, one shop, one station blockout, open-deck garages, boat cabins. Rooms behind glass are view-only. | Read |
| Props and signs | 36 kinds. Trees, signs (86,296 plates), meters, racks, lamps, signals and drains are surveyed; the rest are placed by rules whose generators are gone. No prop is solid. Six standard signs cannot be fetched. | Read |
| Surfaces | 73 scanned sets (56 at 4K); three copies of the GGX code with no multi-scatter term; tiling broken up on paving only; no texture streaming; game asphalt almost as bright as the sidewalk where photographs give 0.54. | Read; cited |
| Light | Physical on a clear day. At night, at dusk and in any weather the base is an old table: a fill, an ambient term and an unshadowed rim. Floors and camera lifts sit on top. Bounce is screen-space; the traced scene holds the static city only. | Read |
| Sun and clock | A good solar formula, with the place, the time zone and the date (22 September) as constants. The calendar ticks once per drawn frame. The moon runs from a fixed epoch; the stars are a hash field. | Read |
| Sky and weather | A physical atmosphere, volumetric clouds, seeded weather from airport climate tables. Two clear-sky tests fail. The marine fog's map is coordinates in shader code. | Read; cited |
| Water | An FFT sea, swimming, boats, sea-bed habitats, a camera-following liquid solver. Tidal current from harmonics, but a constant sea level. No wake or splash from a body. | Read |
| Plants | Crowns are flat sprays on a shell; two leaf cards a species; the ground under a crown gets 97 % of open-sky light; a park draws about 10 % canopy where the survey has about 60 %. | Cited, vegetation plan |
| Characters | A kinematic capsule. The player's clips are picked by if/else with a 0.12 s crossfade; no swim clip. Crowds are 115 library avatars with baked animation. The richer pose pool (look-at, foot lock, faces) is off in play. | Read |
| Vehicles and transit | 21 hand-built bodies. Handling is validated against published road tests, with no wheel-spin state. No train, streetcar, cable car or bus route runs; the timetable download is read by nothing. | Read; cited |
| Physics | Rapier at 60 Hz. Everything except vehicles, boats and opt-in pedestrians is static. No joints, no damage, no dynamic prop, one friction value for all ground. Trees and props have no colliders. | Read |
| Life | Deterministic traffic and pedestrians in bubbles around the player: about 32 cars within 120 m and 40 walkers within 55 m by default. The hourly demand curve has no cited source. | Read |
| Sound | A custom mixer, 64 voices. 245 clips that "nobody has listened to yet". Footsteps choose among 3 of 7 surfaces; the car's sound runs its own invented gearbox; bicycle and boat are silent; a crash plays a car door. No occlusion or reverb. | Read |
| Game | Walk, drive, swim, cycle, sail, shop at one checkout, sleep in one bed. No goal, money or progress; `--play` draws no HUD; a Jump tap can be lost above 60 fps; no gamepad. Vocabulary audit: 133 have, 105 partial, 53 missing of 308 terms. | Cited, 2026-12-05 |
| Online | An authoritative 60 Hz server with prediction, up to 512 players by design, measured with one. It keeps nothing between runs. | Read |
| Frame | Medians at 1920 x 1080 on an idle Apple M-series machine: `medium` 3.8 to 5.7 ms on eight paths and 10.9 ms on `city_overview`; `high` 6.0 to 15.1; `hyper` 7.7 to 20.0, and 8.5 to 22.5 with freeways and tunnels. | Cited, README |
| Memory and disk | About 10 GiB steady and 13 GiB in play's look. The cook cache has no bound: 195 GB on this machine, a new 6 to 8 GB folder for every code, data or switch change. | Read; cited |
| Tests | Six tests fail by the README and eight by the contributor guide; the two counts disagree. One network test is flaky. | Read |
| Platforms | wgpu. Ray queries are tested on Metal only. The README names Windows as the reference platform; the benches are from Apple machines; Linux is untested. | Cited |
| Trunk | 8 open pull requests, 74 local branches, 68 worktrees. The main checkout is 263 commits behind and holds 55 modified and 16 untracked files of several sessions. | Measured, 2026-12-08 |
| Machine | One Apple M5 Ultra with 256 GB, shared by every session. 313 GiB free of 1.8 TiB. | Measured, 2026-12-08 |

**Work in flight that this plan must meet, not duplicate** (read from the
pull requests on 2026-12-08; none is reviewed here):

- **#88**, 98 files: opt-in `--global-gi`, `--hybrid-reflect`, a three-level
  world-space `--radiance-cache` (16,128 probes, 45.7 MB) and
  `--global-patina`, plus the Embarcadero station at 1:1. It overlaps steps
  LI4, LI6, SU4 and IN6 here. Its description names tuned terms (an
  exposure-normalised transfer with a soft shoulder, a sky-enclosure
  adaptation, a night factor), so it is judged against law 1 and the
  reference tracer before anything is built on it.
- **#93**, 55 files: stepped public stairs, switchback streets, rulebooks
  for other jurisdictions, and an opt-in look pass. It overlaps ST6 and
  EN8.
- **#67**: plaza weathering, kerb edges, lawn, foliage and clouds. It
  overlaps SU4, ST7, VG and SK2.
- **#90**: shaders loaded from disk for fast iteration, and one test
  binary in place of 58. It serves EN13.
- **#91** (the sea from the air), **#89** (crows), **#92** (the dog rig)
  and **#69** (grown street trees, a draft).
- Uncommitted in the main checkout: a `--ref-lookdev` garage pass tuned
  toward generated target images, with global light gains. It meets laws 1
  and 2 head on (decision B8).

---

## 4. The engine

### 4.1 What "engine" means here

An engine is the part that does not change when the place changes. Here it
has three layers and two things around them.

```
 SOURCES ───► WORLD RECORD ───► COOK ───► CELLS ───► KERNEL ───► FRAME
 surveys,      every feature     factories  per cell   runtime     what a
 global data,  with source,      and seeds  and level  systems     player sees,
 standards     licence, digest,                                    hears and
               tier                 ▲                     ▲         touches
                                    │                     │
 PLACE PACK ────────────────────────┘                     │
 frame, time zone, climate, rulebook, palettes            │
                                                          │
 OVERLAY (commands: build, place, script) ────────────────┘

 TRUTH SET: reference library, reference tracer, gates. It checks every arrow.
```

- **The kernel** is code that knows no place: coordinates, streaming, the
  renderer, light, physics, simulation, sound, the camera, the network.
- **The base world** is data: the world record of a place, its place pack,
  and the cells cooked from them.
- **The overlay** is what players and creators add. Every change to it is a
  command in a log (the platform plan's rule).
- **The cook** turns records into cells with factories. It is
  deterministic, runs off the render thread, and can run on a server or on
  the player's machine.
- **The truth set** says what is right: photographs and measurements for
  the world, an offline tracer for light transport, and the gates.
- **The live path** (4.9) carries a change in any layer to the frame
  while the game runs: a setting, a shader, a material, a record, an
  asset. The side panel and a prompt typed in play are two ways to start
  that change.

### 4.2 The contracts

A contract is a promise one part makes to every other part. The engine is
finished, as an engine, when each contract has one owner, a test, and no
second answer anywhere.

| # | Contract | What it promises | Owner | Built by |
| --- | --- | --- | --- | --- |
| 1 | Frame and cells | One module turns latitude, longitude and height into region metres and cell ids. Nothing else holds a projection constant. The eye is f64 and drawing is relative to it | `eo-data` | EN1, EN2, EN10 |
| 2 | Clock | One UTC instant. Hour, date, season, sun, moon, stars, tide, timetables, opening hours and plant growth all derive from it | `eo-look`, `eo-server` | LI1 |
| 3 | Place pack | Frame, time-zone rule, climate and aerosol tables, fog field, rulebook chain, material, plant and sound palettes, lamp and sign standards, district polygons | `eo-data` | EN3 |
| 4 | World record | Every feature has a stable id, geometry, attributes, source, licence, digest, survey date and tier | `eo-data` | DA1, DA4 |
| 5 | Factory | A pure function of (record, pack, seed, level) that returns geometry with its six registrations. Same inputs, same bytes, on any machine | each content crate | EN6 |
| 6 | Material library | One record per material: maps, measured bounds, class, friction, sound, how it wets and how it ages | `eo-assets` | SU1 |
| 7 | Emitter registry | One record per light: kind, place, photometry, colour, schedule, source | `eo-props`, `eo-sky` | LI7 |
| 8 | Traced scene | Everything that blocks or reflects light, and sound, is in it or has a written exemption | `eo-render` | LI3 |
| 9 | Sun visibility | One function, asked by surfaces, leaves, water, fog, bounce and reflections | `eo-render` | LI5 |
| 10 | Light field | Bounced and sky light at any point, by direction, after many bounces | `eo-render` | LI4 |
| 11 | Reflections | One path for every glossy surface; what it hits is lit by the same field | `eo-render` | LI6 |
| 12 | Ground | One height and one surface class for any point; terrain, streets, buildings, plants, water and physics all ask it | `eo-data`, `eo-hills` | TE1 |
| 13 | Collision world | Everything solid, the same on the client, the server and in a replay | `eo-player` | PH1 |
| 14 | Simulation | A fixed 60 Hz step, deterministic on any thread count, on one lane graph and one walk graph | `eo-sim` | LF1, ST5 |
| 15 | Camera | One model: exposure, adaptation over time, one display transform | `eo-render`, `eo-look` | LI2, CA1 |
| 16 | Sound scene | Emitters, a listener and the shared geometry, in real loudness units | `eo-audio` | AU1 |
| 17 | Command log | Every change to the overlay is a command, with three front ends: build mode, a command-line tool, an agent tool server | `eo-server` | ON3, ON4 |
| 18 | Budgets and switches | Each stream has a frame line, a memory line and a disk line per tier; every switch is a record with an owner and a review date | `eo-app` | PF1, EN12 |
| 19 | Live change | Any switch, setting, shader, material, texture, light, record or asset can change while the game runs. The change is drawn within its time line, re-cooks only what it touches, never makes a frame go over budget, and undoing it gives back the same pixels | `eo-app`, `eo-render` | EN17 to EN21, EN24 |
| 20 | Prompt in play | A prompt typed in play, with where the player stands and what they look at, becomes commands of the one command set (contract 17), sent through the agent tool server. They apply live as one draft that is kept or undone whole | `eo-app`, `eo-server` | EN22, EN23 |
| 21 | Change graph | Every built thing (a shader module, a pipeline, a texture, a cooked cell, a material) is keyed by its inputs and knows what depends on it. A change rebuilds only its dependents, off the render thread, and swaps them in whole; a relaunch with nothing changed builds nothing | `eo-render`, `eo-assets`, `eo-data` | EN25 to EN28 |

### 4.3 The six registrations

Law 5 as a mechanism. Every class of drawn thing registers:

1. **Its source**: the record it came from, or the rule and the standard
   that placed it.
2. **Its collision**: a collider, or a written exemption (a leaf, a wire).
3. **Its light, out and in**: out is the proxy it adds to the traced scene
   and the shadow passes, so it casts shadows, appears in reflections,
   blocks bounce and blocks sound. In is the one light entry: it is lit by
   the same sun, sky, bounce, lamps, air and exposure as everything beside
   it (LI8).
4. **Its materials**: records from the material library, which carry the
   look, the friction, the footstep and tyre sound, the wet response and
   the age response.
5. **Its level chain**: every level from arm's length to the horizon, with
   hand-over tolerances (coverage, lightness, outline). No missing middle.
6. **Its budget line**: which stream's frame, memory and disk line it
   draws from.

The inclusion test walks every draw path, and every asset file under it,
and fails on a missing entry. Today's largest gaps by this test (read at
`887c7f54`): props and trees have no collision; props, vehicles and people
are in the traced scene only inside fixed caps and only behind opt-in
switches (5.9, LI8); facades have no middle level; plants have no frame
line.

**The asset matrix.** "Affected by the engine" is made exact here. EN6
generates one row per asset class and, under it, one per asset file. Each
column holds a pass, a blank or a written exemption. A blank is a defect.

| Column | What it means for any asset | Step |
| --- | --- | --- |
| Light in | Lit by the one light entry: sun, sky, bounce, lamps, air, cloud shadow, exposure | LI8 |
| Light out | Casts shadows, shows in reflections and blocks bounce at every distance it is drawn | LI3, LI5, LI6 |
| Its own lamps | Headlights, cabin and navigation lights and lit signs are registered emitters in real units | LI7 |
| Surface | Materials from the library; no light baked into its textures; it ages and gets wet by its records | SU1, SU4, SK5 |
| Physics | Solid; mass and grip from its materials; it moves only by force | PH1, PH2 |
| Water | It floats or sinks by its density, and makes a wake | PH10, WA6 |
| Wind | It moves, or is pushed, by the one wind | SK6, PH9 |
| Sound | Its contacts and its machinery are heard | AU3, AU4 |
| Distance | Every level from arm's length to the horizon | Registration 5 |
| Time and place | It follows the one clock and the place pack: lamps at dusk, the driving side | LI1, EN3 |
| Network | It is the same on the server | LF9, PH11 |

The first rows are the two the owner named. Today (read at `887c7f54` by
a search of shader call names and the traced scene's own list, not by a
capture; cells marked cited come from the audit):

| Column | A vehicle | A boat |
| --- | --- | --- |
| Light in | Through the shared light function: sun, shadows, cloud shadow, sky, lamps, wetness | The same; a boat is drawn as a prop |
| What it adds of its own | Its own modules for traced paint reflections, rear lamps and the shade it casts on the street, each behind its own switch; a second wet call | Nothing found |
| Reflections on it | The shared function's; traced ones on its paint from its own modules, opt-in | The shared function's; its glass is drawn in a separate pass (not checked) |
| Contact shadow | In the shared function; the body switches it off in one case | In the shared function |
| In the traced scene | Up to 256 within 140 m, opt-in | Moored boats only, among up to 1,024 props within 160 m, opt-in |
| Its own lamps | Low beams and rear lamps join the city's lamp list | None: a boat's instance carries no lamp (`eo-app/src/boats.rs:333`) |
| Physics | The player's car and nearby traffic move by force (5.15) | Unmoored boats move by force; buoyancy uses constants, one marked inferred (5.15) |
| Sound | An engine sound with its own invented gearbox (cited) | Silent (cited) |

So both already stand under the shared light. What is missing is the
proof per asset, the same light on the paths that do not use it, and the
blank cells above.

### 4.4 The data ladder

| Tier | What it is | Example today |
| --- | --- | --- |
| G, global | Exists for all land | Global terrain, land cover, the open map |
| R, regional | A country or a state | The 1 m national survey, aerial imagery |
| S, surveyed | A city's own records | Tree inventory, sign inventory, footprints with heights, the assessor roll |
| H, hand | Built by hand for one place | The Ferry Building, a bridge |

A higher tier wins inside its polygon. **Every factory must give an
acceptable result from tier G alone**, and a better one with each tier
above. Surveyed San Francisco is the proof set: hide the surveys, draw the
city from global data, and compare (step DA7). What fails that comparison
would fail everywhere else on Earth.

### 4.5 The cook

- Deterministic: the same record, pack and code version give the same
  bytes on any machine.
- Keyed per cell: `<layer>/<format-version>/<cell-id>/<inputs-digest>`
  (the planet plan's key). Today one key covers the whole city, so any
  change re-cooks everything (read).
- Bounded: a cache budget with pruning. Today there is none.
- Gated: each layer has cook checks (a trunk inside a wall, a door under
  its walk, a street above its terrain) that fail the cell, not the frame.
- Reproducible from the repository: every data file has a builder that
  runs and gives the recorded digest (step DA2).
- Credited: the credits for what is on screen are generated per cell from
  the records' licences.

### 4.6 The truth set

- **The reference library** (TL1): real photographs and recordings per
  place and per kind of thing, with place, date, time, camera and licence.
  Images stay outside the repository; a tracked index holds the rest.
- **Measurements**: standards, photometric tables, reflectance ranges,
  road-test figures, traffic counts, tide and weather records.
- **The reference tracer** (TL3): an offline mode that traces light until a
  still frame converges. It is the truth for light transport, never a play
  feature.
- **The offline rig** (TL4): each class of asset rendered in a path tracer
  beside its photographs before any shader work.
- **The gates**: the cook checks, the street geometry gate, the bench, the
  visual gate and the reality test.

### 4.7 What the engine does not try to be

A general tool for making any game; a second renderer (the contributor
guide forbids one without the owner's word); a console engine; a scripting
host before the platform plan's stage 5. It is an engine for one kind of
world: the real one.

### 4.8 The checklist against an engine of this class

| An engine of this class provides | Here today (read) | Steps |
| --- | --- | --- |
| A large world, partitioned and streamed | 128 and 256 m tiles around one fixed origin; terrain built at load | EN1, EN10, TE2 |
| An asset pipeline with a cook and a cache | Content-addressed models; a tile cache keyed on the whole city, unbounded | EN11, DA2, EN26 |
| A material system | Scanned sets and kit specs; three copies of the surface code | SU1, SU2 |
| Global light and reflections that follow a moving sun | Screen-space bounce, a baked volume, traced paths that are opt-in | LI3 to LI6 |
| Geometry at any distance without pops | Near and mid kit rungs, far cells and districts; no middle level for facades | BU5, PF4 |
| Physics | A static world; vehicles, boats and opt-in pedestrians; no joints, no dynamic props | PH0 to PH12 |
| An animation system | Clip choice by if/else for the player; baked tables for crowds | CH3, CH4 |
| A sound engine with propagation | A mixer with no occlusion and no reverb | AU1 to AU5 |
| Sky, weather and water | Present and physical in large part | SK, WA |
| An editor and an inspector | None | TL5, TL6, EN24 |
| Hot reload | Shaders can be read from disk with a build feature, but each file is read once per run, so an edit still needs a relaunch. Of the 29 settings in the menu, 3 apply live, 3 apply live when compiled in, and 23 need a restart. Switches are read at launch (read at `5732a9e2`) | EN13, EN17 to EN21 |
| Changing the world from inside play, by prompt | None | EN22, EN23 |
| Scripting and user content | None | ON5 to ON7 |
| Networking and persistence | An authoritative server; nothing persists | ON3 |
| Profiling, tests and CI | A bench with budgets; CI runs no test | PF2, ON8 |
| Several platforms | Metal in practice | EN15 |

### 4.9 Live: change anything while it runs, by panel or by prompt

**What the owner asked for** (2026-12-09): the whole world is drawn live
while the game is played, so anything in it can be changed live. One key
opens a panel at the side of the screen where the amount of light, the
shadows and every other setting can be adjusted. And the owner can play,
type a prompt, and see the change drawn wherever they are, with
everything else they have.

**Today (read at `5732a9e2`, except where cited).**

- Switches are read once, at launch. Changing one means a relaunch, and
  a relaunch loads the city again (a warm load of 7.6 s, cited from the
  start-up work of 2026-12-09).
- Of the 29 settings in the menu, 3 apply live, 3 apply live when their
  code is compiled in, 18 need a restart, and the 5 experimental ones
  need a restart.
- With the `disk-shaders` build feature, shader files are read from disk
  instead of being built in, so a shader edit needs no Rust rebuild. Each
  file is read once per run, so the edit still needs a relaunch.
- Photo mode (P) has a panel that changes the lens, focus, aperture,
  exposure, grade and time of day live. F9 opens a drawer of the
  development log. Nothing changes light, shadow or a material live.
- There is no console, no inspector (TL5), no agent tool server (ON4)
  and no prompt.
- The tile cache key covers the whole city, so a change to one record
  re-cooks every tile (EN11).

**The bar.** Playing the gate build, the owner changes any one thing of
any kind below. It is drawn with no restart, within its time line, with
no frame over the budget, and undoing it gives back the same pixels.

**What can change live, and how fast.** The time lines are proposals;
EN17 measures each one.

| Kind | Examples | How it goes live | Time line (proposal) |
| --- | --- | --- | --- |
| Values | A switch, a setting, the date and time, the weather, a light's power, a preset value | Applied at the next frame boundary. A switch that needs another pipeline builds it off the render thread and swaps it in | The next frame; 2 s when a pipeline is built |
| Shaders | Any shader file | Watched on disk in development builds. Only the pipelines built from the changed module are rebuilt (EN27), off the render thread. A failed build keeps the old pipeline and shows its error on screen | 2 s |
| Materials and textures | A material record, a texture set | Read again and uploaded off the render thread | 1 s |
| Records | A tree, a lamp, a street's width, a lawn's map, a building's height | The command changes the record. Only the cells it touches cook again (EN11), off the render thread, and are swapped in whole at a frame boundary | 1 s for one cell |
| Assets | A model file | Brought in again through the checks: digest, licence, the six registrations | 5 s |
| Code | Rust | Not live. A relaunch comes back to the same place, time, weather, camera and open drafts (EN21) | The warm load |

**Rules.**

- **One path.** Every live change is a command of the one command set
  (contract 17), whether it comes from the menu, a saved file, the
  command-line tool, the agent tool server or a prompt. So every change
  is logged, can be replayed and undone, and is the same on the server.
- **The live path costs the shipped frame nothing.** With no change
  pending it costs nothing measurable. A change in flight is built off
  the render thread and swapped in whole, so no frame goes over the
  budget. PF2's timers prove both.
- **Undo is exact.** Undoing a change gives back the same pixels, by a
  matched pair of captures.
- **Live does not loosen the laws.** A live change is a draft until it
  passes the proof any change passes: references (law 2), no place in
  code (law 3), the six registrations (law 5), matched captures and the
  cost. A kept draft leaves the game as data in the world record or the
  overlay, or as a branch for code and shaders (EN23).

**The side panel.** One key opens it at the right side of the screen,
and the game keeps running beside it. It works the way the leading
engines' editors do: a list of sections, each row a value with a slider
or a field, and a search box.

- **Sections.** The clock and the sun (date, time, the sun's position
  read out); the sky and the air (haze, cloud, fog); lamps (the
  emitter under the crosshair, in lumens and kelvin); shadows (map
  size, reach, softness, contact shadows); bounce light and
  reflections (bounces, quality, each term on or off); the camera
  (exposure in EV, metering); the thing under the crosshair (its
  record, material and six registrations, from TL5); every switch, by
  stream; the views (TL6); and the cost of each pass, live (PF2).
- **Each row** shows its value in real units, its source (the record or
  reference it came from), its measured range, and a mark when it
  differs from the data. One click puts a row back; one list shows
  every change made this session.
- **Each change is a command** (contract 17) and goes live by EN18 to
  EN20, so the panel, a saved file and a prompt all change the same
  values the same way.
- **The panel adjusts sources, never light without one** (law 1).
  "More light" means a brighter sun, sky or lamp, or a higher exposure;
  the panel has no row that brightens shade by itself. Quality rows
  (map size, bounce count) are engine settings, not looks.
- **A value moved by hand is a draft** (law 2). It is marked an estimate
  until a reference or measurement is named, and leaves the game only
  through EN23's proof. A set of changes can be saved as a preset for
  study and shared, never as a default.

**Play and prompt.** How it works:

1. A key opens a prompt line in play, and the game keeps running.
   Typing comes first; voice later.
2. The prompt goes to an agent with its context: where the player
   stands, what is under the crosshair (the inspector's pick: the
   record, its source, its material, its six registrations; TL5), the
   clock, the weather, the frame, and the light and cost views (TL6,
   PF2).
3. The agent answers only with commands of the one command set, through
   the agent tool server (ON4): change a value; place, move or remove a
   thing; change its record or material; set the time or the weather;
   flip a switch; open a view; edit a shader. From inside the game it
   has no shell and no file access.
4. The commands apply live as one draft (contract 19), drawn where the
   player stands, with everything else in the world. The draft shows
   what it changed and what it costs in the frame.
5. One key keeps the draft and one undoes it whole. A question ("what
   is this?", "why is this wall dark?") is answered from the inspector,
   the light ledger and the views, and changes nothing.

The laws hold for prompts as for any change:

- **A prompt is not a reference.** When a draft sets a look (a colour, a
  brightness, a size), the agent names the library entry (TL1) or the
  measurement it used. With none, the draft is marked an estimate, as
  law 2 asks of any value with no source, and it cannot leave the
  overlay until a reference is found.
- **No place goes into code** (law 3). What a prompt places lands as
  records.
- **What a prompt places has its six registrations** (law 5), or it is
  refused with the reason.
- **Every prompt is kept with the commands it made,** so any change in
  the world can be traced back to the prompt that made it.

| A prompt | What it becomes |
| --- | --- |
| "Make it 6 pm on 15 November" | The clock is set; the sun moves by the ephemeris (LI1) |
| "Why is the ground under this tree so bright?" | No change: the light view at the crosshair and the ledger's row for it |
| "Put this park's mown lawns on the sward" | V6a's data change for this cell, drawn here first; its colour stays an estimate until it is set beside photographs |
| "Make this tree a London plane from the survey" | The tree's record takes its species from the inventory; its cell cooks again |

Who prompts: the owner, in development builds, first. Creators follow
through the platform once ON6's checks exist (decision D10). What the
panel shows players is decision D13. The steps are EN17 to EN24 (5.1).

### 4.10 One map, one change graph: rebuild only what changed

**What the owner asked for** (2026-12-09): lay the repository out so
anything can be found and reused. When only a shader changes, only
shaders update, and only the part that changed, such as the shadows.
Nothing loads everything again, and every update runs in the background
while the game runs.

**Today (read at `bcab867f`, 2026-12-09).**

- 171 shader files hold 111,749 lines. The largest are the landmark
  surfaces (8,147 lines), the city draw (5,292), the scanned materials
  (4,772), water (4,438) and the street surfaces (4,124).
- Shaders are built by pasting text. Shader files are pulled into Rust
  source 382 times, and switches keep or drop 2,206 marked blocks in 45
  shader files through one text filter (`eo-render/src/look.rs:2881`).
  Three more copies of a similar filter sit in the people shaders.
- The game's own crates create pipelines in 124 places. Nothing records
  which pipeline was built from which shader file, so a change to the
  shadow code cannot be limited to the pipelines that use it.
- No shader takes a value that can be set without building it again: no
  shader uses an overridable constant, so every tuning number written in
  a shader costs a rebuild. Compiled pipelines are not kept on disk by
  the game.
- One cache key covers the whole city (EN11), so one changed record
  cooks every tile again.
- 23 crates. The largest Rust files are the look settings (8,889 lines)
  and the play loop (7,057). About 1,166 switch strings are parsed by
  hand (part 3).
- There is no map of the repository: where a thing lives, who owns it,
  and what uses it are found by searching.

**The bar.** Change one shadow function, and only the pipelines that use
it are rebuilt: the count is printed, the frame never waits, and the
pixels elsewhere do not move. Move a shadow value, and nothing is built
at all. Change one tree, and only its cell cooks. Relaunch with nothing
changed, and nothing is built or cooked. Anyone, person or agent, can ask
where a thing lives and what uses it, and get one answer.

**The change graph.** Every built thing is a node, keyed by the digest of
its inputs, with a list of what depends on it:

```
 shader file ──► shader module ──► pipeline ──► pass
 value record ─────────────────────► buffer (no build)
 switch ───► values, or a pipeline variant
 material record ──► texture set ──► upload
 world record ──► cooked cell ──► GPU buffers
 asset file ──► checked asset ──► cooked cells that place it
```

A change marks its node and walks down to its dependents. Only those are
built again, on worker threads, and each is swapped in whole at a frame
boundary (4.9's rules). Everything else is reused from memory, or from
disk on a relaunch.

**How small a change can be.** A pipeline is compiled whole on every
graphics backend in use, so the smallest piece of shader code that is
rebuilt is one pipeline. The design makes that piece small, and makes
most changes need no rebuild at all:

| A change to | What is built again | What it costs |
| --- | --- | --- |
| A value: a shadow's softness, a light's power, an exposure | Nothing. Values live in buffers the shaders read (EN28), so the side panel's rows and a prompt's values are a buffer write | The next frame |
| A switch that only changes values | Nothing: it writes values | The next frame |
| A switch that changes code | A variant of the pipelines it touches, from modules already built, in the background. Variants the shipped settings need are built at load (EN13) | Proposal: 2 s in development |
| One shader module (the shadows, the sky, the surface model) | That module, and only the pipelines that import it (EN27) | Proposal: 2 s for one module |
| One pass's own shader | That pass's pipelines only | Proposal: 1 s |
| A material or a texture | That texture set's upload | Proposal: 1 s |
| A world record | The cells it touches (EN11, EN20) | Proposal: 1 s for one cell |
| Rust code | Not live: a relaunch that reuses every built node and comes back to the same place (EN21) | The warm load |

**Shaders as modules.** The shared jobs become modules with a written
interface: sun visibility and shadows, the light-field read, the surface
model, sky and fog, age and wetness, the camera. A pipeline imports
modules by name instead of having text pasted in, so the graph knows
which pipelines use which module. The largest files are split along the
same lines. Every split is pixel-equal and bench-equal, proven with
matched captures and the bench before it lands. Each shared function has
one copy (EN13): today the specular model has three (5.8) and the block
filter four.

**The map.** One command, and the inspector (TL5), answer "where is it,
who owns it, what uses it". The map is generated from the code and data,
never written by hand, and CI fails when it is stale. It lists:

- every crate and its job, kernel or place (law 3, EN9);
- every shader module, its interface, and the pipelines and passes that
  use it;
- every switch, what kind it is (values or code), and what it touches
  (EN12);
- every data layer, its builder and its readers (DA1);
- every material and asset, and where each is placed.

Before a new function, shader, material or switch is written, the map is
searched for one that exists. A lint counts copies of the same function
in shaders and in Rust as a backlog that only shrinks.

The steps are EN25 to EN28 (5.1).

---

## 5. The work, system by system

Every step below follows the same contract:

- Its own branch and worktree from `origin/main`, and one subsystem per
  commit.
- **References first** (law 2): the step's report names the photographs and
  measurements it was built from.
- A switch. Opt-in first; `--no-<feature>` once it is a default. Off equals
  the previous output.
- Matched before and after captures in play's look, from one pose file in
  one order, and the same captures beside their references.
- The cost per bench path from matched runs, including the no-switch
  default against `main`, and `--check-max`.
- The second-place test and the inclusion test, once EN5 and EN6 exist.
- A report that states REJECT until people say otherwise.
- The rung reached on the proof ladder (part 2), with the path of the
  evidence bundle. A step is finished only when a session that did not
  build it has confirmed it (QA11).

Step ids are two letters and a number. Ids of other plans are written with
their plan's name (planet P1, vocabulary W6). Appendix B maps the old ids.

### 5.1 EN: engine core

**The bar.** The same binary draws any place it is given a pack and cells
for. Adding a place changes no Rust and no shader.

**Today (read).**

- The projection is in 12 files; `Frame::sf()` has 33 call sites in 21
  files; vertices are absolute f32; at least 16 shaders hash world
  positions (cited, planet plan).
- 68 non-test files across 12 crates hard-code `public/data/sf` or a
  `sf-*.json` name, and the repository is found by looking for
  `sf-city.json.gz`.
- The California table is read through `CaStandards` in 123 files. A
  jurisdiction rulebook type with a driving side exists
  (`eo-data/src/standards.rs`), but only the San Francisco one is defined;
  the Tokyo and Amsterdam rulebooks (79 entries each) are used only by
  tests, and `eo-streetscape/src/hardset.rs:23` maps London to the Tokyo
  rulebook.
- Places are code: `eo-landmarks` (61,000 lines: the two bridges, the Ferry
  Building, the towers, the parks), the freeway and island modules of
  `eo-structures`, the house, market, gas station and station files of
  `eo-app`, and about 27 `--park-*` switches.
- The tile cache key hashes the source code, seven city files and the
  switch tags, so every change starts a new citywide folder. No pruning
  code exists.

| Step | What | Switch | Proof |
| --- | --- | --- | --- |
| **EN1** One frame module | Planet P0: one `planet` module in `eo-data` (geographic position, cell id, transverse Mercator, a region frame) replaces the 12 copies and the 33 calls. A legacy frame keeps today's output | None | Zero changed pixels; bench unchanged |
| **EN2** The true projection | Planet P1. One tool converts every stored game-metre position: poses, spawns, landmark anchors, sea plans, critic cards, the traffic lab's surveyed junctions, vehicle regression poses, ocean routes. The projection version enters every cache key | `--no-true-projection` | The Golden Gate main span measures 1,280 m; a dry-run list of every converted position. It lands before pose libraries grow: it moves positions by up to 38 m in 10 km |
| **EN3** The place pack | Format v0 and San Francisco's pack: frame, time-zone rule, climate and aerosol tables, the fog field as a texture, district polygons (13 names are hard-coded today), the rulebook chain, lamp and sign standards, palettes. Constants leave the code one by one | None | Pixel-equal with the pack loaded; each moved constant deleted from code |
| **EN4** The place lint | A test that fails on a place name, a coordinate literal, a date or a `sf-` file name in kernel code or shaders. It starts as a counted backlog and only shrinks | None | The count per crate, tracked; zero in each crate as it is cleaned |
| **EN5** The second place | Test places as coordinates with a flat test block: one at a southern mid-latitude, one inside the Arctic Circle, one on the equator. No second city is built | `--place <pack>` | Every engine test passes with no San Francisco pack loaded; the sun, shadows and seasons are right there |
| **EN6** The six registrations | The registry of 4.3 and the inclusion test. It starts as a report listing every gap | None | The gap list, tracked; a new draw path cannot land with a gap |
| **EN7** Loaders by pack | Loaders take a pack handle, never a path literal; the repository is found by a manifest | None | The 68 files reach zero; tests run against a second, tiny pack |
| **EN8** Rulebooks by jurisdiction | `CaStandards` becomes a standards handle resolved from the pack's rulebook chain; driving side, units and sign families come from it. California stays binding for San Francisco. A missing value is an error, never a silent default | None | Byte-equal plans for San Francisco; a left-hand test block mirrors correctly; London no longer borrows Tokyo |
| **EN9** The place boundary | Hand-built places become data where they are models (a site pack: model, anchor, collision, lights) and move behind one registered interface where they are generators. The kernel depends on no place module | None | The kernel builds and passes its tests with the San Francisco modules left out |
| **EN10** Origins and zones | Planet P2 to P4: tile-relative vertices with an f64 eye, physics and simulation origins that rebase in whole tiles, zones on the wire. The protocol number is taken again: the planet plan claims 12, and 12 is already in use | `--no-render-origin`, `--no-physics-origin` | The `far_origin` path (the world moved 6,000 km) under budget; a drive matches within 1 mm across a rebase; bandwidth within 2 % |
| **EN11** A bounded cache | Planet P5: per-cell keys, so a change re-cooks the cells it touches; a size budget with pruning; residency caps per ring. A prune rule by folder age starts now | `--no-cache-budget` | A budget hit adds no hitch over 10 ms; disk stays under its line through a full round |
| **EN12** The switch registry | One table, generated from code, holds every switch: name, default per tier, stream, date added, review date. It generates the README table, the settings screen and the capture tool's list | None | One name means one feature; a monthly census; a switch past two rounds is reviewed |
| **EN13** The shader library | Shared modules for the surface model, sun visibility, the light-field read and age. A report of each pipeline's size against the Metal compiler's limit. Shaders loaded from disk for iteration (pull request #90). Every toggled pipeline built at load | `--features disk-shaders` | One copy of each shared function; no first-use hitch in a switch-toggle run |
| **EN14** Budgets as data | A memory, video-memory, upload and disk line per stream and tier, checked at run time | None | The bench prints each stream against its line |
| **EN15** Backends and machines | A Windows reference machine. Ray queries beyond Metal are to verify in the wgpu version in use. Devices without them get cooked light later (decision B4) | None | The bench and the cards on each reference machine |
| **EN16** The planet | Planet P6 to P12: curvature, planet terrain, the surveyed island inside it, near detail in a pilot region, go anywhere, several servers | The planet plan's | Its own paths: `climb_out`, `coast_flight`, `orbit` |
| **EN17** The live census | A report of every piece of state the frame reads (switches, settings, shaders, materials, records, assets): whether it can change while the game runs, and its measured time to the screen. It starts as a counted backlog and only shrinks | None | Live and restart-only counts, tracked; 23 of the 29 menu settings need a restart today |
| **EN18** Live values | Every switch and setting is a record (EN12) with a live apply. A pipeline a switch needs is built off the render thread and swapped in at a frame boundary | `--no-live-values` | Each switch flipped in play on its card: drawn within its time line (4.9), no frame over budget, the same pixels after undo |
| **EN19** Live shaders | In development builds, shader files are watched. A save rebuilds the pipelines that use the file, off the render thread; a failed build keeps the old one and shows its error | `--live-shaders` (development builds) | An edit to each shared module shows within its time line with no hitch; a broken edit shows its error and play goes on |
| **EN20** Live records and assets | A command that changes a record, a material or an asset cooks only the cells it touches again (needs EN11's per-cell keys) and swaps them in whole | `--no-live-cook` | One tree, one lamp, one street width and one material changed in play: each drawn within its time line; the cell cooked live equals a cold cook, byte for byte |
| **EN21** Resume | A relaunch, for a code change, comes back to the same place, time, weather, camera and open drafts | None | A relaunch draws the same frame, pixel for pixel, once settled |
| **EN22** The prompt line | The prompt in play (4.9): its context from the inspector (TL5), its commands through the agent tool server (ON4), its drafts through EN18 to EN20, keep and undo | `--prompt` (development builds) | A scripted set of prompts, one per kind of change: each drawn live, logged, and undone to the same pixels. A look draft that names no reference is marked an estimate |
| **EN23** From prompt to proof | A kept draft leaves the game as a branch: the data change, matched captures from the pose where it was made, its references and its cost, ready for the usual proof | None | A change made by prompt reaches a pull request with its captures and no hand work |
| **EN24** The side panel | The panel of 4.9, opened with one key: sections for the clock and sun, sky and air, lamps, shadows, bounce and reflections, the camera, the thing under the crosshair, every switch by stream, the views and the cost per pass. Rows are generated from the switch registry (EN12) and the records, so a new switch or record field appears with no panel code. Each change is a command, live through EN18 to EN20 | `--no-side-panel` | Every row changes the frame live with no frame over budget; every row shows its unit and source; no row brightens shade without a source; closed, the panel costs nothing measurable |
| **EN25** The repository map | The map of 4.10, generated from code and data: crates, shader modules and their users, switches and what they touch, data layers and their readers, materials and assets. One command and the inspector read it; CI fails when it is stale. A copy lint for shaders and Rust starts as a counted backlog | None: a tool | Every module, switch, layer and asset appears in it; "what uses the shadow module" has one answer; the copy count is tracked and only falls |
| **EN26** The change graph | Every built thing keyed by its inputs, with its dependents (contract 21): shader modules, pipelines, textures, cooked cells, assets. Built things are kept in memory and on disk by key, and a change walks down the graph to rebuild only its dependents, on worker threads | `--no-change-graph` | A relaunch with nothing changed builds no shader and cooks no cell; each kind of change rebuilds exactly its dependents, counted and printed |
| **EN27** Shaders by module | The shared jobs (sun visibility and shadows, the light-field read, the surface model, sky and fog, age and wetness, the camera) become modules with written interfaces, imported by name. The text filter gives way to imports and variants. The largest files are split along the same lines. A disk cache of compiled pipelines is to verify on Metal in the wgpu version in use | `--no-shader-modules` | Each split pixel-equal on the cards and bench-equal; an edit to the shadow module rebuilds only its importers, with no frame over budget |
| **EN28** Values as data | Tuning numbers in shaders move into records and buffers the shaders read, each with its unit, source and range (law 2). The side panel's rows (EN24) are these records | `--no-values-as-data` | Pixel-equal with the values at today's numbers; moving any panel value builds nothing; the count of numbers still written in shaders is tracked and only falls |

**Earth-ready because** EN1 to EN9 are the readiness: after them a place is
a pack, a record and cells. They sit in M0 and M1, before content piles up
on the old assumptions.

**Live because** EN17 to EN24 make every layer changeable while the game
runs, by hand from the side panel or by a prompt from inside play (4.9),
and EN25 to EN28 make each change rebuild only what depends on it (4.10).
They speed every other stream's loop, so EN17 to EN19, EN21 and EN24 sit
in M0 and M1.

### 5.2 DA: world data

**The bar.** Every thing in the world traces to a recorded source, and the
whole city can be rebuilt from those sources by scripts in the repository.

**Real-world references.** The layers themselves are the measurements. The
source policy of [CITY_DATA_PIPELINE.md](CITY_DATA_PIPELINE.md) is in
force: recorded licence and digest for everything; no imagery or data from
the banned map products; restricted reference imagery is never baked into a
texture; parcel owners are never exposed.

**Today (read).**

- Shipped layers: streets, footprints with lidar heights (142,499 records),
  an 8 m elevation grid, land cover, lots and parks, storm drains (23,118),
  kerb parking rules, meters, parking supply, garages (154), bikeways,
  pavement condition, street trees (136,595), the sign inventory (115,509
  signs), signals (1,877), bus stops (6,823), overhead wires, bedrock
  geology, sea-floor depths, and thirteen files for one park.
- **The builders are gone** for the streets file, the drawn street plan,
  footprints, elevation, land cover, lots, storm drains, the building
  metadata packs, and every `*-js.json.gz` table exported from the browser
  game (props, furniture, overhead, landmarks). Those files are fixtures.
- Surveyed and barely used: the assessor roll (276 buildings carry it
  directly; the rest get a per-50 m prior), lidar roof shapes (one
  neighbourhood, far layer only), a 423-row species table, pavement
  condition.
- A timetable download exists; no crate reads it.
- The pipeline document's staged proposal (a 384 m grid in a different
  projection) matches no other plan.

| Step | What | Switch | Proof |
| --- | --- | --- | --- |
| **DA1** The layer manifest | One tracked file lists every layer: source, licence, digest, lock date, builder, tier, coverage, known errors, and which crates read it | None | A test: no data file without a row, no row without a notice |
| **DA2** The builders, rebuilt | A reproducible script for each fixture, in priority order: streets, footprints, elevation, the drawn street plan, props and furniture tables, land cover, lots, storm drains | None | Each script gives the recorded digest, or a recorded difference with its cause |
| **DA3** One frame for data | The pipeline document adopts the planet plan's frame and tile sizes; the 384 m proposal is retired | None | The two documents agree |
| **DA4** Stable ids | Every record keeps its source id (map way id, city record id, building id) and its position as latitude and longitude. Nothing is keyed on list order or game metres | None | A shuffled re-export changes no id; positions survive EN2 |
| **DA5** Use the survey | The full assessor roll per building; lidar roofs and crowns citywide; pavement condition per block; the street-light inventory with lamp type where the city publishes it (candidate source); kerb colours; sidewalk widths with their age flagged | Per consumer | Each layer has a consumer and a coverage number |
| **DA6** The global floor | The global layers the planet and vegetation plans name (global buildings, a global surface model, land cover, built height, canopy height), fetched for San Francisco's tiles only, after the owner approves the sources | None | Layers present with licence and digest |
| **DA7** Hide the survey | `--data-tier g\|r\|s` draws the city from one tier at a time, per stream | `--data-tier` | The four arms side by side; structural numbers per 100 m cell (cover, heights, counts) against the surveyed arm |
| **DA8** The licence gate | The cook stops on an unrecognised licence. Share-alike map data stays a separate artifact. Credits are generated per cell | None | A planted bad licence stops the cook; the credits screen lists what is in view |
| **DA9** Epochs | Sources are locked by date; the record has a version; a change re-cooks only the cells it touches | None | A one-building change re-cooks one cell |
| **DA10** Confidence | Each field carries how it is known (surveyed, derived, assumed). Consumers must honour it: an assumed year never drives a visible claim | None | The share of assumed fields per layer, reported |

**Earth-ready because** DA6 and DA7 make global data the tested floor, and
DA4 makes every record survive a change of frame.

### 5.3 TE: terrain, ground and rock

**The bar.** Every hill, slope, bluff and beach reads as the real place on
foot and from the air ([HILLS-PLAN.md](HILLS-PLAN.md)), and nothing built
on the ground floats above it or sinks into it.

**Real-world references.** The national 1 m elevation survey and its lidar
points; public-domain aerial imagery, used to classify and never shown;
geologic maps; dated photographs of each named hill and shore; scanned
rock.

**Today (read and cited).**

- An 8 m grid in 256 m tiles, built once at load; a 2 m relief patch near
  the eye from a manual cook of the 1 m survey; collision as a heightfield
  every 4 m.
- First passes on `main` behind switches: meadow mats, aerial macro colour,
  citywide relief, roof decks cut out of the ground, planting rules, rock
  by lithology, scanned outcrops. The surface map as material ids is
  planned, not built.
- The street geometry gate fails on the 1:1 plan: sunken gaps 1,961 m² per
  km² of paving against a limit of 1,460; and with floors raised to their
  walks, stacked paving 8,752 against 2,400, ground poking through 7,612
  against 330, cliff edges 3,425 against 1,850.
- The hills document still describes the withdrawn 1.25 scale.

| Step | What | Switch | Proof |
| --- | --- | --- | --- |
| **TE1** One ground | One `ground_at` for height and surface class (contract 12), from the 1 m bare-earth survey where it exists and the global model elsewhere, with decks, cuts and fills as records. The terrain mesh, the street cook, building seats, plants, the shore and collision all ask it | `--no-one-ground` | The geometry gate's four counts under their limits citywide with every floor on its walk; no limit is changed |
| **TE2** Streamed terrain | Terrain tiles streamed with levels, in place of the grid built at load; relief by distance | `--no-terrain-stream` | Load time and memory before and after; no seam step over 1 cm |
| **TE3** The surface map | A material class per square metre (lawn, soil, sand, gravel, rock, paving, water) from land cover, aerial classification, geology and slope. The hills plan's H5 | `--no-surface-map` | Class agreement on a hand-checked sample of points |
| **TE4** Ground that joins | Soil, sand, duff and mud materials through the surface model; soft joins where ground meets a kerb, a wall, a trunk or a rock; displacement within reach | Per item | Arm's-length boards beside photographs |
| **TE5** Rock and cliffs | Rock type from the geologic map, scans by type, bedding by the mapped dip where it is recorded; the Golden Gate and Lands End bluffs against photographs | `--no-city-lithology`, `--no-hill-outcrops` | Bluff cards; outcrops are solid |
| **TE6** Earthwork | Cut and fill where a street or a driveway meets a slope; retaining walls from the street solver; banks at a natural angle of repose for the mapped soil | With ST6 | No cliff edge at a street side in the gate's count |
| **TE7** Shore | Beach profile, dunes, seawalls and riprap; the wet line follows the tide (WA2) | `--no-shore-profile` | Shore cards at a known tide |
| **TE8** The far ground | The far shore and horizon; curvature (planet P6); the planet terrain (P7) | The planet plan's | East Bay hills sit 31 m lower at 20 km; `climb_out` under budget |
| **TE9** Every named hill | The hills plan's list, card by card | Its own | Photograph boards per hill; cost per path |

**Ownership settled here:** TE owns the ground's form, its bare surface and
rock. Everything alive on it belongs to VG, including the hill trees and
grass the hills plan started.

### 5.4 ST: streets

**The bar.** A street is correct from property line to property line:
lanes, parking, bike lanes, medians, kerbs, gutters, drains, driveways,
sidewalks, corners, crossings, and the surface of each. A second city is
new data, not new code ([STREET-CREATOR-PLAN.md](STREET-CREATOR-PLAN.md)).

**Real-world references.** The California standards table, binding for San
Francisco; the city's kerb, parking, pavement and signal records; the
city's published standard plans for kerbs, ramps and driveways (candidate
source); the daylight ratios already measured from San Francisco street
photographs; dated photographs of each corridor street.

**Today (read and cited).**

- `eo-street` lays 62,025 roads out as ribbons with cleanup passes. No real
  median, planting strip, verge or property line; junctions are trimmed
  ribbons; roundabouts are not read; no retaining wall or guardrail.
- Map `steps` are ranked as footways (`eo-street/src/plan.rs:63`), so a
  public stair is a slope.
- Manholes are rule-placed about one per 80 m; storm drains are surveyed.
- The replacement core, `eo-streetscape` (11,800 lines), is opt-in and
  tied `main` in its fourth blind round, one to one with 24 the same.
- Freeways, bridges and tunnels are solved from map tags behind two
  switches; the joins test fails on three street defects.
- Game asphalt is almost as bright as the sidewalk (0.91 to 0.97) where
  photographs give 0.54 (cited, 2026-12-01).

| Step | What | Switch | Proof |
| --- | --- | --- | --- |
| **ST1** The floor | The geometry gate citywide at 1:1 with TE1; the three defects of the joins test fixed | None | Gate counts under their limits; house floors more than 5 cm under the walk below 2 % (8.9 % today); bare ground before a front below 5 % (8.1 %) |
| **ST2** The hard set | About 30 San Francisco places and 12 from elsewhere that break layouts, with an offline layout report | None | A failure list per place, tracked |
| **ST3** The new core in the corridor | Network, cross-section from centre to property line, each junction as one area, blocks and sidewalks, heights, mesh with a lane id and a wear seed per vertex | `--streetscape` | Zero overlaps and holes; the corridor cards in matched pairs; streets inside the 2.0 ms static line |
| **ST4** Access | Driveways and kerb cuts, lot and garage entries, loading bays | `--no-street-access` | 81 % of garage doors meet a driveway today; target every one that has a kerb cut in the record |
| **ST5** One lane graph | The street core owns lanes, turns and crossings; the simulation, the map and navigation read that graph and keep none of their own | `--no-lane-graph` | The traffic lab's gates pass on the new graph |
| **ST6** Stairs and slopes | Stepped public stairs, switchbacks, retaining walls, guardrails, handrails, from the rulebook (pull request #93 is judged first) | `--switchback-streets` | Stair cards beside photographs; every dimension traced to the table |
| **ST7** Sidewalks and plazas | Slab joints at the city's module, kerb ramps with tactile domes, covers and vaults, tree wells cut for VG, plaza paving (pull request #67 is judged first) | Per item | Walk cards at arm's length; a standards audit |
| **ST8** The road surface | Asphalt and concrete by the pavement record's age and condition; patches, utility cuts, cracks, wheel-path polish, oil at stops; gutters and drains at the surveyed inlets | `--road-wear`, `--pavement-age` | Asphalt to sidewalk luminance against the photograph ratio; no visible tile |
| **ST9** Control and markings | Paint, crossings, stop bars and legends from the table; wear by age (SU4); retroreflection at night (LI7) | Per item | Day and night boards; zero literal dimensions in code |
| **ST10** The roadside | Zones for planting strips, hedges, front yards and furniture, handed to VG and PR as records | `--no-roadside-zones` | Zones match the yard survey on a sample |
| **ST11** Grade separation | Freeways, ramps, bridges and tunnels as defaults if their cost fits | `--no-structures`, `--no-tunnels` | The joins test passes; cost per path |
| **ST12** Other places | A left-hand city and a European right-hand city as rulebooks and data; then the planet cook with size and time per tile | `--place` | The hard set's world places pass the layout checks |

**Earth-ready because** values come from a rulebook chain (EN8), ST12
proves a second and a third jurisdiction, and the planet plan cooks street
surfaces on the client from compact sources.

### 5.5 BU: buildings

Architecture and materials carry 18 of the gate's 100 points, and this
stream had no plan. This section is that plan.

**The bar.** A front holds up at arm's length, across the street and from a
hill. Neighbours differ where the photographs show they do. A roof is the
shape the survey measured. Nothing is a box with a picture on it.

**Real-world references.** Dated photographs per building type and per
district; the lidar points for roofs and heights; the assessor roll for
year, use, storeys and units; public-domain measured drawings and
photographs of historic buildings from the national survey archives
(candidate source); the city's published design guidelines and historic
context statements for the dimensions of each house type (candidate
source); aerial imagery for roof colour and equipment, classified and never
shown.

**Today (read).**

- 170,072 kit buildings from 12 archetypes, chosen by map tags, height
  (40 m and over is a tower), storeys at a fixed 3.2 m, footprint width
  (9 m and under is a Victorian row), a year that is often a placeholder,
  and a prior per district. The classifier holds 36 neighbourhood names, a
  county's class codes and 15 building ids (`eo-kit/src/classify.rs`).
- 343 hand-built exteriors, median 9,800 triangles, in a few clusters. The
  tool that installs a new one is missing from the repository.
- Roofs are flat kit roofs tinted from aerial colour. Measured roof forms
  reach only the far layer, in one neighbourhood; an earlier pilot drew 29
  of 31 gables flat.
- Depth and clutter exist behind switches (window depth, facade clutter
  with fire escapes and awnings, a relief pass that is off).
- Far: 256 m cells with a facade atlas, then 2,048 m districts in flat
  colour. No level between the near kit and the far cell.
- Open defects: ten civic buildings with door leaves under 2.027 m; 8.9 %
  of houses more than 5 cm under their walk.

| Step | What | Switch | Proof |
| --- | --- | --- | --- |
| **BU1** Seat and size | Storey heights measured per type from photographs and the lidar height, not a fixed 3.2 m; 2.03 m door leaves everywhere; plinths cut at doors; every floor on its walk (with TE1) | `--no-measured-storeys` | The scale card; the door and floor counts at zero |
| **BU2** The building record | One record per building joining footprint, lidar height and roof points, the assessor roll, ground-floor use and street frontage, each field with its confidence (DA10) | None | Coverage per field citywide; no classifier rule reads a district name |
| **BU3** Roofs from lidar | Roof form fitted per building (flat, gable, hip, shed, mansard, complex) with its fit error; parapets, penthouses, light wells; equipment classes from aerial classification | `--no-lidar-roofs` | A top-down comparison against the points: form agreement on a hand-checked sample, height error at the ridge and the eave |
| **BU4** A grammar per type | Each of the city's real types (the three Victorian styles, Edwardian flats, the Marina and Sunset row houses, bay-window apartments, masonry downtown blocks, warehouses, mid-century stucco, curtain-wall towers, civic concrete) as a grammar whose every dimension is measured from a board of photographs and drawings of that type. The type follows the record, and a region's style table is data in the pack | `--facade-grammar` | Per type: a board of generated fronts shuffled with photographs; measured ratios (bay width, storey height, cornice depth, window share) inside the range of the references |
| **BU5** Depth, at three distances | Reveals, sills, lintels, cornices, bays, stoops and garage doors as geometry near; the same front baked to relief for the middle distance, which does not exist today; merged with relief for the far city. Hand-over tolerances as for plants: coverage, lightness, outline | `--no-facade-depth`, `--no-facade-mid` | No pop on a walk-up clip; raking-light cards show shadow lines where the photographs do |
| **BU6** Windows and glass | Frames and mullions by type and era; glass that reflects by its real index (LI6); the room behind shown by the light it holds (LI7, IN7); blinds and curtains in the shares a photograph sample gives | `--no-window-depth` | Day cards: windows are dark mirrors. Night cards: lit rooms with things in them |
| **BU7** Ground floors | Shop fronts with depth and stock behind the pane, awnings, roll shutters, recessed entries, garage doors, house numbers, generic lettering (no real business name is stored) | `--shop-depth` | Ground-floor cards per trade beside photographs |
| **BU8** Wall materials | Stucco, painted wood siding, brick, terracotta, stone, concrete, metal panel and glass through the surface model; paint colours from a measured palette per district; age placed by cause (SU4): streaks under sills, splash at the base, soot by traffic | `--stucco-variety`, `--wall-palette-v2`, new ones per material | Offline look development first; then arm's-length boards |
| **BU9** What hangs on a building | Downpipes, meters, vents, fire escapes, service wires and their attachment, roof tanks and plant, from counts on a photograph sample per type | `--facade-clutter` | Counts per front inside the sample's range |
| **BU10** Landmarks by hand | The buildings a card looks at, through the Blender pipeline, the Ferry Building first; the install tool restored | None | The landmark beside its photographs from the card's pose |
| **BU11** The far city | The skyline's silhouette, window rhythm and night-lit share from the same records, so a tower looks like itself at 3 km | `--no-far-facades` | Hill and aerial cards beside photographs |
| **BU12** The citywide audit | Random fronts per type, drawn by seed, beside photographs of that type | None | Scores per type; the worst type is the next round's target |

**Earth-ready because** the type comes from a record and a style table, not
from code. From global data alone (footprint and height) a building gets
its region's most common grammar; each higher tier sharpens it.

### 5.6 IN: interiors

**The bar.** A door that looks like a door opens. The room behind it is lit
only by its windows and lamps, sounds like a room, and matches the building
around it.

**Real-world references.** Measured floor plans by house type (the fitted
blueprint plans; the public-domain measured drawings, candidate source);
photographs of real interiors of each type and era with their licence;
accessibility and transit design standards for public rooms.

**Today (read).**

- General interiors are not drawn; their models were removed.
- Walk-in places, all opt-in: the house at 21 Beaver Street, the market at
  182 2nd Street, the Embarcadero station blockout, open-deck garages,
  eight boat cabins, and eight landmark decks reached by lift.
- Rooms behind glass (`--hybrid-rooms`) are view-only: boxed rooms within
  56 m from 8 furniture models, and a 24-room baked atlas beyond.
- Fitted house plans cover 52 of 58 rows on a branch (`--house-plans`).
- To physics a building is a solid prism.
- The venue pack format is a draft; the market's layout exists twice, in
  the app and, drifted, in the simulation.

| Step | What | Switch | Proof |
| --- | --- | --- | --- |
| **IN1** The venue pack | The format and its loader; the market ported to it; then the house. A pack holds models, siting on a real building, collision, lights, slots and provenance in a pack-local frame, and never a world coordinate | `--venue <id>` | No market literal left in Rust; pixel-equal captures; the simulation reads the same pack, and its copy of the layout is deleted |
| **IN2** The door contract | An enterable door is a portal: a seat on the walk, an opening for light (LI4), for sound (AU4) and for the collision world, and a streaming boundary | `--no-door-portals` | Walking in and out with no pop, no light leak and no fall-through, on a scripted tour |
| **IN3** Honest rooms | Interior light from openings and fixtures only (LI7). Each interior type passes the dark room: lamps off and blinds shut means dark | With LI7 | The dark-room test per type; day and night interior boards |
| **IN4** Homes by type | Homes from the fitted plans, furnished from kits by era, on the building's real footprint and storeys | `--house-plans` | Every plan walks clean; rooms match the windows outside |
| **IN5** Shops by trade | Packs per trade with stock, counters and work lights; opening hours from the clock and the simulation | `--venues` | Many venues inside a parcel budget (the platform plan's stage 2) |
| **IN6** Public rooms by hand | The Ferry Building's ground floor for the corridor; one station (the Embarcadero work in pull request #88 is judged first); one garage | Per place | Each beside photographs from matched poses |
| **IN7** Rooms seen from the street | The view-only rooms become the same rooms a player could enter: depth from the plan near, statistics far, lit by the same registry | `--no-hybrid-rooms` | Night street cards: no flat picture behind a pane within 56 m |
| **IN8** Up and down | Stairs, lifts and escalators as parts with standards; stacked floors in collision | Per part | Stacked-floor tests; a tour of every lift |

**Earth-ready because** a pack is sited by building id and footprint fit,
so the same shop pack fits a building anywhere; non-rectangular fits come
with IN5.

### 5.7 PR: props, signs and wires

**The bar.** Every object on a street is the object that stands there, at
its real size and height, aged like its neighbours, solid, and lit.

**Real-world references.** The city's inventories (signs, signals, meters,
racks, lamps, drains); the national sign standards and their public art;
the city's standard plans and makers' datasheets for hydrants, bins, racks
and shelters (candidate sources); photographs of each object kind in San
Francisco, including worn examples.

**Today (read).**

- 36 model kinds. Surveyed: trees, 86,296 sign plates on 62,966 posts with
  24 face kinds, meters, bike racks, street lights, signals, drains.
  Rule-placed: the other furniture, by weight and gap rules exported from
  the browser game, whose generators are gone.
- 22 of the first-generation models are absent; a second, parametric
  Blender set supplies those kinds. Without the optional sets some lamps,
  signals and benches draw as grey boxes.
- Overhead: trolley and streetcar wires, span poles, timber poles with
  conductors, guys and service drops.
- Sign faces are a 2048 px atlas and prop sheets 1024 px. Signs are aged by
  a fade of 8 to 22 % and three model variants split by a hash (25 % rusty,
  15 % battered), not by a survey.
- Six standard signs cannot be fetched from their recorded source.
- No prop has a collider. Sign faces within 55 m glow toward the viewer at
  night whether or not a lamp reaches them.

| Step | What | Switch | Proof |
| --- | --- | --- | --- |
| **PR1** Inventory against survey | Per kind: where its positions come from (record, rule from a standard, or stand-in). Every stand-in and every rule without a source is listed | None | The list, tracked; the stand-in count only falls |
| **PR2** Placement rules, sourced | Each rule-placed kind gets its spacing and offsets from the standards table or from counts on a photograph sample; the lost exporter is replaced by a builder (DA2) | Per kind | Density per block inside the sample's range |
| **PR3** Signs | Faces from the standard art (the six missing ones fixed at the source table); sizes and mounting heights from the table; texel density by reading distance; sheeting as a retroreflective material (LI7); age from SU4 with shares measured from a sample of real San Francisco signs | `--no-sign-age` | Boards of real signs beside ours, day and night; legible at the standard's reading distance |
| **PR4** Signals | Poles, arms and heads to the standard's dimensions (the owner's decisions on arm lengths and heights stand); lenses with photometric output | Existing | Signal cards; dimensions traced to the table |
| **PR5** Street lights | Each luminaire kind as a model and an emitter record with photometry (LI7): cobra heads, the newer LED heads, the historic standards of the main streets | `--luminaires` | Lamp pools on the ground against their photometry |
| **PR6** Wires and poles | Sag from span and tension for each conductor class; attachment hardware; the overhead of the trolley and streetcar network from the map and the operator's public documents | `--no-wire-sag` | Wire cards against photographs; no wire through a tree or a wall |
| **PR7** Furniture kits | Hydrants, mailboxes, bins, benches, racks, meters, news boxes, shelters, bollards, planters, utility boxes and covers, each from photographs and dimensions of the city's own model | Per kit | A board per kind beside photographs; no grey box in the packaged build |
| **PR8** Small things, by cause | Litter by footfall and wind shelter, leaves under their trees (VG), stickers and posters on the surfaces that collect them | `--no-litter` | Counts per block against a photograph sample |
| **PR9** Solid and breakable | Colliders for every prop; a class per kind for what happens when hit (PH5) | `--no-prop-colliders` | A walk and a drive into each kind |
| **PR10** Levels and budget | A level chain per kind; small-object culling; the props line of the frame | Per item | Pixel-equal culling; cost per path |

**Earth-ready because** kits and placement rules live in the pack and the
rulebook; from global data a street gets its region's standard furniture at
standard spacing, and a city's inventory replaces that where it exists.

### 5.8 SU: surfaces

**The bar.** Any surface holds up at arm's length in raking light, has the
brightness and gloss of the real material, and has aged the way its
neighbours have. Surfaces are aged and matte, by the owner's word.

**Real-world references.** Scanned material sets with known capture;
published reflectance ranges per material class; the measured street
ratios; photographs of the same material in San Francisco at arm's length
and across a street; a colour chart for calibration; sheeting classes for
signs.

**Today (read and cited).**

- GGX without the multi-scatter term, in three copies
  (`look_light.wgsl:475`, `rooms.wgsl:1054`, `people_hero_common.wgsl:476`).
- 73 scanned sets in `native/assets/cc0-manifest.json`: 56 fetched at 4K, 3
  at 2K, 14 at 1K. Sign faces 2048 px; prop sheets 1024 px.
- Tiling is broken up on paving only. No texture streaming. Textures are
  block-compressed at cook time.
- Several separate ageing passes: weathering, facade age, grime, road wear,
  pavement age, the sign atlas, and the patina pass of pull request #88.
- The virtual colour chart test fails: one camera style keeps 0.80 of
  saturated chroma where the test allows 0.85.

| Step | What | Switch | Proof |
| --- | --- | --- | --- |
| **SU1** One surface model | One library for every shader: GGX with the multi-scatter term, clear coat, sheen, transmission, anisotropy, retroreflection. A **validator**: every material's albedo, roughness and metalness inside the measured range of its class. No look tint in material code; colour comes from the scan and a chart calibration | `--no-one-brdf` | The furnace test (energy in equals energy out); the validator's failures at zero; asphalt to sidewalk at the photograph ratio |
| **SU2** 4K in reach, and streaming | A coverage table per drawable class: source resolution and texels per metre today against the target. The target is texels per metre at reach: a 4K set tiled at 2 m gives about 2,000 px per metre (arithmetic). Texture streaming by size on screen, inside a memory budget: a 4K set of three maps with mips is about 67 MB compressed, so 100 sets are about 6.7 GB (arithmetic). The 17 sets under 4K, sign faces, prop sheets, vehicles, people and interiors are audited | `--no-texture-stream` | A texel-density view; memory inside the line; no blurry surface within reach on the cards |
| **SU3** Close detail | Stochastic tiling on every tiling set; variation at the scale of a block from data; a detail layer under half a metre; relief on brick, stone and kerbs; displacement for cobbles and rail slots; rounded and chipped edges; decals for stains, cracks, patches, posters, gum and oil | One per item | Arm's-length cards beside photographs; a wide street shows no grid |
| **SU4** One model of age | Inputs from data: years (the building's year, the pavement record, the sign's install date where recorded), sun dose per facing from the real sun path (LI1), rain run-off paths, sky exposure, touch and foot wear, traffic soot. Outputs: fade and chalking, darkening, more roughness, rust from fixings, peeling, growth in damp shade, dents. The separate passes move under it one at a time, each old switch working until its part is retired. Signs go first | `--no-age-model` | Boards of real San Francisco signs, walls and kerbs beside ours; a north wall ages differently from a south wall with no rule saying so |
| **SU5** The material record | Each material also carries friction dry and wet, footstep and tyre sound class, how it darkens and glosses when wet, and how it ages. Physics, sound and weather read the same record (contract 6) | None | No second table of surface kinds anywhere; the seven footstep surfaces are all reachable |

**Earth-ready because** sun dose flips with the hemisphere by itself, the
validator's ranges are physical, and a region's palette is data in its
pack.

### 5.9 LI: light

The owner's first priority: light from real sources, a real sun at the real
hour, and darkness wherever no light reaches. Lighting and atmosphere carry
14 of the gate's points.

**The bar.** A frame's light can be explained source by source. Shade is as
dark as in a plain photograph. Night is lit by its lamps, the moon and the
sky, and by nothing else. The sun is where an almanac says it is. By
claim 9 the live frame's light, shadows and shading are also scored
against a converged path trace and against the leading real-time engine
(part 1, QA14).

**Real-world references.** A published solar and lunar ephemeris; standard
illuminance tables for daylight, twilight and moonlight; the standard
clear and overcast sky models; photometric files and inventories for lamps;
sheeting classes for retroreflection; measured sky brightness at night;
dated photographs from cameras with plain processing (phone cameras lift
shade and stack exposures, so they are not references for shade depth or
night); measured luminance where it exists.

#### How bright and how dark it really is (cited, read 2026-12-08)

The owner asked how dark a spot is supposed to be. These are measured or
standard values. "Stops under" counts halvings below sunlit ground at
100,000 lux; it is this plan's arithmetic. A row marked weak needs a
better source before a step leans on it, and every step re-reads its row's
source first.

| Place | Light on the ground | Stops under sunlit ground | Source |
| --- | --- | --- | --- |
| Sunlit ground, clear sky | About 103,000 lux with the sun 60° up; 46,300 at 30° | 0 to 1 | 1, weak |
| Open shade, lit by a clear sky alone | 10,000 to 25,000 lux | 2 to 3 | 2; exposure tables give 3 stops and the sunny-16 rule 4 (3) |
| Under one street tree in leaf | 1.3 to 5.3 % of the direct beam passes the crown; 40 to 52 % with no leaves. The sky still lights the ground from the sides | Not found as one figure | 4, checked |
| Under a closed forest canopy | 0.6 to 5 % of open sky | 4 to 7 | 5 |
| Overcast day | 1,000 to 15,000 lux; the sources disagree | 3 to 7 | 1, 2 |
| An office; a shop; a living room; a corridor | 300 to 500; 200 to 500; 110 to 215; 50 to 100 lux | 8 to 11 | 6 |
| A parking garage, the standard's minimum | About 11 lux; 22 on ramps by day; 540 at the entrance by day | 13; 12; 7.5 | 7 |
| Sunset | 400 to 760 lux | 7 to 8 | 1, weak |
| The end of civil twilight | About 3.4 lux | 15 | 1, weak |
| A lit street at night | 2 to 15 lux for pedestrian and residential classes; 7.5 to 50 at junctions | 11 to 16 | 8 |
| Full moon | 0.05 to 0.1 lux, at most about 0.3 | 18 to 21 | 9 |
| Starlight, no moon | About 0.002 lux | 26 | 1, weak |
| Overcast night, no moon | About 0.0001 lux | 30 | 1, weak |

What follows from it:

- **Shade is not black, and not grey.** Open shade is two to three stops
  under the sun, because the whole sky lights it. The code already holds
  this band, sun over shade 4 to 9 (`eo-sky/src/photometry.rs:81-87`).
  Under a tree in leaf the direct beam is nearly gone, so the ground is
  lit by sky from the sides and by bounce.
- **A room is eight to eleven stops under the street outside.** A camera
  set for the street records its windows as near black, and one set for
  the room burns the street out. An image that shows both has been lifted
  (law 1, decision B2).
- **Night is eleven stops and more under noon.** The camera opens up by
  that much (CA1). The scene is not lit up to meet it.
- **Not found:** shade beside a building as one figure; daylight in a
  parking garage or under an elevated road; the brightness of sunlit
  asphalt or a sunlit wall. These need measurement (TL1, decision F5).

Surfaces set how bright bounced light can be. The values are reflectance
of sunlight as a whole; SU measures the visible band for each material.

| Surface | Reflects | Source |
| --- | --- | --- |
| Asphalt | 0.05 fresh; 0.10 to 0.20 aged | 10 |
| Concrete | 0.30 to 0.50 new; 0.20 to 0.35 aged | 10 |
| Brick and stone | 0.20 to 0.40 | 10 |
| White paint; black paint | 0.50 to 0.90; 0.02 to 0.15 | 10 |
| Grass; deciduous tree crowns | 0.25; 0.15 to 0.18 | 11, secondary |
| Tyre rubber | 0.028 | 12 |

Almost nothing common reflects under 2 %, so no sunlit surface is black.
Aged asphalt returns a tenth to a fifth of the light that reaches it.

The sun's disc is 0.524° to 0.542° across over the year, and 0.533° at
its mean distance (13, checked). A shadow's edge therefore widens by about
9 mm for each metre behind the thing that casts it (derived). The code's
0.5334° agrees (`eo-look/src/penumbra.rs:34`).

| # | Source | Kind |
| --- | --- | --- |
| 1 | Radiometry and photometry in astronomy, <https://stjarnhimlen.se/comp/radfaq.html> | Secondary compilation |
| 2 | Ne'eman and Selkowitz, 1981, Efficient daylighting in thermally controlled environments, Lawrence Berkeley Laboratory, <https://escholarship.org/uc/item/5vd9w20r> | Agency; figures read from its text by the research pass |
| 3 | Exposure tables after ANSI PH2.7-1986 and the sunny-16 rule, <https://en.wikipedia.org/wiki/Exposure_value>, <https://en.wikipedia.org/wiki/Sunny_16_rule> | Secondary |
| 4 | Transmissivity of solar radiation through crowns of single urban trees, Theoretical and Applied Climatology, <https://doi.org/10.1007/s00704-013-1000-3> (street trees in Göteborg) | Paper |
| 5 | Canopy light transmittance in closed forests, <https://andrewsforest.oregonstate.edu/sites/default/files/lter/pubs/pdf/pub1134.pdf> | Paper |
| 6 | Recommended levels after the IESNA handbook, <https://archtoolbox.com/recommended-lighting-levels>, <https://courses.ems.psu.edu/egee102/node/2363> | Secondary; course notes |
| 7 | Parking structure lighting guide, quoting IES RP-20-98, <https://www.energy.gov/sites/prod/files/2014/02/f7/parking_structure_lighting_guide.pdf> | Agency |
| 8 | EN 13201-2:2015 classes P1 to P6 and C0 to C5, as quoted at <https://www.performanceinlighting.com/au/en/en-13201-2-2015> | Secondary quoting the standard |
| 9 | Moonlight illuminance, <https://doi.org/10.1093/astrogeo/atx025> | Paper |
| 10 | Lawrence Berkeley Laboratory, LBL-32467, <https://eta-publications.lbl.gov/sites/default/files/lbl-32467.pdf>, and <https://heatisland.lbl.gov/node/21> | Agency |
| 11 | <https://en.wikipedia.org/wiki/Albedo> and the sources it cites | Secondary |
| 12 | USGS reflectance spectrum of road tyre fragments, <https://www.usgs.gov/media/images/reflectance-spectrum-fragments-a-shredded-road-tire> | Agency |
| 13 | NASA Sun fact sheet, <https://nssdc.gsfc.nasa.gov/planetary/factsheet/sunfact.html> | Agency |

The lux probe and the luminance view (TL6) read each row of the first
table in the game, at the matching place and hour, and LI0's boards carry
the reading beside the real value.

#### What the best tools do, by their own documents (cited, read 2026-12-08)

Read for claim 9: the public documentation of the leading real-time
engine (its version 5.9 pages), and Blender 5.3's manual and source. The
engine is not named here, by this repository's rule.

| | The leading real-time engine | Blender 5.3 | This engine today (read at `887c7f54`) |
| --- | --- | --- | --- |
| The sun's disc | 0.5357° by default | 0.526° for a sun lamp; 0.545° in its sky | 0.5334° (`eo-look/src/penumbra.rs:34`) |
| The sun's strength | 120,000 lux at the zenith, the sky adding about a fifth of the total | 1,000 W/m² for a clear sky | Clear noon set to 90,000 lux (`eo-sky/src/photometry.rs:21`) |
| The display curve | A filmic S-curve matched to the ACES standard, with a toe | AgX by default since 4.0: 16.5 stops, bright colours run to white | An AgX-style curve with a long toe in play's look (`eo-render/src/cine_post.rs:61-63`) |
| Shade and exposure | Local exposure, described as avoiding "completely dark shadows" and advised whenever its bounce light is on | Exposure and gamma only | Several lifts; the ledger below lists them |
| Bounce light | Bounces without limit, built up over frames in a low-detail copy of the scene. Stated limits: walls thinner than 10 cm leak, detail past 200 m comes from the screen only, small bright emitters are noisy | Cycles traces paths: 12 bounces by default, 4 of them diffuse, with indirect light clamped "at the cost of accuracy". EEVEE uses the screen and baked probes | Screen-space bounce, a baked volume, and traced paths that are opt-in |
| Light with no source | Two controls it calls not physical: one leaks sky light indoors "to keep indoor areas from going fully black", one brightens bounced light. A shipped title doubled the sun's bounce because accurate interiors went too dark | None documented | The floors, fills and caps of the ledger below |
| Sun shadows | Virtual shadow maps, 16,384 px a side, with soft edges from 8 rays through the map. Stated limits: the soft edge is clamped, and overlapping casters leak | Cycles traces them from the light's size. EEVEE uses virtual shadow maps with rays through the map | Three cascades with a soft edge from the sun's disc (`eo-look/src/shadow.rs:14`); traced sun shadows opt-in, to 140 m (`eo-render/src/rt_shadow.rs:1-13`) |
| The frame | 30 frames a second at its highest preset and 60 at the next, from 1080p scaled up to 4K on consoles | Offline in Cycles | About 10 ms with no scaling, by the owner's rule |
| Its own truth | A built-in path tracer "for ground truth comparisons" | Cycles, "physically-based"; its defaults trade accuracy for less noise | A two-bounce tracer; the reference tracer (TL3) is not built |

What follows for claim 9:

- **The engine documents light added on purpose so that rooms are not
  black.** Law 1 forbids that here. A truthful frame of ours will be
  darker indoors than a default frame of theirs, and right: a real room is
  eight to eleven stops under the street.
- **Its strengths are real:** bounce everywhere inside a frame, shadows
  from fine geometry, and a path tracer in the box. Here those are opt-in
  or missing. The three-way test measures each.
- **Blender is a referee only when set up as one.** Its defaults clamp
  indirect light, blur glossy paths and stop diffuse light after four
  bounces. QA14 runs it with those limits off.
- **The numbers already agree where they should:** all three draw the sun
  within 0.02° of its real size.

#### Today: sun and clock (read)

| What | Today | Gap |
| --- | --- | --- |
| Sun formula | A standard series, `eo-look/src/sun.rs:153-173` | Good to a few tenths of a degree by its published accuracy; no refraction, no Earth-Sun distance, no leap years |
| Place | `LATITUDE_DEG 37.7749`, `LONGITUDE_DEG -122.4194` (`sun.rs:8-9`), repeated in `look_sky.wgsl` | Constants; breaks law 3 |
| Time zone | `UTC_OFFSET_HOURS -7.0` (`sun.rs:10`) | No winter time: the sun's instant is right, the hour shown is one off in winter |
| Date | `DAY_OF_YEAR 265` (22 September) on game day 0; the calendar steps with a world clock that adds 1/60 s per drawn frame | Never the real date; depends on frame rate |
| Hour | Starts at 12:00; "Live SF" in Settings and the `\` key set the hour from the wall clock; then it follows simulation time | Hour and date come from two clocks; pausing drifts it |
| Moon | Low-precision theory on a fixed epoch (2025-10-05) plus `--moon-day` | Not the real moon |
| Stars | A hash field that turns by the hour only | The same stars at the same hour all year |
| Light table | Below 3° of sun and under overcast the physical sky fades into a table keyed by the hour on 22 September (`eo-look/src/phys.rs:23-32`) | Twilight, night and overcast drift on other dates |
| Server | Sends hour, rate and weather; no date | Clients cannot share a real date |
| Tests | Calendar stepping only | Nothing checks the sun against an ephemeris |

#### Today: light with no source (read; LI0 sizes every row with a capture pair)

The base light is still the old light table: a hemisphere fill, an ambient
term and a rim light with no shadow, with values in
`eo-look/data/look-oracle.json`. On a clear day the physical sky replaces
it completely (`eo-look/src/phys.rs:356-369`). At night, at dusk, and under
overcast, fog and rain it is fully live, and about twenty shader files read
it. So the clear day is closest to law 1 today, and night, weather and
interiors are furthest. Every example below is on in play unless it says
otherwise.

| Class | Examples | Size |
| --- | --- | --- |
| Floors: light with no source | The table's fill at night, scaled by `NIGHT_GROUND_FILL 0.4` (`eo-sky/src/frame.rs:168`); night indigo, a constant colour divided by exposure (`look_light.wgsl:1292-1296`); house rooms never under 30 % of outdoor light (`look_light.wgsl:1193`); tower lobbies `max(lit, 0.88)`, "fixes dead pitch-black" (`rooms.wgsl:676`); a `0.10` constant in every window room (`rooms.wgsl:601`) | The night fill stands for 1.6 lux by its own comment |
| Fills and rims | The table's rim, added with no shadow test (`look_light.wgsl:1097-1127`); blocked sky replaced, not removed: `OCCLUDER_OVER_GROUND 1.0`, "a soffit's never black" (`ambient.rs:77`); an analytic wall bounce and a grazing rim (`look_light.wgsl:1998-2029`); room lamp fill with no fall-off by distance (`hybrid_rooms_draw.wgsl:494`); garage soffits lit from behind, `nl = max(nl, 0.48)` (`sky_light.wgsl:781`); leaf sky wrap and lawn shade fill | Rim 0.13 at noon to 0.50 at night; leaf wrap +20 % sky; lawn up to 0.76 of sky |
| Caps on darkness | A cloud's shadow never under 10 % of the sun (`sky_common.wgsl:152`); moon shadows at 0.55 strength (`frame.rs:397`); specular-occlusion floors (`look_light.wgsl:1894-2053`); occlusion brightened as if every surface had an albedo of 0.7 | Floors of 10 to 55 % |
| Camera lifts | The day meter may raise a frame by 2.5 EV (`cine_post.rs:573`); local exposure raises a region 5 EV under grey by about 1.5 EV; the sunlit meter gives shade back what it took; a veiling-glare floor on every pixel. Outside play, night exposure is solved so unlit ground shows at 14 of 255 (`eo-sky/src/night.rs:197-208`) | Up to 2.5 EV |
| Light through walls | Only lamps with a shadow map are stopped by walls; neon, shop bays and most others are stopped by screen-space occlusion alone (`sky_light.wgsl:784-794`) | By `--light-shadows` level |
| Stand-in emitters | Reflections see invented lamp pools on a 28 m grid, invented headlights and randomly lit windows when the real lamp list is not bound (`rt_scene.wgsl:1104-1119`); sign faces glow at night, lamp or no lamp (`props_draw.wgsl:2429-2430`) | Fallback paths |
| Emission set for the screen | Signal lenses, car light bars and night sky floors are divided by exposure, so they hold a screen level whatever the camera does | Not physical |

- **Three unit scales, not one.** Daylight is scaled to the old table's
  noon key (`phys.rs:34-53`); a second calibration sets clear noon to 90 klx
  (`eo-sky/src/photometry.rs:17-30`); night lamps are scaled against the
  table's night fill, declared to stand for 4 lux
  (`eo-sky/src/night.rs:133-141`). The lamps' brightness is anchored on a
  light that does not exist.
- **Checked, and not added light:** `--shade-balance` changes the shade's
  colour, not its brightness. Bounce from sunlit ground, `--sun-bounce`,
  screen-space bounce and the garage deck fill from luminaire flux are real
  paths, kept until LI4 gives a better answer.
- **Tests hold the lifts in place.** `eo-render/tests/ambient.rs:175` ("the
  canyon's floor went black"), `eo-look/src/occluder.rs:281-283` ("never
  black"), `eo-sky/tests/photometric.rs:104-108` and
  `eo-render/tests/delivered.rs:242-243` (an unlit card at 14 of 255),
  `eo-sky/tests/cinematic_night.rs:38`, and the night-photometry and
  camera-meter tests. Law 1 needs each one changed, and changing a test
  needs the owner's word (decision B11).
- **Cited from other documents:** the night garage interior is 2.7 times
  brighter than its real photograph (median 79 against 28); shaded walls
  are over-lit 1.3 to 1.5 times because sunlit ground is counted twice;
  recorded frames run about 1.2 stops dark against footage.
- **Bounce, shadows, reflections today:** screen-space bounce and a baked
  ambient volume in play; a traced one-bounce pass and a two-bounce path
  tracer exist and are off; the traced scene holds "no props, agents, trees
  or water"; three shadow cascades to 160 m at 3072 px and two far rings to
  4.2 km; reflections are screen-space, traced glass in play, planar for
  the sea, and probes sampled as if at infinity.
- **Not read in full:** `landmarks_surface.wgsl` (6,000 lines), the house
  paths of `draw.wgsl`, the garage and traced-scene shaders. LI0 reads
  them.

#### The steps

| Step | Delivers | Switch | Proof |
| --- | --- | --- | --- |
| **LI0** | Truth tools: the light ledger, `--true-dark`, the dark room, the sum check, a luminance view | `--true-dark` (opt-in) | Tests in the tree; `--true-dark` boards of the eight cards beside photographs |
| **LI1** | The real sun, moon and stars on one clock | `--no-real-sun` | Sun within tolerance of a published ephemeris on every day of the year |
| **LI2** | Physical units and an honest camera | `--no-phys-units` | Lux and cd/m² end to end; shade is not given back |
| **LI3** | A complete traced scene | `--no-full-rt-scene` | Every drawn thing blocks and reflects light, by test |
| **LI4** | The light field: many bounces; sky only where it is seen | `--light-field` (opt-in until reviewed) | Matches the reference tracer and photographs in shade |
| **LI5** | Shadows from every caster, for every light | `--no-one-shadow` | Shadow direction, length and edge match dated photographs |
| **LI6** | Reflections in glass, water, wet ground and metal | `--no-one-reflection` | Reflected shade is dark, reflected sun is bright |
| **LI7** | Lamps, night and interiors | `--no-emitter-registry` | Night lit by its lamps, the moon and the sky alone |
| **LI8** | Every asset under the one light | `--no-one-light-entry` | The parade: every asset file is black in the dark room, and follows a grey ball under the sun, a lamp, a mirror and rain |

**LI0. Truth tools (no visual change).**

1. **The light ledger.** A tracked table of every term that adds light with
   no source, lifts shade, or caps how dark a shadow or a crease may get:
   file, expression, size, switch, the real term that replaces it, status.
   Each term carries a marker comment; a test fails on a marker with no row
   or a row with no marker. The tables above are its first rows.
2. **`--true-dark`** turns every open ledger row off at once. It shows
   today what the game looks like with sourced light only, and it is the
   frame later steps are judged in. `--no-true-dark` is today's frame.
3. **The dark room and the lamp room**, in a sandbox stage: black with no
   source; inverse-square fall-off with one lamp; only window light with
   one window.
4. **The sum check:** the probe's isolated terms (`eo-look/src/probe.rs`)
   add up to the frame.
5. **A luminance view** in cd/m² and a lux probe at a point, so a frame can
   be compared with a measurement.

**LI1. The real sun, moon, stars and one clock.**

1. **One clock** (contract 2). A UTC instant is the only time. Live (the
   wall clock) is play's default if the owner says so (decision B1);
   offset, scaled and held remain, and captures and benches always hold.
   The sky's world clock stops counting frames.
2. **A high-accuracy sun** from a published algorithm, with refraction for
   the visible disc, the Earth-Sun distance and leap years, at the place
   and height the pack and the camera give (the planet plan's P9 is this
   step).
3. **The time zone** is for display only, from the pack's rule. A time-zone
   crate would be a new dependency and needs the owner's word.
4. **The real moon** from the same instant, with parallax and phase;
   moonlight by phase; the moon casts shadows through the sun's shadow
   path.
5. **The real stars** from an open catalogue, turned by sidereal time.
6. **The server** owns the instant and the rate, and the wire carries the
   date. This is the same field the vegetation steps need for seasons and
   growth: one protocol change (5.12, EN10).
7. **Tests:** azimuth and altitude against published ephemeris values,
   saved with their source, for 12 dates by 6 hours at San Francisco and at
   the test places. Proposal: within 0.01° above 5° of altitude; the step
   records what the algorithm achieves.
8. **The photograph check:** a dated photograph's shadow direction and
   length match the matched capture.

**LI2. Physical units and an honest camera.**

1. **Lux and cd/m² end to end, on one scale.** The sun starts from the
   solar constant already in the code (133,800 lx) and loses what the air
   takes. The three scales become one. A lamp's brightness comes from its
   own photometry, not from a fill.
2. **The physical sky carries through twilight, night and overcast.** Under
   a cloud deck the beam follows the deck's optical depth (SK2). The old
   table (fill, ambient, rim) retires in every hour and weather, with its
   copies in about twenty shaders. The night sky's own light (moon, stars,
   airglow, the city's glow) takes the place of the night fill and the
   night indigo, in lux from cited values.
3. **One camera** in play and in photo mode (contract 15): metered
   exposure, adaptation over time, one display transform. Steps that expose
   parts of one frame differently, and meter lifts, go to the ledger and to
   decision B2.
4. **Emission in physical units:** signal lenses, car lamps and windows are
   as bright as their photometry says, and the camera decides how they
   show.
5. **Night** is exposed for what is lit. What the camera does in an unlit
   place is decision B3.
6. **Proof:** the lux probe against the cited tables; boards against
   plain-processed photographs of half-shaded streets and of night streets.

**LI3. A complete traced scene.**

1. **Everything that blocks or reflects light is in it** (contract 8):
   terrain, streets and kerbs, structures, props, plants as opaque proxies
   with leaf transmission, vehicles and people as moving proxies with
   refit, water surfaces, interior walls and their openings. Glass lets
   light through.
2. **The inclusion test** (EN6): every draw path lists its proxy or its
   exemption.
3. **Hit data:** what a ray needs to light its hit (albedo, emission,
   roughness class) from the same material records as SU1.
4. **Streaming** by tile, with build time and memory reported.

**LI4. The light field.**

1. **A world cache:** nested grids of probes around the camera holding
   light by direction and the distance to what they see; a fixed number of
   rays per frame. A hit is lit by the sun (through LI5's one function), by
   lamps, by glowing surfaces, and by the cache itself from the frame
   before, so light keeps bouncing until it is absorbed.
2. **A final gather** per pixel at half resolution: short rays that end in
   the cache, screen-space detail for the first metres, accumulated over
   time and filtered. It is composited in the deferred pass, not read
   inside every lit shader: the earlier in-shader read cost the city draw 1
   to 2.5 ms (`rt_gi.rs`).
3. **Sky light is what the rays see.** Under a roof, in a tunnel, indoors,
   sky arrives only through openings.
4. **Things drawn forward** (props, people, cars, leaves, water, glass,
   fog) read the cache. Fog in an unlit tunnel is dark.
5. **What retires,** each with its ledger row: the ambient volume, the
   skyline and canyon terms, the analytic ground and deck bounce, shade
   fill, and the double count of sunlit ground.
6. **Adopt before building.** Pull request #88 holds a cache of this shape
   (three levels, 16,128 probes, read only in compute and deferred passes).
   The step starts by running it under `--true-dark` against the reference
   tracer. What passes is kept; any tuned transfer, shoulder or night
   factor in it goes to the ledger.
7. **Devices without ray queries** (decision B4): the cache format is
   designed so the same data can be cooked per cell by the reference
   tracer. Not built in this step.
8. **Proof:** error maps against the reference tracer on the scene cards;
   sun-to-shade ratios on pavement and walls against photographs. Proposal:
   within 20 %.

**LI5. Shadows.**

1. **One sun-visibility function** for every asker (contract 9).
2. **Traced near the camera,** cascades and far rings beyond, with no step
   at the hand-over (0.05 EV). The penumbra comes from the sun's 0.53° disc
   and the blocker's distance.
3. **Every caster in every path,** by test: plants, wires, signal arms,
   awnings, balconies, people, cars.
4. **The canopy map** shades the ground under trees. This is the vegetation
   step V2a and has one implementation, here. Its targets are V2a's: ground
   under a crown 0.12 to 0.30 of open ground at clear noon (0.89 to 1.01
   today).
5. **Clouds:** sun and sky on the ground from one pair of maps, finer near
   the camera (SK2). The light left under a cloud comes from the cloud's
   own optical depth and the sky around it, not from a 10 % floor.
6. **The horizon:** a horizon-angle map from the terrain, so the sun rises
   and sets behind the real ridge line, and hills and the far shore shadow
   the city at low sun.
7. **Lamps and the moon** cast through the same code at full strength: a
   moon shadow is as dark as the night sky leaves it, and every lamp is
   stopped by walls.
8. **Proof:** shadow direction, length and edge width against dated
   photographs.

**LI6. Reflections.**

1. **One path** (contract 11): a screen-space hit where the thing is on
   screen, otherwise a ray into the traced scene, otherwise the sky with
   its clouds. The hit is lit by the same sun visibility, light field and
   lamps, so a reflected shaded wall is dark and a reflected sunlit wall is
   bright.
2. **Rough surfaces** read the light field by direction instead of tracing.
3. **Glass:** reflection by angle from the glass's refractive index, not a
   tuned strength; the room behind shows by what light it holds, so windows
   are dark mirrors by day and lit rooms by night.
4. **Water:** the sea, the bay, lakes, puddles and wet streets through the
   same path; the sun's glitter lies along the real azimuth.
5. **Cars and metal** through the same path.
6. **Box-projected probes** as the fallback.
7. **Adopt before building:** the screen-first, ray-second path of pull
   request #88 is judged here the same way as in LI4.
8. **Proof:** boards of real windows and water at the matched sun; error
   maps against the reference tracer.

**LI7. Lamps, night and interiors.**

1. **Every light is a record** (contract 7) with photometry and a data
   source: street lamps from the inventory or the standards, shop windows,
   signs, signals, car lamps, room fixtures. Beam shapes from photometric
   files where their licence allows.
2. **Glowing surfaces light the scene** through the light field: a lit
   window lights its sidewalk.
3. **Many lights:** near ones clustered and shadowed as today; the rest
   sampled or carried by the light field.
4. **Night is the lamps, the moon, the stars and the city's glow on the
   sky,** in physical units, and nothing else.
5. **Interiors:** light through openings and from fixtures. The room floors
   retire: the 30 % house floor, the lobby minimum, the constant in window
   rooms, the lamp fill with no fall-off. Garage, tunnel and station light
   branches retire; they become geometry and emitters. A room with its
   lamps off and its curtains shut is dark.
6. **No stand-in emitters:** reflections see the real lamp, car and window
   records, never the invented grid.
7. **Retroreflection** as a real lobe on signs, markings and plates: it
   returns a lamp's light toward that lamp. It replaces the night glow of
   sign faces.
8. **Proof:** night boards against real photographs; lamp pools against
   their photometry; the dark room in every interior type.

**LI8. Every asset under the one light** (added on the owner's word,
2026-12-08).

1. **One way in.** Every lit shader takes its light from the one shared
   entry in the shader library (EN13): the sun with its visibility, the
   light field, lamps from the emitter registry, reflections, air, cloud
   shadow, wetness and the camera's exposure. A draw path adds what its
   material needs inside the surface model (SU1): clear coat on a car,
   skin, leaves, the optics of water. It adds no light term of its own. A
   lint fails on a lit shader that does not reach the shared entry, or
   that names a light constant.
2. **Every feature on every path.** The asset matrix (4.3) has a column
   per light feature. A blank needs the feature or a written exemption.
   Wetness, reflections, contact shadows and lamps are one function each,
   inside the shared entry. What a path added on top moves into it or
   goes.
3. **Both directions, at every distance.** Each asset is in the shadow
   passes and the traced scene (LI3) wherever it is drawn. The fixed caps
   give way to the level chain: a cheaper proxy further out, never
   nothing. Moving things are in it too: a boat under way, the player's
   own car.
4. **Its own lamps.** Headlights, tail lamps, cabin lights, navigation
   lights and lit signs are in the emitter registry (LI7) in real units.
   They light the world, not only the asset.
5. **No light in the paint.** Shadows and highlights baked into an asset's
   textures fail the surface validator (SU1). The asset is de-lit or
   replaced. This matters most for bought and generated models.
6. **The parade,** which is the proof. Every asset file stands on the
   factory bench's stage (TL9) beside a grey ball and a colour chart:
   - in the dark room it is black, unless it is a registered emitter;
   - under one sun its lit and shaded sides follow the grey ball's,
     inside the range its materials allow;
   - the sun moves, and its highlight and its shadow move with it; the
     shadow falls on the ground and on the asset beside it;
   - under one lamp at night it falls off with distance as the lamp room
     does;
   - beside a mirror and beside water it appears in both;
   - in rain its surfaces darken and gloss by their records;
   - and each of these again at every level of its chain.

   One row per asset, pass or fail per column. The failures are a tracked
   list on the floor page (QA7), and the count only falls.
7. **Intake.** No new asset enters the game without a passing row. For an
   asset that is rung 4 of the proof ladder (decision B13).
8. **In the game too:** a car, a boat and a prop on the corridor's cards
   in sun, in shade and at night, beside photographs (VH2's car cards).

**Today for LI8 (read at `887c7f54`).** This is a search of the shaders'
call names and the traced scene's own list, not a capture. Shaders are
assembled from modules, so a search can miss a call made through another
file. The parade replaces it with a test.

- One shared light function exists (`eo-render/src/look_light.wgsl:934`),
  about 1,800 lines long. Inside it are the sun with its shadow, cloud
  shadow, contact shadow (`:1163`), the sky and bounce terms, reflections
  (`:1852`), the lamps (`:2393`) and wetness (`:962`).
- Of the 40 shader files with a fragment entry, 11 call it: the static
  world, vehicles and street people, props (a boat is a prop), street
  trees and their leaves, far buildings, far trees, tree impostors, lawns
  and landmark wires. So a vehicle and a boat are under it today.
- No call was found in the water shader (4,368 lines), the surf, the
  underwater pass, the far shore, the hybrid rooms, or the landmark
  surface module (8,101 lines, with fill, ambient or hemisphere named on
  53 of them). The hero people's files reach it, if they do, through a
  common file.
- Paths add terms of their own on top. The street wets itself with its
  own function. The vehicle shader calls the wet function a second time
  and has a contact-shadow term of its own. The prop shader has wet code
  and constants of its own for leaves and bark.
- A vehicle has its own modules for traced reflections (two), rear lamps
  and its shade on the street, each behind its own switch.
- A boat's instance carries no lamp (`eo-app/src/boats.rs:333`).
- The traced scene holds terrain, streets, buildings, landmarks, trees,
  props, moored boats, vehicles, people in fixed poses, and the sea
  (`eo-render/src/rt_scene.rs:10-28`). Its caps are 1,024 props within
  160 m, 256 vehicles within 140 m and 192 people within 120 m
  (`eo-render/src/rt_scene.rs:207-212`). Boats under way are not listed.
  The traced passes are opt-in and need Metal.
- No test today shows that any one asset responds to the light.

**Cost (proposals until measured; GPU ms in play's look).** The owner's
rule holds: no resolution, tier or feature cut to make room, and a speedup
counts only if matched captures are pixel-equal. A step that does not fit
stays opt-in until a pixel-equal speedup pays for it.

| Step | Line | Paid by |
| --- | ---: | --- |
| LI3 scene upkeep | 0.3 | Reserve |
| LI4 cache update | 0.4 | Retired ambient volume, skyline and bounce terms |
| LI4 final gather | 0.9 | Retired screen-space bounce share |
| LI5 traced near shadows | 0.4 | Inside the sun-shadow line (1.5) |
| LI6 reflections | 1.0 | Retired probe and screen-space share |
| LI7 sampled lamps | 0.4 | Night paths only |
| LI8 one entry for every path | None expected | Each path's own light terms retire as it moves over; measured per path |
| SU1 to SU5 | 0.3 together | Static world draw line |

**It gets darker first.** With the stand-ins off and bounce not yet in,
shade and interiors read darker than today. The judge is the real
photograph at a known exposure, not yesterday's frame.

**Earth-ready because** the sun takes its place from the pack and its time
from the clock; no light term names a kind of place; cooked light, where a
device needs it, is cooked per cell.

### 5.10 SK: sky, weather and air

**The bar.** The sky is the sky over that place at that instant. Weather
follows the place's climate. What was rained on is wet, and dries the way
real ground dries.

**Real-world references.** The standard clear and overcast sky models; the
airport's hourly climate record; upper-air soundings for the height of the
marine layer (candidate source); dated time-lapse footage of fog through
the strait; measured aerosol values; photographs of real cumulus and
overcast skies over the city; photographs of the same street dry, damp and
wet.

**Today (read and cited).**

- A physical atmosphere with transmittance and scattering tables;
  volumetric clouds; a cloud-shadow map of 384² at about 83 m a texel.
- Two clear-sky tests fail: near the horizon the sky is up to 1.5 times
  brighter than the standard range.
- Weather is seeded from presets and the airport's climate odds; a clear
  day is thin cirrus by those odds, so the cumulus volume is often empty by
  design.
- Under a 0.88 cloud deck the sun still casts hard shadows (cited,
  [LAWN-SKY-PLAN.md](LAWN-SKY-PLAN.md), a hypothesis there).
- The marine fog's shape is world coordinates in shader code
  (`lit_fog.wgsl:106-115`, `sky_volume.wgsl:231-240`).
- Wind is one global vector with a gust factor; the sea uses a separate
  wind from a strait station.
- Wetness is global, and puddle depth is noise, not ground shape. Rain
  clips do not repeat from run to run.

| Step | What | Switch | Proof |
| --- | --- | --- | --- |
| **SK1** The sky in range | The physical sky inside the standard clear-sky range at every sun height; the two failing tests pass unchanged | `--no-sky-fit` | The two tests; sky luminance against the standard at 5°, 30° and 60° |
| **SK2** Clouds by optical depth | The lawn-and-sky plan's stages 0 to 3: the beam under a deck follows the deck's optical depth; sun and sky light on the ground from one pair of maps that agree with the clouds above; torn cloud edges; cover per state from the climate record | `--no-deck-sun`, `--no-ground-light`, `--no-cloud-fringe` | Under overcast, shadows soften as photographs show; ground light matches the sky above it within a stated bound; 0.15 ms for the ground light pass (that plan's figure) |
| **SK3** One weather record | Cloud layers, visibility, wind, rain rate, temperature and humidity in one record that the sky, fog, wetness, sea, plants, sound and simulation all read. Seeded from the pack's climate tables; live observations as a later opt-in (decision B6) | `--no-weather-record` | One writer and a listed set of readers; the same seed gives the same weather on client and server |
| **SK4** Fog as data | The marine layer from terrain, wind and the inversion height, as a field in the pack; the coordinate literals leave the shaders | `--no-fog-field` | Fog cards beside dated footage: it comes through the strait and stops at the ridges because of terrain, not coordinates |
| **SK5** Rain and wetness | Rain that repeats for a given instant and seed. Wetness as a state per surface: it builds with rain rate, drains by slope, pools where the 1 m ground holds water, and dries by sun, wind and time. The wet look from the material record (SU5) | `--no-wetness-state` | The wet-street card: dark and glossy where a photograph is; puddles where the ground is low; a clip repeats frame for frame |
| **SK6** One wind | One wind field for plants, flags, water, rain slant, sound and boats, shaped by terrain and street canyons at a coarse scale; the sea reads the same field | `--no-wind-field` | A wind clip: trees, flags and water agree in direction and gust |
| **SK7** Air | Haze from the pack's aerosol and the weather record; aerial perspective that agrees with the light field; shafts only where the sun passes a real opening | Per item | Far-city cards beside photographs on a clear and a hazy day |
| **SK8** The night sky | Moonlight, starlight, airglow and the city's glow on the sky from the emitter registry's upward light, in physical units (with LI2) | With LI2 | Night sky luminance against cited measurements for a city of this size |
| **SK9** Seasons | Day length and sun height from the clock; green hills in winter and gold in summer from rainfall (VG's `season_at`); wet and dry months from the climate tables | With VG V8 | Hill cards in January and July beside photographs of those months |

Snow, ice and dust are not San Francisco's; they are data-driven additions
at M5, through the same weather record.

**Earth-ready because** climate, aerosol and the fog field are pack data
from global records, and nothing in the sky code names a place.

### 5.11 WA: water

**The bar.** One continuous body of water that a player recognises from the
shore, enters, explores and leaves
([SF-OCEAN-PRODUCTION-PLAN.md](SF-OCEAN-PRODUCTION-PLAN.md)); at the level
the tide tables give for that hour; meeting every quay, piling and beach
without a gap.

**Real-world references.** The tide station's harmonic constants and
records; wave buoy records for height and period (candidate source); the
public sea-floor surveys; published optical properties of coastal water;
dated photographs and footage of the bay, the strait and Ocean Beach in
several weathers.

**Today (read and cited).**

- An FFT sea with wind texture and lean; swimming, diving and surf behind
  switches; moored and driven boats on six-point buoyancy; sea-bed
  habitats; a planar reflection for the sea; a camera-following liquid
  solver on a 256 x 256 grid.
- Tidal **current** comes from harmonic constants; the sea **level** is a
  constant.
- No wake or splash from a boat, a swimmer or a car. Spray is wind-driven
  only.
- Outside the city grid the sea floor's relief is about 400 m coarse.
- Pull request #91 reworks the sea as seen from the air.

| Step | What | Switch | Proof |
| --- | --- | --- | --- |
| **WA1** The baseline | The ocean plan's first milestone: a coverage map of every water tile, the habitat and asset list, three baseline swims with timings | None | The map and three clips |
| **WA2** One sea level, and the real tide | One vertical reference for every dataset; the water level from the tide station's harmonics at the clock's instant; wet lines, exposed rocks and gangway angles follow | `--no-real-tide` | The level against the published tide tables on 12 dates; shore cards at high and low water |
| **WA3** The sea from the weather | Sea state from the one wind field and a swell record; the strait's rough water from the tidal current meeting the wind | `--no-sea-from-weather` | Wave height and period against buoy records for matched days |
| **WA4** Where water meets things | Quays, pilings, hulls, beaches and rocks: no gap, foam where waves break on geometry, a wet band above the line | `--no-shore-contact` | The quay card; a walk along the waterfront with no visible seam |
| **WA5** Light in water | Reflection and refraction through the one reflection path (LI6); absorption and scattering from published coefficients, so depth sets colour; murk by place and tide; caustics in the shallows | With LI6 | Above-water boards at a matched sun; underwater boards beside dive photographs |
| **WA6** Bodies in water | Wakes and splashes from boats, swimmers and cars through the liquid solver; buoyancy for anything dynamic (PH10) | `--no-body-wakes` | A boat clip beside footage; the solver's cost per path |
| **WA7** Inland water | Lakes, ponds, fountains and puddles through the same surface and the same light | `--no-inland-water` | Park lake cards |
| **WA8** Three finished swims | Mile Rocks, Ocean Beach and the Ferry Building in one reel, then the regional rollout | The ocean plan's | The reel beside real footage; every path under budget |

**Earth-ready because** the tide, the wind and the sea floor come from
global records by place, and rivers arrive at M5 through the same surface.

### 5.12 VG: vegetation

This section is the vegetation plan, merged (its text on `origin/main` is
dated 2026-12-07). Its step ids (V0 to V13), experiments (VX1 to VX3; VX4
is added here) and decisions (VO1 to VO23) keep their names, so branches
and reports that use them stay valid. Where this section and that document
differ, this section holds; the differences are listed at its end.

**The bar (its four goals).**

1. A plant holds up beside a photograph of the same plant at arm's length,
   across a street, inside a park, on a hill 2 km away and from the air, in
   sun, shade, wind and every season, and as it ages.
2. The same code, formats and budgets draw vegetation anywhere on Earth
   from open data. San Francisco is the surveyed island: data, never a
   special case in code.
3. A plant exists for the whole game: physics, the server, people, animals
   and sound read the same plants.
4. The frame stays inside stated budgets, with a line of its own for
   vegetation.

Out of its scope: kelp and sea plants (WA), house plants (IN), and play
that fells, plants or burns. The record leaves room for the last.

**Real-world references.** The species photograph library (160 of 315
species not yet reviewed; 57 with no photograph); the city's tree
inventory with planting dates; lidar crowns and the 2 m canopy height map;
an urban tree database for size by age; open forest-inventory plots for
stems per hectare; measured leaf reflectance (about 0.07, 0.11, 0.06) and
transmission (0.03, 0.09, 0.01); 39 scanned barks; cleared-leaf images.
Photographs fall in three buckets: may ship, measure only, excluded.

**Today (cited from that plan).**

- **The fault is structure, not colour.** Critics scored game frames 35 to
  44 and photographs 80 to 94, and picked the photograph every time;
  colour and exposure switches moved the scores by at most 0.25 of 5. Our
  trees, path traced offline, still look made: flat sprays on a crown
  shell, two leaf cards a species, branches as separate tubes.
- The ground under a crown receives 97 % of open-sky light.
- A park draws about 16 trees a hectare and 10 % cover where the height map
  has about 60 % cover and a 23 m median.
- Lawn blades are 11 to 17 mm wide; real ones are 2 to 5 mm.
- Six grown taxa cover 32.7 % of the 129,869 listed trees; a 423-row
  species table ships unused.
- Far impostors keep 41 to 60 % of the near outline; park trees are drawn
  at 0.43 to 0.60 of their width.
- Five unconnected sources place trees; seven layers draw ground cover.
- The street solver computes planting strips, wells and hedges; nothing
  draws them.
- No part of physics, the server, the simulation or sound can reach a
  plant.
- Vegetation has no frame line, and its cost has never been isolated.

**The design.**

1. **One plant layer, four questions,** for any cell on Earth:
   `plants_in(cell)`, `canopy_at`, `ground_at`, `season_at`. Each is a pure
   function of the record, the cell id and the date. The renderer, physics,
   the server, life and sound all read it.
2. **A procedural base plus measured exceptions.** A coarse cell gives
   canopy height, cover and a species mix, and the client scatters plants
   from a deterministic pattern. A surveyed tree is a record of about 12
   bytes that replaces the base around it: the city's 136,595 inventory
   trees are about 1.6 MB. Exceptions are points, lines or polygons, with
   tombstones and deltas.
3. **Identity.** A plant's id is (cell, slot), and every value is a hash of
   (id, purpose). Inside a region the identity cell is the 128 m tile;
   outside it is the level-16 cell. Placement is integer-only.
4. **What a cell carries.** Statistics at the coarse levels (under 50 bytes
   a km²). A stand tile for all land: 64 x 64 texels of about 35 m, about
   1 kB a km², about 0.13 TB for the Earth. A detail tile only where street
   play is published. Near cells are built in memory and never written.
5. **Ecotopes and palettes.** A palette builder with caps of 12 tree, 8
   shrub and 12 ground species per ecotope; place packs for planted places;
   tiers S, R and G as in 4.4; cook gates (no trunk inside a mask).
6. **One growth engine,** in Rust with no new dependency. 26 archetypes
   cover the Earth's growth forms; San Francisco needs about 17. A trait
   row per species sets them. Leaves grow on their own twig nodes, wood is
   one welded surface, and every coarser level is baked from the level
   above, so a leaf is attached at every distance by construction.
7. **The level chain.** Real leaves to 20 m; then two card levels to about
   70 m and 155 m; an impostor down to about 3 px; then a canopy surface.
   Hand-over tolerances: coverage within 3 %, lightness within 0.02,
   outline overlap at least 0.9, enlargement at most 1.41 times.
8. **What is shared and what is unique.** Leaves, shoots and small branches
   are shared per kind of plant. Trunks and main limbs are grown per plant
   out to about 155 m. A rule keeps neighbours from sharing a form.
9. **Growth with the date.** A tree's form is a function of its id, its
   record and the date; nothing is stored or simulated per tree, and the
   planting dates already ship. Regrowth runs on workers, capped, and adds
   nothing to the frame. Pollarding, clearance and topping under wires are
   rules.
10. **Drawing.** One two-sided leaf light model for every level and for
    grass; every plant casts at every distance; a canopy map shades the
    ground (LI5). About 30, 12 and 6 triangles a leaf at 6, 12 and 20 m,
    under a governor's cap.
11. **Ground.** One generator replaces the seven layers: blades at their
    true width within about 4 m, herbs, litter, wear, cure, mulch rings and
    soft edges, from a ground field of 0.5 m texels near and 2 m beyond.
12. **Wind and seasons.** The one wind field (SK6). `season_at` computed
    from the climate record with a soil-water gate; seasons as pigment
    states: leaf-out, colour, fall, litter, flowers and fruit.
13. **Presence.** Colliders from the record: trunks, hedges and planters
    solid, crowns soft. Perches and shade for animals. Rustle and
    footsteps.

**Budgets (proposals of that plan).**

| Line | `medium` (ms) | `high` (ms) |
| --- | ---: | ---: |
| Culling | 0.1 | 0.3 |
| Real leaves | 0.5 | 0.8 |
| Cards | 0.3 | 0.5 |
| Impostors and canopy | 0.1 | 0.3 |
| Ground | 0.4 | 0.8 |
| **Cap** | **1.3** | **2.5** |
| Shadow casters, inside the sun-shadow line | 0.4 | 0.5 |

It would be paid for by cutting cars and props from 0.6 to 0.3 ms, the
reserve from 1.0 to 0.3 and post-processing from 1.5 to 1.2. Streets and
the light steps claim parts of the same lines, so PF1 settles one table.
Memory: 0.6 GB of video memory at `high` and 0.4 at `medium`; at most 48
look classes and 128 impostor atlases; 4 GB of the cache.

**Four experiments first (inside V0).**

| # | Question | What its answer changes |
| --- | --- | --- |
| VX1 | What does a real leaf cost on this renderer? Leaf instances at 0.2, 0.6 and 1.6 million triangles, on three kinds of GPU | The governor's cap and the range of real leaves per tier |
| VX2 | Can global data describe San Francisco? Cover, height, stems and species per 100 m cell against the surveys; nothing is drawn | Tile sizes, cook tolerances, and how much V9 has left to prove |
| VX3 | Do people take the offline tree for a photograph? Six renders and six game frames, blind, five people | Picked out 24 times of 30 or more: the generator changes before it is ported. 18 or fewer: port as it is |
| VX4 | Can a wide wild view be taken for a photograph? One real view in which nothing but ground is nearer than about 80 m, built only as far as that view needs | The order of V2, V5 and V6; whether fine grass fits the frame; whether the far canopy can pass before V3's tree does |

Seven bench paths come with V0: `tree_street`, `under_crown`, `park_trail`,
`forest_walk`, `hill_scrub`, `lawn_walk`, `canopy_aerial`.

**VX4, the wide view** (added on the owner's word, 2026-12-08).

The owner showed the level wanted for vegetation: a meadow of fine grass
with small flowers in front, scattered trees and rock beyond it, a hillside
of unbroken forest with dark gaps between the crowns, haze on the far
ridge, and soft cumulus. That image reads as a render, so it sets the level
and is not a reference (law 2). It is not stored in the repository.

Two frames of the trunk at `887c7f54`, taken the same day from positions
nobody scouted, show the distance (capture round `hill-view-1208`, kept
outside the repository):

- The forest of Mount Sutro is drawn as dark faceted lumps, with no crown
  detail and no shade between trees.
- Near foliage in Golden Gate Park is flat, pale leaf cards.
- There is no meadow of fine blades. Hill grass is a flat texture.
- The sky, soft cumulus over cirrus, is already close.
- The capture's log says the planting ran on its fallback rules, because
  the survey folder was not set on that machine. The first act of VX4 is
  to capture again with it set.

A wide view comes first because no tree in it is nearer than about 80 m.
It does not wait for V3's tree. What it needs is density, shade and
ground, which are parts of V2a, V2b, V2c, V5 and V6. It is one view, so
working rule 1 holds: the corridor stays the one place for everything
else.

1. **The view** is a real one inside the survey. Candidates: the grass
   slope of Twin Peaks toward the forest of Mount Sutro; Lands End; the
   Presidio's canopy from its overlook. The owner picks one when their
   photographs are on the table. A view in the Marin Headlands, the
   nearest real match to the owner's image, waits for V11.
2. **The reference** is a dated photograph of that view, approved under
   decisions B7 and F5. The camera is fitted to it with the existing pose
   tools.
3. **What is built,** each part behind its own switch and only for the
   cells in view:
   - stands at the measured cover and height (from V2c and V5);
   - a far level that keeps the crown's outline and shades itself (from
     V2b and V5's canopy surface);
   - shade under and between crowns (V2a);
   - ground: blades of real width near the eye, and a far form that
     matches them in colour and lightness (from V6 stage 2).
4. **What is measured:** cover and height per cell against the height map;
   ground under a crown at 0.12 to 0.30 of open ground; far outline over
   near at 0.9 or more; blade width against the real 2 to 5 mm; and the
   cost of the view per pass with `--veg-timers`, on `hill_scrub`, on
   `lawn_walk` and on the card held still.
5. **Who judges:** five people, with the photograph and the frame at the
   fitted pose, shuffled and blind (QA5).
6. **The time box** is two rounds. With no real gain after two, the track
   stops and reports which structure is missing.
7. **Nothing it builds becomes a default.** A part that passes goes on to
   its own V step and climbs the proof ladder there.

**What a praised title's vegetation teaches** (researched 2026-12-08).
The owner named a recent open-world title whose vegetation is the best
they have seen in a game, and asked how it is done. It is not named here.
Two searches, in English and in Chinese, read its developers' talks,
posts, interviews and patch notes, its hardware partners' articles,
independent tests, and patents assigned to its publisher.

**Found:** no talk, paper or post by its developers explains how its
vegetation is placed, modelled, levelled or lit. Its only conference talk
is about design and production. What exists is below. A patent row is a
*candidate*: the patents are its publisher's, none names the title, and
the link to it is unconfirmed.

| What | Evidence | Where it lands here |
| --- | --- | --- |
| An in-house engine, on a seamless map of about 12 km by 12 km | An interview with its developers | Our scale is one city and then the Earth: EN10 |
| Field trips to the real landscape with reference photographs; scanning was not possible | Two interviews | The same rule as law 2 and TL1 |
| Companions placed in rings round larger plants: large, then medium, then small | Patent CN115501585A (candidate) | V5's understory, V6, V7; here the companions come from ecology data, not a ring rule |
| Ground cells that carry grass density and tint; cells culled in clusters; three levels | Patent CN116385618A (candidate) | V6 stage 2 |
| Near grass blades and a far layer from about 15 m; at most 8 blades to a small cell | Patent CN114307137A (candidate) | V6 stage 2, VX4 |
| Far grass shows wind as a change of colour only, with no motion of its shape | Patent CN115984438A (candidate) | V8, to be judged against footage of real grass |
| The base of a blade blended to the ground's colour by height | Patent CN119417962A (candidate) | V6 |
| One scrolling wind field read by world position; bend that grows with height; weights per vertex for the trunk, the branch and the leaf | Patents CN119417962A and CN121033269A (candidates); its developers say wind strength follows the weather | V8 with the one wind (SK6) |
| A force map that weapons and skills draw into, read by the grass; reeds flatten, blades cut grass | Patent CN110930486A (candidate); press observation | PH12, V10 |
| Light through leaves added by a neural pass over the finished frame; traced dappled shade announced for later | A partner's article (2026-11); its patch notes | V2a and LI5: here it comes from the light itself |
| Separate grass stems out to 50 to 100 m at the top setting. Vegetation is its costliest setting: lowering it gained 10 to 15 % of frame rate in one test and nothing in another | Independent tests | VX1 and VX4's budgets |
| Seasons that change the plants in one region | Its own posts | V8 |

What follows:

- **No secret technique is public.** Each part that can be named is an
  ordinary one, and each already has a step in this chapter. What sets it
  apart is likely density, layering, wind and finish, and only looking can
  say which. That is a study of its footage, frame by frame, for method
  alone (decision VO24).
- **The look target does not change.** It stays the photograph (law 2).
  Another title can show what is possible in a frame. It cannot say what a
  London plane looks like.
- **Two cheap ideas go to their steps as candidates:** wind on far grass
  as a change of colour (V8), and the blade's base blended to the ground
  (V6). Each is kept only if it reads true beside real footage.
- **Its leaf light is added after the frame.** Ours must come from the
  sun, the sky and the leaf (V2a, LI5), or it breaks law 1.

**What its frames show** (a private look, 2026-12-08, on the owner's yes
to VO24). The title's store stills and three of its official trailers at
2160p were read frame by frame: 6 stills and 13 paused frames with
plants in them. All of it is material its publisher chose to show, and
video compression softens leaves. "Checked" marks what a second reading
of the same frame confirmed. The frame list is kept outside the
repository.

| On screen | How sure | Where it lands here |
| --- | --- | --- |
| Five to seven plant layers between the camera and the horizon in a wide view: low cover, grass or crops, shrubs, small trees, canopy trees, forested hills, hazed ridges. Plants fill 40 to 70 % of the frame | Checked | V5, V6 and V7 together |
| Within a few metres, four to six plant forms: blade grass, a low broadleaf cover at its foot, herbs on woody stems, a flower clump, stones, fallen leaves | Checked; the fallen leaves seen once | V6 stage 2 |
| Near grass is single tapered blades with lighter tips, and their bases fall into shadow | Checked | V6 stage 2; LI5 for the base |
| Bare ground near the camera is common: paths, sand, rock. Where grass meets it, the low cover and loose single sprigs break the edge, and each plant casts its own shadow on the ground | Checked | V6's edges; V7 for wells and strips |
| No line where the grass stops. Trees at 50 to 100 m keep trunks, main branches and sky gaps | The trees checked | V2b; VX4 |
| Open crowns with many small sky gaps and branches down to twigs; five or six different tree forms in one frame | The crowns checked | V3 and V4 |
| Far hills are separate crowns with patches of colour, under strong haze, with mist between the ridges | Checked | V5's canopy surface; SK7 |
| Leaves and grass tips glow against the sun. Shade under crowns is separate flecks of sun. Shade over sun on the display: 1/3 to 1/4 on sand, about 1/6 on ground cover | The flecks checked; the rest seen once | V2a and LI5. Here, ground under a crown is 0.89 to 1.01 of open ground today, against V2a's target of 0.12 to 0.30 |
| Wind in layers: stems sway slowly (about 3 s a cycle) and out of step with their neighbours, leaf sprays change every frame, ground cover barely moves, loose leaves fly. Travelling gusts could not be confirmed | Measured once, on one fixed-camera clip | V8 |
| Mist bands, light shafts, bloom, depth of field and a grade carry about half of a wide view's effect (a judgement). In flat noon light the plants look plainer | Seen | SK7, CA4. Here the air is the day's real air (law 1), so a clear day gets no such help |
| Its faults: one herb model repeated and turned, tufts of one height, reed plumes that are flat cards from above, leaf sprays flat against the sky, blurred far conifers | The repetition checked | QA13's tell list |

What the frames change in this chapter:

1. **Shade first.** Its strongest effect is the one this engine lacks by
   its own number: light and dark under plants. V2a keeps its place
   straight after V1, and nothing in V3 to V6 is judged before it.
2. **Count the layers.** Proposed for V0's tools, two counts per card,
   each compared with the card's photograph: the plant layers in a wide
   view, and the plant forms within 5 m of the camera.
3. **The ground between plants is designed.** The low cover at the foot
   of the grass, the broken edge, the litter and the shadows on bare
   ground do as much as the blades. V6 and V7 each gain an edge card.
4. **Flat light costs more than repetition** (a judgement). The title
   repeats models and still reads well. So light, layers and the mix of
   forms come before unique individuals.
5. **Wind has three rates.** V8's proof compares the stem's, the
   branch's and the leaf's rate, and how far neighbours are out of step,
   with footage of the real species.
6. **Not judged:** plants appearing at play speed, shimmer, the reaction
   to a player, trunks and roots up close. Those need the game itself.

**What three posted scenes teach** (2026-12-09, on the owner's word).

The owner pointed at three posts as the level wanted for the park: a web
garden demo, eight stills from a solo developer's landscape engine, and
that engine's seven-minute video with its author's written notes. All
three are renders, so they set the level and are not references (law 2).
No frame of them is stored in the repository; only their method is used.

| What | Evidence | Where it lands here |
| --- | --- | --- |
| The garden draws about 64 million triangles a frame, at about 36 fps on this Mac in a browser at 2048 by 1536. Its scene file is 7.5 MB and the rest streams in ranges, so its plants are generated on the GPU, not stored | Measured live, 2026-12-09 | V6 stage 2; PF2 |
| The landscape engine draws 10 million trees over 15 km² at about 100 fps, never under 70 near foliage, on a 2020 desktop card with 10 GB. Its limit is video memory or disk speed, not drawing | Its author's notes | V5; VX4; PF1 |
| Culling runs from coarse to fine. Whole cells of trees go first, by terrain occlusion and the view. A visible tree is walked down from the whole tree to groups of branches and leaves, and the walk stops where finer geometry would change less than a pixel. Each tree keeps its coarsest voxel forms beside it, so a small tree is drawn without the walk. The renderer under it draws small clusters of triangles (meshlets) into a visibility buffer | Its author's notes | V3's cook; V2b; PF4 |
| Past a screen size, a patch of forest is one voxel proxy per tile, and the per-tree data leaves the GPU. The proxies are unique, cost memory and disk, and stream in and out | Its author's notes | V5's canopy surface; VX4; V13 |
| Shadows from high-resolution virtual shadow maps and screen-space shadows; no hardware ray tracing. The author's view: the eye needs shadows in the right place more than exact ones | Its author's notes | LI5 |
| Light under trees in two parts. Near, in screen space: which directions are blocked, and last frame's lit surfaces as bounce. Far: cones traced through a voxel volume around the camera, built from the terrain and each plant's cooked opacity, holding light from the sun, the sky and the canopy around. Together: contact shade and the large darkening under a wood | Its author's notes | V2a; LI4 |
| The curve is AgX with a contrast control and the input colour ratios kept, because AgX's paling of bright colours dulls light through leaves | Its author's notes | CA7 measures before any trial (5.18) |
| Plants are the author's own scans from one region; rock and cliffs are generated, for weathering. Every texture is made mid-grey per channel and recoloured from one shared palette | Its author's notes | V4's pigments; SU1 |
| In the frames: long curved blades with broadleaf herbs at their foot, several species in one patch, flowers; hills of separate crowns to the horizon; a dark pool under each shrub | Four frames of the video and eight stills | V6; V5; V2a |

**Our park against them** (main at `5732a9e2`, read in the code on
2026-12-09, and the play-look captures of the park merge, PR #116):

- Lawn: tufts of four blades, 20 triangles each, about 363 blades per m²
  out to 18 m and thinner out to 44 m, capped at 114,688 tufts: at most
  about 2.3 million triangles. Past 44 m the lawn is a shader. The finer
  sward (`--turf-sward`: 2,500 blades per m², 3.8 mm wide) is built and
  off everywhere.
- Park trees: coastal meshes with about 1,300 to 1,800 leaf cards near
  (an estimate from the generator's settings), switching at 24 m and
  68 m, and 6-vertex baked cards from 270 m.
- Ground: the 8 m grid, with 2 m relief only at Blue Heron Lake and the
  lake banks.
- No counter totals the triangles drawn. The bench's count covers the
  city cull only, and the plant cull's own count is read only by tests.

What the posts change in this chapter:

1. **Detail by screen error, not by distance.** V3's cooked tree becomes
   a hierarchy of wood and leaf groups with a coarse voxel form kept
   beside it, and the walk stops at a pixel of error. The fixed switches
   at 24, 68 and 270 m go when it lands.
2. **The far forest is tiles, not trees.** V5's canopy surface is a proxy
   per tile, cooked offline with the world and streamed like terrain,
   never built on the player's machine at start.
3. **Darkness under trees has a known shape.** V2a's canopy map is the
   near half. The far half is a light volume that knows each plant's
   opacity; LI4 builds it once, for the whole world.
4. **Count what is drawn.** PF2 gains drawn triangles and drawn
   instances per frame, plants and lawn included, and VX4 and V6 report
   them beside the frame time. No target is set until the generator
   exists.
5. **V6 stage 1: the sward never reached the big park's lawns**
   (main `5732a9e2`, 13:00, clear, play look; six matched captures;
   beside an irrigated lawn in the park photographed in June 2022,
   Commons, CC BY-SA 4.0, kept outside the repository). The sward
   plants blades only on lawns mapped as grass or garden, or in a park
   whose mapped grass is 35 % of its area. The big park's mapped grass
   is 2.3 % of its 4.05 km², so the Conservatory of Flowers' lawn gets
   none. The switch still takes today's tufts away everywhere, so that
   lawn turns bare and olive. The pale blades left on it are the
   park's own lawn mats (3.4 m discs of about 80 short blades a square
   metre, 1.6 to 2.5 cm wide), drawn in both cases and hidden under
   the tufts today. At Mission Dolores Park, which the sward does
   cover, it draws a fine, mown grain and leaves a picnic blanket
   clear, where today's tufts grow through it. Its colour there is
   red over green 0.93, chroma 0.096 and lightness 0.65 (Oklab); the
   photograph gives 0.84, 0.099 and 0.73, and today's tufts 0.70,
   0.121 and 0.67. The next step is V6a: feed the park's surveyed open
   lawn (the test that already places its lawn mats) into the sward's
   lawn map, then repeat this pair. Its colour is set against more
   than one photograph, and it stays off until a review.
6. **The curve is not borrowed.** AgX with colour ratios kept is one
   candidate for CA's curve, judged only by CA7's measurement against
   real light.

**The steps.**

| Step | What | Switch | Measured |
| --- | --- | --- | --- |
| **V0** Measure first | Cards as latitude and longitude with an approved photograph each; the seven paths; `--veg-timers`; noise floors; the structural tools (cover, height and stems per cell; the attachment check; the repetition score); the four experiments | Bench only | What vegetation costs today, per path and pass, for the first time |
| **V1** One epoch | The plant layer, record v1 and stable ids, landed in the same train as the frame change so the city's trees reshuffle once. Park density held per real hectare | `--no-plant-layer` | Equal captures with the legacy seeds; then one reshuffle; the same cell gives the same digest on two machines |
| **V2a** Light under trees | The canopy map and every plant class in every sun-visibility path. One implementation, shared with LI5 | `--no-canopy-shade` | Ground under a crown 0.12 to 0.30 of open ground (0.89 to 1.01 today); sidewalk in tree shade over sun 0.09 to 0.15 (0.196 today) |
| **V2b** Far trees match near | Impostors rebaked from the full near mesh, sized from the record | `--no-far-match` | Outline overlap at least 0.9; width ratio 0.95 to 1.05 |
| **V2c** Parks from measured crowns | Crowns from the height map, the park survey and the hill lidar replace the 14 m lattice, with today's meshes | `--no-measured-crowns` | Cover within 10 points in 90 % of park cells; heights within 2 m |
| **V3** One tree right | The pollarded London plane (about 9,100 trees, the corridor's commonest), cooked whole: welded wood, leaves on twig nodes, the one light model, every level baked in-engine | `--grown-trees`, `--leaf-light`, `--leaf-hash`, `--grown-far` | No leaf stalk more than 5 mm from drawn wood; sun-to-shade gap in a crown toward the photographs' 2.2 to 3.4 EV (0.93 today); the first human round on game frames |
| **V4** Every species | In waves by what is drawn most. Wave 0 is the date palm and the laurel fig, which complete the corridor. The 423 rows read into the global trait schema; own frames per plant; the legacy generator retires | `--grown-trees` | Share of trees on the grammar per wave; the repetition score; drawn size against the record for every tree |
| **V5** Stands and far canopy | Stems placed from cover and allometry where no crown was segmented; understory; shrub archetypes; dead wood; the canopy surface and its shadow | `--no-stands`, `--no-canopy-surface` | Stems per hectare inside the range for the stand type from inventory plots |
| **V6** Ground that reads as ground | Stage 1 keeps the mapped lawn colour and judges the two existing ground switches at 1:1. Stage 2 is the one generator (the lawn-and-sky plan's stages 4 and 5 are run as this stage). Stage 3 retires the seven layers | `--no-ground-gen` | Lawn red to green 0.90 to 1.12; a July hill is cured (at least 1.1); the 7 s and 136 MB of startup prebuild gone |
| **V6a** The park's lawns on the sward's map | The sward plants blades only where the map says lawn: grass or garden, or a park whose mapped grass is at least 35 % of it. Golden Gate Park's is 2.3 %, so its lawns get none, and the switch takes today's tufts away there. Two changes. The park's surveyed open-lawn test (the one that places its lawn mats today: the ground-cover sample, canopy under 0.34, mown or at least 0.30 green, a gentle slope, out of beds and paths) joins the sward's lawn map as data, as a rule that holds for any surveyed park. Where the sward has no lawn, today's tufts stay. The park's lawn mats (51,547 discs) then retire if nothing shows them | `--turf-sward` (opt-in); `--no-sward-park-map` gives back today's map | The Conservatory and Polo Fields pairs: blades on every surveyed open-lawn cell and no bare lawn anywhere with the switch on; grain and colour beside at least three dated photographs of the park's lawns; the cost from the bench bot |
| **V7** Plants in the built street | Tree wells cut by the street cook (ST7); root flare and slab lift; strips, hedges, planters and front gardens from the roadside zones (ST10); climbers; crack weeds | `--no-street-planting` | Every dimension traced to the table or a survey; trunk-and-ground contact (1.0 of 5 today) |
| **V8** Alive | Wind on every level; seasons computed from the climate record; wet foliage; the date on the wire with LI1 | `--no-veg-wind`, `--no-veg-season` | The planes are bare in January; season dates against the satellite record at five latitudes |
| **V8b** Growth | The birth field; the year step stable for every archetype; management by rule | `--tree-growth` | On the survey date every tree matches its record; sizes at 5 to 40 years inside the database's quartiles |
| **V9** The city from global data | After the legal review. The global trait table; base placement from tier-G fields; the four arms drawn | `--veg-tier g\|r` | Cover within 5 points per cell; top-ten species overlap; a blind A/B between the arms |
| **V10** Physical presence | Colliders from the record on client and server; the plant digest in the handshake | `--no-plant-colliders` | The same colliders on both sides; a drive into a trunk |
| **V11** The Bay Area ring | Tier R around the city: redwood forest, oak woodland, chaparral | The planet plan's | The structural gates per cell; generated cards |
| **V12** A biome proof set | About ten sites drawn from tier G alone, each where open data gives an independent check | Per site | Structural gates and photograph cards per site |
| **V13** The whole-Earth cook | Stand tiles for all land; detail where street play is published | The planet plan's | Bytes per km²; 9,000 to 97,000 CPU-hours for all ice-free land (estimate) |

**Order.** V0 first. V1 before any new plant. V2's three repairs need no
new asset and remove the two largest measured faults. V3 before V4: one
species end to end proves the level chain and the leaf cap before they are
multiplied by 400. V5 after V4, or it multiplies the tree the owner
rejected. V9 before leaving the city. V10 any time after V1. V11 onward
waits for the bounded cache and the planet terrain.

**The corridor's order:** V0, V1, V2a, V2b, V3, V4 wave 0, then V7 for the
corridor only. The corridor has 122 trees: 77 planes, 35 date palms and 10
laurel figs.

**Lanes** after V1: Light (V2a, V8); Stands (VX4, V2b, V2c, V5); Trees (V3,
V4, V8b); Ground (V6, V7); Data (VX2, V9, V11, V13); Presence (V10). No two
lanes merge a default in the same week.

**Where people judge:** VX3; VX4; after V3; after V4 wave 0 on the corridor;
after V9. **The stop rule:** until the round after V3 passes, the Trees
lane does not go past the corridor's three species.

**Data.** Eight global layers, about 0.41 TB (1.02 TB with the 10 m canopy
height): land cover, canopy height, forest change, phenology, leaf area,
ecoregions, climate and soil, all under licences that allow commercial use.
Excluded: anything non-commercial or no-derivatives, sets with conflicting
or missing licence statements, and anything derived from the banned map
products. The first download is San Francisco's tiles only (VO5).

**Its largest risks:** real leaf geometry may not fit the frame (VX1
answers); generated trees look regular and young; three diverged lines of
tree work exist, some on one disk only; the gate has no reviewers.

**What the merge changes.**

- **Light under trees has one owner.** V2a and LI5 item 4 are the same
  work, done once.
- **The date on the wire is the clock's.** V8, V10 and EN10 ride one
  protocol change, and its number is taken again because 12 is in use.
- **Who owns what on a hill.** TE owns ground form and rock. VG owns
  everything alive, including the hill trees and grass the hills plan
  began; its lattice and switches retire under V2c and V6.
- **Who owns the street edge.** ST lays out zones and cuts wells; VG draws
  everything with wood or leaves in them.
- **The frame line** is settled in PF1 with every other stream, not by the
  vegetation table alone.
- **Lawn work** from the lawn-and-sky plan runs as V6 stage 2, so there is
  one ground generator.

### 5.13 CH: characters and animals

By the owner's ranking this stream follows the world. Against the target
title it is a parity target, not the place this project wins.

**The bar.** A person on a kerb stands on the kerb. Walking, stopping and
turning blend. No two neighbours in a crowd match. Skin, hair and cloth are
lit by the same light as the wall behind them. People are the real size:
1.64 and 1.78 m in shoes, by the owner's decision.

**Real-world references.** Public body-measurement surveys for the spread
of heights and builds (candidate source); licensed motion data, with its
terms; photographs of people on San Francisco streets for clothing by
district, season and weather, used for statistics only; video of gait on
slopes and stairs; for animals, photographs and footage of each species.

**Today (read).**

- The player is a kinematic capsule (radius 0.35 m), with a 0.3 m autostep
  and a 45° climb. Mantling and pushing are not ported.
- The player's animation is chosen by if/else: the nearest of 8 directions,
  a 0.12 s crossfade, no blend space, no swim clip, the walk clip for
  climbing, no foot placement.
- Crowds are 115 library avatars with 329 clips and a second, retargeted
  walk set. Animation is baked into tables and skinned in the vertex
  shader. Four mesh levels.
- The richer pose pool (crossfades, look-at, foot lock, 67 face channels,
  blink, sprung hair) covers 24 people within 22 m and is off in play.
- The hero's light model is its own copy and differs from the crowd's.
- Without three optional downloads (about 2 GB) there are no street people.
- Animals: a bulldog and pigeons, both opt-in; park birds and fish; crows
  and a new dog rig sit in pull requests #89 and #92.

| Step | What | Switch | Proof |
| --- | --- | --- | --- |
| **CH1** One light model for people | Skin with subsurface scattering, hair, eyes and cloth in the one surface library (SU1); the hero's and the crowd's copies become one | `--no-people-brdf` | A person beside a wall in sun, shade and lamp light: the same exposure, no glow, no flat face |
| **CH2** Real sizes and variety | Height and build drawn from the measured spread; clothing by weather and season from the weather record; no two neighbours alike | `--no-crowd-variety` | The scale card; a variety score on the crossing card |
| **CH3** An animation system | A state machine and blend spaces in place of the if/else: starts, stops, turns in place, slopes, stairs, swim, climb, carry; one system for the player, the hero pool and the crowd's near ring | `--no-anim-graph` | A foot-slide number per clip and per transition; a matched clip of walk, stop and turn |
| **CH4** Contact | Feet on kerbs, treads and slopes by two-bone placement for the player and the near ring; hands on rails, doors and wheels; a contact shadow follows (LI5) | `--no-player-ik` | Stills on real stairs and a 20 % grade: feet on treads |
| **CH5** Faces and eyes | Gaze, blink and speech shapes in the near ring; eyes that catch a real highlight | With the pose pool | Close cards at conversation distance |
| **CH6** Cloth and hair | The cheap forms first: wind on coats, skirts and hair from the one wind field; simulated cloth for the hero only if its line allows | `--no-cloth-wind` | A wind clip; cost per path |
| **CH7** The near ring in play | The pose pool on in play once its frame line holds on a quiet bench | `--npc-hero` | Cost per path against the people line (0.8 ms) |
| **CH8** The far crowd | Levels and impostors that match the near body in outline and colour; counts by place and hour from LF3 | `--no-crowd-far` | No pop on a walk-up; a plaza card at 200 m |
| **CH9** Animals | Dogs on leads, pigeons, crows and gulls, sea lions at the pier, each from footage of the species, in the habitats the simulation gives them (LF8) | Per species | A board per species beside photographs; behaviour clips |
| **CH10** The packaged build has people | The avatars and motions a player needs ship with the build or download on first run, with their notices | None | A fresh install shows street people |

**Earth-ready because** body and clothing distributions are pack data, and
the animation system knows nothing of a place.

### 5.14 VH: vehicles and transit

**The bar.** The street's mix of vehicles is the real mix, each at its real
size and age. A car handles like its published road test. Trains, buses,
streetcars, cable cars and ferries run where and when the real ones do.

**Real-world references.** Makers' specifications and published road tests
([VEHICLE-PHYSICS.md](VEHICLE-PHYSICS.md) already uses them); the state's
open vehicle registration counts for the fleet mix by type and age
(candidate source); the transit operators' timetable feeds (downloaded; one
licence is revocable and cannot be sublicensed); operators' public fleet
and track documents; photographs and footage of each vehicle class in the
city.

**Today (read and cited).**

- 21 hand-built bodies in two generations; one bicycle; five boat types.
  Vehicles stay hand-built in Blender by the repository's rule.
- Raycast wheels with a custom tyre solver. Measured against references:
  the sedan reaches 60 mph in 8.08 s, stops from 70 mph in 51.67 m and
  holds 0.825 g. No wheel-spin state, slip ratio or differential; engine
  speed comes straight from road speed.
- Buses are a kind of traffic with no route or stop. No train, streetcar or
  cable car is simulated; they exist as sounds along surveyed lines. 23 km
  of streetcar track is drawn; underground lines are drawn on the surface.
- No crate reads the timetable download.

| Step | What | Switch | Proof |
| --- | --- | --- | --- |
| **VH1** The fleet mix | Shares by type, size and age from registration counts; paint colours by their real shares; dirt and wear by age (SU4) | `--no-fleet-mix` | A parked-row card: type and age counts inside the record's shares |
| **VH2** Cars to the bar | Paint with a clear coat, glass and lamps through the one surface model and the emitter registry; interiors seen through the glass; tyres and wheels at arm's length | `--car-finish` | Offline first; then car cards in sun, shade and at night |
| **VH3** Handling | The acceptance plan's five steps, then a wheel-speed state so wheelspin, lock-up and slip exist; grip from the material record (PH2) | `--no-wheel-state` | The road-test figures still hold within the document's 10 %; a wet skidpad against a cited figure |
| **VH4** Underground is underground | The rail tunnel fix: lines in bores, portals where the real ones are | `--no-rail-tunnels` | No track on the surface where the line is below; the corridor's Market Street has the surface line's two tracks |
| **VH5** Stops and stations | Stops and platforms from the feeds and the map, with shelters and signs from PR | `--transit-stops` | Stop count and position against the feed |
| **VH6** Vehicles that run | Streetcars, light-rail trains, buses and trolleybuses on their routes; cable cars; regional trains; ferries. They follow the timetable for the clock's instant where the licence allows it | `--transit` | A vehicle is at its stop at the feed's time; a rider can board, ride and leave |
| **VH7** Two wheels and boats | Bicycles, scooters and motorcycles in traffic; boats with sound and wakes | Per kind | Clips beside footage |
| **VH8** Parked and stored | Parked cars by the kerb rules and the parking census; garages and lots | `--lot-cars` | Occupancy by hour against the census |
| **VH9** The far fleet | Ships in the lanes, ferries, aircraft on approach, as distant life with lights at night | `--far-traffic` | Bay and night cards |

**Every vehicle and boat is an asset like any other.** It is lit, shadowed,
reflected, wetted, floated and heard by the engine's own systems, and it
has a row in the asset matrix (4.3) and in the parade (LI8). A car's paint
and a hull's gel coat are materials in the one surface model, not shaders
of their own.

**Earth-ready because** the fleet mix, the driving side and the transit
feeds are data by place; the timetable format is the same in most cities.

### 5.15 PH: physics

The owner asked for the top bar "from textures to physics". Physics today
is a solid floor under vehicles and little else. This chapter treats motion
the way 5.9 treats light: one rule, a ledger of what breaks it, a place to
measure, then the steps.

#### The rule: motion only from forces

It is laws 1, 2 and 4 applied to motion.

- **Nothing moves, stops, slides, bounces, floats or breaks except by mass,
  force and contact** in the one collision world. A door is not teleported
  open. A lift does not carry its rider by being placed under them. A sign
  does not sway on a timer.
- **Living things are the exception, and only inside the body.** People and
  animals move by clips (CH3), because muscles are not simulated. Where the
  body meets the world it is physics again: feet, hands, a fall, a strike.
- **Every constant is measured.** Mass, grip, bounce, drag, stiffness,
  damping, breaking force and walking speed each come from a measurement, a
  cited source, or a fit to a measured test. One that does not is a row in
  the motion ledger (PH0).
- **One of each:** one gravity, one step, one collision world, one material
  table, one wind, one water level.
- **The same answer everywhere:** on the client, on the server, in a replay
  and on every machine.

#### The bar

| Area | At the bar |
| --- | --- |
| The solid world | Nothing drawn can be walked or driven through, and nothing invisible blocks the way |
| Surfaces | Asphalt, paint, steel, wet leaves and sand each have their own grip, dry and wet |
| On foot | The body steps, climbs, vaults, slips and swims at the speeds and limits real bodies have |
| Vehicles | Acceleration, braking, cornering and ride match instrumented tests of the real car (VH3) |
| Things you can hit | Bins, cones, signs and chairs have their real weight and fall as footage shows |
| Hinges and machines | Doors, gates, lifts, couplings and spans move on joints and carry what stands on them |
| Damage | A hit leaves the mark its speed and place would leave: dents, broken lamps, broken glass |
| People struck | A body falls within its joints' limits, and gets up or does not |
| Soft things | Flags, awnings, wires, branches, coats and hair move with the one wind |
| Water | Anything dropped in floats or sinks by its density; hulls ride at their draught |
| What contact throws up | Dust, spray, sparks and glass come from the contact that made them |
| Everywhere the same | Two players see the same crash; a replay repeats it to the bit |
| Cost | The player's step inside 0.5 ms at the median and 2 ms at worst (cited, the vehicle document) |

#### Real-world references

All are candidate sources (law 2). Each is checked for licence and coverage,
and approved by the owner, before anything is downloaded (decision C2).

| For | Candidate source | Gives |
| --- | --- | --- |
| Tyre grip by pavement, dry and wet | State highway skid-test methods and published pavement-friction guides | Friction per surface and speed |
| Whole-car behaviour | Makers' specification sheets and published instrumented road tests (the vehicle document already uses both) | Mass, gearing, 0 to 60 mph, 70 to 0 mph, skidpad g |
| A car's mass distribution | The federal road-safety agency's measured inertial-parameter tables (public domain) | Centre-of-mass height, moments of inertia |
| Crashes | The same agency's public crash-test reports and films | Crush distance, peak deceleration, what breaks at what speed |
| Shoe grip | Published slip-resistance measurements for walkway surfaces, dry and wet | Friction per floor and pavement |
| The body | The public anthropometric survey (segment lengths and masses); public joint range-of-motion tables | Capsule size, ragdoll masses and limits |
| How people move | Published walking, running and stair-speed studies; the crossing speed in the standards table | Speeds, accelerations, turn rates |
| Stairs, ramps, kerbs | The accessibility standards and the city's standard plans | Riser, tread, slope and kerb heights to test against |
| Street objects | Makers' data sheets; the federal highway agency's breakaway criteria for sign and light supports | Mass per kind; the force at which a post lets go |
| Materials | Public engineering handbooks for wood, rock, soil and metals | Density and bounce |
| Hulls and floating | Published hull-form tables; makers' draught and displacement | Draught and drag |
| Wind on things | Station observations (SK3); published drag figures for flags, signs and bodies | Force by wind speed |
| Cloth and hair | An open set of measured fabric parameters, if one exists under a usable licence | Stiffness and damping. None is identified yet; the step stops and says so if none is found |
| Gravity | The international gravity formula | The value at a latitude and a height |
| How things fall and break | Openly licensed footage of low-speed impacts, approved file by file | The look to match, beside a matched capture |

#### Today: the world as physics sees it (read at `887c7f54`)

| | Today | Where |
| --- | --- | --- |
| Library | Rapier 0.36.1 with its determinism feature. One crate uses it, and the server steps the same crate | `eo-player/Cargo.toml:21` |
| Step | Fixed at 1/60 s with 4 solver iterations. A blend between the two newest steps exists behind a setting | `eo-player/src/tuning.rs:7`, `eo-player/src/tuning.rs:11`, `eo-player/src/player.rs:252` |
| Gravity | 9.80665 m/s². The harbour holds its own 9.81 | `eo-player/src/tuning.rs:9`, `eo-player/src/harbour.rs:40` |
| Solid | Terrain as a heightfield sampled every 4 m; each building as a prism over its footprint; street surfaces; decks and barriers; tunnel bores; lifts; the hand-built places | `eo-player/src/world.rs`, `eo-player/src/tuning.rs:67` |
| Not solid | Every tree and every street prop. No collider is built for either | A search of the workspace |
| Bodies moved by force | The player's car, the bicycle, unmoored boats, a struck pedestrian as one capsule, dogs | `eo-player/src/vehicle.rs:470`, `eo-player/src/bicycle.rs:349`, `eo-player/src/harbour.rs:602`, `eo-player/src/people_contact.rs:493`, `eo-player/src/dog_contact.rs:562` |
| Traffic | Bodies moved by position. The contact code gives a car near the player its mass and forces (cited, the audit: within 96 m) | `eo-player/src/traffic.rs:108` |
| The walker | The library's character controller: a capsule 1.80 m tall and 0.70 m wide that steps up 0.30 m, climbs 45° and slides from 50° | `eo-player/src/tuning.rs:17-23` |
| Fast bodies | Continuous collision on the car, the bicycle, struck people, dogs and unmoored boats | `eo-player/src/vehicle.rs:472` |
| Joints | None. Doors and lifts are colliders moved by code | No line in `eo-player/src` names a joint |
| Ragdolls, breakable things, debris | None | A search of the workspace; the audit |
| Timing | The bench has no line for the physics step or for collision streaming | Cited, the audit |
| Server | Bicycles, boats and swimming are local only. The server has been measured with one player | Cited, the audit |

What exists is worth keeping. Twenty-six test files cover crests, kerb
steps, stacked floors, tunnels, bridges, high-speed impacts, swimming and
boats. The sedan reaches 60 mph in 8.08 s against a measured 8.9 s, and
stops from 70 mph in 51.67 m against a measured 54.86 m (cited,
[VEHICLE-PHYSICS.md](VEHICLE-PHYSICS.md)).

#### Today: numbers with no measured source (read; PH0's first rows)

| Value | Where | Its source today |
| --- | --- | --- |
| Walk 1.6 m/s, run 5.6, sprint 7.4; jump 2.7 m/s | `eo-player/src/tuning.rs:48-56` | Carried over from the earlier browser game |
| Ground grip 0.85; building grip 0.7 | `eo-player/src/tuning.rs:69-71` | The same. One value for every ground, dry or wet |
| A person: 75 kg at full size, grip 0.32 | `eo-player/src/people_contact.rs:506-507` | None stated |
| A car body: grip 0.4, bounce 0.05 | `eo-player/src/vehicle.rs:488-489` | None stated |
| A bicycle: grip 0.90 | `eo-player/src/bicycle.rs:358` | None stated |
| A dog: grip 0.55, bounce 0.06 | `eo-player/src/dog_contact.rs:30-32` | Described in a comment, not cited |
| A hull's waterplane fill | `eo-player/src/harbour.rs:41` | Marked "INFERRED" in the code |
| A car's weight split, centre of mass, inertias, spring rates, tyre coefficients and drag area | [VEHICLE-PHYSICS.md](VEHICLE-PHYSICS.md) | That document calls them estimates. Mass, power, torque and gearing are the makers' figures |

Two more findings go into the ledger:

- The tuning file's header says a test compares every value with its
  source (`eo-player/src/tuning.rs:1-4`). No such test file exists in the
  crate at this commit. If the pin comes back, it points at a measurement,
  not at the earlier game (decision G1).
- The capsule is 1.80 m tall. A person's default height in the people code
  is 1.78 or 1.66 m (`eo-agents/src/human_dna.rs:2478`). PH3 fits the
  capsule to the body drawn.

#### The steps

| Step | Delivers | Switch | Proof |
| --- | --- | --- | --- |
| **PH0** | Truth tools: the motion ledger, the proving ground, a telemetry trace, the energy and repeat checks | None (tests and a sandbox stage) | Every proving-ground test prints measured against expected; the ledger lists every row |
| **PH1** | The complete collision world | `--no-prop-colliders`, `--no-plant-colliders` | Pass-through and invisible-wall counts from a citywide sweep; the same colliders on client and server |
| **PH2** | Grip, bounce and weight from the material | `--no-surface-grip` | Slide angle and stopping distance per material, dry and wet, against cited figures |
| **PH3** | The body on foot | `--no-mantle` | A scripted course over 10 real obstacles; speeds inside the cited ranges |
| **PH4** | A measured step | Bench only | Step and streaming times per bench path, for the first time |
| **PH5** | Things that move when hit | `--dynamic-props` | Each kind reacts as its footage shows; the step inside its line with 200 awake bodies |
| **PH6** | Joints and moving supports | `--physics-joints` | A pendulum's period within 1 % (proposal); a rider carried by a lift and a deck with no slip; repeats hold |
| **PH7** | Impacts and damage | `--vehicle-damage` | A barrier hit at 30 km/h beside footage of one; crush and deceleration against a public crash report |
| **PH8** | People when struck | `--injury-fx` | Limbs inside their limits in 50 strikes |
| **PH9** | Soft things | Per kind | A wind clip in which flags, wires, branches and coats agree; cost per path |
| **PH10** | Water | `--no-water-bodies` | Draught in the float tank against the maker's figure; the marine tests on the dedicated server |
| **PH11** | The same everywhere | None | A state hash equal on the reference machines; the server tick inside its line at 64 and 256 players |
| **PH12** | What contact throws up | `--contact-fx` | Each effect beside footage; a test that a contact emits its effect; cost per path |

**PH0. Truth tools (no change in motion).**

1. **The motion ledger.** A tracked table of every constant with no
   measured source, and of every motion that does not come from force and
   contact: file, value, what it stands for, its source or "none", the
   measurement that replaces it, status. Each one carries a marker comment;
   a test fails on a marker with no row or a row with no marker. The two
   tables above are its first rows.
2. **The proving ground**, a sandbox stage of standard tests. Each has an
   answer known from first principles or from a cited measurement:
   - a tilting plane: a block slides at the angle whose tangent is the
     grip;
   - a drop tower: the fall time from the height, the bounce from the
     material;
   - a braking lane per surface, dry and wet: stopping distance from
     50 km/h, and from 70 mph to match the road tests;
   - a skidpad circle 300 ft across, the road tests' own;
   - kerbs, stairs and ramps at the standards' dimensions;
   - a pendulum and a hinged door: period and swing;
   - a float tank: draught by density;
   - a wind lane: the angle of a flag and the push on a sign by wind speed;
   - a stack of boxes that must stand for 60 s (proposal);
   - a thin wall met at speed: nothing passes through.

   Every test runs headless under `cargo test` and prints measured against
   expected.
3. **A telemetry trace** per body: speed, acceleration in g, slip, contact
   impulses and energy, as a file and as an overlay, so a run can be laid
   beside a real test's trace.
4. **The energy check:** in a closed test energy never rises, and a
   collision conserves momentum within a stated tolerance.
5. **The repeat check:** the same inputs twice give the same state hash.
   PH11 extends it across machines.

**PH1. The complete collision world.**

1. **Props** from their records: a collider per kind (PR9), built by the
   factory that draws it.
2. **Plants:** trunks solid and crowns soft (V10, the vegetation decision
   VO11).
3. **Buildings:** roof forms, overhangs, stoops, steps and awnings from the
   building factory (BU3, BU5), in place of the flat-topped prism.
4. **Interiors** through door portals (IN2), and stacked floors (IN8).
5. **Ground:** the heightfield's 4 m spacing is kept only where the ground
   is smooth. Kerbs, steps, walls and rock come from their meshes through
   the one ground (TE1).
6. **One cook:** colliders are cooked with the tile by the same code on the
   client and the server, and their digest is in the handshake.
7. **The camera** collides (CA6).
8. **The inclusion test** (EN6) covers collision: every draw path has a
   collider or a recorded reason for having none, such as grass and litter.
9. **The sweep,** which is the proof. A capsule and a car-sized box are
   cast along seeded paths over the walkable and drivable network. It
   counts every drawn solid thing that was passed through and every
   collider with nothing drawn. Both counts go on the floor page (QA7) and
   only fall.

**PH2. Grip, bounce and weight from the material.**

1. **The material record** (SU5) carries friction for a tyre and for a
   shoe, dry and wet, with bounce and density, each with its source.
2. **Every collider face has a material** from the surface map (TE3) and
   the street surface (ST8): asphalt, concrete, paint, steel covers and
   rails, cobbles, brick, wood, grass, sand, gravel.
3. **Wetness is per surface** from SK5, with the depth of standing water
   where the street holds it.
4. **Weight:** a dynamic thing's mass is its maker's figure, or its volume
   times its material's density.
5. **The ledger's rows close one by one.** Each constant is replaced by its
   measured value in its own change, with its proving-ground number before
   and after.
6. **Tram rails and painted stripes** become surfaces of their own.

**PH3. The body on foot.**

1. **The capsule** is fitted to the body drawn, person by person.
2. **Speeds, accelerations and turn rates** from the published studies. The
   player and the street's people draw from the same ranges (LF3).
3. **Stairs** at their real riser and tread, with feet on treads (CH4).
   **Steep streets** at their surveyed grade, with a slower climb and a
   braced descent.
4. **Obstacles:** mantling low walls and planters, vaulting rails, ledges
   and ladders; pushing and being pushed; slipping on wet steep ground.
5. **Water:** entry and exit (WA4).
6. **A fall** is physics. What it does to the player is the game's
   decision (E1).

**PH4. A measured step.**

1. **Timers** for the physics step, for collision streaming and for the
   cook of a tile's colliders, in the bench and in PF2's instruments.
2. **The line:** 0.5 ms at the median and 2 ms at worst for the player's
   step (cited). The server's tick gets its own line in PF1.
3. **Counts beside the times:** bodies awake, contacts, colliders resident.
4. **A soak:** ten minutes of scripted driving and walking (proposal) with
   no not-a-number, no body leaving the world and no pass-through.

**PH5. Things that move when hit.**

1. **The kinds:** bins, cones, barriers, signs on breakaway posts, café
   chairs, news boxes, scooters and parked bicycles, as sleeping bodies
   that wake on contact.
2. **Mass and breaking force** per kind from the cited figures.
3. **A level chain for motion:** full simulation near the player, sleep
   beyond it, and nothing simulated where nobody is.
4. **The server owns** what can block a lane or hurt someone. The rest is
   local (decision G5).
5. **What stays moved** is the world's memory (ON3): a knocked bin lies
   where it fell until the rule that resets it.

**PH6. Joints and moving supports.**

1. **Hinges:** doors and gates with closers, garage arms, swinging signs,
   lamp arms, chains.
2. **Moving supports:** lift cabs, escalators, moving walks and movable
   bridge spans as bodies with a true velocity, so a rider is carried by
   contact and never placed.
3. **Couplings:** trailers, articulated buses and streetcars (VH6).
4. **The step rate** and the iteration count rise only if the pendulum and
   coupling tests need it, at the cost PH4 measures (decision G6).

**PH7. Impacts and damage.**

1. **Vehicle damage in its visible form:** dents by impulse and place,
   inside limits set per panel; broken lamps and glass; a bumper that
   hangs.
2. **Debris** that falls, settles and sleeps.
3. **Speeds after a crash** follow from momentum and the measured bounce of
   a car body.
4. **Handling changes with damage** only where a cited source says how.
5. **One impulse:** sound (AU4), the camera and the controller (GA2) read
   the same number.
6. Large-scale destruction of buildings is not in this plan (decisions A1
   and G3).

**PH8. People when struck.**

1. **An active ragdoll:** segment masses from the anthropometric survey and
   joint limits from the range-of-motion tables.
2. **Recovery:** a blend back to the clip when the body gets up.
3. It stays under the existing injury switch. What is shown is the owner's
   decision.

**PH9. Soft things.**

1. **The cheap form first:** flags, awnings, wires, branches (V8), coats
   and hair (CH6) moved by the one wind field (SK6), so that they agree in
   direction and gust.
2. **Simulated cloth and rope** for the nearest few, if the line allows.
3. **Wind pushes bodies too.** The car's drag is already relative to the
   wind; a cyclist and a high-sided van on the bridge feel a gust.

**PH10. Water.**

1. **Buoyancy and drag** for any dynamic body from its submerged volume and
   the water's density, in place of constants per boat.
2. **One gravity:** the harbour's own constant goes.
3. **Tide and current** from WA2 move what floats.
4. **Wakes and splashes** (WA6).
5. **The server** runs bicycles, boats and swimming.

**PH11. The same everywhere.**

1. **A state hash** equal across processor architectures.
2. **Origins that rebase** in whole tiles (EN10), so precision is the same
   far from the first place.
3. **Prediction error, measured:** the gap between a client's guess and
   the server's answer in an impact, on reconnection and under packet loss.
4. **A soak** with 64 and 256 simulated players.
5. **Gravity is a field of the place pack** (decision G2).

**PH12. What contact throws up.**

1. **One contact event** carries the two materials, the impulse and the
   slip. Sound (AU4), effects and damage all read it.
2. **Effects by cause:** dust from tyres and feet on dry dirt and sand;
   spray from a wet road by speed and water depth; sparks from steel on
   stone; glass from a broken pane; leaves and litter lifted by a passing
   car; splashes (WA6); tyre marks that stay and fade (SU4).
3. **Nothing is spawned by a script or a timer.**
4. **Effects are lit by the scene** and are seen by its light like anything
   else (law 1, LI3).

#### Where the rest of physics lives

| Topic | Step |
| --- | --- |
| Tyres, wheel speed, suspension, drivetrain | VH3 |
| Bicycles, motorcycles, boats | VH7 |
| Trains and their couplings | VH6, PH6 |
| Feet and hands on the world | CH4 |
| Cloth and hair on a person | CH6 |
| Animals | CH9, LF8 |
| Wakes and the liquid solver | WA6 |
| The wind | SK6 |
| Plants that sway, bend and block | V8, V10 |
| The sound of contact | AU4 |
| Feel in the hand | GA2 |
| The camera | CA6 |
| Precision far from the origin | EN10 |
| The server's step | LF9 |

#### Cost

The player's step keeps its line of 0.5 ms at the median and 2 ms at worst
(cited). Proposals, settled in PF1: 200 awake bodies fit inside that line;
contact effects take 0.2 ms of the cars-and-props line; the server's tick
gets a line of its own from PH4's first numbers.

**It will feel different first.** With measured speeds and grip the game
may feel slower and less forgiving than today. How far play departs from
the measured body and the measured car is a recorded choice (decision G4),
not a hidden constant.

**Earth-ready because** colliders come from the same records and factories
as the drawn thing, and grip, weight and gravity are data. A new place is
solid, and behaves, the moment it is drawn.

### 5.16 LF: life

**The bar.** At any corner and hour the number of people and cars, and
what they are doing, is what a person who knows the city expects. People
wait and cross with the signal; cars give way; nothing loops within thirty
seconds.

**Real-world references.** The California rules of the road and signal
standards, through the standards table; the city's published traffic and
pedestrian counts by place and hour (candidate source); the state's
highway counts (two corridors use them already); shop hours by trade;
timetables; observed footage of the corridor's crossings for behaviour.

**Today (read and cited).**

- A deterministic 60 Hz simulation on workers, the same on any thread
  count.
- Around the player: a pool of 42 cars, about 32 times the hour's footfall
  within 120 m; 40 walkers within 55 m by default, up to 400 within 150 m
  with a switch. A corridor layer carries car-following to the horizon on
  long roads.
- Signals follow the state's phase plans and stop rules follow its vehicle
  code. Walkers follow footway lines with a sideways shift to avoid each
  other.
- The hourly demand is a 24-value table ported from the browser game with
  no cited source.
- Incidents, emergencies, parking manoeuvres and residents' daily routines
  exist and are off by default.
- The traffic lab replays and audits behaviour; three of its nine templates
  pass at one seed.

| Step | What | Switch | Proof |
| --- | --- | --- | --- |
| **LF1** Rules, sourced and complete | Every road-rule value through the standards handle (EN8); the traffic lab's templates and gates all pass | Existing lab switches | Zero illegal red entries, starts outside the walk phase, overlaps and lane violations over 90 s per tile, citywide |
| **LF2** Demand from counts | Cars and walkers per place and hour from published counts, with the table's source recorded; boundary flows for the corridors | `--no-counted-demand` | Counts at sampled corners inside the published range by hour |
| **LF3** People who behave | The crossing: waiting, crossing with the signal, late runners, groups, dogs on leads, people with prams and chairs using the ramps; walking speeds by the measured spread | `--no-crossing-behaviour` | The crossing card and a 30 s clip beside footage |
| **LF4** A larger bubble | More bodies further out, by level: full agents near, lighter ones in the middle distance, counts and lights far, with no pop between | `--crowd` | A plaza and an avenue at 300 m; cost per path |
| **LF5** A city's day | Shops open and close by trade; deliveries, street cleaning and bin days by the city's schedules; the commute; the night | `--npc-life` | An hour-by-hour board of one block |
| **LF6** Things that happen | Incidents and emergency vehicles; crowds react to sirens and horns; rain empties the benches | `--incidents` | Event clips; determinism holds |
| **LF7** Transit riders | People wait at stops, board and leave (VH6) | With `--transit` | Stop occupancy by hour |
| **LF8** Animals | Habitats and flocks for pigeons, crows and gulls; dogs with their walkers | `--pigeons`, `--crows` | Counts against open observation records by habitat |
| **LF9** The same on the server | Authoritative regions with the same step; every layer above on client and server | None | Client and server agree to the bit with each layer on |

**Earth-ready because** rules come from the jurisdiction's rulebook, demand
from counts or, where none exist, from land use and road class.

### 5.17 AU: sound

This stream had no plan. Today's sound has never been listened to as a
whole.

**The bar.** With eyes shut a player knows where they are: the street, the
hour, the weather, the surface under their feet, what is behind the wall. A
sound is as loud as the real thing at that distance.

**Real-world references.** Field recordings with known place, time,
microphone and licence; the owner's own recordings in the city are the
cleanest source (decision F5); published sound levels for streets, vehicles
and machines; room acoustics by size and material. A generated sound is
not a reference, and several of today's generated effects may not be
distributed as files.

**Today (read).**

- A custom mixer: 384 emitters, the 64 most audible mixed, resampling, a
  low-pass, pan, Doppler and a limiter.
- 245 clips from two open sets (165 CC0, 80 CC BY), chosen by an automatic
  screen; the manifest says nobody has listened to them yet.
- Footsteps fire from a distance counter, not from the animation, and only
  concrete, asphalt and gravel are ever chosen of seven surfaces.
- The car's sound invents its own five-speed gearbox; it does not read the
  physics' gear or engine speed. No suspension, kerb, surface or impact
  reaches the sound. A crash plays a car-door clip.
- The bicycle and the boat are silent. Streetcars are sounds placed along
  lines with nothing drawn.
- No occlusion, no reverb, no binaural option. A car radio plays streams.

| Step | What | Switch | Proof |
| --- | --- | --- | --- |
| **AU1** One sound scene | Every emitter is a record with a level in real units at one metre; the listener and the shared geometry (contract 16); positions relative to the eye | `--no-sound-scene` | A level meter in the debug view: a street reads what a street reads |
| **AU2** The bank, listened to | Every clip heard and kept, fixed or replaced; missing roles recorded or sourced (impacts, wood and metal steps, bicycle, boat, streetcar, cable car bell and cable, fog signals, sea lions) | None | A listening sheet per clip; no role plays a stand-in |
| **AU3** Sound from the material | Footsteps and tyres by the material record (SU5) and by the animation's foot contact; wet versions | `--no-surface-sound` | All seven surfaces reachable; a walk across five surfaces, blind |
| **AU4** Sound from physics | Engine speed, gear, load, slip, suspension, kerb strikes and impacts from the physics step; impacts by impulse and the two materials | `--no-physics-audio` | A test that a physics event produces its sound; the invented gearbox deleted |
| **AU5** Propagation | Occlusion and openings from the traced scene; reverb from the space around the listener (street canyon, tunnel, garage, room, open park); door portals carry sound (IN2) | `--no-sound-propagation` | A/B clips: a siren around a corner, a voice through a doorway |
| **AU6** The place's own sounds | Beds by place, hour and weather from the weather record and LF: wind in specific trees, rain on specific surfaces, the strait's fog signals when the fog field says fog, gulls and sea lions by habitat | `--no-ambience` | Recognition, blind, of five places by people who know the city |
| **AU7** Voices | Crowd murmur by density; short spoken lines in the near ring; languages by district from open census tables | `--audio-cues` | A listening round |
| **AU8** Music | The radio's licences cleared or its streams made optional; an adaptive score only if the owner wants one (decision E1) | `--no-music` | Licence list |
| **AU9** The mix | Loudness targets, priorities, a binaural option for headphones; sound in every packaged build | Per item | A blind listening check with five people |

**Earth-ready because** sound reads the same records, materials and
geometry as the picture, and a region's ambience palette is pack data.

### 5.18 CA: camera and image

**The bar.** The image is what a good camera would record there: one
exposure per frame, stable from frame to frame, sharp where a lens is
sharp, with no shimmer, crawl or ghost.

**The owner's rule for this stream (2026-12-08): always measure tone
mapping against the actual world.** Any change to the display curve, the
exposure, the metering, the grade, bloom or a lift carries a measurement
in the same change. It shows where sunlit ground, open shade, tree shade,
a room and a night street land on the display, beside the real values
(5.9's table) and beside plain-processed photographs with their exposure
data. A change with no such table is not reviewed. The image chain is
never tuned by eye, or toward another renderer's look. The tool is CA7.

**Real-world references.** Photographs with their exposure data; a colour
chart; lens data for field of view and depth of field; footage for motion
blur and for how a camera adapts when it walks from sun into shade.

**Today (read and cited).** An AgX display transform; temporal
anti-aliasing with a polish pass; sharpening, depth of field, motion blur
and bloom behind switches; metering that lifts (5.9); a photo mode; no
stability number; the chase camera is rigid; the gate's cards are specified
at 2560 x 1440 and the bench runs at 1920 x 1080.

**The first measurement** (trunk `887c7f54`, play's look, 2026-12-08; by
hand, since CA7 is not built). A display value is a patch's median after
sRGB is decoded to linear light. "Sky" is the clean blue sky in the same
frame. Values are compared inside one frame only.

*The real side.* Six openly licensed photographs of the city's streets,
fetched again from Wikimedia Commons on the owner's word and checked
against Commons' digests. They are kept outside the repository with
their source list.

| Photograph | Author, licence | Taken | Exposure (EV100) |
| --- | --- | --- | --- |
| A, Mission Street from 3rd Street | DimiTalen, CC0 | 2011-08-01 12:06 | 13.6 |
| B, Mission Street at 30th Street | Pi.1415926535, CC BY-SA 4.0 | 2026-04-30 10:36 | 14.7 |
| C, Valencia Street at 18th Street | Pi.1415926535, CC BY-SA 4.0 | 2025-06-27 12:36 | 13.8 |
| F, Lawton Street at 7th Avenue | Pi.1415926535, CC BY-SA 4.0 | 2026-04-09 16:29 | 14.2 |
| G, 10th Avenue at Quintara Street, in fog | Pi.1415926535, CC BY-SA 3.0 | 2020-03-05 11:44 | 13.0 |
| J, Market Street's lanes | nickfalbo, CC BY-SA 2.0 | 2014-10-24 14:22 | 14.0 |

Their exposure data gives absolute levels, good to about half a stop
(the camera's response is taken as linear near middle grey). Sunlit
asphalt is 2,700 to 4,900 cd/m², an albedo of 0.09 to 0.17 under a
standard clear sky. Asphalt in a building's shade is 350 to 470 cd/m²,
which is 8,500 to 11,400 lux falling on it. A sidewalk in tree shade
gets about 3 % of open ground's light. All three agree with 5.9's table.

*Three matched views:* the game at the photograph's place, date and hour.
The game's sun is within 0.2° in height and 1° in bearing of the real
sun in all three.

| Measure | Real | Game | Reading |
| --- | --- | --- | --- |
| The light on open flat ground, sun and sky over sky alone (the renderer's own record against the standard clear-sky model at the same sun heights) | 6.2 to 7.1 | 6.1 to 7.3 | Matches |
| A: asphalt in a building's shade over the sky | 0.11 to 0.15 | 0.035 to 0.044 | 1.6 to 1.7 stops too dark |
| A: that shade, blue over red | 1.15 to 1.46 | 1.35 to 1.53 | Matches |
| B: sunlit asphalt over the sky | 0.51 to 0.74 | 0.65 | Matches |
| B: sunlit sidewalk over the sky | 1.02 | 0.98 | Matches |
| B: sunlit sidewalk over sunlit asphalt | 1.4 to 2.0 | 1.5 | Matches |
| C: sunlit asphalt over the sky | 0.68 to 0.73 | 0.65 | Matches |
| C: tree shade over the same surface in sun | 0.15 on the lane's paint; about 0.07 on the sidewalk (across two photographs). The phone lifts its shadows | 0.031 | 1.2 to 2.3 stops too dark |
| The sky's Oklab chroma on a day with cumulus or cirrus (A, B) | 0.086 to 0.090 | 0.044 to 0.046 | Half as blue |
| The sky's chroma on a cloudless day (C) | 0.112 | 0.084 | Paler |
| Where the sky lands on the display | 0.35 to 0.47 | 0.26 to 0.57 | The meter wanders about a stop either way against the cameras |
| Sunlit asphalt, blue over red | 0.97 to 0.99 | 0.79 to 0.91 | Warmer than real |
| C: the green lane's paint, blue over red | 0.78 | 5.86 | A blue-green where the real paint is a yellow-green. A material fault, not tone (ST) |

*Two unmatched views* (clear, 13:00, day 150), captured before the
photographs were back.

| Measure | Game | Real | Reading |
| --- | --- | --- | --- |
| Sunlit asphalt over the sky, a surface lot | 0.76 to 0.82 | 0.51 to 0.74 | At the top of the real range or just above it |
| Ground in a freeway deck's shadow over the sunlit ground beside it | 1/32 (5.0 stops under) | No matched photograph | Not judged. The matched shade is too dark, so this is likely too dark as well |
| That shade, blue over red | 2.55 | 1.15 to 1.46 in a canyon; 3.0 to 3.35 in tree shade under a cloudless sky | Inside what photographs show |
| The deck's underside over the ground beneath it | 13.6 times brighter, and warm (blue over red 0.68) | None | For LI4 to explain |
| A garage's interior | Not measured | 7.5 to 13 stops under the sun (5.9) | The card's eye fell inside a building, and the capture tool refused it |

What the run says:

1. **The sunlit side is right.** The light on open ground matches the
   clear-sky model, and sunlit asphalt and sidewalk land where the
   photographs put them against the sky.
2. **Shade is too dark on the display,** by 1.2 to 2.3 stops, both in a
   street canyon and under a tree. Its colour is right. A lift is not the
   answer (law 1): either light is missing in the shade, or the curve's
   toe is steeper than a camera's.
3. **The sky is too pale** on any day with cloud in it, and still paler
   than real on a cloudless one (SK1, SK2).
4. **The meter wanders** about a stop either way against real cameras
   (CA1).

What it cannot say:

- **Light and curve are not told apart,** so finding 2 is not yet LI's or
  CA's. The view that drew the scene's own luminance is still in the
  shader (`eo-render/src/look_cine_camera.wgsl:883-893`), but nothing
  turns it on: `eo-render/src/cine_post.rs:369` writes zero into its
  slot (read again at `6b4db4c8`, 2026-12-09). Reconnecting it is CA0.
- **Phones lift their own shadows.** B, C and F carry the phone's local
  tone mapping. A and J come from cameras with a plain response. So a
  finding about shade counts only from plain cameras: A and J now, and
  CA8's photographs next.
- **No real colour chart was in any frame,** so the colours above are
  ratios between surfaces whose true reflectance is not known. CA8 puts
  a chart of known reflectance in the real scene and in the game.
- **The poses are close, not exact.** B's heading was read from shadows
  and street signs, and the frames differ in shape from the photographs.

The frames, patch boxes and readings are kept as the capture rounds
`tone-vs-world-1208` and `tone-vs-world-1208b`.

| Step | What | Switch | Proof |
| --- | --- | --- | --- |
| **CA0** Light apart from curve | The first piece of CA7, needed before any tone or shade change. The scene-light view is reconnected behind a switch, and the capture tool writes, beside each frame, the scene's linear light before the meter, the lens and the curve, with the exposure used. Every patch is then read twice: as light in the scene (in cd/m², through the lux probe, TL6) and as a value on the display | `--scene-light-capture` | Finding 2 is assigned: the shade-to-sun ratio in the scene against the real one (5.9's table, plain photographs, CA8) says whether light is missing (LI4) or the curve's toe is too steep (CA). The capture with the switch off is unchanged, pixel for pixel |
| **CA1** One camera | With LI2: metered exposure, adaptation over seconds as an eye and a camera adapt, one display transform, white balance from the light. Photo mode is the same camera with manual controls | `--no-one-camera` | Match-a-photograph boards at the photograph's exposure data; CA8's real chart test passes |
| **CA2** A stability number | A still-camera frame-difference measure per card, reported with every capture; blue noise over time for every sampled effect; filtered normals so highlights do not sparkle; thin wires and leaves without crawl | Per item | The number falls on every card; a 10 s still clip per card |
| **CA3** Motion | Motion vectors for everything that moves, wind-blown leaves and water included; motion blur from the shutter the exposure implies | `--motion-blur` | Clips judged, not stills; no ghost behind a moving car |
| **CA4** The lens | Depth of field from focal length and aperture; bloom and glare only from real bright sources at their real brightness; distortion and fringing in photo mode only | Per item | A night lamp card: glare size against a photograph's |
| **CA5** Output | The gate build's resolution and display; an HDR output path is to verify in the wgpu version in use; no upscaling in `hyper`, by the owner's rule | None | The cards at the gate's resolution with their bench |
| **CA6** The player's cameras | Collision so the camera never enters a wall; eye height at true scale; chase cameras with lag and look-ahead (the vocabulary plan's F2); comfort settings | `--no-chase-spring` | A matched drive clip; frame-rate independent at 30 and 144 fps |
| **CA7** The tone measurement | One command per card: the display values of sunlit ground, shade, sky and any room or night patch, their ratios, and the same patches from the matched photograph (TL2). CA0's scene capture and the lux probe (TL6) give the scene side, so the light and the curve are told apart | None: a tool | Its table rides with every change to the image chain. A planted lift is caught |
| **CA8** The real chart | A standard 24-patch colour chart with published reflectance data, and a grey card, photographed in the city by a camera that saves raw files: in sun, in a building's shade, in tree shade and in fog, with the place, time, heading and exposure recorded (decision F5). The raw files are developed plainly: linear, a fixed daylight balance, no curve and no local tone mapping. The game places the same chart, with materials from the published reflectance, at the same place, date, time and heading, and captures it scene-referred (CA0) and on the display. Three readings: the chart's white patch in shade over the same patch in sun, against the photograph (the light, with no surface guessed); every patch over the white patch in Oklab, against the photograph (the light's colour and the materials); the six grey steps and the saturated patches on the display, against the plainly developed photograph at the same exposure (the curve and colour saturation) | None: a test | The table per lighting case, with the first round's numbers as the baseline. Proposed marks, replaced by measured ones after that round: the shade-to-sun ratio within a quarter stop, a mean patch difference under 0.04 in Oklab, every grey step within a quarter stop on the display, and saturated patches keeping at least 0.85 of their chroma (the virtual chart test's mark) |

### 5.19 GA: the game

**The bar.** A new player knows what to do in the first minute, finds
something worth doing in the first hour, and has a reason to come back.
The controls never lose an input.

**Today (cited, the vocabulary audit of 2026-12-05).** The world is far
ahead of the game. `--play` draws no HUD although the compass, radar and
prompt plate exist. A Jump tap is lost on a drawn frame with no simulation
step. No gamepad is read. Several settings do nothing. There is no goal,
no progress and no saved game beyond settings.

The steps are the game lane of
[GAME-VOCAB-PLAN.md](GAME-VOCAB-PLAN.md), kept under their ids there.

| Step | What (its ids) | Proof |
| --- | --- | --- |
| **GA1** Fix and measure | Its P0.1 to P0.9: latch inputs; wire or hide dead settings; a crash log; skipped tests say so; timers on every pass; a soak mode; a bisect wrapper | A tap always jumps at 144 fps; every visible setting has a reader |
| **GA2** Feel | Its F1 to F13: render interpolation, chase camera, shake with a comfort setting, jump assists, gamepad with rumble, impact feedback, foot placement, momentum, teleport fades, interaction by what the camera faces, mantling | A frame-step capture or a measured curve per item |
| **GA3** The HUD in play | Its N1 to N8: compass, radar, street and district line; prompts on the plate; waypoints along the street graph; places of interest from data; a first-minute guide; dashboard read-outs; scale, safe area, remapping, colour-blind palettes, a string table | A scripted tour shows one correct prompt at each interaction |
| **GA4** A loop | Its L1 to L9: a journal of districts, landmarks and viewpoints that persists; photographs tagged by place and time; discoveries; optional timed routes; ambient life turned on one system at a time; a day's rhythm | Quit and relaunch keeps every entry; play-test numbers |
| **GA5** A life | With the platform's stages 3 to 5: a home, work, money, trade, on the real clock (shops are open when they are open) | The platform plan's day-of-trade test |
| **GA6** Play tests | Five new players, twenty minutes each, one form, silent observation; opt-in telemetry after a privacy review | Time to first vehicle, to first landmark; the form's scores |

What the game is, one page, is the owner's to write or approve (decision
E1). GA4 and GA5 are two answers; this plan recommends GA4 first because it
needs nothing that is not already in the world.

### 5.20 ON: online, persistence and the platform

**The bar.** A stranger makes an account, plays for an hour in a world that
remembers them, buys from another player's shop, and reports a problem,
with no help from the project.

**Today (read and cited).** An authoritative 60 Hz server with prediction;
512 m regions; interest by distance; nothing persists; accounts are
development tokens; the recorded server benches have one player; CI runs no
test. The platform plan and the venue pack format are drafts in another
worktree.

| Step | What | Proof |
| --- | --- | --- |
| **ON1** Venue packs | The platform plan's stage 1. The same work as IN1 | IN1's |
| **ON2** Many venues | Stage 2: many packs inside a parcel budget | Venues in one district inside the frame and memory lines |
| **ON3** A world that remembers | Stage 3: parcels, an append-only command log, an overlay store; a player's position, journal and vehicles persist | State survives a server restart; a crash between write and rename loses nothing |
| **ON4** One command set, three front ends | Stage 4: in-game build mode, a command-line pack tool and an agent tool server all issue the same commands | The same build made three ways gives the same log |
| **ON5** Scripts, ledger, stock | Stage 5: server-side sandboxed scripts, money and goods | A day of trade balances to the cent and survives a restart |
| **ON6** Other people's assets | Stage 6: creators bring models through the same checks as ours (digest, licence, budget) | A creator's pack loads or is refused with a reason |
| **ON7** Opening up | Stage 7: the public platform | The platform plan's gate |
| **ON8** Safety nets | Tests in CI on every pull request for the crates that need no GPU; fuzzing of the packet decoders; property tests of the delta encoding; a documented lock order; convergence after a 5 s link cut (the vocabulary plan's H1 to H8) | CI green on `main`; an hour of fuzzing with no panic |
| **ON9** Real accounts | Authentication, plausibility checks, flood and forgery tests | The forged-packet suite |
| **ON10** A hosted world | Hosting, load tests at 64 and 256 players, cells on an object store with a delivery network (the planet plan's hosting decision) | Tick time and bandwidth per player at each count |
| **ON11** Care | Reports of abuse handled; moderation of user content; privacy | A report reaches a person and is closed |

### 5.21 TL: tools

An engine is half tools. There is no editor today, and this plan does not
build a general one. It builds the tools this world needs.

| Step | What | Proof |
| --- | --- | --- |
| **TL1** The reference library | For each scene card, each stream and each kind of thing: real photographs and recordings with place, date, time, camera, processing and licence. Images stay outside the repository with a versioned backup; a tracked index holds URL, author, licence and capture data. The index records which images come from cameras with plain processing | An index entry for every card and every step that changes a look |
| **TL2** Match a photograph | Give the capture tool a library entry; it sets place, date and time, the sun follows by ephemeris (after LI1), and it writes a side-by-side with numbers: brightness percentiles by region, sun-to-shade ratio, shadow direction and length, colour in a uniform space | One command per card; the numbers in the report |
| **TL3** The reference tracer | The two-bounce path tracer grown into an offline mode that traces diffuse and glossy paths, every emitter and many bounces until a still frame converges. Never a play feature | It converges on the scene cards; it passes the dark room and the furnace test; it agrees with Blender's path tracer on the three-way test's scenes (QA14) |
| **TL4** The offline rig | A look-development scene (spheres, a grey card, a chart, neutral and golden-hour light) in the game, and a path-tracer turntable per asset class in Blender | A board per asset class before any shader work |
| **TL5** A sandbox and an inspector | A stage that loads any model, pack or single factory output (a sandbox map switch exists on a branch); an inspect mode: point at a thing and read its record, source, material, six registrations, level and cost | Any drawn thing answers "what are you and where did you come from" |
| **TL6** Views | Luminance in cd/m², a lux probe, light terms in isolation, texel density, overdraw, level-of-detail colours, collision, the traced scene, wetness, age, sound levels | Each view on a key in debug builds |
| **TL7** The capture line | A queue across machines; manifests with GPU and driver; mismatched pairs refused; the capture log checked for panics and unsettled props before a pair is judged | No pair is judged from a bad capture |
| **TL8** Regression | Nightly scene cards against the last accepted set, with masks and tolerance stated; a bisect wrapper over the fingerprint tests and one bench path | A planted regression is found |
| **TL9** The factory bench | Run one factory on one record and get a turntable, its six registrations, its cook time and its bytes, beside its references | The unit of look work becomes one command |
| **TL10** Pack tools | The venue pack tool; a place pack validator; the layer manifest checker | Bad packs are refused with a reason |
| **TL11** The agents' rule | The reference rule is in the contributor guide and the session file (written, not yet on `origin/main`). The place rule (law 3) joins it when the lint exists; the registration rule (law 5) when the inclusion test exists | Every agent session reads them at start |

### 5.22 PF: performance and technical integrity

**The bar.** The whole frame under 10 ms at 1920 x 1080, at the median, the
95th percentile and the worst frame, on every bench path; the full look at
about 10 ms by the owner's rule, with no resolution, tier or feature cut;
no fighting surfaces, pops, seams or shimmer.

**Today (cited, README, idle Apple M-series machine, medians in ms).**

| Path | `medium` | `high` | `hyper` |
| --- | ---: | ---: | ---: |
| `street_walk` | 3.9 | 6.0 | 7.9 |
| `city_overview` | 10.9 | 15.1 | 20.0 |
| `drive` | 3.8 | 6.0 | 7.7 |
| `rain_street_walk` | 4.8 | 7.7 | 9.9 |
| `fog_elevated_sweep` | 5.7 | 8.3 | 10.8 |
| `night_kit_street` | 4.2 | 6.7 | 9.0 |

- About 4.8 ms of `city_overview` is the CPU encoding draw calls, because
  Metal has no indirect-count draw.
- The drive's worst frame breaks 10 ms in most runs (a known failing test).
- A feature compiled into a shared shader once doubled the default frame
  while every capture stayed pixel-equal.
- The street, planet and vegetation plans each claim part of the same
  2.0 ms static-world line, and the vegetation plan would re-cut three
  other lines.
- Fighting surfaces are counted: 8 to 9 pairs on the joins test's 728
  tiles.

| Step | What | Proof |
| --- | --- | --- |
| **PF1** One budget table | Frame lines per stream and per tier, signed by the owner, replacing the competing claims; a line for vegetation, for the light field and for reflections | The bench prints each stream against its line |
| **PF2** Instruments | A GPU timer on every pass; hitches per minute; the 99th percentile; a 20-minute soak; overdraw, state changes and allocations per frame | Pass times sum to the frame within 5 % |
| **PF3** The draw-encoding cost | Fewer draws on the far city: merged cells, instancing, cluster culling in compute | `city_overview` under 10 ms at `medium`, pixel-equal |
| **PF4** Pixel-equal speedups | Small-object and occlusion culling for props and plants; quantised vertices; level chains by a mesh simplifier; cluster culling for dense fronts and trees. These pay for the look steps | Matched captures equal; ms and bytes saved per path |
| **PF5** Worst frames | The encoder allocation, the count-emulation recoveries, first-use shader compiles (EN13) | `--check-max` passes on the drive |
| **PF6** Memory | A video-memory budget; texture streaming (SU2); residency caps (EN14). The city uses 4.36 GB of GPU memory against a planned 3.5 GB line for a mid-range machine (cited) | Steady memory inside the line on the minimum machine |
| **PF7** Load | First window in about 15 s and buildings in about 4 minutes today (cited); a target after measurement | Time to a playable street, cold and warm |
| **PF8** Integrity numbers | Fighting-surface pairs, level hand-over error, the stability number (CA2), seam steps, each tracked citywide | Each number only falls |
| **PF9** The failing tests | Each fixed, none loosened; the README's count and the contributor guide's count made to agree | Zero known failing tests |
| **PF10** The default-cost guard | Every merge reports the no-switch default against `main` on alternating runs on a quiet machine | No merge moves the default frame unknowingly |

### 5.23 QA: proof

| Step | What | Proof |
| --- | --- | --- |
| **QA1** The gate build | One named preset, resolution and machine list (decision D1); the eight cards recaptured with it and a quiet bench beside them | The first card set that carries frame times, resolution and counts |
| **QA2** The panel | At least five independent people (decision A3) | Names and a schedule |
| **QA3** A baseline round | The first human round on the native build. It will fail; it calibrates everything after it | Scores per dimension on record |
| **QA4** The machine critics, calibrated | The machine panel scores the same cards; its error against people is recorded per dimension | An error bar on every later machine score |
| **QA5** The reality test | Part 1's procedure, written down and run: the three sets of frames, the fair-showing rules, the answer form with its line on what gave the frame away, the tally | A baseline run on the gate's eight cards in M0, then every round |
| **QA6** Random cards | A sampler that draws poses by seed from the walkable network at eye height, so nobody picks the views | From M2 the gate runs on these |
| **QA7** The floor, citywide | One page of integrity numbers for the whole city: the geometry gate's counts, doors and floors, stand-ins, missing registrations, open ledger rows, place-lint count | Every number tracked weekly |
| **QA8** The head-to-head | Private, tallies only (decision A4) | Tallies at M1 and M3 |
| **QA9** Evidence, every week | One page for the owner: captures, side-by-sides, numbers, the decisions waiting | The owner's hour |
| **QA10** The step ledger | One tracked table, generated where it can be: every step id, its rung on the proof ladder, the commit, the path of its evidence bundle, who confirmed it and when. The status pages read it | Every step has a rung; none says "done" |
| **QA11** The independent check | A session that did not build the step runs its bundle again from a clean clone and in the packaged build, then hunts for the fault: each switch both ways, the edge of the area, a second place, a cold cache. Its verdict moves the rung; the builder's does not | A planted half-built step is caught |
| **QA12** The effect test | For every switch in the registry (EN12): a matched on and off pair on the card it names. It fails if nothing differs, or if anything differs with the switch off. The build prints its fallback and coverage counters and each capture gathers them. It runs nightly through the capture queue, oldest check first; a new switch is tested in its own change | A census of every inert switch and every stand-in; both lists only shrink |
| **QA13** The tell list | Every reason a judge gave for picking out a game frame, counted and ranked, per round. The weekly page (QA9) carries the top ten and how each has moved. Look work is ordered by it | The first list, from the baseline run. A tell closes only when a later round stops naming it |
| **QA14** The three-way test | Part 1's procedure: the test scenes built once in an open format and loaded by this engine, by Blender's path tracer and, in private, by the leading real-time engine; the measures and their tolerances fixed before the first run; one table per round, per measure | A baseline table against the known answers and Blender's path tracer. A planted error, a lifted shadow, is caught |

### 5.24 RL: release, law and business

| Step | What | Proof |
| --- | --- | --- |
| **RL1** The build people download is the build that was judged | Sound, people and street furniture in the package or fetched on first run; signed for Windows and macOS | A fresh machine reaches the gate build's frame |
| **RL2** A licence audit | Every shipped and optional set: scanned materials, avatars and motions (one set is attribution-required), sound clips (80 are attribution-required), generated assets and their terms, the owner-only effects that may not be distributed | A table with no unknown |
| **RL3** Share-alike map data | A legal review of what share-alike means for cooked cells (the planet plan's O6), before any cooked map data ships beyond today's | Counsel's written answer |
| **RL4** A real city | Counsel on shop names, public art, transit marks and private homes. Until then lettering stays generic and no owner data is exposed | Counsel's written answer |
| **RL5** Timetables | One operator's feed licence is revocable and cannot be sublicensed: transit runs from it only with permission or from a feed whose terms allow it | Terms on file per operator |
| **RL6** Outside contributions | A contributor agreement before outside merges (the code is Apache-2.0 since 2026-12-01) | The agreement in the repository |
| **RL7** Crash reports and support | Crashes report themselves with consent; a way to file a problem | A forced crash arrives |
| **RL8** Credits on screen | Generated per cell from the records (DA8) | The credits match what is in view |
| **RL9** Price and store | The owner's | A page |

---

## 6. Milestones

| | Name | Ends when | Clock (estimate, low confidence) |
| --- | --- | --- | --- |
| M0 | Solid ground | One trunk, the truth tools, the engine's first readiness steps, the floor measured, the gate build named, a first human round held | 3 to 5 weeks |
| M1 | One corridor passes | People pass the Ferry Building corridor at the gate twice, lit by its sources only, inside the frame budget | 4 to 7 months |
| M2 | Three districts | The gate passes on random cards in three unlike districts; the Golden Gate clip passes beside real footage; a first playable day | 3 to 5 months more |
| M3 | The whole city | The gate passes on random citywide cards; transit runs; the loop and a persistent world work | 6 to 12 months more |
| M4 | Open doors | Early access: signed builds, accounts, a hosted world, creators | 3 to 6 months more |
| M5 | Past the city | The Bay Area ring, then a second city from global data | Its engine steps start in M0 |

### M0: solid ground

| Area | Steps |
| --- | --- |
| Trunk | A recorded verdict for every open pull request and branch (decision D9); each session's uncommitted work on its own branch; the main checkout equal to `origin/main` |
| Truth | LI0 (ledger, `--true-dark`, dark room), LI8's parade and the asset matrix as counted reports, QA14's test scenes, PH0 (motion ledger, proving ground), TL1 (the first index: eight cards), TL3 started, CA0, CA8's first shoot and table, TL2 and CA7 after LI1 |
| The real sky | LI1: one clock, the real sun, moon and stars |
| Engine readiness | EN1, EN3 (the pack's first fields), EN4 and EN6 as counted reports, EN11's prune rule, EN12, DA1 |
| Live | EN17 as a counted report; EN19 (live shaders), EN21 (resume) and EN24's first sections (the clock and sun, shadows, the camera, the cost), which speed every loop; EN25 (the map) and EN26 begun with shader modules and pipelines |
| The floor | TE1 and ST1 begun; PF9; GA1; ON8's CI job; PF2 |
| Measure | V0 with its four experiments; PF1 signed; PH4; QA7's page |
| Proof | QA1, QA2, QA3, QA4; QA5's baseline run and QA13's first list; QA10, and QA12 begun on the switches play sets |
| Planning | The owner's game brief (E1); the decisions of section 10 marked "M0" |

Done when:

- No open pull request or branch lacks a recorded verdict.
- The ledger lists every row with a size, and `--true-dark` boards of the
  eight cards sit beside real photographs.
- The shade finding is assigned to light or to the curve (CA0), and the
  real chart's first table is on record (CA8).
- The sun test passes against a published ephemeris at San Francisco and
  the test places.
- The place-lint count, the registration gaps and the geometry gate's
  counts are known and tracked.
- A human round is on record, and the machine panel's error against it is
  known per dimension.
- The reality test has a baseline score from people, and the first tell
  list is on record.
- CI runs tests. Free disk stays above 200 GB through a full round
  (proposal).
- Every step of this plan has a rung in the step ledger, and the first
  census of inert switches and stand-ins is on record.
- Every proving-ground test prints its number, pass or fail.

### M1: one corridor passes

The place is the gate's own: the Ferry Building and the Embarcadero, 150 to
250 m, walkable. Every factory is proven here.

| Dimension (floor) | What must be true in the corridor | Steps |
| --- | --- | --- |
| Street and road (4.0) | Real lanes, parking, bike lanes and medians from the new core; each junction one area; kerbs, gutters, drains, driveway cuts; the promenade's own paving; the surface line's two tracks on Market Street; colour and wear matched to photographs | ST1, ST3, ST4, ST7, ST8, ST9, SU1 to SU4 |
| Architecture and materials (4.0) | The Ferry Building and the fronts on the cards built with real depth; kit fronts beside them hold at arm's length; walls aged and matte; shop fronts with depth behind the glass; no pop on the walk | BU1 to BU8, BU10, IN7, PR3 to PR7 |
| Lighting and atmosphere (4.0) | Light is counted once and only from sources. Shade is as dark as in the photographs and carries the colour of what the light left. Trees shade the ground. At night the street is lit by its lamps, shop fronts and cars | LI2 to LI8, SK1, SK2, CA1, V2a |
| Water and weather (3.5) | The bay meets the quay and its pilings with no gap, at the tide's level; on the wet-street card wetness reads; rain repeats | WA2, WA4, WA5, SK5 |
| Character grounding (4.0) | Feet land on kerbs and slopes; a contact shadow follows; the camera stays out of walls; walking, stopping and turning blend | CH1, CH3, CH4, CH7, CA6 |
| NPC and traffic life (3.5) | People wait and cross with the signal and cars give way; no two neighbours match; a streetcar runs; no loop in thirty seconds | LF1, LF3, CH2, VH4, VH5, VH6 |
| Composition and place (4.0) | The Bay Bridge, the clock tower, the far city and the hills are where a photograph has them; nothing reads as generated | BU10, BU11, TE8, EN2 |
| Technical integrity (4.0) | No fighting surfaces, pops, seams or shimmer; the traversal clip crosses a tile boundary clean; every corridor path inside the gate build's budget | PF3 to PF5, PF8, CA2 |

Alongside, in their own lanes: the corridor's plants (V1, V2b, V3, V4 wave
0, V7); feel and the HUD (GA2, GA3); one interior, the Ferry Building's
ground floor (IN1, IN2, IN6); the corridor's sound (AU1 to AU6); venue
packs (ON1, ON2); engine readiness (EN2, EN5, EN7 to EN10); live work
the side panel and the prompt line (EN18, EN20, EN22 to EN24, with TL5 and
ON4); the change graph finished, shaders by module and values as data
(EN26 to EN28); the corridor
made solid, with its surfaces' grip and the body on foot (PH1 to PH3).

Done when:

- Two consecutive human rounds pass the gate after a clean-build
  recapture.
- The gate build holds its budget on the corridor's paths at the median,
  the 95th percentile and the worst frame on each reference machine.
- No open ledger row applies in the corridor, or each is a deviation the
  owner approved by name.
- Every step landed passes the second-place test, and the corridor's draw
  paths have no registration gap.
- Every step landed stands at its target rung, confirmed by a session
  that did not build it.
- The reality test has been run on the corridor and recorded; the mark
  is one game frame in three taken for a photograph. The tell list is
  shorter than M0's.
- The head-to-head has been run in private and its tallies recorded.
- The three-way test (QA14) has been run and its table recorded, the
  engine's half in private.

Passing M1 allows one sentence: this corridor is at the bar. It is not a
claim about the game.

### M2: three districts

Three places unlike the corridor and unlike each other: a district of row
houses (the Outer Sunset block the stucco work measures, or the Victorian
rows of Liberty Hill, where the lidar pilot ran); the downtown canyon; a
wild place (the Golden Gate bluff or Lands End, where the clip is shot).
From here the cards are random (QA6).

Steps: BU4 for every type in those districts, BU9, BU12; TE3 to TE5, TE9;
V2c, V4 wave 1, V5, V6, V8; ST5, ST6, ST10; IN4, IN5; SK3, SK4, SK6; WA1,
WA3, WA8; PH1 to PH5, PH12; LF2, LF4, LF5; AU7, AU9; GA4; ON3; DA2, DA5 and a
first DA7 run.

Done when people pass the gate on random cards in each district; one game
frame in two is taken for a photograph in the reality test on random
views there (proposal); the Golden Gate clip passes the moving reality
test beside real footage; and five of five new players finish a first
day unaided (proposal).

### M3: the whole city

The factories run over all of San Francisco. The middle and far city hold
from a hill and from the air. Every transit line has its stops and its
vehicles. Interiors exist by class. The world remembers what players do.

Steps: BU11; ST11; V8b, V9, V10; VH6 for every line, VH7 to VH9; IN4 and
IN5 citywide, IN8; ON4, ON5; PH6 to PH11; LF6 to LF9; PF6, PF7; DA7 for
every stream; GA5.

Done when people pass the gate on 40 random citywide cards with no
critical artifact (proposal); a two-hour scripted traversal by foot, car
and train has no crash and no frame over twice the budget (proposal);
memory, load and disk are inside their lines on the minimum machine; a day
of trade balances to the cent across a restart; and the hide-the-survey
report exists for every stream. The reality test meets its pass mark on
random citywide views, and the three-way test meets its marks
(proposals).

### M4: open doors

RL1 to RL9; ON6, ON7, ON9 to ON11; EN15; GA6 at scale. Done when a stranger
can download the game, make an account, play for an hour, buy from another
player's shop and report a problem, with no help from the project.

From here the reality test runs on players' own screenshots. The end goal
is claimed when it passes there, and not before. That may lie past M4.

### M5: past the city

EN16; ST12; V11 to V13; the global floor of DA6 beyond the city; snow, ice
and rivers through SK and WA. The gate for leaving San Francisco is the
hide-the-survey test, for every stream: if global data cannot draw a
believable San Francisco, it cannot draw a city nobody surveyed.

---

## 7. Budgets

**The frame at 10 ms** (cited, README):

| Line | ms |
| --- | ---: |
| Static world culling | 0.2 |
| Static world draw (buildings, terrain, streets) | 2.0 |
| Cars and props | 0.6 |
| Skinned people | 0.8 |
| Sun shadows | 1.5 |
| Sky, atmosphere, water | 0.6 |
| Post-processing | 1.5 |
| Interface | 0.2 |
| Render thread: encode, submit, uploads | 0.9 |
| Main thread on the critical path | 0.5 |
| Reserve | 1.0 |

**New claims on it, all proposals:** vegetation 1.3 ms at `medium` and 2.5
at `high`; the light field 1.3 (cache and gather); reflections 1.0; the
traced scene's upkeep 0.3; ground light 0.15; surfaces 0.3. Together they
are more than the reserve several times over, and `hyper` already runs 7.7
to 20.0 ms.

So the order is fixed by arithmetic: **the pixel-equal savings of PF3 to
PF5 come before the look steps become defaults.** Until then each look
step lands opt-in, is judged in the gate build, and reports its distance
from the 10 ms rule. Decision D1 says which line the gate build itself is
judged against on the way.

**Memory** (cited, the planet plan's proposals): on a mid-range machine
with 16 GB of memory and 8 GB of video memory, 3.5 GB GPU, 3 GB CPU, 1 GB
for workers. Today the city alone uses 4.36 GB of GPU memory; 4K sets, the
traced scene and the light field add to it. SU2's streaming and EN14's
lines are what make this fit.

**Disk** (cited, the same): a development cache of 300 GB; a player
install of at most 20 GB; a player cache of 40 GB by default.

**Network:** the per-client budget in force is 96 kB/s (cited, the
vocabulary plan).

**The machine:** captures share two slots on one computer at about five
minutes a card, so at most two look lanes capture at once, and a bench
runs alone. This, not the number of sessions, sets the pace (decision D5).

---

## 8. Order and lanes

Lanes touch different files and can run side by side. No two lanes merge a
default in the same week: a default's A/B must have one cause.

| Lane | Streams | Starts with | Meets the others at |
| --- | --- | --- | --- |
| Truth and light | LI, SK, CA, TL1 to TL4 | LI0, LI1 | LI3 needs proxies from PR, VG, CH, VH |
| Surfaces | SU | SU1 | SU4 reads LI1's sun path |
| Engine readiness | EN, DA | EN1, EN3, DA1 | EN2 moves every stored position once; announce the window |
| Live, panel and prompt | EN17 to EN28 | EN17, EN19, EN24, EN25 | EN20 needs EN11; EN22 needs TL5 and ON4; EN24's rows come from EN12 and EN28; EN27 builds on EN13 |
| Streets and ground | ST, TE | ST1 with TE1 | ST10 feeds VG and PR |
| Buildings and interiors | BU, IN | BU2 | BU6 and IN7 need LI7 |
| Vegetation | VG (its own six lanes) | V0 | V1 rides EN2's window; V2a is LI5's |
| Physics | PH | PH0, PH4 | PH1 needs records from PR, VG and BU; PH2 needs SU5 |
| Things and life | PR, VH, CH, LF, AU | PR1 | After the world, by the owner's ranking |
| Game and online | GA, ON | GA1, ON8 | Shares almost no file with the look |
| Proof | QA, PF, TL5 to TL9 | QA1, QA10, PF1, PF2 | Every lane reports through it |

How a round runs, unchanged from the loop in use: a brief per track; the
track builds behind a switch from its references; matched captures; a blind
critic for the track; accepted tracks integrate on one merge train with a
frame-cost check on a quiet machine; a panel scores the whole; the next
briefs are written. Two rounds with no real gain stop a track and send it
back to diagnosis, one level of structure down.

Inside the owner's standing order (the world before people and cars), the
tell list (QA13) ranks the look work: the tell the judges name most often
is worked first.

What stops:

- New citywide look features before the corridor passes.
- A new switch with no date for its promotion or removal.
- A look tuned toward a generated image, or by eye with no reference named.
- A bench on a loaded machine, and a visual claim from a test count.
- A constant added to make something brighter.

---

## 9. Risks

- **The end goal and the frame.** By the owner's decision (A5) a
  screenshot that is hard to tell from real life is asked of the live
  frame, at about 10 ms. Whether both hold together is not known. Each
  week the tell list and the frame table show the gap, and photo mode
  shows what the same scene reaches with more time.
- **Claim 9 may fail.** The leading engine is the work of a very large
  team over many years. This engine's edges are narrow: one kind of
  world, a real sun, measured inputs, and no light added by hand. The
  first three-way table shows the gap per measure, and the work follows
  it.
- **It gets darker first.** Honest light with bounce not yet in reads
  darker than today, and the first boards may look worse to a quick eye.
  The judge is the plain photograph at a known exposure.
- **The frame.** The look that approaches the bar runs at 12 to 20 ms
  today, the owner's rule is about 10 ms with no cuts, and the plan adds
  cost. If PF3 to PF5 do not find the room, the full look stays opt-in.
- **Ray queries are Metal-only and experimental in wgpu,** and the lit
  shaders are near the Metal compiler's limits. New light work goes in
  deferred and compute passes; other platforms need verifying (EN15).
- **M3 is the real bet.** Nobody has shown a city generated from data
  holding this bar on random corners. The fallback is honest and smaller:
  the bar holds in named districts and the rest of the city holds the
  floor.
- **The lost builders.** Until DA2, the core city files cannot be
  corrected at the source, only patched downstream.
- **Reference supply.** Dated, plain-processed, openly licensed
  photographs of a given corner may not exist. Then the reference is the
  same kind of place, the report says so, or the owner's own camera
  supplies it (decision F5).
- **Work in flight collides.** Eight open pull requests and several
  sessions edit the same shaders; one of them overlaps the light lane
  almost entirely.
- **Rework hidden in today's content.** Every week of content built on the
  fixed frame, the San Francisco loaders and the California-only handle
  adds to what EN1 to EN9 must convert. That is why they are in M0 and M1.
- **Claim 3 may not be winnable in every category.** Characters and
  authored set pieces are where a studio of thousands leads by most. The
  plan aims to win the world categories and treats the rest as parity.
- **The machine critics may be wrong.** They have never been checked
  against people. M0 checks them.
- **One machine, one owner.** Rounds queue behind one GPU and decisions
  behind one person.
- **Scope.** A top-bar look, an engine, a game, a platform and a planet
  are five large projects. The defence is the order: truth tools and
  readiness first, the look in one place, the floor everywhere, the game
  and platform in their own lanes.
- **Live work can skip the proof.** A change made in seconds skips what
  makes the loop slow: references, matched captures, a quiet bench. So a
  draft stays a draft until EN23's proof, a look with no reference is
  marked an estimate, and the live path's own cost is timed (PF2).
- **A prompt runs commands.** The agent acts only through the command
  set, with no shell and no file access from the game. Every command is
  logged and can be undone.
- **The law of a real place and of open data,** before anything is sold.
- **The bar moves.** The target title will be patched and followed. The
  real place does not move.

---

## 10. Decisions needed from the owner

Marked **M0** where the first month waits on the answer. Marked
**Decided**, with its date, where the owner has answered.

**A. The goal and its proof**

| # | Decision | Recommendation |
| --- | --- | --- |
| A1 | **M0.** The end goal and the nine claims, their pass marks (the reality test's and the three-way test's among them), and what is left out (a story campaign, licensed music, famous voices, consoles, large-scale destruction) | As written |
| A2 | **M0.** Depth before breadth: no look work goes citywide until the corridor passes. Truth tools, engine readiness, the floor and measurement are exempt | Yes |
| A3 | **M0.** The human panel: who, paid or not, how often | Recruit eight so five can always sit; pay them; photographers, environment artists and people who know the city |
| A4 | The private head-to-head: people or machine critics only | Machine critics steer; people sit one private round at M1 and one at M3, tallies only |
| A5 | **Decided 2026-12-08: the live frame.** What the end goal is tested on: the live frame the player sees, or a photo mode that may spend longer on one image | The live frame is the claim. Photo mode is scored on its own line, as a step on the way |
| A6 | The three-way test's engine half (claim 9): it needs the engine's licence read, a copy installed and the test scenes built in it | Yes, in private, tallies only, at M1 and M3. Until then the known answers and Blender's path tracer are the referees |

**B. Light**

| # | Decision | Recommendation |
| --- | --- | --- |
| B1 | **M0.** Is the live San Francisco clock play's default? It means night when it is night there | Yes, with the time keys kept as an override |
| B2 | **M0.** May the camera lift shade inside one frame (local exposure, the sunlit meter's give-back, the 2.5 EV meter lift)? | No. One exposure per frame, adapting over time; see the boards first |
| B3 | How dark is an unlit place at night? | Physical: moon, stars and sky glow only, so a park at new moon is close to black |
| B4 | Devices without ray queries | The full look on ray-query devices now; cooked light for the rest later |
| B5 | Frame lines for the light field and reflections (5.9) | As proposed, measured per step, settled in PF1 |
| B6 | Weather: today's seeded climate, or live observations | Keep the seeded climate; live as a later opt-in |
| B7 | **M0.** The reference library: a standing approval for named open sources, and a tracked index of URLs and licences | Yes to both; images stay outside the repository |
| B8 | **M0.** The uncommitted `--ref-lookdev` garage pass and its global light gains | Hold them out of defaults; judge again against real photographs only |
| B9 | Texture memory budget | Set after SU2's coverage table |
| B10 | **M0.** Start order | LI0, TL1 and LI1 now; surfaces in a second session |
| B11 | **M0.** The tests that require a floor of light ("never black", an unlit card at 14 of 255) | Approve replacing each with a test of the real term, one by one, as its step lands |
| B12 | **M0.** Generated images as look targets | No longer; real photographs and measurements only (law 2) |
| B13 | An asset that fails the parade (LI8): it has a light of its own, light baked into its textures, or no shadow | It stays for now, listed as a defect with a date. No new asset enters the game without a passing row |

**C. The world and its data**

| # | Decision | Recommendation |
| --- | --- | --- |
| C1 | The global sources the planet and vegetation plans name | Approve; first download San Francisco's tiles only |
| C2 | **M0.** The candidate sources this plan names (historic measured drawings, body measurements, registration counts, tide and buoy records, soundings, city standard plans, traffic counts) | Approve the public-domain ones as a standing list; each other one by name |
| C3 | The lost builders: rebuild, or keep the files as fixtures | Rebuild, in DA2's order |
| C4 | The ownership rulings of appendix A (ground and rock to TE; everything alive to VG; lanes to the street core) | As written |
| C5 | The next places | The Bay Area ring as the data pilot; a left-hand and a European city as layout tests only |
| C6 | Where generated assets are allowed, per class | Restate per class; label every one; never a reference |
| C7 | Real business names and private homes | Generic lettering and no owner data until counsel answers |

**D. The engine and the frame**

| # | Decision | Recommendation |
| --- | --- | --- |
| D1 | **M0.** The gate build and the line it is judged against. The rule is `hyper` at about 10 ms with no cuts; `hyper` runs 7.7 to 20.0 ms today | Name play's look as the gate build. Judge the look at 16.6 ms on the way, with the distance to 10 ms printed. Nothing becomes a default outside the 10 ms rule |
| D2 | **M0.** One signed budget table in place of the competing claims (PF1) | Yes |
| D3 | New crates: the planet module's crate, the plant layer's crate, a crate for San Francisco's place modules | Yes to all three |
| D4 | New dependencies, each a stop-and-ask: a gamepad library, a polygon library for the street core, a time-zone source | Gamepad yes; polygon per the street plan; the time-zone rule as a small table in the pack, with no crate |
| D5 | **M0.** Machines: a second capture and bench machine, a Windows reference machine, storage | Buy or rent both in M0 |
| D6 | Platforms | Windows and macOS for M4; Linux once someone tests it |
| D7 | **M0.** The cache: a standing prune rule | Keep the newest three code versions; prune the rest without asking each time |
| D8 | How merges are approved | The owner's word for defaults and anything visible; a weekly sign-off for changes that are off by default and pass their checks |
| D9 | **M0.** The open pull requests | Merge #90 first (it speeds every loop). Judge #88, #93 and #67 against the laws under `--true-dark` before building on them. Each of the others on its own evidence |
| D10 | Who may prompt, and where | The owner, in development builds, from M1. Creators through the platform once ON6's checks exist. The game never gives the agent a shell |
| D11 | Which agent answers prompts, where it runs, and what it may send off the machine | The owner picks the agent. It gets the prompt, the record ids at the crosshair and a small copy of the frame. Nothing else leaves the machine unless the owner's setting allows it |
| D12 | What is live in the shipped game | Settings, the clock and the weather live for players; live shaders, records and prompts in development builds and, later, for creators |
| D13 | What the side panel shows players | In development builds, everything. For players, the settings menu's rows plus the clock and the weather; the rest for creators once ON6's checks exist |

**E. The game and the platform**

| # | Decision | Recommendation |
| --- | --- | --- |
| E1 | **M0.** The game, on one page: the first ten minutes, the first hour, the tenth hour; whether there is a score | Exploration first (go somewhere, see it, record it), then a life in the real city on the real clock |
| E2 | The HUD in play | Minimal by default; the full HUD a setting |
| E3 | Which ambient systems are on in play | One at a time; the bench decides whether each fits |
| E4 | Gamepad and rumble now, or later | Now |
| E5 | The platform plan's nine decisions | Answer with ON1 |

**F. People, machines and law**

| # | Decision | Recommendation |
| --- | --- | --- |
| F1 | People: one owner with agent sessions, or more | One experienced art lead with the final say on the look; from M2 a part-time test lead |
| F2 | Counsel: a real city, share-alike map data, the timetable licence, generated assets | Engage during M2, before anything is sold |
| F3 | A contributor agreement | Before the first outside merge |
| F4 | Hosting and cloud cooking | With ON10 and V13 |
| F5 | **M0.** The owner's own captures: dated, plain-processed photographs with a colour chart, and field recordings, of the corridor and the eight cards. CA8 needs a standard 24-patch chart, a grey card and a camera that saves raw files | Yes: one shoot list from TL1. It is the cleanest reference and the cleanest licence |

**G. Physics**

| # | Decision | Recommendation |
| --- | --- | --- |
| G1 | **M0.** The physics constants carried over from the earlier browser game, and any test that pins them | Approve replacing each with its measured value and a test against that measurement, one at a time, as its step lands |
| G2 | Gravity | One value, from the place pack: the standard value by default, the formula's local value where a place sets it. Nothing else may hold a gravity constant |
| G3 | How far damage goes | Vehicles dent and lose lamps and glass; small street objects break away; buildings, trees and the ground do not break (A1) |
| G4 | May play depart from measured motion: a faster run, a higher jump, a more forgiving tyre? | Measured by default. Each assist is a named setting and an approved row in the motion ledger |
| G5 | What the server owns | Anything that can block a lane or hurt someone. Debris, cloth, leaves and effects are local and are not sent |
| G6 | The step: 60 Hz with 4 iterations, or more | Keep it until a proving-ground test fails for that reason; then the smallest change that passes, at PH4's measured cost |
| G7 | **M0.** The proof ladder (part 2) as the only meaning of "done", written into the contributor guide's completion report | Yes |

**V. Vegetation** (the vegetation plan's VO1 to VO23, by their ids). The
ones its first step waits on: **VO3** the review panel and the gate
addendum; **VO4** the base line and which branches are sources; **VO5** the
data sources; **VO14** pushing the branches that exist on one disk;
**VO15** the cache prune (D7 here). The rest: VO1 the new crate (D3); VO2
the frame line (D1, D2); VO6 the share-alike review (F2); VO7 cloud cooking
(F4); VO8 the three photograph buckets; VO9 the species ladder and palette
caps; VO10 real leaves to 20 m at `high` and 12 m at `medium`; VO11 trunks
solid and crowns soft; VO12 the real date at the place (B1); VO13 the Bay
Area pilot (C5); VO16 no rule-made street plants without a standards
table; VO17 measured crowns as the park default; VO18 to VO23 as that plan
recommends. **VO24** (new here; **decided 2026-12-08: yes**): a private
frame-by-frame study of the praised title's footage, for method only.
Done once on its stills and trailers (5.12). Nothing of it enters a
file, and the photograph stays the look target.

---

## 11. The first thirty days

Week 1:

- The verdict table for every pull request and branch; #90 merged on the
  owner's word; the prune rule applied.
- The gate build named; the eight cards recaptured with a quiet bench.
- LI0 begun: the ledger's rows sized with a capture pair each;
  `--true-dark`.
- CA0: the scene-light view reconnected and the scene capture written,
  so the shade finding is assigned to light or to the curve.
- TL1 begun: the index for the eight cards; the owner's shoot list (F5).
- EN1; DA1; EN12; the CI test job; GA1's input fixes.
- EN25: the first generated map of the repository, with the shader
  modules and the pipelines that use them.
- PH0 begun: the motion ledger's first rows, and the tilting plane, the
  drop tower and the braking lane.
- QA10: the step ledger, with every step at its true rung.
- The owner answers the decisions marked M0 and starts recruiting the
  panel.

Week 2:

- LI1: one clock, the real sun, moon and stars, tested against an
  ephemeris; live mode behind a switch until B1.
- The baseline human round; the machine panel checked against it. The
  same sitting runs the reality test on the eight cards and gives the
  first tell list.
- `--true-dark` boards of the eight cards beside real photographs.
- CA8's first shoot: the chart and grey card in sun, a building's shade
  and tree shade on one clear day, raw; the chart in the game at the
  same places and times; the first table.
- LI8's parade and the asset matrix as counted reports, boats and
  vehicles first.
- EN3's first fields (place, time zone, date leave the code); EN4 and EN6
  as counted reports; EN17's live census.
- V0's baseline and the leaf-cost experiment; PF2's timers, with PH4's.
- QA12's first census: the switches play sets, each toggled on its card.

Weeks 3 and 4:

- The geometry gate citywide with TE1; each failure fixed or recorded.
- TL3: the reference tracer converging on the cards, and checked against
  Blender's path tracer on QA14's test scenes; TL2 on LI1.
- SU1: one surface model and its validator. BU2: the building record.
- #88 judged under `--true-dark` against the tracer: what of it LI4 and
  LI6 keep.
- PF1 signed; the corridor's first round briefed, structure only: the
  street cross-section, the Ferry Building audit, shade under trees, the
  first grown plane.
- VX4's first round: the wide view chosen and its photograph approved;
  stands, shade and ground for the cells in view.
- The game brief agreed; ON1 begun.

**The next deliverable** is the M0 page: the verdict table for the trunk,
the ledger with its boards, the sun test, the reference index, the gate
build's first cards with their bench, the tracked floor numbers, and the
record of the baseline human round, with the reality test's first score
and the first tell list. With it the project knows what it has, how
honest its light is, how it runs, and how far it is from the end goal by
a person's eye.

## 12. Status and handoff

Updated 2026-12-09, from the checked status of every stream (a second
pass re-read each claim against its branch, logs and captures, and
corrected it). This part is the repository's copy of the live state. It
is written so that any agent can take over or continue from it alone.

What a reader should know first:

- **Nothing is merged, pushed or a default.** Every switch below is
  opt-in on an unmerged branch, unless a line says otherwise. The
  visual gate's verdict is still **REJECT**.
- **No human round has been held.** Every score here comes from machine
  critics. Only people can say a frame was taken for real (rung 8).
- **No frame cost has been measured on any branch.** The bench bot
  runs only on pushed pull requests, and nothing is pushed.
- **Rung 2 is shown on its counter half only.** Rung 2 asks for the
  switch in the EN12 registry, and that registry exists only on the
  unmerged `engine/proof`. Every rung 2 or higher below rests on a
  counter in a play capture (the loop's counter convention). On the
  ladder's letter, almost no step anywhere stands above rung 1.
- **Pairs do not repeat.** The crowd's clock is not drained before a
  capture, so people and cars move between two runs of one binary. No
  stream can yet show "off equals the frame before" wherever people
  are in frame.

### 12.1 How to pick up the work

**Start here.** On the owner's machine (these files are private and
never copied into the repository):

1. Run `python3 ~/Code/earth/engine-loop/tools/handoff.py`. It
   regenerates `~/Code/earth/engine-loop/HANDOFF.md` from the loop's
   journal: every track's commits, rounds, scores, blockers, the critics'
   full notes and the command that resumes the loop.
2. Read `~/Code/earth/engine-loop/HANDOFF.md`. It names the target
   title's frames by path; those paths, frames and the title's name never
   enter the repository.
3. Read `~/Code/earth/engine-loop/status/<stream>.md` for the stream you
   take over (light, surfaces, sky, buildings, props, people, vehicles,
   camera, game, proof, streets, vegetation, water, physics). Each is the
   checked status: rung claimed and shown per step, evidence paths,
   next tasks with their proof, blockers, decisions, and the corrections
   the checking pass made. `status/data/<stream>.json` holds each
   round's raw record.
4. For the two separate sessions, read their own living plans first:
   `~/Code/earth/streets-ground-evidence/PLAN.md` (streets, ground and
   collision) and `~/Code/earth/vegetation-fix-evidence/HANDOFF.md`
   (vegetation).

**The loop's layout**, under `~/Code/earth/engine-loop/`:

| Path | What |
| --- | --- |
| `base/` | Worktree on `engine/base`, cut at `46b37bbc` (= `origin/main` on 2026-12-09) |
| `wt/<track>/` | One worktree per track on branch `engine/<track>`, with `wt/<track>.env` (source it before `cargo` or `eo-app`) and a private data cache `cache/<track>/` |
| `rounds/r<N>/<track>/` | A round's evidence: captures, logs, counters, measures, and the blind pairs with their sealed key |
| `qa/` | The rung-7 verifier's clean clones and runs |
| `caps/` | Shared capture sets (base runs, verifier captures) |
| `refs/INDEX.md` | The reference index: real photographs with their source and licence, and where the private target frames live. Never copied into a repository |
| `tools/new-track.sh <key>` | Makes or reuses `wt/<key>` on `engine/<key>`, links `external/`, clones the base's build and cache. On reuse it rebases the track onto `engine/base` and stops on a dirty tree or a conflict; it never discards commits |
| `tools/capture.sh <worktree> <outdir> [flags]` | The matched capture in the play look: the eight scene cards, the corridor set, the park set and six street poses drawn by a fixed seed, same list and order every run, through `run-eo.sh`, with `commit.txt`, `dirty.txt`, `flags.txt` and `DONE`. It stops under 250 GB free disk |
| `tools/handoff.py` | Regenerates `HANDOFF.md` |
| `status/` | The checked status per stream |
| `docs-wt/` | Worktree on `docs/engine-plan-status`, where this part is edited |

**How the loop runs.** One workflow runs every track in parallel, up to
five rounds each:

1. A **builder** per track works one round in its own worktree, inside
   its streams' files, and returns a claim: the rung, the switches, the
   evidence folder, the numbers and the blockers.
2. For a visual track a **packer** makes six to ten blind pairs: at least
   half a game frame beside a real photograph of the same kind of place,
   the rest beside a private target-title frame of the same kind of
   scene. Sides are drawn by coin; the key is sealed.
3. A **blind critic** scores each pair, says which side is the
   photograph or which is better, and names what gave the game frame
   away (the tells). For a non-visual track (game, proof) a **rung-7
   verifier** instead re-runs the bundle from a clean clone, plants
   faults and confirms a rung.
4. **The stop rule.** A track stops when the critic is won over (it says
   so, at least 40 % of real pairs are taken for a photograph and at
   least half the target pairs are won), or after five rounds, or after
   two rounds in a row that do not raise the best score by more than 0.2.
   A track stopped by the last rule goes back to diagnosis, one level of
   structure down, before any more look work.
5. A **status pass** then checks every claimed rung against the branch
   and writes `status/<stream>.md` and this part.

**Standing rules** (the owner's, 2026-12-09, with the plan's laws):

- Nothing is pushed, merged or made a default without the owner's word.
- One branch merges to `main` at a time; the others rebase after it.
- The light track owns the shared lighting shaders. Other streams ask it
  for changes there.
- Streets (with ground height, and collision on streets and buildings),
  vegetation and, later, water run as separate sessions, not in the
  loop. Water starts after streets lands. Physics has no owner yet.
- Machine critics steer the daily work; the gate's verdict stays REJECT
  until a human round under
  [VISUAL_QUALITY_GATE.md](VISUAL_QUALITY_GATE.md) says otherwise.
- Never name the target title, and never copy its frames or their paths,
  into any tracked file. Aggregate tallies against it are allowed, as
  part 1 records them.

**How to keep this part current.** After any round, merge or owner
answer:

1. Regenerate the handoff: `python3 ~/Code/earth/engine-loop/tools/handoff.py`.
2. Re-run the status workflow (its script path is in `HANDOFF.md`). It
   rechecks every rung and rewrites `status/<stream>.md`.
3. Update this part on branch `docs/engine-plan-status` in
   `~/Code/earth/engine-loop/docs-wt`: 12.2 to 12.5 from the new status
   files, and a dated entry at the top of 12.6. Change no other part in
   the same commit.

### 12.2 Who owns what now

The 24 streams of part 5. "Highest rung shown" is the checked rung, not
the builder's claim, on the counter convention stated above.

| Stream | Owner now | Branch | State | Highest rung shown |
| --- | --- | --- | --- | --- |
| EN Engine core | Loop proof track (stopped) | `engine/proof` | EN12 switch registry generated from code, `--switch-report` in every parser; its counter echoes the table. Other EN steps not started | 2 (EN12) |
| DA World data | Loop proof track (stopped) | `engine/proof` | DA1 layer manifest: 36 place layers, 80 crate tables, 54 provenance gaps listed. DA2 on not started | 1 (DA1) |
| TE Terrain, ground and rock | streets-ground session | `claude/streets-fix-ground` | TE1 one ground (`--one-ground`) cuts floating paving 25 % and sunken gaps by half, but doubles ground poking through; no play counter | 1 (TE1) |
| ST Streets | streets-ground session; `engine/streets` (gutter pan) has no owner | `claude/streets-gsc-merge` (base `6b347707`) and seven wave branches | Geometry gate fails 4 of 7 counts at `46b37bbc`; the global creator core is counted in play; layout, render, frontage and parking fixes in flight, none reviewed | 2 (ST3 core; RT near streets) |
| BU Buildings | Loop buildings track (round 2 building) | `engine/buildings` | Building record and lidar height fit (`--record-heights`) at rung 3; arcade rooms (`--shop-depth`) at 2, with a rework uncommitted | 3 (BU2, BU3 prep) |
| IN Interiors | Loop buildings track | `engine/buildings` | Not started. The arcade rooms count for BU7, not IN7 | 0 |
| PR Props, signs and wires | Loop props track (round 3 captured, not filed) | `engine/props` | Two stand-in hold-backs at rung 3; inventory at 2; `--wire-junctions` at 1 (the online parser lacks it) | 3 (PR2, PR7) |
| SU Surfaces | Loop surfaces track (round 3 building) | `engine/surfaces` | Scan coverage counter and `--kit-scan-gaps` at 2; `--ms-ggx` at 1; `--slab-pours` and `--lane-wear` at 0 for missing test logs and counts | 2 (SU2) |
| LI Light | Loop light track (round 3 capturing) | `engine/light` | Ledger, `--true-dark`, the real sun, a luminance view and the day half of one lux scale; canopy shade (LI5.4) building | 3 (LI0.2, LI1.2, LI2.1) |
| SK Sky, weather and air | Loop sky track (round 3 building) | `engine/sky` | `--sky-fit` and `--overcast-measured` at 3, `--deck-law` at 2; SK1 fails on the drawn frame | 3 (SK1, SK2) |
| WA Water | None; starts after streets lands (owner) | `engine/water` (left by the loop) | Real tide behind `--real-tide`: the eo-water commit at rung 1, the step at 0; a pier-edge fix uncommitted | 0 (1 for one commit) |
| VG Vegetation | vegetation-fix session | `claude/vegetation-flat-plants-49f21c` | 46 commits: the North Lake bank plants and six V0 and wave-1 lanes; the merged tip is untested and keeps a stale registry row | 1 |
| CH Characters and animals | Loop people track (stopped) | `engine/people` | Two opt-in switches (ground contact, player stance) and one arm test, all at rung 1; `--connect` refuses both | 1 |
| VH Vehicles and transit | Loop vehicles track (stopped) | `engine/vehicles` | Boarding islands, a timetable reader, the bus livery and an LED sign, all opt-in; `--play` refuses every new switch | 1 (2 for the shot-vehicles capture tool) |
| PH Physics | None; collision on streets and buildings went to the streets-ground session | `engine/physics`; `claude/streets-fix-collision` | `engine/physics`: motion ledger, 3 of 10 proving stations, step timer, prop and trunk solids at 1. The streets session's landmark, claimed-wall and prop colliders at 2. Two solids modules overlap | 2 (streets session); 1 (`engine/physics`) |
| LF Life | Loop people track (stopped) | - | Not started (LF3, crossing with the signal) | 0 |
| AU Sound | None | - | Not started | 0 |
| CA Camera and image | Loop camera track (stopped) | `engine/camera` | Scene-light capture at 2; one camera, sensor noise and the tone and stability tools at 1 | 2 (CA0) |
| GA Game | Loop game track (stopped) | `engine/game` | `--latch-taps` and `--play-hud` at rung 1 at the branch head (2 at an earlier commit) | 1 |
| ON Online and platform | None | - | Not started | 0 |
| TL Tools | Loop proof track (stopped) | `engine/proof` | TL7 capture and pair check at 2; it does not yet read the pictures. The reference index is kept privately (TL1 in part) | 2 (TL7) |
| PF Performance and integrity | Loop proof track (stopped) | `engine/proof` | Only a census of existing pass timers; no instrument built | 0 |
| QA Proof | Loop proof track (stopped) | `engine/proof` | QA12 static census of inert switches at 2; QA10 step ledger at 1; no human round (QA2 to QA5) | 2 (QA12) |
| RL Release, law and business | None | - | Not started | 0 |

### 12.3 Per stream in flight

Each block below is that stream's checked status in one form: state,
the step table (rung claimed by the builder, rung shown by the check),
the next tasks in order, and the blockers. The full form, with evidence
paths, is `status/<stream>.md`.

#### LI light

Owner: the loop's light track. Branch `engine/light`: 13 commits on
`46b37bbc`, not pushed. Every switch is opt-in.

Two rounds have been judged and the third (LI5.4, canopy shade) is
capturing. The blind critic scored 3.05 and then 3.65 of 10. In each
round, 0 of 5 frames were taken for a photograph and 0 of 5 beat the
target frame. The rise is not the work's: the judged frames changed
between rounds, and round 2 moved day frames by under 3 % of pixels.

Measured so far:

- **Sun:** within 0.0067° of JPL Horizons; the old series was 0.45° off.
  This is a rung-5 number, held while the step stands at rung 3.
- **Shade:** the scene's shade over sun is within about 0.4 stop of
  plain photographs. The display curve shows shade 1.2 to 2.3 stops
  darker.
- **Night lamps:** they count a lux 799 to 1599 times as many units as
  daylight does.

| Step | What | Claimed | Shown | Gap |
| --- | --- | ---: | ---: | --- |
| LI0.1 | Light ledger, 18 rows, marker test | 3 | 2 | 11 terms not located; its header names a test file that does not exist |
| LI0.2 | `--true-dark` | 3 | 3 | 6 of 18 rows not gated |
| LI0.3 | Dark room and lamp room | 0 | 0 | Not built |
| LI0.4 | Sum check | 2 | 0 | Script outside the tree; sums close 0.64 to 1.0 |
| LI0.5 | Luminance view | 2 | 2 | log2 look units, not cd/m²; no lux probe |
| LI1.2 | Real sun (`--real-sun`) | 3 | 3 | Rung 4 blocked; the networked client's parser refuses four light switches |
| LI1.3 | Time zone from data | 3 | 2 | No winter capture yet; a dated shot can make one |
| LI1.7 | Ephemeris tests | 3 | 1 | San Francisco meets 12 dates by 7 hours; the two test places have 4 dates |
| LI2.1 | One lux scale, day half (`--one-lux-scale`) | 3 | 3 | Night half waits on LI2.2; about 1 stop bright in absolute terms |
| LI5.4 | Canopy map, measured optics (`--canopy-shade`) | building | 2 | Walk under palms moves 5 to 10 % against open walk, part of it a frame-wide shift; the plan asks 70 to 88 % less light; the target number is disputed; `--no-canopy-shade` does not undo it |

Next, in order:

1. LI0.1 and LI0.2: locate and gate the remaining ledger rows that need
   no decision; let the networked client accept the light switches.
2. LI0.3: build the dark room and the lamp room.
3. LI0.4: move the sum check into the tree, with a test.
4. LI0.5 with TL6: a lux probe and the absolute scale (adopt the camera
   stream's scene-light capture rather than a second path).
5. LI1.3 and LI1.8 now, from dated shots: a winter capture, and shadows
   against a dated photograph. Then LI1.1, one UTC clock (opt-in).
6. LI2.2: the night sky in lux, then the night half of LI2.1.
7. LI5.4: finish the canopy map with three-leg pairs, difference maps
   and a coverage count.

Blockers:

- Decision B2 (camera lifts inside one frame); the display curve belongs
  to the camera stream.
- EN12 (the registry) and EN6 are unmerged or not built.
- Captures are not deterministic: people and cars move between binaries.
- No bench. Retiring any ledger row by default waits on B11.

#### SU surfaces

Owner: the loop's surfaces track. Branch `engine/surfaces`: 12 commits
on `46b37bbc`, not pushed. Every switch is opt-in. Two rounds judged; a
third (`--lane-wear`) is building.

- **Critic.** Round 1 scored 3.44 of 10 and round 2 scored 3.11. Neither
  round was taken for a photograph (0 of 5) or beat the target (0 of 4).
  The two rounds used different pose sets, so the scores do not compare.
- **Rungs.** The built switches change the frame in play, but none logs
  a count of what it touched, and two have no test log on disk. That,
  not the look, keeps them at rungs 0 to 1.
- **Asphalt to sidewalk** measures 0.69 to 0.78 against 0.505 in a
  matched photograph, while the albedos are inside their measured
  classes: the sidewalk sits 0.4 to 0.8 stop hot.
- **What loses** is the sidewalk at arm's length. Slab tones now match
  the photographs' spread (CV 0.273 against 0.275), but a slab poured
  apart draws as a hard-edged block and the small decals repeat.

| Step | What | Claimed | Shown | Gap |
| --- | --- | ---: | ---: | --- |
| SU1 | Multi-scatter GGX `--ms-ggx` | 3 | 1 | No play count; no visible change (±0.3 %); the bench was stopped before a result; the light stream must accept the hook; one of three GGX copies not hooked |
| SU1 | Validator (7 pavement albedos) | 1 | 1 | Green lane paint unranged; no roughness or metalness ranges; the asphalt-to-sidewalk proof fails |
| SU2 | Scan coverage counter in play | 2 | 2 | 2880 of 4577 materials draw a scan; nobody else has run it |
| SU2 | `--kit-scan-gaps` | 2 | 2 | No pose frames the 8 materials it changes |
| SU3 | `--slab-pours` (tones from photographs, 25 ft runs) | 3 | 0 | No test log; no count; the off-walk change is not separated; it makes a street-mesh fault about 5 times more visible; the critic reads a checker |
| SU4 | `--lane-wear` (green-lane tyre marks from a photograph) | none yet | 0 | No test log or count; no matched off run at the current commit; two of four measures below the photograph |
| SU1 to SU5 | One BRDF library, streaming, close detail, the age model, the material record | 0 | 0 | Not started |

Next, in order:

1. Log the unit tests of `--slab-pours` and `--lane-wear`, and add a
   play count to each built switch.
2. Bench `--ms-ggx` in an unbroken GPU turn; check the failing eo-app
   population test on base.
3. Split asphalt to sidewalk into scene light and curve, with the camera
   stream's scene-light capture.
4. Validator ranges for green lane paint and for roughness.
5. Classify the facades, access structures and signage the tag rules
   miss.
6. Measure slab gradient, joint contrast, neighbour correlation and the
   decal repeat from photographs, then hold the slab shader to them.
7. Finish `--lane-wear` against its photograph if round 3 does not.

Blockers: the light stream must accept the shared-shader hook; the
streets stream's kerb-distance field blocks `--slab-pours`; light and
camera own the hot sidewalk and the crushed shade; no frame cost yet;
rung 5 needs more close sidewalk photographs and a new awning canvas
set, each needing the owner's approval.

#### SK sky, weather and air

Owner: the loop's sky track. Branch `engine/sky`: 10 commits on
`46b37bbc`, not pushed. Round 3 is building.

Three opt-in switches are built: `--sky-fit` holds the clear sky inside
the CIE clear-sky types; `--overcast-measured` removes the play look's
display lift from a dry overcast sky; `--deck-law` draws a dry deck from
its optical depth under the CIE overcast law.

- SK1 passes on the CPU tables. On a drawn cloudless frame the fit moves
  the sky further from the standard at every distance from the sun, so
  SK1 is not shown true.
- The overcast sky over the asphalt is 1.09 to 1.22 times the standard's
  ratio, depending on the sample window.
- The deck law brings the dome's gradient within 5 % of the standard
  above 45°, and makes the deck 24 to 66 % smoother.
- Two judged rounds scored 3.5 and 2.89 of 10; 0 of 10 real pairs were
  taken for a photograph. The most named sky fault is aerial
  perspective, about a quarter of 88 tells, and no step has touched it.
  About half the tells in sky pairs belong to other streams.

| Step | What | Claimed | Shown | Gap |
| --- | --- | ---: | ---: | --- |
| SK1 | `--sky-fit` | 3 | 3 | The drawn frame is further outside the CIE span with the fit (28 of 28 samples, against 25 of 28 without); no bench verdict; the 11 to 22° sun ramp is unmeasured |
| SK2 | `--overcast-measured` | 3 | 3 | "Off equals before" shown only on cards it does not apply to; no tolerance stated; the plan's SK2 proofs not run |
| SK2 | `--deck-law` | none yet | 2 | No same-binary pair at the latest commit; no coverage count; 25 to 40° up to 24 % too bright; citations not yet fetched |
| SK4 | Fog as data (scoping) | 0 | 0 | No cited inland fog measurement |
| SK3, SK5 to SK9 | Weather record, rain, wind, air, night sky, seasons | 0 | 0 | Not started |

Next, in order:

1. SK1: read the drawn clear sky in scene luminance with the light
   track's luminance view; rung 5 when every sample more than 5° from
   the sun is inside CIE 11 to 13 at 5°, 30° and 60°.
2. SK2: a same-binary pair for `--deck-law` at its latest commit, with a
   coverage count; deck structure measured as real overcast panoramas
   are; the citations fetched.
3. SK1 and SK2: find whether the clear-sky seam is in the physical sky or
   the camera grade.
4. SK3: one weather record, with a determinism test and a list of
   readers.
5. SK4: a cited, licensed source for the inland fog edge before any
   build.
6. SK7: a far-contrast readout against Koschmieder and the airport's
   visibility, per haze layer, before any change.

Blockers: no quiet GPU for the bench; the track's 8-bit scene readout
cannot settle truth near white; SK4 needs a cited source and the owner's
leave for a data file; round 3 is still capturing.

#### BU buildings and IN interiors

Owner: the loop's buildings track. Branch `engine/buildings`: 6 commits
on `46b37bbc` and 3 uncommitted files (a tenancy rework under debug),
not pushed. Both switches are opt-in.

One blind round has been judged: 3.15 of 10, 0 of 5 taken for a
photograph, 0 of 5 beat the target. A second round is being built.

- **The building record** (rung 3): one row per footprint, 170,775 rows
  joining DataSF lidar statistics, the 2025 assessor roll, and
  ground-floor use and frontage, each field with its confidence. Its use
  field is not yet audited: 21 arcade towers read parking garage, school
  or church against their evident use.
- **A lidar height fit, `--record-heights`** (rung 3): 64 of 104 eligible
  buildings fitted, every miss listed. The median error of the model's
  median height falls from 6.80 m to 0.05 m, the highest-point error
  from 8.99 m to 2.59 m. It is not cached and costs 0.3 to 0.6 s at
  every launch.
- **Lit rooms behind the arcade glass, `--shop-depth`** (rung 2): 104 of
  142 authored towers. Glass over shaded sidewalk reads -1.18 stops at
  noon against -1.41 in one real photograph. At night the room is too
  bright and changes the whole frame.

| Step | What | Claimed | Shown | Gap |
| --- | --- | ---: | ---: | --- |
| BU2 | The building record | 3 | 3 | The kit classifier still reads district names; the use field is wrong on 21 arcade towers; registrations not filled |
| BU3 (prep) | Heights from lidar | 3 | 3 | Not cached; 31 towers need roof forms and 9 found no fit; no photographs for rung 5 |
| BU7 | Arcade rooms | none yet | 2 | 38 misses not listed; the night change is not confined; a rework is uncommitted; no bench numbers |
| BU6 | Arcade pane only | none yet | 2 | Kit windows untouched; waits on LI7 |
| IN7 | Rooms seen from the street | 0 | 0 | Not started; needs LI7 |
| BU1, BU4, BU5, BU8 to BU12, IN1 to IN8 | | 0 | 0 | Not started |

Next, in order:

1. Audit the record's use field against the roll and the land-use table.
2. Make the kit classifier read the record instead of district names.
3. Cache the height fit under a hash of its inputs.
4. BU1: measured storey heights and 2.03 m door leaves.
5. BU3: roof forms for the 40 refused towers.
6. Land the arcade rooms, with the misses listed and the night change
   confined or explained.

Blockers: approved photographs of the corridor fronts and tower arcades
(these also gate the BU8 cladding); a sunken patch on the corridor
promenade (streets); the lawn cache key (vegetation); BU6 and IN7 wait
on LI7 (light); no frame cost yet.

#### PR props, signs and wires

Owner: the loop's props track. Branch `engine/props`: 16 commits on
`46b37bbc`, not pushed, not benched, no default changed. Round 3
(junction contact wires) has finished its captures but has not been
filed.

Two blind rounds scored 3.25 and 3.11 of 10: 0 of 9 real pairs taken for
a photograph, 0 of 8 target pairs beaten. The inventory corrected the
"Today" list of 5.7: in the play look no missing-model box fires, and the
only box stand-ins were walk standpipes (8,128 citywide) and walk
pedestrian-signal posts (2,321). Two opt-in switches hold both back, so no
stand-in is drawn in 22 of 22 shots. Removing them did not move the
score. What loses is the surface of models no step has touched: the
signal pole is 3.7 times flatter in fine detail than the one real pole
sampled; sign age is a hash split; timber poles have no hardware; the
overhead has too few wires.

| Step | What | Claimed | Shown | Gap |
| --- | --- | ---: | ---: | --- |
| PR1 | Inventory (`--prop-inventory`) | 2 | 2 | Table not regenerated with the hold-back switches; no test that the stand-in count only falls; 102,770 instances placed by unsourced rules |
| PR2 | Standpipes held back (`--standpipes-from-facades`) | 3 | 3 | Replacement wall connections not counted; no citywide share |
| PR7 | Walk ped posts held back (`--ped-posts-from-signals`) | 3 | 3 | No kit built; 138 of 1,074 signalised junctions have no ped head |
| PR7 | Prop map size (`--prop-maps-full`) | - | 0 | 0.001 to 0.19 % of pixels for +262 MB; reverted. The flat look is in the albedo bake |
| PR6 | Junction contact wires (`--wire-junctions`) | not filed | 1 | Its online-switch test cannot pass (the online parser lacks the switch); 97 loose ends not listed by cause; one carried pair passes through a tree; thresholds and sag unsourced |
| PR3, PR4, PR5, PR8, PR10 | Signs, signals, lights, small things, budget | - | 0 | Not started |
| PR9 | Solid and breakable | - | 0 | Colliders live on `engine/physics` and the streets session |

Next, in order:

1. PR6: add the switch to the online parser and pass its test.
2. PR6: list the 97 remaining ends by cause; retake close poses with the
   crowd masked.
3. PR1: regenerate the table with the switches and guard the stand-in
   count.
4. PR2: count wall connections against the fire code's rule citywide.
5. PR3: sign faces and sizes from the standards table.
6. PR4: head lens, backplate and mounting from the standards table.
7. PR6: sag from span and tension per conductor class, tree clearance,
   `--no-wire-sag`.

Blockers: photo samples need the owner's approval per file; age needs
SU4; wall connections need a facade-census counter (buildings); 138
junctions need crosswalk paint (streets); moving people and traffic hide
small prop changes; no frame cost until a pull request is pushed.

#### CH characters and animals, LF life

Owner: the loop's people track, **stopped** by the two-rounds rule.
Branch `engine/people`: 7 commits on `46b37bbc`, not pushed.

Three blind rounds scored 2.44, 2.44 and 2.44 of 10: 0 of 12 real pairs
taken for a photograph, 0 of 12 target pairs beaten. The branch holds two
opt-in switches and one measurement test, all at rung 1. Two things cap
every step. First, reachability: `--connect` refuses both switches,
`--play` refuses `--people-depth-contact`, and neither is registered.
Second, the crowd's clock is not drained before a capture, so a repeat
run moves the crowd (10 of 13 shots). Which session does the drain is an
open owner question.

| Step | What | Claimed | Shown | Gap |
| --- | --- | ---: | ---: | --- |
| CH4 | Ground contact shadow from the surface the depth shows (`--people-depth-contact`) | 2 | 1 | Refused by `--play` and `--connect`; the shot counter lags one shot; the ground changed by about 2 levels of 255; no foot placement |
| CH3 | The player stands in the crowd's 15 standing loops (`--player-stance`) | 3 | 1 | Refused by `--connect`; no capture in play mode; no off-against-before pair; the stiff-stance tell stayed with it on |
| CH3 | Hanging arms measured on the cooked bodies: 1.5 to 11.6° off plumb | 1 | 1 | Skips without the optional people assets; its bound guards a broken bake only |
| CH1 | Chest patch traced to the noon sun shadow on the body | 1 | 0 | A diagnosis for the light stream; nothing built |
| LF3 | Crossing with the signal | 0 | 0 | Not started |

Next, in order:

1. Make both switches reachable in `--play` and `--connect`, count each
   shot's own frames, and register them once the registry lands.
2. Frame the whole person in the people shot set, nobody within 1.5 m
   of the lens.
3. CH2: count neighbours and groups sharing one model, clip and phase,
   then vary them.
4. CH3: measure stance width, toe-out, pelvic tilt, weight on one leg and
   foot slide per standing loop against a published quiet-stance study,
   then blend stances at measured intervals.
5. CH4: two-bone foot placement on kerbs and a 15 % grade, once the
   ground there is fixed.

Blockers: the crowd clock drain (owner to assign) and the switch
registry (proof); on the Nob Hill grade the sidewalk floats 0.65 to 0.7 m
above the drawn ground (streets); the near sun shadow on people is
blocky (light); close pedestrian photographs need the owner's approval;
frame cost needs a quiet GPU window.

#### VH vehicles and transit

Owner: the loop's vehicles track, **stopped** after four rounds by the
two-rounds rule. Branch `engine/vehicles`: 9 commits on `46b37bbc`, all
opt-in, not pushed.

Critic scores were 2.69, 2.86 and 2.50 of 10 (the first round's captures
were void). No frame was taken for a photograph (0 of 13) and none beat
the target (0 of 10). The commits add boarding islands matched to the
Muni feed, a reader for the feed's timetable, the measured Muni bus
livery, and an LED destination sign that shows a route from the feed.

- In every vehicle frame the bus body (front, lamps, mirrors, interior)
  loses, and so do the missing contact shadows and reflections. Missing
  contact is the one vehicle tell that rose every round, although the
  existing car finish was on.
- More than half the critics' notes are about other streams.
- The player's build refuses every new switch, and no capture comes from
  the committed livery or sign code.

| Step | What | Claimed | Shown | Gap |
| --- | --- | ---: | ---: | --- |
| VH1 | Fleet mix | 0 | 0 | No counter of the drawn fleet; source not approved |
| VH2 | Bus livery `--muni-livery` | 3 | 0 | No test log; no counter; refused in play; captured from an uncommitted build |
| VH2/VH6 | Bus sign `--bus-sign` | 3 | 0 | No test log; refused in play; uncommitted build; text 28 % bright; route 49 shown 2.3 km from its route |
| VH4 | Rail tunnel filter (on main) | 3 | 1 | No counter of rail removed; kill switch refused in play |
| VH4 | Tunnel portals | 0 | 0 | No reference photo; ground broken at the approach |
| VH5 | Boarding islands `--transit-stops` | 3 | 1 | Refused in play; off not compared with the build before; 20 of 26 surface stops within 15 m; an island over the drawn bike lane; no tolerance named |
| VH6 | Timetable truth | 1 | 1 | 4,189 calls, vehicle within 6.0 m of its stop on average (worst 11.9 m); nothing drawn |
| TL | Shot vehicles (capture tool) | 2 | 2 | Unknown whether placed bodies get contact shadows |
| VH6 running, VH3, VH7 to VH9 | | 0 | 0 | Not started |

Next, in order:

1. Re-show rungs 1 to 3 at the committed tip: test logs, play accepts the
   switches, counters for livery, sign and tunnel filter, off against the
   build before, one fixed vehicles card set.
2. VH1: count the drawn fleet by body, paint and age in the manifest.
3. VH2: measure tyre contact and glass reflection against the approved
   bus photograph; check whether placed bodies get contact.
4. VH5: explain or close the six surface misses and name a tolerance.
5. VH6: buses that run on their feed routes behind `--transit`, each sign
   showing its own trip's route.
6. VH2 look: hand-build the bus front, mirrors, glass and fleet number
   from the approved photograph.

Blockers: the Embarcadero cross-section and the portal ground (streets);
no streetcar, portal, trolleybus, close-car or night photograph approved;
the shared lighting shaders (light); the registry is not on the base; the
feed licence decision.

#### CA camera and image

Owner: the loop's camera track, **stopped** by the two-rounds rule.
Branch `engine/camera`: 8 commits on `46b37bbc`, not pushed.

Machine-critic scores were 4.13, 3.22 and 3.51 of 10. Of 17 real pairs,
none was taken for a photograph; of 12 target frames, none was beaten.
The score measures whole frames, not this stream's change: about 80 % of
the tells belong to other streams, and each round judged different pairs.

- **Measurement (CA0):** at photograph A, shade over sky is 0.114 in the
  scene light against 0.108 to 0.146 real, and 0.040 on the display. The
  curve takes 1.5 of the 1.6 to 1.7 stops.
- **`--one-camera`** meters the frame's average at display 0.18 with a
  slope-1 response. On a build made before its commit it brings that
  ratio to 0.104/0.119 against 0.108/0.146 real, and moves the mid-tone
  slope over 26 stills from 1.29-2.96 to 0.92-1.09.
- **`--sensor-noise`** replaces the display grain with noise fitted to ten
  photographs (0.68 to 0.75 code values against a real median of 0.71 to
  1.16). The critic still read those frames as having no noise.
- Every capture with the one camera came from a binary built before its
  code was committed.

| Step | What | Claimed | Shown | Gap |
| --- | --- | ---: | ---: | --- |
| CA0 | Scene light beside each still (`--scene-light-capture`) | 3 | 2 | Off equal to before not shown (10 of 26 stills differ beyond noise) |
| CA1 | One camera, first slice (`--one-camera`) | 3 | 1 | Counter only on pre-commit builds; 2 of 26 stills never settle; knee and lens factor unmeasured |
| CA1/CA2 | Sensor noise (`--sensor-noise`) | 3 | 1 | No counter; gain above base on 0 of 26 stills |
| CA2 | Stability number, noise tool | 3 | 1 | No test or planted fault; counts moving people and cars |
| CA7 | Tone measurement tools | 3 | 1 | Not one command per card; no planted lift; no sky chroma row |
| CA3 to CA6, CA8 | | - | 0 | Not started; CA8 waits on F5 |

Next, in order:

1. Rebuild at a clean head; sensor-noise and one-camera counters in every
   shot record; run the noise gain above base once.
2. Show off equal to before with the agents off, two base runs as the
   floor.
3. CA1: find why two stills never settle under the one camera.
4. CA2: a shimmer-only stability reading with the agents off, catching a
   planted shimmer.
5. CA7: one tone command per card, exposure on the K = 12.5 scale, a
   planted lift caught.
6. Camera-only blind triads at the matched views, with per-pair scores.

Blockers: CA8's raw chart shoot (F5); the light stream's absolute levels
(day 0.8 to 1.2 stops over the photographs; night card 6 at EV100 11.9
against 3 to 6); the crowd clock; EN12 and the capture check not on the
trunk; no night photograph and no adaptation footage.

#### GA the game

Owner: the loop's game track, **stopped** by the no-gain rule. Branch
`engine/game`: 17 commits on `46b37bbc`, not pushed.

The rung-7 verifier scored the three rounds 5, 4.5 and 4 of 10; rung
claimed against confirmed was 3/1, 3/2 and 2/1. Two switches, both off
unless given: `--latch-taps` (GA1 P0.1) and `--play-hud` (GA3 N1, a
minimal HUD for a new player, text on a 4.5:1 halo). A test tool,
`--tap-script N`, sends scripted taps through the play window's own key
handler.

- **Headless:** a Jump tap jumps 120 of 120 times at 144 and 240 fps with
  the latch; without it 47 of 120 at 144 fps and 30 of 120 at 240 fps.
- **Real play window, earlier commit:** 24 of 24 with the latch; without
  it 12 of 24 at vsync and 9 of 24 without.
- **Branch head:** no run has drawn a play frame. The session was
  locked, and at 60 Hz vsync no tap lands on a frame with no step.
- Main's play already draws the full HUD with the radar; its clock
  measures 1.3 to 2.7:1 against a daytime sky. With `--play-hud` on the
  offline capture path the clock measures 12 to 15:1 (rung 1); the only
  real-play figure, from a build before the head, is 2.45:1, a fail.

| Step | What | Claimed | Shown | Gap |
| --- | --- | ---: | ---: | --- |
| GA1 P0.1 | Latch inputs | 2 | 1 (2 at an earlier commit) | No head run in the real window; 144 fps never reached there |
| GA1 P0.5 (lane part) | A failed check fails the run | 3 | 1 | The tap verdict exits before the HUD check; planted faults pass the unit tests |
| GA1 P0.2 to P0.4, P0.6 to P0.9 | | 0 | 0 | Not started |
| GA2 F5 | Gamepad | 0 | 0 | Needs a new dependency |
| GA3 N1 | HUD in play | 2 | 1 (2 earlier, halo unchecked) | Halo never checked in real play; radar removal not approved |
| GA3 N2 to N8 | | 0 | 0 | Prompt tour not attempted |
| EN12 (lane part) | One switch table for three parsers | 3 | 1 | Lane-local; the full registry is on the proof track |
| GA4 to GA6 | | 0 | 0 | Wait on E1 |

Next, in order:

1. Rung 2 at the head: record the tap and HUD verdicts separately, then a
   real-window run from a clean head build with the display awake.
2. Make the planted faults fail named tests; give the HUD capture an
   exit code that fails.
3. GA1 above 60 fps in the real window (at least 6 taps on stepless
   frames), plus a no-switch pair against base.
4. The default cost: the bench bot on a pull request; the UI bench again
   at the head.
5. GA1 P0.2: give every visible setting a reader.
6. GA3 hygiene: one contrast implementation, the street line measured in
   play, chosen values cited, debug numbers out of the window title.
7. GA3 N2: a scripted tour with one correct prompt per interaction.

Blockers: real-window runs need an awake, unlocked display; a 60 Hz
vsync display gives no stepless frames; the gamepad needs a new
dependency; EN12 is not on main; no pull request, so no bench bot.

#### EN, QA, PF, TL, DA proof

Owner: the loop's proof track, **stopped** by the two-rounds rule.
Branch `engine/proof`: 27 commits on `46b37bbc`, not pushed.

The independent check reproduced rung 2 for EN12 and TL7 in every round,
and for QA12 in the third. QA10 and DA1 stand at rung 1, with their tests
rerun by the check. PF2 stands at rung 0: only a census of which passes
already carry a timer was built. Every other step in these streams is at
rung 0. Two things hold the track at rung 2: the crowd's clock differs
from run to run, so most shots of an on/off pair decide nothing; and each
static check was beaten by a cheap planted variant it had not been tried
against. A switch's effect can only be shown by running it, with a touch
counter and a matched pair, and neither exists yet. No capture has been
taken with a binary built at the branch head.

| Step | What | Claimed | Shown | Gap |
| --- | --- | ---: | ---: | --- |
| EN12 | Switch registry from code (1,465 names, 933 features); `--switch-report` in every parser | 2 | 2 | The counter echoes the table; no runtime count of reads or things touched; no tier defaults, review dates, owners or generated tables |
| QA12 | Static census: 30 switches read by nothing, 4 by position, 32 refused | 2 | 2 | No matched pairs; the census misses discarded and dead reads |
| TL7 | Capture and pair check (22 tests); the build stamp follows the checkout | 2 | 2 | Does not check the pictures; no capture at the branch head |
| QA10 | Generated step ledger; reviews set the standing rung; CI check | 1 | 1 | Commit check skipped in shallow CI clones; evidence paths unchecked; latest review not recorded |
| DA1 | 36 place layers and 80 crate tables; 54 provenance gaps by name | 1 | 1 | A self-licensed table needs no source; no tier, coverage or error columns |
| PF2 | Pass census: 106 sites, 16 timed, 58 conditional, 31 untimed | 1 | 0 | No timer, per-label time, hitch, percentile or soak measure built |

Next, in the plan's order:

1. DA1: a table that names its own licence still needs a source and a
   digest.
2. EN12 rung 2: a runtime read-and-touch counter per switch, starting
   with the colour features.
3. QA10: every step at its true rung (shallow-clone commits, evidence
   paths, the latest review).
4. TL7: a capture at the branch head, and a check that reads the
   pictures (size, blank, duplicate, manifest files, device errors).
5. The capture side of the crowd clock: measure why it varies and wait
   for it; then a same-binary noise pair with 13 of 13 equal clocks.
6. PF2: GPU timers per pass label, summing to the frame within 5 %
   (large proof size).
7. QA12 rung 3: the first effect pairs for the switches the play look
   sets.

Blockers: the crowd's simulation clock if the capture-side wait is not
enough (people stream); 30 switches read by nothing (their owners); 54
provenance gaps (data builders or the owner); the owner's word on merging
a CI rule every pull request would meet.

#### ST streets, TE ground, and collision on streets and buildings

Owner: the separate streets-ground session. Its living plan is private
(`~/Code/earth/streets-ground-evidence/PLAN.md`). The loop's
`engine/streets` (`--gutter-pan`, 3 commits) has no owner.

The stream left the loop before its first critic round. Street surfaces
are still a large share of the other tracks' tells: 253 to 333 of 996,
depending on the keyword method (kerb and gutter, slabs, asphalt wear,
geometry, markings). Three measurement tools are written (scorecard v2,
the street scan as play builds it, a collision census). At `46b37bbc`
they show:

- The geometry gate fails 4 of 7 counts: stacked 8,255, poking 8,148,
  cliff 4,792 and sunken 7,308 per km², against limits of 2,400, 330,
  1,850 and 1,460.
- About 10 % of the paving floats more than 1 m over the drawn ground.
- 17 % of landmark solid triangles have a collider.

Wave 1 starts from the integration base `6b347707` (main, the global
street creator and the tools) in four tracks: layout, one ground (TE1),
collision (PH1) and street render. One ground cuts floating by 25 % and
sunken gaps by half, but doubles poking; collision raises landmark
coverage to 88 % and fits building prisms to the drawn kit. Nothing is
reviewed, merged or a default.

| Step | What | Branch | Claimed | Shown | Gap |
| --- | --- | --- | ---: | ---: | --- |
| ST1, PH1.9 | Tools: scorecard v2, joined scan, collision census | `claude/streets-ground-collision-3caa01` | - | 1 | No planted fault tried; a second session must rerun them |
| ST1 | The floor | ground, layout | - | 1 | No gate run after any change; the joins test's 3 defects open |
| TE1 | One ground (`--one-ground`) | `claude/streets-fix-ground` | - | 1 | No play counter; poking +130 %; buried kerb feet +35 % |
| ST3 | Global creator core (`--streetscape`) | `claude/streets-gsc-merge` | - | 2 | Tilted walks about 100 times legacy; 4 before shots unsettled |
| ST3 | Layout fixes | `claude/streets-fix-layout` | - | 1 | After scans unfinished; limits are today's values; 3 known failures |
| PH1 | Landmark, claimed-wall and prop solids | `claude/streets-fix-collision` | - | 2 | No matched pair; the bench walk changes with colliders on; duplicates `engine/physics` |
| PH1 | Kit prisms and parts | `claude/streets-fix-collision` | - | 1 | No play counter |
| ST8 | RT near streets | `claude/streets-fix-render` | - | 2 | Off differs from before at 2 poses |
| ST8 | Street render look (4K asphalt, sharp sampling, bank PBR, near zone) | `claude/streets-fix-render` | - | 1 | No counters; measured road sharpness fell; no luminance ratio |
| ST4, ST6, TE6 | Frontage data and planner | `claude/frontage-data`, `claude/frontage-planner` | - | 0 | Partly uncommitted; no test log |
| ST7, ST10 | Parking survey narrows both walks | `claude/streets-fix-parking` | - | 0 | No commit; 210 street trees refused citywide |
| ST8 | Gutter pan (`--gutter-pan`) | `engine/streets` | - | 0 | No test log, no capture; drawn run 0.52 m against 0.61 m |

Next, in the plan's order:

1. Integrate wave 1 and measure it once with one tool build.
2. TE1: every drawn ground reads one `ground_at`, with a play counter.
3. ST3: measure the global creator's tilt and kerb seams; close verge
   banks, closed surface and the one failing tile.
4. Parking survey: stop narrowing both walks.
5. Gutter pan: test, fix the short run, capture at the Embarcadero.
6. Street render: the kill-switch leak, counters, the luminance ratio and
   sharpness against the San Francisco photographs.
7. PH1: a matched bench walk, kit counters, coverage by kind.

Blockers: the wave agents are still running and unreviewed; the gate
takes 55 min a run; the collider cost cannot be benched until the bench
walk matches; `--gutter-pan` has no owner; one park texture set is
missing on the build machine.

#### VG vegetation

Owner: the separate vegetation-fix session. Branch
`claude/vegetation-flat-plants-49f21c`: 46 commits on `46b37bbc`, not
pushed. Its living handoff is private
(`~/Code/earth/vegetation-fix-evidence/HANDOFF.md`).

The loop dropped this stream before its first round, so no loop critic
scored it. Thirteen commits answer the owner's screenshot of flat,
untextured plants at the North Lake bank: the sword fern at its published
frond length with real pinnae; the ivy's colour from the ground-plants
table; scanned bark on the verge roots and logs; shadows from the bank
plants. Coyote brush drawn as leaves on twigs looked worse in play, so it
is held opt-in. The other 33 commits are six lanes merged in by
cherry-pick: the V0 tools (switch registry, seven bench paths, noise tool
and cards, 100 m cells, leaf-attachment census), the park far-card dedupe
and the Dolores palm records. Two lanes are not merged: the Valencia
street-tree census and the grown-tree height fit.

No test has run on the merged tip. Its registry still lists the coyote
brush switch under its old name, so one registry test should fail there.
Every park capture so far drew stand-in park models and 2K park textures,
because those assets are not set up on this machine. The fixes reach
about 29 % of the roughly 500,000 logged plant instances, all in Golden
Gate Park.

First numbers: 84 % of grown-tree leaf stalks sit more than 5 mm from
drawn wood (V3's measure); park crown heights are within 2 m of the lidar
in 2 of 115 cells, and cover within 10 points in 77 % of cells against
the 90 % target (V2c's measure); 64.2 % of the inventory's street trees
are placed; the lawn-blades cache writes 350 MiB on every run (82 GB so
far).

| Step | What | Claimed | Shown | Gap |
| --- | --- | ---: | ---: | --- |
| V5 | Sword fern pinnae, true frond length | 3 | 1 | Not re-tested at the merged tip; no play counter; park assets fell back |
| V6 | Woodland ivy colour from the table | 3 | 1 | The 0.53 colour ratio is a design value, not a frame measurement |
| V5 | Root and log bark | 3 | 1 | Not measured against the root photographs |
| V2a (casting) | Bank ferns and root flares cast shadows | 3 | 1 | Ivy, verge grasses, cattail and rush still cast nothing |
| V5 | Coyote brush leaves (failed in play, held opt-in) | 1 | 1 | Reaches 0 instances |
| V0 A1 | Switch registry (stale row after the merge) | 1 | 0 | Duplicates EN12 |
| V0 B to D | Seven bench paths; noise tool and cards; 100 m cells; leaf-attachment census | 1 | 1 | Not re-tested at the merged tip; the paths never ran in a play build |
| V2c (before) | No duplicate lidar far cards in the surveyed park | 1 | 1 | No capture from the west, on and off |
| V4 | Dolores palm rows from their records | 1 | 1 | No capture; 23 rows have no record |
| V4 interim | Grown street trees fitted to drawn height (`--arbor-fit`, lane) | 1 | 1 | On by default at the committed lane tip; fix pass uncommitted; not merged |
| V1, V7 | Inventory trees and room for them on the footway (lane, opt-in) | 1 | 1 | A recorded test failure with no rerun; not merged |
| V2a (light) | Canopy shade (`--canopy-shade`, on `engine/light`) | - | see LI5.4 | Owned by the light stream |

Next, in order:

1. Fix the registry row, then test the merged branch.
2. Merge the remaining two lanes after their fixes and tests, with
   `--arbor-fit` opt-in.
3. Make the lawn-blades cache key stable.
4. Capture counters and a fallback counter; move the vegetation rows into
   the engine's one registry.
5. Measure a noise floor, then matched pairs and kill-switch frames for
   every switch.
6. V2c: park crowns from measured heights.
7. V6a: the sward on the park's surveyed lawns.
8. V5: one frond form driven by data rows, for every fern.

Blockers: the merged tip is untested; one lane fix pass is still running;
the park model and 4K texture assets are missing; the lawn cache grows
350 MiB per run; the machine is contended for benches; Valencia's
missing trees wait on a street fix; most reference photographs wait on
the licence decision (VO8).

#### WA water

Owner: none. The water session starts after streets lands (the owner,
2026-12-09). The loop left branch `engine/water`: 2 commits on
`46b37bbc`, not pushed.

The commits add the sea's level from the tide station's harmonic
constants, behind the opt-in `--real-tide`. Against the station's
published high and low waters on the 15th of each month of 2025, the
worst error is 3.2 cm and 6 minutes (tolerance 5 cm and 10 minutes). The
eo-water commit stands at rung 1; the step stands at 0, because the
renderer commit's tests have not been run. The eo-app wiring and a
pier-edge fix behind `--shore-contact` exist only uncommitted in the
worktree, and no capture shows either running. The water was never
judged; other tracks' critics named its reflections, hard edges, a
uniform surface and a drawn foam line.

| Step | What | Claimed | Shown | Gap |
| --- | --- | ---: | ---: | --- |
| WA1 | The baseline | 0 | 0 | Not started |
| WA2 | Sea level and the real tide (`--real-tide`) | 1 | 0 (1 for the eo-water commit: 50 unit and 23 integration tests) | Renderer tests not run; eo-app refuses the switch at the commit; no registry row; no play capture; boats, swimmer and wet bands still read the constant |
| WA4 | Where water meets things, pier-edge part (`--shore-contact`) | 0 | 0 | Uncommitted; 484 of 3,908 pier edge pieces rebuilt as quay wall in the worktree; no capture |
| WA3, WA5 to WA8 | | 0 | 0 | Not started |

Next, in order:

1. WA1: the wet-tile coverage map, the habitat list, three timed
   baseline swims, and the 6 water switches the census marks unread or
   unproven.
2. WA2 rungs 1 and 2: run the renderer tests, commit the wiring, add the
   registry row, then a clean on/off capture whose tide counter shows it
   ran.
3. WA2 rung 3: move every still-water reader to the tide or list it as a
   miss; check pier decks against the year's highest water.
4. WA2 rungs 4 and 5: registrations, a second station, and shore cards
   at high and low water against dated open photographs.
5. WA4 rungs 1 to 3: commit `--shore-contact` with its tests, then the
   pair at the Ferry Building pit.
6. Isolate the layer that draws the white foam line, and measure colour
   and ripple against photographs, before any look work.

Blockers: streets first (the owner); the switch registry is on an
unmerged branch; the memory floor for captures; the crowd clock;
reflections and the shared shader go through the light track; ground
faults at the waterline (streets).

#### PH physics

Owner: none since 2026-12-09. The loop dropped the track, and collision
on streets and buildings went to the streets-ground session. One build
round left three commits on `engine/physics`: the motion ledger (20 rows,
all open, with a marker test); 3 of the proving ground's 10 stations; a
physics step timer and census; prop and trunk solids cut from the drawn
meshes, behind `--prop-colliders` and `--plant-colliders`, both off.

Every step stands at rung 1, by filtered tests and one release build.
The only play-build run waited for the GPU and was stopped, so no step
time, sweep count or coverage count exists. The branch merges cleanly
with every other branch today. It overlaps the streets session's
collision branch: both add `eo-player/src/solids.rs` and
`--prop-colliders`.

| Step | What | Claimed | Shown | Gap |
| --- | --- | ---: | ---: | --- |
| PH0.1 | Motion ledger | - | 1 | Not in CI; no second session |
| PH0.2 | Proving ground: tilting plane 39.93° vs 40.36°; drop 1.4333 s vs 1.4364 s; 70-0 mph 51.78 m vs 54.86 m | - | 1 | 3 of 10 stations; wet uncited |
| PH0.4, PH0.5 | Energy and repeat checks | - | 1 | One process only |
| PH1.1, PH1.2 | Prop and trunk solids | - | 1 | No play-build run with counters |
| PH1.8 | Inclusion list | - | 1 | The test lists 37 of 39 kinds by hand; 2 placed kinds unclassified; other draw paths have neither a solid nor a reason |
| PH1.9 | Pass-through sweep | - | 1 | Walker only; never run |
| PH4.1, PH4.3 | Step timers and census | - | 1 | No bench line yet; no streaming or cook timer |

Next, in order:

1. PH4: run the prepared off/on play-bench pair for the first step times
   and sweep counts.
2. PH0: finish the proving ground and add a per-body telemetry trace.
3. PH1.8: make the inclusion test walk every kind, so it fails on the
   two it misses.
4. PH1.9: the full sweep, walker and car, with invisible-wall and
   coverage counts.
5. PH1.8: one inclusion list over every draw path, shared with the
   streets census.
6. PH1.6: the same solids on client and server; the crowd meets them.
7. PH4: the remaining timers and the ten-minute soak.

Blockers: no owner; the evidence run needs a GPU turn; PH1.3 and PH1.5
belong to the streets session; PH2 waits for SU5; EN12 is not on the
trunk.

### 12.4 The tell list so far

These are the reasons the **machine critics** gave for picking out a game
frame, across every track's losing pairs (QA13's list, from machines
only). Only people can close a tell (QA13): a tell closes when a later
human round stops naming it, and **no human round has been held**. So
nothing below is closed, and a tell that machines stop naming is not
closed either.

Tallies so far, from machine critics: 0 of 86 real pairs taken for a
photograph and 0 of 72 target pairs won, over eight visual tracks; mean
scores per round from 2.44 to 4.13 of 10.

Ranked by how many tracks' critics named the tell, then by how often.
Counts are each track's own grouping and are not added across tracks.

| # | Tell | Tracks naming it | Owner streams |
| --- | --- | ---: | --- |
| 1 | Paving, asphalt, kerb and gutter and markings clean and tiled: drawn cracks, no gutter pan or lip, no wear, patches or oil, crisp crosswalk bars, slabs read as a grid or checker | 8 | ST (geometry, gutter, markings, placement), SU3/SU4 (material and age), TE1 |
| 2 | Vegetation as cards: clone palms, hard-edged leaf clusters, sprite grass tufts in joints and lots, no shade under trees | 8 | VG (V4 palms, V5, V7), LI5.4 for the shade |
| 3 | Facades clean, single-tone and boxy: repeated window grids, square tile grids, no weathering, no setbacks, cornices or tops | 8 | BU8, BU3, BU4, BU11, with SU4 |
| 4 | Reflections: glass mosaics and flat panes, no Fresnel, blob reflections, no road sheen, smeared water reflections | 6 | LI6, with BU6, VH2 and WA5 |
| 5 | Shade flat: lifted grey or crushed, no occlusion gradient at wall bases and doorways, weak sun-to-shade separation | 6 | LI4, LI5.3; CA (decision B2, the curve) |
| 6 | No contact shadow: people, cars, benches and planters float | 5 | LI5.3, CH4, VH2 |
| 7 | People stiff and waxy: A-pose or locked idle, mitten hands, people at the lens or cut by the frame | 4 | CH3, CH1; capture poses (TL) |
| 8 | Night: black away from lamps, pools with no source, self-lit window grids and car bodies | 3 | LI2.2, LI2.1 night half, LI7; BU7 at night |
| 9 | Sky and air: far things as crisp as near or one flat veil, a hard horizon band, flat or sprite clouds, an over-saturated gradient | 3 | SK7, SK2; CA for saturation |
| 10 | Vehicles clean shells: cloned, low-poly cars, a slab bus front, decal lamps, no trolley poles | 3 | VH2 |
| 11 | Grain or noise wrong: coloured render noise, or no sensor noise where a camera would show it | 3 | CA (sensor noise) |
| 12 | Props bare: poles with no base or hardware, pristine flat signs, few taut wires ending in mid-air | 2 | PR4, PR3, PR6, with SU4 |

Faults the rung-7 verifiers and the status pass found in the work itself,
which block proof in every stream:

- The crowd's clock does not repeat between runs, so no matched pair
  with people in frame reaches rung 3 (proof, people).
- Switches accepted by the capture build are refused by `--play` or
  `--connect` (people, vehicles, light, props): they cannot reach rung 2.
- Evidence captured from builds made before the code was committed
  (camera, vehicles, game).
- Switches with no counter of what they touched (surfaces, camera,
  vehicles, streets, vegetation).
- Static checks beaten by cheap planted variants (proof, game).

### 12.5 Owner decisions waiting from this work

Numbered S1 onward so each can be answered by number. Part 10's
decisions stay as they are; where one of them is now waited on, it is
named.

| # | Decision | Recommendation | Raised by |
| --- | --- | --- | --- |
| S1 | Merge order and pushes. Nothing is pushed or merged | No merge until a branch clears its rung-1 debts (test logs, counters, `--play` and `--connect` arms). Then streets first (already decided), light second as owner of the shared shaders, the rest rebasing one at a time | All |
| S2 | Draft pull requests only to get the bench bot's frame cost (never merged) | Yes, for branches with a switch at rung 3: light, sky, buildings, props | All |
| S3 | Who drains the crowd's clock before a capture: the proof session or the people session | The proof track's capture side first (it measures which cause holds); eo-agents changes go to the people stream only if the warm-up is the cause | Proof, people, camera, water |
| S4 | B2 (part 10), now waited on: may the camera lift shade inside one frame? Also: who owns the display curve, and may light's judged frames use a local, unmerged build with `--one-camera`? | No lift, as part 10 recommends; camera owns the curve, light owns the scene light; yes to the local combined build | Light, camera |
| S5 | B11 (part 10): the tests that hold the lifts | Replace them one by one as each ledger row retires by default, each with its matched pair | Light |
| S6 | B1 and B3 (part 10), now waited on by LI1.1's default and LI2.2's proof | As part 10 recommends. The opt-in clock needs no decision | Light, water (tide year) |
| S7 | The LI5.4/V2a target: the plan's 0.12 to 0.30 under a crown, or Takacs et al. 2016's 0.02 to 0.15 two metres north of the trunk; the plan's "0.196 today" (round 1 read 0.114) | The plan's row is the frame proof; Takacs checks the crown optics in a unit test; amend "today" to the measured 0.114 | Light, vegetation |
| S8 | Reading the ladder: may rung 2 rest on a capture counter while EN12 is unmerged? May an offline tool stand at rung 2? Is a census of existing timers rung 1 of PF2? | Counter convention as an interim, always stated; offline tools at rung 2 only when run on real play captures; the timer census is not PF2 | Proof, all |
| S9 | One switch registry: EN12 on `engine/proof`, or also vegetation's `switches.rs` and the game lane's table | One, EN12; fold the other two into it | Proof, vegetation, game |
| S10 | The proof branch's CI rule: fail any pull request that grows the inert-switch, untimed-pass or provenance-gap lists | Yes, first as a warning, failing once the runtime touch counter exists | Proof |
| S11 | The 30 switches read by nothing | Their owners wire or remove each; the unread aliases of `--street-pbr` are removed | Proof |
| S12 | Data to track in git: the 5.7 MB building record (already committed on its branch), 15.9 MB of frontage data, the tide-level layer, and whether crate tables need a notice (37 have none) | Accept each with its NOTICE, builder and digest, as for the footprints; crate tables carry a notice | Buildings, streets, water, proof |
| S13 | Reference photographs, approved per file or by B7's standing approval: a night street with exposure data, pedestrians, signal poles, worn signs and a webbed trolley junction, a streetcar, the Embarcadero portal, a trolleybus, close cars, close sidewalks and green lanes, the corridor fronts and tower arcades, the bay shore at high and low water, adaptation footage, a golden-hour canyon | Answer B7 with a standing approval for named open sources, with the licence checked per file | Every visual stream |
| S14 | F5 (part 10): CA8's raw chart shoot | Yes, as part 10 has it; it settles the curve's knee, slope and absolute level | Camera, light |
| S15 | Physics: who owns PH, and which of the two solids modules stays | Fold PH1 into the streets-ground session's collision branch (more coverage, counters); move the motion ledger, proving ground and step timer onto it; a physics session later for PH0, PH2 and PH4 | Physics, streets |
| S16 | Defaults: the streets wave-1 switches and the vegetation plant-detail parts are on by default on their branches | Opt-in until each has matched captures, a bench and the gate; keep `--arbor-fit` and `--inventory-trees` opt-in | Streets, vegetation |
| S17 | A new 4K CC0 woven-canvas set for awnings (34 materials at 533 px/m; no existing set fits) | Yes | Surfaces |
| S18 | The `--ms-ggx` hook in the shared lighting shader | Light takes it as part of its own merge | Surfaces, light |
| S19 | The gamepad dependency (GA2 F5) | Keyboard and mouse first; the vocabulary plan's backend when GA2 starts | Game |
| S20 | What `--play-hud` shows a new player, and the halo's dark-plate look | Minimal by default with the radar as a setting; judge the halo in a blind round before it ships | Game |
| S21 | Real-window runs need the display awake and unlocked | The owner keeps it awake during such runs; agents do not change system settings | Game |
| S22 | The SFMTA feed licence (revocable, no sublicence, notice required): may feed-driven vehicles and sign text ship? | Keep them opt-in and unpushed until the licence is read for shipping | Vehicles |
| S23 | Resume the stopped tracks (people, vehicles, camera, game, proof)? | Not as look loops. Resume each on its proof debts first; vehicles after streets lands and light's surface model; people after the world (the owner's ranking) | Five tracks |
| S24 | Who owns the rails' look in the street (groove, flangeway, trackway paving) | Streets, with VH4 supplying the rail data | Vehicles, streets |
| S25 | The gutter pan's source row: the state highway row (2 ft at 8.33 %) or an SF Public Works standard plan | The SF Public Works row if found; else the state row as a recorded deviation | Streets |
| S26 | Constants with no source: the 11 to 22° sun ramp in `--sky-fit`; the `--wire-junctions` join thresholds | Remove the ramp unless a value is cited; record the thresholds as deviations until sourced | Sky, props |
| S27 | Downloads: the park models and 4K park textures (missing on this machine), a second OSM city extract, the state's vehicle registration counts, wave buoy records, an inland fog source | Yes to the park assets now; the others once each licence and size are stated | Vegetation, streets, vehicles, water, sky |
| S28 | Prune the private caches: about 577 GB (proof), 211 GB (buildings), 184 GB (physics), 82 GB of lawn cache | Fix the lawn cache key first, then prune old hash folders by date | Proof, buildings, physics, vegetation |
| S29 | A new avatar source (the library avatars cap faces, hands and hair) | Not now: people come after the world | People |
| S30 | Stale "Today" lines found in parts 5.3, 5.4, 5.7, 5.10, 5.11, 5.14 and 5.19 (listed in 12.6) | Correct them in a separate docs commit | Status pass |

### 12.6 What changed since the last update

**2026-12-09, first entry.**

- The engine loop started at `46b37bbc` (= `origin/main`), with tracks
  for light, surfaces, sky, buildings, props, people, vehicles, camera,
  game and proof. Streets, vegetation, water and physics began as tracks
  too.
- The owner moved vegetation, water, streets (with ground height and
  collision on streets and buildings) and physics to separate sessions.
  Water starts after streets lands. Physics has no owner yet; the loop's
  `engine/streets` and `engine/water` were left as they were.
- People, vehicles, camera, game and proof stopped under the two-rounds
  rule. At the time of writing light, surfaces, sky and buildings were
  building their next round, and props had captured round 3 without
  filing it.
- A status pass checked every claimed rung against its branch. It
  lowered many claims, most often because a switch had no counter, no
  test log, or was refused by `--play` or `--connect`, or because the
  evidence came from a build made before the code was committed.
- This part was added.
- Found stale, not edited here: 5.3's geometry gate counts (they do
  not match the gate at `46b37bbc`); 5.4's asphalt-to-sidewalk ratio
  (0.91 to 0.97; it measures 0.69 to 0.78);
  5.7's stand-in list (the inventory found only standpipes and walk
  ped posts); 5.10's "Today" (SK2 stages 1 to 3 exist and are on in the
  play look; the fog literals sit in three shaders); 5.11 lists #91 as
  pending (merged 2026-12-08); 5.14's "Today" (the tunnel filter is on
  main, `--car-finish` and `--lot-cars` exist); 5.19's "Today" (main's
  `--play` draws the full HUD with the radar).

---

## Appendix A: how this sits with the other plans

| Plan | Relation |
| --- | --- |
| [VISUAL_QUALITY_GATE.md](VISUAL_QUALITY_GATE.md) | The judge. Unchanged by this plan |
| [PLANET-SCALE-PLAN.md](PLANET-SCALE-PLAN.md) | The long form of EN1, EN2, EN10, EN11 and EN16. Its sun step is LI1 here |
| [VEGETATION-PLAN.md](VEGETATION-PLAN.md) | Merged as 5.12; the long form of that section |
| [STREET-CREATOR-PLAN.md](STREET-CREATOR-PLAN.md) | The long form of ST2 to ST12. Its status line is stale: the new core exists as a first pass |
| [HILLS-PLAN.md](HILLS-PLAN.md) | The long form of TE; its trees and grass move to VG; its scale note is stale |
| [SF-OCEAN-PRODUCTION-PLAN.md](SF-OCEAN-PRODUCTION-PLAN.md) | The long form of WA1 and WA8 |
| [LAWN-SKY-PLAN.md](LAWN-SKY-PLAN.md) | Its sky stages are SK2; its lawn stages are V6 stage 2 |
| [TRAFFIC-LAB.md](TRAFFIC-LAB.md) | The tool behind LF1 |
| [VEHICLE-PHYSICS.md](VEHICLE-PHYSICS.md) | The record behind VH3 |
| [CITY_DATA_PIPELINE.md](CITY_DATA_PIPELINE.md) | The source policy stands; its staged proposal is replaced by DA1 to DA4 |
| [GAME-VOCAB-PLAN.md](GAME-VOCAB-PLAN.md) | Its game lane is GA and ON8; its world lane is spread over LI, SU, PF, CA, AU and VG |
| [GAME-REF-AUDIT.md](GAME-REF-AUDIT.md) | Its real-photograph numbers are kept as references; its generated targets are not |
| `PLATFORM-PLAN.md`, `VENUE-PACK-FORMAT.md` (drafts in another worktree) | The long form of ON1 to ON7 and IN1 |
| `AAA-PLAN.md` (a draft in another worktree) | Replaced by this plan; its claims, rules and milestones are kept |

**Where those plans disagree, and what this plan rules** (each a proposal
until the owner agrees, decision C4 and D2):

| Disagreement | Ruling |
| --- | --- |
| Protocol version 12 is planned by the planet plan and already used by vehicle inputs | One protocol change carries zones, the date and the plant digest, under a number taken when it lands |
| The 10 ms rule against a 16.6 ms judgment for play's look | 10 ms is the rule for defaults; the gate build may be judged at 16.6 ms on the way (D1) |
| Streets, the planet layer and the canopy surface each claim the 2.0 ms static line; vegetation re-cuts three other lines | One signed table (PF1) |
| The data pipeline's projection, datum and 384 m grid against the planet plan's | The planet plan's (DA3) |
| Street tiles cooked offline and published, or cooked on the client | On the client from compact sources, as the planet plan has it; the street plan's size and time per tile still apply |
| Street planting drawn by the street plan's props or by the plant library | Streets lay out zones and cut wells; the plant library draws everything alive |
| Hill trees and grass in the hills plan and in the vegetation plan | Vegetation owns them; the hills plan keeps ground and rock |
| Lane topology in the street plan and in the simulation | The street core owns it (ST5) |
| The second region: the Bay Area ring, or a left-hand and a European city | Both, for different proofs (C5) |
| Stored positions in game metres across several documents | All converted once by EN2; new ones are latitude and longitude |
| Sea level and tide: no stated owner | WA2 |
| The date and weather on the wire, planned twice | The clock's instant and the weather record, once (LI1, SK3) |
| The README counts six failing tests and the contributor guide eight | PF9 |

## Appendix B: the ids of earlier drafts

| Earlier id | Here |
| --- | --- |
| Light draft T0 | LI0, TL3, SU1's furnace test |
| Light draft T1 | TL1, TL2, TL11 |
| Light draft T2 | EN3, EN4, EN5 |
| Light draft L1 to L7 | LI1 to LI7 |
| Light draft S1 to S4 | SU1 to SU4 |
| Light draft D1 to D12 | B1 to B12 |
| Master draft decisions 1 to 12 | A1, D1, A2, A3, D5, D8, E1, A4, D6, F1, F2, C6 |
| Vocabulary plan P0, F, N, L | GA1, GA2, GA3, GA4 |
| Vocabulary plan H | ON8, ON9, PH11 |
| Vocabulary plan W1 to W24 | SU1, LI6, SU3, LI4, LI3 and LI5, LI4, TL3, LI7, LI6, LI5, SU3, PF4, PF4, PF4, EN13, PF3, V6, V8, V4, SK and CA4, CA2, AU5, CA1 and CA4, PH9 |
| Vocabulary plan Q1 to Q5 | QA3, TL4, TL8, TL7, GA6 |
| Planet plan P0 to P12 | EN1, EN2, EN10 (P2 to P4), EN11, EN16 (P6 to P8, P10 to P12), LI1 (P9) |
| Vegetation plan V0 to V13 | Unchanged, in 5.12 |
