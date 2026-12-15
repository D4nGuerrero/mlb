# Underground Baseball world migration

## Audit

Rust calculates outcomes and records runner paths, fielding and the new lineup. The worker can probe a delivery before resolving a swing. Keep this boundary, the seeded input log, and headless seasons. Only the presentation consumes these records.

Previously UndergroundBaseball committed the result at reveal and released the next pitch on a timeout. PitchScene and broadcast sampled a Program, sometimes rewinding the picture. Actors belonged to camera-ready roles (hitter, runner on first, relay receiver). The dugout assigned occupants by exclusion and advanced a private on-deck clock. No one owned a player's location across these steps. Extending Program would delay the next pitch without solving identity, ownership or concurrent work.

## Order of migration

1. Give each club member one game-long identity, intent, location, equipment, synthetic tendencies and memory. Use a small task queue and a monotonic clock. There are fewer than 100 people. A general ECS, pathfinding mesh and behavior tree can wait until there is a concrete need.
2. Bridge the existing specialized live poses to these people. Move dead-ball travel, equipment exchanges and changes of sides out of camera cuts. Route people through actual dugout entrances. Release the next pitch on readiness. Keep skip and statistical play independent.
3. Let manager, seat, player-follow and free cameras read the same game. Keep historical replay out of the live event stream. Validate without WebGL and vary frame rates, seed, roles and event order.
4. Incrementally replace remaining live pose writers and clock-based broadcast cues. Add collision avoidance, equipment inventories and further staff tasks only as needed. Keep separate visual snapshots for rewind. Migrate interactive batting and pitching practice after the game view.

## Ownership

A simulation result is read-only. Presentation tasks may never change a run, create an out, reorder the lineup or consume the baseball RNG. The scene can lend a person a detailed pose for a live action. A movement task takes over from the last known location and releases its rig on arrival. The camera can select a subject but never request an action. Presentation traits are fictional defaults, including the reaction to a frustrating strikeout. They are separate from reference-derived swing and pitching motion data.

## What runs today

The Game tab owns a StadiumWorld for the active matchup and seed. Preview and replay use isolated instances. The broadcast adapter reads the live event before the director samples any inserted slow-motion picture. Live rigs publish their most recent root locations. The agent map handles off-play movement with a 30 Hz step, acceleration, stride distance, game-local traits and independent destinations. A brief roster return can overlap a later pitch. Infield returns use the last recorded receiver and a separate visual throw. The pitcher must never receive credit for an additional statistical play.

After a third out in Broadcast, the world compares the previous deployment with the next defensive card, batting order and extra-inning runner. Agents use the stair lanes, rack, circle, box and defensive stations. The helmet reaction uses runners' starting bases. Two teammates wait for one another before exchanging equipment. The attendant follows the dropped helmet. The next half starts when the break clock expires and all tasks finish. Fast play and Skip bypass travel intentionally.

Use **Manager** to look around from either rail. **Spectator** has a dice button for another seat. **Whole field** shows the diamond and outfield. In **Follow player**, choose someone from either club and open the sliders to edit fictional tendencies for this game. Changes affect new tasks and routines. They do not change the Rust inputs. **Test plays → Pitch** includes third-out fielding and strikeout scenarios. The speed menu beside the camera changes the Game clock at any point from 1× to 8×. The half-speed replay setting multiplies that rate by 0.5. The clock re-anchors to the current frame when you change speed. Audio plays at its original sample rate.

## Between pitches and first-base coverage

