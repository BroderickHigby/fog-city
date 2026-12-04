# Spoken lines in Fog City (waterfront/)

Written by `node scripts/audio/generate-game-voices.mjs --inventory`. "Recorded" means an MP3 exists for that voice.
A line with no recording shows as a caption only. The browser's built-in voice speaks only with `?robotVoice=1` (testing).

## Summary

| Group | Lines | Voices | Recordings | Recorded |
| --- | --- | --- | --- | --- |
| Bay FM city guide (bay-fm/guide-lines.json) | 103 | a Host A · Ray, b Host B · Mack | 206 | 206 |
| Dax (race) | 110 | dax | 110 | 0 |
| Race: Bay FM traffic line | 1 | bayfm-a, bayfm-b | 2 | 0 |
| Street reactions | 4 | street-1, street-2, street-3 | 12 | 0 |
| Passengers | 0 | (no spoken passenger lines in the game) | 0 | 0 |

Game voices outside the guide: 0 of 124 recordings exist.

## Dax, race Bay FM line and street reactions

| Id | Speaker | Text | Voices | Recorded | Source |
| --- | --- | --- | --- | --- | --- |
| bay-fm-traffic-a-acaeb51b | Bay FM | Bay FM traffic. A hot pink Spider wants a race. Honk if you dare. | bayfm-a, bayfm-b | bayfm-a no, bayfm-b no | race/state.mjs LINES.narrator[0] |
| was-that-a-honk-002d86da | Dax | Was that a honk or a cry for help? Want to race? | dax | dax no | race/state.mjs LINES.challenge[0] |
| want-to-race-a-579f3b82 | Dax | Want to race? A thousand bucks. You can keep the meter running. | dax | dax no | race/state.mjs LINES.challenge[1] |
| you-me-the-marina-10a375e7 | Dax | You, me, the Marina. I'm pre-revenue, so I need this. | dax | dax no | race/state.mjs LINES.challenge[2] |
| nice-cab-does-it-bb25b963 | Dax | Nice cab. Does it come in fast? One thousand says no. | dax | dax no | race/state.mjs LINES.challenge[3] |
| a-honk-finally-some-48acc05e | Dax | A honk! Finally, some inbound interest. Want to race? | dax | dax no | race/state.mjs LINES.challenge[4] |
| ferry-building-to-the-8465e2da | Dax | Ferry Building to the Marina. Loser pays a grand. Honk if you're funded. | dax | dax no | race/state.mjs LINES.daxOffers[0] |
| this-is-dax-pink-1e530fc1 | Dax | This is Dax. Pink Spider, Ferry Building, extremely bored. Want to race? | dax | dax no | race/state.mjs LINES.menuOffer[0] |
| drop-your-customer-first-1ba57dd8 | Dax | Drop your customer first. I don't race with witnesses. | dax | dax no | race/state.mjs LINES.fare[0] |
| finish-your-fare-i-d47fa47e | Dax | Finish your fare. I can wait. I'm between ventures. | dax | dax no | race/state.mjs LINES.fare[1] |
| thought-so-382a323a | Dax | Thought so. | dax | dax no | race/state.mjs LINES.decline[0] |
| smart-protect-your-downside-9b40070d | Dax | Smart. Protect your downside. | dax | dax no | race/state.mjs LINES.decline[1] |
| no-fine-ill-go-0fac38fb | Dax | No? Fine. I'll go disrupt someone else. | dax | dax no | race/state.mjs LINES.decline[2] |
| three-honks-then-you-7e1266c3 | Dax | Three honks. Then you learn about acceleration. | dax | dax no | race/state.mjs LINES.countdown[0] |
| on-the-third-honk-da44c1ef | Dax | On the third honk. Try to keep up with the pitch. | dax | dax no | race/state.mjs LINES.countdown[1] |
| three-honks-the-last-65833775 | Dax | Three honks. The last one is long. Like my runway, I hope. | dax | dax no | race/state.mjs LINES.countdown[2] |
| eyes-up-cabbie-go-6b45799e | Dax | Eyes up, cabbie. Go on my third honk. | dax | dax no | race/state.mjs LINES.countdown[3] |
| this-view-of-you-98a5f9f0 | Dax | This view of you in my mirror? Ten out of ten. | dax | dax no | race/state.mjs LINES.heLeads[0]; race/dax-lines.mjs heOvertakes[0] |
| im-not-ahead-im-68685714 | Dax | I'm not ahead. I'm early. Like every great founder. | dax | dax no | race/state.mjs LINES.heLeads[1] |
| dont-worry-second-place-5696e7ab | Dax | Don't worry. Second place is a learning opportunity. | dax | dax no | race/state.mjs LINES.heLeads[2] |
| youre-a-fast-follower-0e014eac | Dax | You're a fast follower. Emphasis on follower. | dax | dax no | race/state.mjs LINES.heLeads[3] |
| firstmover-advantage-look-it-3e456745 | Dax | First-mover advantage. Look it up later. You have time. | dax | dax no | race/state.mjs LINES.heLeads[4] |
| im-not-behind-im-99186607 | Dax | I'm not behind. I'm in stealth mode. | dax | dax no | race/state.mjs LINES.youLead[0] |
| fine-im-letting-you-71fd51ee | Dax | Fine. I'm letting you lead. It's called servant leadership. | dax | dax no | race/state.mjs LINES.youLead[1] |
| okay-that-pass-was-c1304f88 | Dax | Okay, that pass was rude. I respect it. I hate it. | dax | dax no | race/state.mjs LINES.youLead[2]; race/dax-lines.mjs youOvertake[0] |
| enjoy-the-lead-its-e99aebd5 | Dax | Enjoy the lead. It's a beta. It has bugs. | dax | dax no | race/state.mjs LINES.youLead[3] |
| okay-who-gave-the-24af6df1 | Dax | Okay, who gave the taxi a growth plan? | dax | dax no | race/state.mjs LINES.youLead[4] |
| youre-a-thousand-down-415e899e | Dax | You're a thousand down. I'd call it tuition. | dax | dax no | race/state.mjs LINES.heWins[0] |
| and-thats-the-exit-e929f0bd | Dax | And that's the exit. One thousand, please. I accept all forms of regret. | dax | dax no | race/state.mjs LINES.heWins[1] |
| a-grand-in-the-2922c4a3 | Dax | A grand in the hole, cabbie. Honk when you want to make it two. | dax | dax no | race/state.mjs LINES.heWins[2] |
| thats-a-thousand-you-ed666511 | Dax | That's a thousand. You can earn it back, one fare at a time. | dax | dax no | race/state.mjs LINES.heWins[3] |
| that-didnt-count-my-ff14854e | Dax | That didn't count. My tires were cold. My heart was cold. | dax | dax no | race/state.mjs LINES.youWin[0] |
| a-thousand-dollars-fine-26d7515e | Dax | A thousand dollars. Fine. Do you take equity? | dax | dax no | race/state.mjs LINES.youWin[1] |
| i-let-you-win-c509ba45 | Dax | I let you win. It's a retention strategy. | dax | dax no | race/state.mjs LINES.youWin[2] |
| one-thousand-im-wiring-ee9574fb | Dax | One thousand. I'm wiring it. Allow three to five business years. | dax | dax no | race/state.mjs LINES.youWin[3] |
| leaving-early-ill-take-54926246 | Dax | Leaving early? I'll take that as a thousand. | dax | dax no | race/state.mjs LINES.forfeit[0] |
| race-off-nobody-saw-e4538fb4 | Dax | Race off. Nobody saw that. | dax | dax no | race/state.mjs LINES.cancel[0] |
| keep-the-change-cabbie-01a89842 | Dax | Keep the change, cabbie. And the distance. | dax | dax no | race/dax-lines.mjs heOvertakes[1] |
| youre-in-my-slipstream-a90704d4 | Dax | You're in my slipstream. That's as close as you get to my network. | dax | dax no | race/dax-lines.mjs heOvertakes[2] |
| this-is-my-moat-8216e3ff | Dax | This is my moat. It's called being in front. | dax | dax no | race/dax-lines.mjs heOvertakes[3] |
| is-that-you-back-8f76faba | Dax | Is that you back there? I thought it was a mailbox. | dax | dax no | race/dax-lines.mjs heOvertakes[4] |
| that-cab-has-no-93d56b2d | Dax | That cab has no business being that fast. Who's your investor? | dax | dax no | race/dax-lines.mjs youOvertake[1] |
| youre-ahead-check-your-17ac68a8 | Dax | You're ahead? Check your telemetry. Then check mine. | dax | dax no | race/dax-lines.mjs youOvertake[2] |
| enjoy-it-im-ab-8ba1b608 | Dax | Enjoy it. I'm A/B testing losing. | dax | dax no | race/dax-lines.mjs youOvertake[3] |
| slow-down-youll-scare-4764d805 | Dax | Slow down! You'll scare the investors. I mean me. | dax | dax no | race/dax-lines.mjs youOvertake[4] |
| that-wall-had-the-f20220a8 | Dax | That wall had the right of way. | dax | dax no | race/dax-lines.mjs youCrash[0] |
| curb-rash-on-a-aa2a8462 | Dax | Curb rash on a taxi. It's a look. | dax | dax no | race/dax-lines.mjs youCrash[1] |
| fail-fast-they-said-f7da1c86 | Dax | Fail fast, they said. Not into a wall. | dax | dax no | race/dax-lines.mjs youCrash[2] |
| bold-line-the-lamp-237f9bc9 | Dax | Bold line. The lamp post disagreed. | dax | dax no | race/dax-lines.mjs youCrash[3] |
| was-that-on-purpose-b38277ee | Dax | Was that on purpose? Pretend it was on purpose. | dax | dax no | race/dax-lines.mjs youCrash[4] |
| the-city-thanks-you-58688d9d | Dax | The city thanks you for testing that pole. | dax | dax no | race/dax-lines.mjs youCrash[5] |
| i-meant-to-do-b7076fdb | Dax | I meant to do that. It's called a pivot. | dax | dax no | race/dax-lines.mjs heCrashes[0] |
| that-corner-moved-somebody-712a4009 | Dax | That corner moved. Somebody moved that corner. | dax | dax no | race/dax-lines.mjs heCrashes[1] |
| im-fine-the-asset-2cc410e8 | Dax | I'm fine! The asset is fine! Mostly! | dax | dax no | race/dax-lines.mjs heCrashes[2] |
| that-was-a-stress-bae0693c | Dax | That was a stress test. We passed. Mostly. | dax | dax no | race/dax-lines.mjs heCrashes[3] |
| brakes-are-a-mindset-b15347de | Dax | Brakes are a mindset. Mine was elsewhere. | dax | dax no | race/dax-lines.mjs heSlips[0] |
| brief-setback-ill-blog-6f4274ee | Dax | Brief setback. I'll blog about it. | dax | dax no | race/dax-lines.mjs heSlips[1] |
| okay-that-slide-was-75d6f665 | Dax | Okay, that slide was clean. Who taught a cab to do that? | dax | dax no | race/dax-lines.mjs youDrift[0] |
| sideways-in-a-taxi-35db8516 | Dax | Sideways in a taxi. My whole worldview just understeered. | dax | dax no | race/dax-lines.mjs youDrift[1] |
| smoke-off-a-taxi-99c3459f | Dax | Smoke off a taxi. Now I've seen everything. | dax | dax no | race/dax-lines.mjs youDrift[2] |
| fine-that-was-pretty-638177ff | Dax | Fine. That was pretty. I'm still better looking. | dax | dax no | race/dax-lines.mjs youDrift[3] |
| where-did-a-cab-755f3641 | Dax | Where did a cab get boost? Is that street legal? Is anything? | dax | dax no | race/dax-lines.mjs youBoost[0] |
| oh-were-burning-runway-489d19db | Dax | Oh, we're burning runway now. | dax | dax no | race/dax-lines.mjs youBoost[1] |
| whoa-somebody-closed-a-915944bb | Dax | Whoa. Somebody closed a round. | dax | dax no | race/dax-lines.mjs youBoost[2] |
| go-on-spend-it-565114a3 | Dax | Go on, spend it all. Classic first-time founder. | dax | dax no | race/dax-lines.mjs youBoost[3] |
| boost-on-this-is-b7fe8b5b | Dax | Boost on. This is what a ten-x looks like. | dax | dax no | race/dax-lines.mjs heBoosts[0] |
| hold-my-oat-milk-6ddbc325 | Dax | Hold my oat milk. | dax | dax no | race/dax-lines.mjs heBoosts[1] |
| deploying-capital-ddfd09b0 | Dax | Deploying capital. | dax | dax no | race/dax-lines.mjs heBoosts[2] |
| scaling-scaling-scaling-7c53cbf3 | Dax | Scaling. Scaling. Scaling! | dax | dax no | race/dax-lines.mjs heBoosts[3] |
| this-is-too-close-1c015b6d | Dax | This is too close. I did not model this scenario. | dax | dax no | race/dax-lines.mjs close[0] |
| dont-you-dare-i-98827fe7 | Dax | Don't you dare. I already spent this money. | dax | dax no | race/dax-lines.mjs close[1] |
| photo-finish-i-photograph-b97a3fad | Dax | Photo finish! I photograph better. That should count. | dax | dax no | race/dax-lines.mjs close[2] |
| hey-careful-with-the-3c19e7d8 | Dax | Hey. Careful with the people. Not funny. | dax | dax no | race/dax-lines.mjs people[0] |
| watch-the-crosswalk-i-1307fd5c | Dax | Watch the crosswalk. I mean it. People first. | dax | dax no | race/dax-lines.mjs people[1] |
| fine-the-grand-is-35e4895b | Dax | Fine, the grand is yours. Two hundred says you can't catch me. | dax | dax no | race/dax-lines.mjs chaseStartHunt[0] |
| winners-bonus-is-in-1604f4e8 | Dax | Winner's bonus is in the Presidio. Come and get it. | dax | dax no | race/dax-lines.mjs chaseStartHunt[1] |
| you-owe-me-a-722a200b | Dax | You owe me a grand. Run if you like. I know where the Presidio ends. | dax | dax no | race/dax-lines.mjs chaseStartRun[0] |
| leaving-without-paying-make-68352e08 | Dax | Leaving without paying? Make it to Fort Point and we'll call it even. | dax | dax no | race/dax-lines.mjs chaseStartRun[1] |
| back-off-this-car-87839d74 | Dax | Back off! This car is a lease! | dax | dax no | race/dax-lines.mjs chaseCloseHunt[0] |
| no-touching-the-deposit-072aba30 | Dax | No touching. The deposit on this thing is unreal. | dax | dax no | race/dax-lines.mjs chaseCloseHunt[1] |
| personal-space-i-have-d15c71db | Dax | Personal space! I have a brand to protect. | dax | dax no | race/dax-lines.mjs chaseCloseHunt[2] |
| right-behind-you-cabbie-fc0790c6 | Dax | Right behind you, cabbie. Like a recurring invoice. | dax | dax no | race/dax-lines.mjs chaseCloseRun[0] |
| i-can-read-your-c8b10c18 | Dax | I can read your meter from here. | dax | dax no | race/dax-lines.mjs chaseCloseRun[1] |
| pull-over-lets-talk-489219e6 | Dax | Pull over. Let's talk payment terms. | dax | dax no | race/dax-lines.mjs chaseCloseRun[2] |
| losing-you-this-is-8f9a5bc0 | Dax | Losing you! This is the best part of my week. | dax | dax no | race/dax-lines.mjs chaseGapHunt[0] |
| is-that-a-taxi-0e7c4358 | Dax | Is that a taxi in my mirror or a rounding error? | dax | dax no | race/dax-lines.mjs chaseGapHunt[1] |
| where-did-you-learn-e6a0bf40 | Dax | Where did you learn to drive like that? Never mind. Stop. | dax | dax no | race/dax-lines.mjs chaseGapRun[0] |
| fine-run-interest-compounds-bee1b4f2 | Dax | Fine, run. Interest compounds. | dax | dax no | race/dax-lines.mjs chaseGapRun[1] |
| halfway-i-can-smell-b23a12e8 | Dax | Halfway. I can smell the exit. | dax | dax no | race/dax-lines.mjs chaseHalfway[0] |
| crissy-field-lovely-cant-7d15e544 | Dax | Crissy Field! Lovely. Can't stop. Being chased. | dax | dax no | race/dax-lines.mjs chaseHalfway[1] |
| welcome-to-the-presidio-d2f2e0ce | Dax | Welcome to the Presidio. I come here to think. Not today. | dax | dax no | race/dax-lines.mjs chasePresidio[0] |
| the-bridge-is-right-42d3389e | Dax | The bridge is right there. Take a photo. From back there. | dax | dax no | race/dax-lines.mjs chaseMarine[0] |
| you-caught-me-two-69b9b508 | Dax | You caught me. Two hundred more. That was my lunch budget. | dax | dax no | race/dax-lines.mjs caughtHunt[0] |
| okay-okay-hands-off-807eb3bf | Dax | Okay, okay. Hands off the paint. I'm pulling over. | dax | dax no | race/dax-lines.mjs caughtHunt[1] |
| you-keep-the-grand-cab38e82 | Dax | You keep the grand. The two hundred stays with me. It's vesting. | dax | dax no | race/dax-lines.mjs escapedHunt[0] |
| and-im-gone-like-0c6bdfe8 | Dax | And I'm gone. Like my last startup. | dax | dax no | race/dax-lines.mjs escapedHunt[1] |
| caught-you-the-thousand-f8e5171b | Dax | Caught you. The thousand stands. I accept tips. | dax | dax no | race/dax-lines.mjs caughtRun[0] |
| gotcha-a-grand-as-436be159 | Dax | Gotcha. A grand, as agreed. Nice try, though. | dax | dax no | race/dax-lines.mjs caughtRun[1] |
| fine-were-even-tell-273f67c4 | Dax | Fine. We're even. Tell no one a taxi lost me. | dax | dax no | race/dax-lines.mjs escapedRun[0] |
| you-got-away-the-0a2b2cb3 | Dax | You got away. The grand is forgotten. I'm not crying, it's the fog. | dax | dax no | race/dax-lines.mjs escapedRun[1] |
| letting-me-go-wise-0e838448 | Dax | Letting me go? Wise. I bite. Financially. | dax | dax no | race/dax-lines.mjs letGoHunt[0] |
| pulling-over-smart-the-d3ad5550 | Dax | Pulling over? Smart. The thousand stands. | dax | dax no | race/dax-lines.mjs letGoRun[0] |
| whoa-okay-that-was-a1c87882 | Dax | Whoa! Okay. That was a strategic pivot. | dax | dax no | race/contact-lines.mjs spun[0] |
| was-that-contact-im-25c17626 | Dax | Was that contact? I'm telling my lawyer. I don't have a lawyer. | dax | dax no | race/contact-lines.mjs spun[1] |
| rude-i-meant-to-b16de220 | Dax | Rude! I meant to face that way. | dax | dax no | race/contact-lines.mjs spun[2] |
| hey-thats-a-lease-a71bf7e7 | Dax | Hey! That's a lease! Give me back the asset! | dax | dax no | race/contact-lines.mjs stolen[0] |
| you-cant-take-my-6319d4e7 | Dax | You can't take my car! I'm a founder! | dax | dax no | race/contact-lines.mjs stolen[1] |
| okay-fine-i-was-570f1c9c | Dax | Okay, fine, I was getting out anyway. Slowly. With dignity. | dax | dax no | race/contact-lines.mjs stolen[2] |
| fine-ill-take-yours-ffdb3b71 | Dax | Fine. I'll take yours. It smells like airport. | dax | dax no | race/contact-lines.mjs swapped[0] |
| your-taxi-sure-disruption-6ca1581d | Dax | Your taxi? Sure. Disruption goes both ways! | dax | dax no | race/contact-lines.mjs swapped[1] |
| nobody-steals-from-me-3abd1eb5 | Dax | Nobody steals from me. I borrow back. | dax | dax no | race/contact-lines.mjs swapped[2] |
| hey-watch-it-43c96ce0 | Walker | Hey, watch it! | street-1, street-2, street-3 | street-1 no, street-2 no, street-3 no | contact-effects/street-reactions.mjs STREET_LINES[0] |
| whoa-easy-dafcf8db | Walker | Whoa, easy! | street-1, street-2, street-3 | street-1 no, street-2 no, street-3 no | contact-effects/street-reactions.mjs STREET_LINES[1] |
| hey-im-walking-here-23ba4a4d | Walker | Hey! I’m walking here! | street-1, street-2, street-3 | street-1 no, street-2 no, street-3 no | contact-effects/street-reactions.mjs STREET_LINES[2] |
| watch-the-road-f4edaa0a | Walker | Watch the road! | street-1, street-2, street-3 | street-1 no, street-2 no, street-3 no | contact-effects/street-reactions.mjs STREET_LINES[3] |

