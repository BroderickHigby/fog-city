# Pass or fail tests for a realistic Sutro Baths

Written before the code (owner's rule, 2026-12-24). A line counts as done only when its check passes.
Targets: the [colored view of about 1896](https://commons.wikimedia.org/wiki/File:Sutro_Baths_interior,_circa_1896.jpg)
and the [photo of May 1, 1896](https://commons.wikimedia.org/wiki/File:Sutro_Baths_Interior,_looking_northeast,_May_1,_1896.png), both in the public domain.

`A` is checked by `look.spec-node.mjs`, `bathers.spec-node.mjs` and `dive.spec-node.mjs`. `P` is checked on pictures of the same views before and after, clear and dusk.

| # | It passes when | Check |
|---|---|---|
| 1 | The gate says "Sutro Baths" on one side and "Point Lobos Avenue" on the other. Every letter stands between the posts, at least 30 cm clear of them, so it reads whole from anywhere on the walkway. | A, P |
| 2 | The Baths' signs are in gold calligraphy (Great Vibes). The Cliff House has a second script of its own (Playball), readable from the road 100 feet away. Both fonts have a free license, and together they are under 75 KB (was 70 KB: the first Cliff House script read as "Gliff House" from the road). | A, P |
| 3 | The walkway and the stairs are worn brown-gray planks. No plank is near white, and neighboring planks differ. | A, P |
| 4 | Lamp globes look round close up (24 sides or more), and hang under black enamel shades as in the photos. | A, P |
| 5 | Two visitors near each other on the walkway never wear the same body, hair or print. | A |
| 6 | The ironwork is the leaf green of the 1896 view, with arched ribs, rivets, and dirt and rust in it. | P |
| 7 | Palms stand in pots and 30 rings hang over the big pool. Nobody can walk through a pot, and no path of a visitor crosses one. | A, P |
| 8 | The water has no speckle from any view: far away it is a soft reflection, close up you see into the pool. | P |
| 9 | Glass has old, uneven, salty panes. It darkens at dusk with the sky and glows from the lamps inside. | P |
| 10 | Swimmers wear dark wool suits, have dark wet hair and are barefoot. | A, P |
| 11 | The route still works: from the street down the stairs, through the door, round the pools and back. | `site.spec-node.mjs` |
| 12 | No frame rate loss on the MacBook: a pair of runs, main against this, standing in the hall and at the gate. | Mac |
| 13 | Nothing of this loads until the player is within 1.1 km. | `entry.spec-node.mjs` |
| 14 | Nobody hangs still at the pool's edge with only hair above the rim (it looked like an orange ball). Pairs tread water 3.4 m out, talking, with head and shoulders in view from the walkway. | A, P |
| 15 | Close up, a swimmer's head, arms and legs stay joined through the whole stroke. The parts under the water show through it, darker with depth. | P |
| 16 | The walk works both ways, by day and by night, with the real keys: Cliff House veranda, its steps, the avenue, the baths and back. | P |
| 17 | From 6 feet every bather is a real person, of the same quality as the visitors on the deck: a face, natural hair, neck and shoulders in one skin, elbows and knees that bend without gaps. No flat color. | P |
| 18 | At least eight different people bathe, and no two neighbors are alike. Their wool suits of 1896 have braid at the collar, sleeves and hems, folds and a wet shine. Calves and feet are bare. | A, P |
| 19 | A bather keeps their skin, hair and suit from far to near. A heel never comes out of the water as a ball. | A, P |
| 20 | At Medium and High nobody within 50 feet of the player is drawn as a simple figure, whichever way the camera looks, also in the first seconds after arrival. | A, P |
| 21 | Whoever walks into the hall sees a dive within 15 seconds. The diver steps to the edge of the tower, bends the knees, jumps and falls on a true curve, hands or feet first. At least three kinds of dive, and now and then a belly flop. | A, P |
| 22 | The splash is where the body meets the water. Rings spread from it, and it sounds louder when closer. The belly flop splashes wider and louder. | A, P |
| 23 | The diver comes up, swims to the ladder, climbs out and goes up again, with no jump in place, no sliding, and nobody walks through a post, a rail or another person. | A, P |