* In Broadcast the camera holds on routine pitch returns. A foul uses a separate replacement ball from the umpire’s belt. The catcher turns, accepts it, throws back and settles into his crouch. Coarse dirt and backstop bounds determine which fouls leave a loose ball for retrieval. Each club’s **Bat attendant** can be selected in **Follow player**. Attendants have seats outside the dugouts and queue equipment jobs, including helmet pickup and umpire resupply at side changes after fouls. Supply is a visual count of balls used, with no limit on inventory.
* For a ball in play, the final defender can return it directly, use a middle infielder on deep catches, or carry it back when the pitcher covered first. The presentation keeps separate ownership for loose objects and the live ball. The walk-up can overlap these actions. A slow-motion swing samples its own historical approach time so the live walk-up cannot hide the bat.
* The runner model uses individual sprint speeds, a 0.275 second start delay and 1.36 seconds of linear acceleration. At 27 ft/s, time to first is about 4.29 seconds. [Statcast](https://baseballsavant.mlb.com/leaderboard/sprint_speed) measures the fastest one-second window. The ramp is a modeling assumption.
* Rust evaluates right-side infield grounders using a [pitcher coverage route](https://pitchertraining.com/pitching-drills/fielding/covering-first-base-drill/). It compares a first baseman’s carry with a feed and the pitcher’s projected arrival. The 0.24 second read, acceleration, route bend, position speeds and transfer times are estimates. Try **Test plays → Fielding → 3–1 groundout**, **3U groundout** and **3–6–1 double play**. The headless season model stays separate.

Run `node --experimental-strip-types engine/tests/world.mjs` with Node 22. It exercises both directions of travel, replay-safe task creation, the DH branch, equipment recovery, clock rates, seat regions and a recorded infield throw. Run `npm run check:sim` and the animation and hitting suites for the adapter.

## Between innings in Game → Broadcast

Use **Test plays → Pitch → Third out · Fielding play** or **Third out · Strikeout with RISP**. The clock appears at lower left. Switch between Free camera, Whole field, Follow player and Broadcast without changing the drills. At 8× a normal 120-second countdown takes 15 real seconds.

* [MLB’s warm-up rules](https://www.mlb.com/glossary/rules/warmup-pitches) specify the regular-season timer, the signal with 25 seconds left and release before 20. This implementation starts after the last play concludes. A delayed starting catcher can hold the countdown until dugout entry, with a rostered backup warming the pitcher if available. It does not model every exception, postseason timers or enforce the next live windup deadline.
* The throw to second is a baseball routine mentioned in [MLB’s timer clarification](https://www.mlb.com/news/mlb-clarifies-2023-rule-changes). The sweeping tag, backup route, team drills, equipment routines, pitch effort and maintenance cadence are simulation choices. A souvenir throw is inspired by [MLB’s account of a between-innings exchange in Milwaukee](https://www.mlb.com/news/mookie-betts-plays-catch-with-fan-in-milwaukee). No individual’s behavior is attributed to a real player.
* `warmups.ts` coordinates the existing world agents on the fixed 30 Hz clock. The incoming pitcher uses his pitch mix. A middle infielder first finishes grounders, then covers the bag. Outfield partners move apart between throws and clear their own balls. A spare catcher yields the plate between exchanges. The leadoff hitter waits until the relay finishes.
* `practiceBall.ts` tracks separate held, flying, loose, stored and souvenir balls. Flight arcs use feet and seconds with approximated break, turf impacts and drop recovery. Arm poses and release points share the same clock in `warmupPose.ts`. These practice exchanges never write to Rust or the stat feed. The final game ball is handed back to live possession. Skip explicitly reconciles destinations and cancels outstanding practice jobs.
* Limits include estimated catch errors and ground friction, approximate seating targets, no individual fan catch, and local steering instead of full collision constraints. Reserve returns and souvenirs are implemented for the outfield. Infield balls go to the first-base attendant. Grounds workers use the dugout stairs. Poses can still shift at the live rig handoff. These are presentation tests, not validation of MLB drill frequencies.

## Remaining boundaries

Live contact, fielding, baserunning, the existing walk-up and close-up reactions still use specialized pose solvers. A live action can replace a locomotion rig when a player reaches his destination. The handoff can change body pose or equipment abruptly. Off-play movement uses waypoints, separate stair lanes and local avoidance during changes. Pitching changes still use the phone and bullpen presentation. Umpires use their existing role-specific poses. Hitter uses its own local population for equipment and routine returns. Full changeovers run in Game. Pitching practice and the 2D fallback do not run this population. Imported stadium seats use approximate locations from the park dimensions.