## Bay FM city guide

| Id | Kind | Text | Host a | Host b |
| --- | --- | --- | --- | --- |
| ferry-building | place | The Ferry Building opened in 1898. Its 245-foot clock tower took its cue from a bell tower in Seville, and it has now outlasted two major earthquakes. | yes | yes |
| ferry-clock | place | Look up at the clock. Each of the four dials is 22 feet across, so being late around here is a very public matter. | yes | yes |
| embarcadero-freeway | place | A double-decker freeway used to run right over this road. After the 1989 earthquake the city tore it down, and by 1991 it was gone. The view stayed. | yes | yes |
| pier-15-science | place | Pier 15 is a science museum founded in 1969 by the physicist Frank Oppenheimer. Yes, the brother. It moved here from the Palace of Fine Arts in 2013. | yes | yes |
| coit-tower-view | place | Up on the hill, Coit Tower. Built in 1933 with money Lillie Hitchcock Coit left to beautify the city. The fire hose nozzle story is a myth. | yes | yes |
| coit-tower | place | Inside Coit Tower are fresco murals painted by more than twenty artists. The tower itself is 210 feet of unpainted concrete, the height of fashion in 1933. | yes | yes |
| telegraph-parrots | place | Telegraph Hill has a flock of wild parrots. They are parakeets native to Peru and Ecuador, and they have never once kept their voices down. | yes | yes |
| telegraph-hill-name | place | Telegraph Hill is named for a semaphore put up here in 1849. It signaled to the city what kind of ship was coming through the Golden Gate. | yes | yes |
| washington-square | place | Lillie Coit's will paid for two things: the tower on the hill, and the statue of volunteer firefighters here in Washington Square. She liked firemen. It shows. | yes | yes |
| f-line | place | Those streetcars are the real thing. The F line runs vintage cars from cities around the world, including trams built in the 1920s for Milan. | yes | yes |
| alcatraz-view | place | Out in the bay, Alcatraz. A mile and a quarter offshore, and a federal prison from 1934 to 1963. The boat leaves from right here, and it does come back. | yes | yes |
| liberty-ship | place | Of 2,710 Liberty ships built in World War Two, two still sail. One is berthed at Pier 35. In 1994 it steamed back to Normandy for D-Day's fiftieth anniversary. | yes | yes |
| pier-39 | place | Pier 39 opened in 1978. From the end of it you can see Alcatraz, Angel Island and both bridges, which is a lot of postcard for one pier. | yes | yes |
| sea-lions | place | The sea lions took over Pier 39's docks in 1989. The record crowd is about 1,700 of them, in one Thanksgiving week. Nobody sent an invitation. | yes | yes |
| pier-45-submarine | place | Docked at Pier 45: the Pampanito, a World War Two submarine with six war patrols behind it. A museum since 1982, and still roomier than some apartments in this town. | yes | yes |
| hyde-street-pier | place | Before the bridges, Hyde Street Pier was where you drove your car onto a ferry to cross the bay. Then came 1937, and the bridge won. | yes | yes |
| hyde-turnaround | place | The cable car is turned around here by hand. The cable under the street moves at a steady nine and a half miles an hour. So do you. | yes | yes |
| ghirardelli-square | place | Ghirardelli Square was a chocolate works. In 1964 it reopened as shops and restaurants, an early case of saving an old factory by filling it with lunch. | yes | yes |
| maritime-museum | place | That white building shaped like an ocean liner was built by the WPA in the 1930s as a public bathhouse. Today it is the Maritime Museum. | yes | yes |
| alcatraz-occupation | place | In November 1969 Native American activists occupied Alcatraz and held it for more than nineteen months. You can see the island from this cove. | yes | yes |
| fort-mason | place | Fort Mason was the Army's port of embarkation. In World War Two more than a million and a half people shipped out to the Pacific from these piers. | yes | yes |
| marina-green | place | In 1915 this shoreline was a world's fair. The Panama-Pacific Exposition covered 636 acres between Fort Mason and the Presidio. Then they took nearly all of it down. | yes | yes |
| marina-landfill | place | Much of the Marina is built on landfill. It is lovely, it is level, and in the 1989 earthquake it briefly behaved like a liquid. Geologists call that liquefaction. | yes | yes |
| wave-organ | place | Out on the jetty is the Wave Organ, built in 1986. Twenty-five pipes let the tide do the playing, and the stonework came from a demolished cemetery. | yes | yes |
| palace-of-fine-arts | place | The Palace of Fine Arts was built for the 1915 fair by Bernard Maybeck, as a make-believe ruin. The city liked it enough to rebuild it between 1964 and 1974. | yes | yes |
| presidio | place | The Presidio began as a Spanish fort in 1776 and stayed a military post for 219 years. In 1994 the Army handed it to the Park Service. | yes | yes |
| tunnel-tops | place | Presidio Tunnel Tops opened in 2022: fourteen acres of park laid over the highway tunnels. It is one way to deal with a freeway. | yes | yes |
| crissy-field | place | Crissy Field was an Army airfield. In June 1924 the first dawn-to-dusk flight across the United States landed right here. Today the traffic is mostly kites and dogs. | yes | yes |
| fort-point | place | Fort Point went up between 1853 and 1861 to guard the Golden Gate against an enemy that never came. The bridge was built with an arch to step over it. | yes | yes |
| golden-gate-bridge | place | The Golden Gate Bridge opened on May 27, 1937. The main span is 4,200 feet and the towers stand 746 feet tall. It photographs well. | yes | yes |
| golden-gate-color | place | The color is International Orange, picked by the architect Irving Morrow. The Navy wanted black and yellow stripes. Be glad the Navy lost. | yes | yes |
| golden-gate-net | place | During construction a safety net hung under the bridge. It caught nineteen men, who formed the Half Way to Hell Club. Membership was by accident only. | yes | yes |
| lombard-street | place | Lombard's crooked block has eight hairpin turns. They went in in 1922, because the hill's 27 percent grade was too steep for most cars. | yes | yes |
| columbus-bookshop | place | This bookshop opened in 1953 as the country's first all-paperback bookstore. A few years later its owner was tried for publishing a poem called Howl. | yes | yes |
| sentinel-building | place | The flatiron on this corner was under construction when the 1906 earthquake hit, which slowed things down. It was finished in 1907 anyway. | yes | yes |
| portsmouth-square | place | In July 1846 a Navy captain and seventeen men raised the first American flag in San Francisco on this square. The city has been raising things here ever since. | yes | yes |
| first-cable-car | place | San Francisco's first cable car line climbed Clay Street from here. The first run was in August 1873, at four in the morning by one account. Fewer witnesses that way. | yes | yes |
| pyramid | place | The Pyramid was finished in 1972 at 853 feet. It was the tallest building in San Francisco for forty-five years. Some locals call it Big Pointy. | yes | yes |
| old-saint-marys | place | Old Saint Mary's opened in 1854 as the city's first cathedral. Under the clock it says: Son, observe the time and fly from evil. Noted. | yes | yes |
| dragon-gate | place | Through the Dragon Gate at Bush and Grant is the oldest Chinatown in North America, and one of the largest Chinese enclaves outside Asia. | yes | yes |
| union-square | place | Union Square is not named for a labor union. It is named for the rallies held here in support of the Union on the eve of the Civil War. | yes | yes |
| lottas-fountain | place | That cast-iron fountain was a gift to the city in 1875 from the actress Lotta Crabtree. After the 1906 earthquake it was where people came to find each other. | yes | yes |
| powell-turntable | place | San Francisco once had 23 cable car lines. Three are left, and together they are the last manually operated cable car system in the world. | yes | yes |
| third-street-museum | place | The modern art museum on Third Street was founded in 1935. It was the first museum on the West Coast devoted solely to twentieth-century art. | yes | yes |
| tallest-tower | place | The tall one with the rounded top is 1,070 feet, the tallest building in San Francisco. It opened in 2018, sixty-one floors of people in meetings. | yes | yes |
| cupids-span | place | The giant bow and arrow is Cupid's Span, installed in 2002 by Claes Oldenburg and Coosje van Bruggen. The arrow is aimed at the ground. Draw your own conclusions. | yes | yes |
| bay-bridge | place | The Bay Bridge opened on November 12, 1936, six months before the Golden Gate. It has never quite forgiven the other one for getting the postcards. | yes | yes |
| yerba-buena-tunnel | place | Halfway across the Bay Bridge the road goes through Yerba Buena Island. That tunnel is 76 feet wide and 58 feet high, the largest-bore transportation tunnel in the world. | yes | yes |
| embarcadero-seawall | place | The Embarcadero is built on reclaimed land behind a three-mile seawall. The name is Spanish for a place to board a boat. The palms are just showing off. | yes | yes |
| ballpark-opened | place | When this ballpark opened in 2000, it was the first in the major leagues built without public funds since 1962. The tickets, however, were not free. | yes | yes |
| willie-mays-plaza | place | The ballpark's address is 24 Willie Mays Plaza, and 24 palm trees stand around his statue. He wore number 24. You may be sensing a theme. | yes | yes |
| third-street-bridge | place | This drawbridge opened in 1933. Its designer was Joseph Strauss, chief engineer of the Golden Gate Bridge, who was clearly just warming up. | yes | yes |
| peace-pagoda | place | The Peace Pagoda was a gift from Osaka, San Francisco's sister city, presented in 1968. It stands 100 feet tall, in five concrete tiers. | yes | yes |
| city-hall | place | City Hall's dome is 42 feet taller than the dome of the United States Capitol. Nobody in this town thinks that was an accident. | yes | yes |
| painted-ladies | place | The row of Victorians on Steiner Street is called Postcard Row. One developer, Matthew Kavanaugh, built them in the 1890s and lived in the big one next door. | yes | yes |
| haight-ashbury | place | In the summer of 1967 as many as a hundred thousand people came to this neighborhood. It was called the Summer of Love. Parking was already difficult. | yes | yes |
| golden-gate-park | place | Golden Gate Park is 1,017 acres and more than three miles long, and it was planted on sand dunes. That took a great deal of water and stubbornness. | yes | yes |
| conservatory | place | The Conservatory of Flowers was finished in 1879, which makes it the oldest building in the park. It is built of wood, not iron, which was the unusual choice. | yes | yes |
| tea-garden | place | The Japanese Tea Garden began as an exhibit at the 1894 world's fair. It is the oldest public Japanese garden in the United States. | yes | yes |
| bison-paddock | place | There are bison in this park. A herd has been kept here since 1891, and more than a hundred calves have been born in the paddock. | yes | yes |
| dutch-windmill | place | The Dutch Windmill was finished in 1903 to pump water for the park. It moved thirty thousand gallons an hour, and looked good doing it. | yes | yes |
| ocean-beach | place | Ocean Beach runs three and a half miles and is known for strong currents and summer fog. It is a beach for looking at. | yes | yes |
| legion-of-honor | place | The museum on this hill opened on Armistice Day, 1924. It copies a pavilion from the 1915 fair, which was itself a copy of a palace in Paris. | yes | yes |
| mission-dolores | place | Mission Dolores was founded in 1776. Its adobe chapel, finished in 1791, is the oldest intact building in San Francisco. It has seen some things. | yes | yes |
| dolores-park | place | Dolores Park was a pair of cemeteries until the 1890s. The graves moved out of town when city land got too expensive, even for the departed. | yes | yes |
| castro-theatre | place | The Castro Theatre opened in June 1922. The mayor came to the first screening, which was invitation only. Some things about this town never change. | yes | yes |
| vermont-street | place | Vermont Street, between 20th and 22nd, has seven sharp turns and is steeper than Lombard's famous block. Lombard just has the better publicist. | yes | yes |
| twin-peaks | place | Twin Peaks. Two hills, each about 925 feet, known as Eureka and Noe. On a clear day you get the whole city. On a foggy one you get the idea. | yes | yes |
| sutro-tower | place | That three-legged giant is Sutro Tower. It is 977 feet of antenna, switched on in 1973, and it was the tallest thing in town until 2018. | yes | yes |
| grace-cathedral | place | Grace Cathedral, top of Nob Hill. The main doors are casts of Ghiberti's Gates of Paradise in Florence, and the building took until 1964 to finish. | yes | yes |
| cable-car-powerhouse | place | Every cable car in the city is pulled from this one building. Four cables run under the streets at a steady nine and a half miles an hour. | yes | yes |
| steep-filbert | place | Filbert Street drops away here at a grade of thirty-one and a half percent. People call it the steepest street in town. It is actually tied for sixth. | yes | yes |
| fillmore-jazz | place | In the forties and fifties they called the Fillmore the Harlem of the West. Billie Holiday, Charlie Parker and John Coltrane all played these blocks. | yes | yes |
| south-park | place | South Park is an oval copied from a London square. It was built in 1855 with mansions all around it, long before anybody pitched a startup here. | yes | yes |
| un-charter | place | On June 26, 1945, the United Nations Charter was signed on a theatre stage in this building. The world agreed on something, right here on Van Ness. | yes | yes |
| living-roof | place | The science museum here wears a lawn for a hat. Its living roof covers two and a half acres, hills included. | yes | yes |
| tiled-steps | place | Up the hill is a staircase of 163 mosaic steps. Two artists designed it, the neighbors pitched in, and it opened in 2005. | yes | yes |
| twin-peaks-tunnel | place | The streetcars vanish into the hill here. When the Twin Peaks Tunnel opened in 1918 it ran more than two miles, the longest streetcar tunnel in the world. | yes | yes |
| mount-davidson | place | Mount Davidson is the highest natural point in the city, 928 feet, three more than Twin Peaks. The concrete cross on top stands 103 feet. | yes | yes |
| candlestick | place | Candlestick Point. A ballpark stood out here, and on August 29, 1966, the Beatles played their last show in it. Nobody knew that yet. | yes | yes |
| sutro-baths | place | Down on the rocks are the ruins of Sutro Baths. In 1896 it opened with seven pools under glass, the biggest indoor swimming place on Earth. It burned in 1966. | yes | yes |
| old-mint | place | The old Mint, finished in 1874. It rode out the 1906 earthquake and fire with a third of the country's gold reserves inside. | yes | yes |
| buried-ship | place | You are driving over a ship. The Niantic was run aground here in 1849 and turned into a warehouse. She was found again in 1978. | yes | yes |
| octagon-house | place | The house with eight sides was built in 1861. In 1951 it was picked up and moved across the street, corners and all. | yes | yes |
| balmy-alley | place | Balmy Alley, off 24th Street. The first murals went up in 1972, and a wave more followed in the mid-eighties. Drive slowly. It is a gallery. | yes | yes |
| buena-vista | place | That hill is Buena Vista, the oldest official park in San Francisco. It was set aside in 1867 under the plain name of Hill Park. | yes | yes |
| stern-grove | place | Stern Grove. The summer concerts here have been free since the very first one, in July 1938. Bring a blanket. | yes | yes |
| treasure-island | place | Treasure Island is man-made. It was piled up from rock and dredged sand in 1936 and '37 to hold a world's fair, and named after the pirate novel. | yes | yes |
| ident-1 | general | This is Bay FM. Keep the windows down and the radio up. | yes | yes |
| ident-2 | general | Bay FM, San Francisco. Good music, low fog, and no quiz at the end. | yes | yes |
| ident-3 | general | You are riding with Bay FM. Sit back. I will take it from here. | yes | yes |
| fog-1 | general | Marine fog over the city right now. Somewhere in there is a bridge. Take my word for it. | yes | yes |
| fog-2 | general | Bay FM fog report: yes. Headlights on, expectations low, views later. | yes | yes |
| night-1 | general | It is night on Bay FM. The city looks expensive from here, and for once it is free to look. | yes | yes |
| night-2 | general | Night shift on Bay FM. The streets are yours, the meter is still running, and I am not going anywhere. | yes | yes |
| dusk-1 | general | Wet streets at dusk. Every puddle is doing its best impression of a skyline. Bay FM. | yes | yes |
| dusk-2 | general | Dusk on Bay FM. The lamps are coming on and the road is still damp, so brake like you mean it. | yes | yes |
| clear-1 | general | Clear afternoon on Bay FM. You can see all the way across the bay, which around here counts as breaking news. | yes | yes |
| morning-1 | general | Early morning on Bay FM. The light is low, the streets are quiet, and the coffee line already is not. | yes | yes |
| blue-hour-1 | general | Blue hour on Bay FM. The sky has gone the color of a good suit and the lamps just came on. Nice time for a drive. | yes | yes |
| quiet-1 | general | Nothing famous on this block, as far as I know. Sometimes a street is just a street. Bay FM. | yes | yes |
| quiet-2 | general | Bay FM, still here. So are you, apparently. Good. | yes | yes |
| quiet-3 | general | Quiet stretch. If you want a fact, find a landmark. If you want peace, keep doing exactly this. Bay FM. | yes | yes |
