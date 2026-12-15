# Baseball simulation research log

## Design review

The target is a repeatable experiment in which changing a pitch, a park or the wind can change the play. A single-game win prediction is a different estimation problem. The following approaches informed the design.

- **Game-level Monte Carlo.** Snoozle's MLB Simulator documents game win probabilities and score moments. Those are useful summaries but cannot identify whether a scoring error started with a count transition or with the conversion of contact into hits. This project records both stages. [Snoozle repository](https://github.com/maggiemagnuson/mlb-simulator)
- **Generalized log5.** A hierarchical matchup model pools sparse individual matchups. A final-event model is economical for projecting rates but omits the path through the count. I retained shrinkage of player effects and applied it to component skills. This implementation uses additive probability adjustments with shrinkage, without a fitted Bayesian posterior. [Bayesian hierarchical matchup model](https://pmc.ncbi.nlm.nih.gov/articles/PMC6192592/)
- **Chained machine learning.** An open pitch simulator fits LightGBM models for the pitch result and the subsequent ball-in-play class. A classifier can learn nonlinear interactions, but a categorical hit result does not provide a flight path to evaluate against a changed fence. I chose a conditional table, joint contact resampling and a downstream field model. The evaluation below compares implemented alternatives within this project. It does not rank these repositories on a shared benchmark. [Baseball Pitch Simulator](https://github.com/rnjstnswo/baseball-pitch-simulator)
- **Mechanistic flight.** Alan Nathan's trajectory work describes the forces and inputs involved in three-dimensional flight. This implementation uses a vertical plane rotated by spray angle with an effective lift coefficient. The available pitch spin is different from batted-ball spin. Using it as batted-ball backspin would introduce an unsupported physical relationship. [Trajectory calculator](https://baseball.physics.illinois.edu/trajectory-calculator-new3d.html)

## Observations and separation

| Season | Role | Usable tracked pitches | Sampled games | Other observations |
|---|---|---:|---:|---|
| 2023 | Training | 373,421 | 1,265 | 64,249 fair balls with speed, angle and hit coordinates, player totals, sprint speeds and parks |
| 2024 | Calibration | 155,647 | 535 | 2,429 completed games, season totals and distributions |
| 2025 | Validation | 158,137 | 539 | 2,430 completed games, linescores, player and club totals |

The downloader takes five-day windows starting April 1 every nine days in training and every 23 days thereafter. Overlapping July windows at the break are consolidated. Data are deduplicated by game, at-bat and pitch number. Ineligible families, missing location and missing release speed drop out of the tracked sample. The clock-event calculation uses the larger raw sample. The latest source revisions can change row counts. This design limits download size but can underrepresent particular weeks, pitchers or parks. The independent seasons share player identities, which is intentional for forward comparison. [Statcast fields](https://baseballsavant.mlb.com/csv-docs) · [Search](https://baseballsavant.mlb.com/statcast_search) · [Sprint speed](https://baseballsavant.mlb.com/leaderboard/sprint_speed)

The model takes the top 13 hitters by PA, five starters by starts and eight additional arms by appearances. For a traded player, the Stats API season record supplies one club. The schedule supplies pairings alone. Scores from calibration and validation are used exclusively as references. The historical tables and all URLs are produced by the downloader. [MLB team totals](https://statsapi.mlb.com/api/v1/teams/stats?stats=season&group=hitting&season=2025&sportIds=1&gameType=R) · [Player totals](https://statsapi.mlb.com/api/v1/stats?stats=season&group=pitching&season=2025&sportIds=1&gameType=R&playerPool=ALL&limit=2500) · [Schedule](https://statsapi.mlb.com/api/v1/schedule?sportId=1&gameType=R&season=2025) · [Park geometry](https://statsapi.mlb.com/api/v1/teams?sportId=1&season=2023&hydrate=venue%28fieldInfo%29)

## Experiments in order

### 1. Test the decision structure

Hypothesis — zone position and count both contribute to plate discipline. On 2024 pitches, a constant swing probability had Brier error 0.24970. Count alone gave 0.23471, distance bands alone 0.19907 and their interaction 0.17559. Called-strike error fell from 0.21585 to 0.05370. Location-only foul error was marginally lower than the interaction model (0.24747 versus 0.24750). I kept the same table shape across stages. These scores test conditional tables before player adjustments. Each table cell uses eight pseudo-observations at the pooled rate. [Decision tests](calibration.md)

### 2. Diagnose excess offense

An early five-season hybrid using drag 0.34 produced 7.146 runs per team-game, .578 SLG and .0637 HR per PA. The historical calibration rates were 4.393 runs, .399 SLG and .0299 HR per PA. Pure geometry also gave .380 BABIP in the initial implementation. The combination of long carry and an overly permissive field made the excess larger than either effect alone.

I varied drag over 0.37, 0.39, 0.41 and 0.43 with the remaining trial settings fixed. Six-season HR rates fell from .0428 to .0309, .0216 and .0151. That monotone response motivated using an effective coefficient near .39. The adopted .388 is specific to the assumed lift and integration model. It should not be interpreted as a direct aerodynamic measurement. The final sweep reproduces the low- and high-drag failure cases.

### 3. Compare fielding and running

The final matrix uses 13 configurations with eight seasons each. The geometry-only hit model produced .3604 BABIP. The empirical hit surface alone produced .3071. The calibrated hybrid produced .2900. Geometry receives 15% of the blend and the empirical surface receives 85%. The hybrid also includes a calibrated range offset, so the comparison measures the joint change. Both single-component runs still apply runner speed, errors and fence checks.

Reducing discretionary advancement to 90% and increasing the extra-base multiplier from .71 to .74 improved the 19-metric loss over the baseline hybrid. These are shared parameters for individual plays. Every game uses the actual simulated results without rescaling final lines or selecting favorable seeds.

### 4. Restore between-player variance

In the first fresh-seed recheck, conservative advancement had loss .2259 and pitcher ERA SD .899. Adding the pitcher's shrunk allowed exit speed and launch angle gave .2373 and .976. Observed ERA SD was 1.093. I selected the latter for its player spread. Larger effects and a foul adjustment offered small, inconsistent gains on different summaries. Parameter exploration stopped at this point. The subsequent rules review kept those parameters fixed. [Complete candidates and scoring](calibrate.py)

### 5. Check rules and rerun

The first look at 2025 produced 4.405 runs per team-game and an individual ERA mean absolute error of .895. A rules review then identified a flaw in treating zero outs as an inning boundary and missing automatic counts. The revised engine tracks the entry inning, distinguishes a new half, handles uncaught-strike eligibility before runner events and adds infield fly, interference and pickoff branches. The 2023 raw sample contained 1,237 automatic balls, including 230 intentional walks, and 163 automatic strikes in 375,309 records. The engine uses separate rates for the clock and intentional walks. The interference rate uses 96 events over 717,945 pitches. Pickoff and balk hazards are approximations conditional on runner occupancy. [Three-batter minimum](https://www.mlb.com/glossary/rules/three-batter-minimum) · [Automatic runner](https://www.mlb.com/glossary/rules/designated-runner) · [MLB rules](https://www.mlb.com/official-information/official-rules)

Both matrices were regenerated after those changes. The final 2024 recheck gave .2541 loss and .986 pitcher ERA SD for the selected model. Conservative running without pitcher contact had .2448 and .920. The fewer-fouls alternative had .2492 and .995. The small differences changed ordering across revisions. Further selection based on 2025 would compromise the holdout. The 2025 results therefore represent a repeated temporal validation after a rules correction, with no fitting on that season.

## Interpretation of the final 50 seasons

The native release simulated 121,500 games and 35,850,176 pitches. The timed runs on this machine took 4.18 and 4.56 seconds including process startup, serialization and reading the results in Python. Individual worker speeds depend on hardware. The browser has a separate timing display. A complete calibration matrix with rechecks uses 369,360 games. [Final calibration](calibration.md) · [Full validation tables](accuracy.md)

The production browser worker completed 25,000 Yankees at Red Sox games with seed 42 and a 10 mph headwind in 4.39 seconds. A full season with that wind took 0.42 seconds. These timings cover the engine call, excluding the first download and chart rendering. The historical comparisons below use the default calm conditions. Rebuilding the training snapshot from the local cache produced an identical SHA-256. The [WebAssembly checks](../tests/wasm.mjs) also matched the native roster, three complete game box scores and the run histogram of a 1,000-game batch.

- **League scoring.** Simulated teams scored 4.395 runs per game versus 4.447, with OPS .710 versus .719. The mean conceals compressed tails. Shutouts occurred in 6.06% versus 6.81%, and 10-run games in 5.96% versus 7.92%. Fixed rosters, shared environments and independent games omit some real variation.
- **Matchups and identities.** Matched player-season mean absolute errors were .073 OPS for 182 hitters and .903 ERA for 168 pitchers. Correlations were .431 and .227. Club wins missed by 9.23 on average across 30 clubs. Roster turnover between 2023 and 2025 and shrinkage of player effects both limit interpretation as predictions. Club win SD was 9.65 versus 11.50. Hitter K-rate SD was .037 versus .058.
- **Contact and fielding.** Average launch angle missed by .10° and exit velocity by .37 mph. The pitch mix underuses splitters (2.19% versus 3.24%) and overuses sliders (16.68% versus 14.95%). The simulation produced .784 double plays per defensive game versus .747 and .533 errors versus .504. Nominal positions and a distance-based reach curve cannot capture individual routes or throws.
- **Rare events.** The engine yielded .572 hitless team-games per thousand versus zero in 2025, and .300 triple plays per thousand versus .617. The observed triple-play total was only three, so a difference of one play moves the reference by .206 per thousand. Sacrifice bunts are underrepresented (.053 versus .115 per team-game). The model only considers them in a restricted set of late-game states.
- **Uncertainty.** Simulated season intervals describe Monte Carlo variation under the chosen assumptions. They omit parameter uncertainty, data revisions, missing tracking and future rule changes. A single season cannot precisely identify the probability of very rare outcomes. The matched cohort also favors players who continued to receive substantial playing time.

## Player-controlled contact

**Hypothesis.** Sampling the actual swing independently of display rate should preserve impact timing and permit both driven balls and glancing fouls with the same incoming pitch. A frame-end overlap check can miss a grazing collision. The Rust test in [contact.rs](../src/contact.rs) includes a crossing with positive clearance at every millisecond sample. Searching between samples detects it.

**Experiment.** [The WebAssembly regression](../tests/hitting.mjs) uses the first step of seeds 1–125 with rotating team pairs. For the 70 deliveries within the test zone, the on-time centered swing contacted all 70. Aiming 0.06 ft lower increased launch angle in all 70. Across seven additional timing and height combinations per pitch, the solver produced misses, fouls and fair balls. All four handedness pairings occurred. A 24-step sequence mixing swings and takes reproduced its entire event history when automatic play finished the game.

**Limitations.** These are scripted geometry and integration tests. They do not measure human hit rates or validate the collision coefficients against tracking data. An initial transform validation limit rejected some extreme follow-through poses. Sampling the aim limits found cap movement up to 0.262 ft in one millisecond, so the input guard now admits up to 0.35 ft per sample. No simulated exit velocity was targeted by this change.

## Delivery, spin and analog hitting

The throwing-arm pass adds [33 frames of elbow, grip and wrist evidence](throwing_arm.tsv) to the supplied fastball clip. The fit balances projection against elbow flexion and limb lengths. I compared the overlay at foot plant (332), layback (364) and release (375). The new constraints changed the held-out whole-pose RMS from 3.13 to 3.32 pixels at 480 × 270. This small loss in overall projection accuracy buys a constrained throwing-arm path. Depth and finger placement remain estimates from one view.

The renderer formerly carried pitch RPM into the glove transfer. Absolute rotations now stop at reception or pickup, resume on a throw, then stop again on reception. Tests compare quaternions at two instants in each held interval. The Rust spin test varies incoming spin at fixed pitch geometry, then compares predicted carry for the same impact with and without outgoing spin. The coefficients and spin axis still need independent tracking validation.

The [controller regression](../tests/hitting.mjs) compares two scripted stick ramps on the same pitch. Bat speed increased from 33.0 to 76.8 mph and exit velocity from 60.7 to 112.5 mph. The same test covers 0.2×, 0.3×, 0.5× and full pitch speeds. A held partial stroke retained the call on a miss. A spring return originally canceled some short flicks before the arms reached the zone. Forward travel beyond 70% now preserves the commanded extension. The test uses synthetic axes, so physical latency, dead zones and player hit rates remain unmeasured.

## Home plate spacing in the 3D replay

The original mitt was 2.28 feet behind the pitcher-facing edge of the plate. In the supplied side frame (45257), a six-foot chalk line spans roughly 420 pixels horizontally. A local affine fit to the box corners gives approximately 69 pixels per foot in the pitch direction and 35 in the lateral direction. The reference dimensions come from [MLB Official Baseball Rules, Appendix 2](https://mktg.mlbstatic.com/mlb/official-information/2026-official-baseball-rules.pdf#page=175). The oblique view and unknown lateral glove position limit depth accuracy. The mask view helps check the umpire's offset but the frames lack a common camera calibration.

The [scene layout](../../src/features/simulation/homePlate.ts) places the receiving pocket, catcher hips and umpire hips 4.63, 6.93 and 9.31 feet behind the front edge. These are estimates for one stance. At 94 mph, the pitch speed model implies about 35 ms to the glove instead of a fixed 18 ms. The ball, spin, glove squeeze and steal transfer use the same catch time. A first pass stretched the arm to 2.31 feet on low outside pitches. Adding lateral lean with fixed torso length reduced the largest reach to 2.09 feet on a 51 by 51 target sweep. The [glove tests](../tests/gloves.mjs) check both batting and throwing sides. These changes affect presentation only.

## Corey Seager swing and synchronized projections

The supplied 1280 × 720 clip `3rd HR.mp4` runs at 60000/1001 frames per second. [Camera settings and marks](../tests/seagerReference.mjs) use zero-based frame numbers. Contact anchors are live 103, center field 505, high 686, umpire 1132 and side 1379. The estimated replay slowdowns are 4× for center field, 3× for umpire and 16× for side. Aligning the box corners sets the field scale in the high shot. The moving mask camera uses a perspective fit, a radial distortion term and interpolated camera poses derived from chalk and field features. The in-game umpire lens uses a steadier pinhole fit mirrored across the plate.

The hypothesis was that the long stride, lower plant and torso rotation would explain the apparent arm positions in all five shots. The [profile](../../src/features/simulation/batting.ts) uses the supplied 76-inch standing height. In this fit the rear ankle starts roughly 3.5 inches inside the back line. The lead ankle travels 2.42 feet toward the pitcher from its gathered position, or 1.82 feet from the starting stance. The belt drops roughly seven inches from stance to plant. These are rig measurements.

An early fit reached 2.70 pixels RMS on the high shot while the back knee briefly straightened to about 8° of flexion approaching contact. The revised model keeps the knee flexed, lets the toe drag during rotation and carries the chest past the pelvis on the finish. Moving the lead shoulder with the chest improved the right elbow in side frame 1378 while maintaining the center-field projection. [Tests](../tests/seager.mjs) check the two elbow views, rear-knee travel, foot plant, hip drop, finish and moving mask projection.

| Fitted marks at source resolution | Count | RMS pixels | Maximum pixels |
| --- | ---: | ---: | ---: |
| High view, ankles and helmet, original swing at the same reference pitch | 24 | 10.12 | 19.15 |
| High view, ankles and helmet, before studio revision | 24 | 3.42 | 5.65 |
| High view, ankles and helmet, final | 24 | 3.48 | 5.65 |
| Live 103–117, rear knee and cleat before the back-leg adjustment | 31 | 7.33 | 11.86 |
| Live 103–117, rear knee and cleat after the back-leg adjustment | 31 | 3.64 | 7.08 |
| Live 103–117, rear knee and cleat after the center-field pass | 31 | 4.01 | 7.66 |
| Center field, grip and bat tip, before studio revision | 6 | 18.84 | 36.02 |
| Center field, grip and bat tip, fixed camera | 6 | 13.25 | 20.80 |
| Center field, grip and bat tip, revised angle and pan | 6 | 10.26 | 13.32 |
| Side close-up, grip and bat tip, before studio revision | 10 | 29.80 | 71.70 |
| Side close-up, grip and bat tip, final | 10 | 22.69 | 49.03 |

The studio revision added belt tilt and a lead-knee swivel about the hip–ankle line. At that stage the knee moved from x = 553 to x = 536 in live frame 122. The old stationary-ankle test failed during the front shoe roll. The new test checks a fixed outside heel on the ground plane every two milliseconds and samples the toe, heel and both knees at frames 110, 115, 122 and 132. The tradeoff was 0.06 pixels more high-angle RMS.

The next pass targeted the rear knee moving inside the toe in live frames 103–117. The old foot pivot finished too early, making the cleat appear nearly vertical. Delaying the final turn and changing knee drive and toe travel preserved a diagonal heel-to-toe line. The live fit uses 15 estimated knee centers and eight pairs of heel and toe points. The pitcher's shoe partly hides the foot through 109, so those frames have no foot observations. The largest residual is near 105. Center-field frame 529 and umpire frame 1150 show the same instant as live 109. The pose checks cover both projections.

In center field, fixed chalk and backstop features shifted 47.8 pixels right from contact through frame 587. Swing Studio tracks this pan independently of the pose. With both swings projected through the revised camera, the rear knee moved from 8 to 26 pixels inside the toe at 509 and from 31 to 40 at 529. These distances measure the model's silhouette. The earlier knee drive cost 0.37 pixels RMS in the live view. Holding the pivot and ending toe travel by 560 removed a second heel lift of about one inch. Tests check the heel, ankle and toe in world space through 587.

A tighter bat fit reached 9.57 pixels RMS in center field and 21.60 in the side close-up, but the hands rose about four inches between −80 and −60 ms. Smoothing the grip path removed that bob. The test now limits vertical excursion between −80 and −40 ms to 0.13 feet on this pitch.

The close-ups have different magnifications. The largest remaining discrepancy is the side-view bat tip before contact near frame 1359. These are within-clip fitting errors. Occlusion, estimated replay speeds and lens motion limit depth and timing accuracy. Independent recordings would be needed to measure generalization. Scripted slow and fast stick ramps produced 36.6 and 84.6 mph bat speeds and 65.3 and 122.4 mph exit speeds. Those figures test the input response. The automatic game and season probability models were unchanged.

## Live defense and hitting feedback in Underground Baseball

The original game picked outcomes before staging most catches. We tested whether computing the first reachable point of the flight and the time of possession could give the animation and scorer the same answer. Live games now sample the flight, carom and roll every 40 ms with an extra sample before landing. A throw can only start after the pickup and exchange. The renderer uses the recorded endpoints for every transfer and throw.

The first version assigned too many sliding stops as soon as a ball reached maximum extension. Checking whether a normal pickup would be possible 140 ms later reduced unnecessary slides. Delaying each defender's catch test individually could also leave a late defender eligible while a closer one waited. Ranking by spare running distance let a fast infielder take a shallow fly away from a closer outfielder. We now prefer the shortest route among defenders who can settle, then wait for the descending ball.

- The synthetic eight-second regression covers three left-field trajectories and 100 seeds each. All 300 ended in LF catches with at least a second to spare after setting up.
- In 275 games with seeds 1 through 275 and team indices `seed % 30` and `(seed + 1) % 30`, 150 non-homer flights lasted at least 6.8 seconds. There were 149 normal catches and one wall catch. Reconstructing an individual controlled play requires its seed and input trace.
- In 225 NYY at BOS games with seeds 1 through 225 and live defense enabled, the two teams averaged 4.27 runs per team-game and hit .252 combined. Position speeds, reads, roll resistance, arm strengths and wall responses are heuristics. These spot checks do not establish league-wide accuracy. The published season results still apply to the original defense model.
- [Fielding checks](../tests/fielding.mjs) compare pickup against the actual glove, release against the throwing hand, receiving position against the next glove and the clock against runner arrival. The 30-game sample and selected scenarios covered 1,515 plays and 1,185 throws.
- The original swing card used aim at the plate even when the collision happened at a different depth. [Hitting checks](../tests/hitting.mjs) verify the projected bat coordinate and contact radius against saved impact geometry. They cover 70 centered and 140 off-center contacts. The timing strip is a pre-swing estimate. The continuous Rust collision still evaluates the actual input.

## Hitter camera and perceived late break

The same world trajectory can look much steeper near the plate from a high camera. The previous view also enlarged the early pitch and reduced that enlargement over the last 240 ms. To separate these effects, we projected one unchanged four-seam pitch from seed 42, teams [18, 3], live defense enabled, first step, family 0. In the last 25 ms its height fell from 41.73 to 38.79 inches. The ball center moved down 73.5 pixels in Classic and 13.8 pixels in Wide on the 1440 × 810 canvas. Other pitch locations and movement profiles give different results.

Wide uses a 41.3° vertical field of view, 3.05 feet above ground, 11.8 feet behind the front of home plate. In the supplied 1024 × 576 clip the front edge, plate tip, front chalk and rubber were near rows 495, 522, 462 and 321. Their projections in Wide are 494.7, 521.5, 462.9 and 321.7. These are calibration landmarks from one view. They do not establish the source camera parameters uniquely.

All hitter lenses now project the same 0.121-foot ball radius from release. Wide projects the sample's diameter from 2.8 to 15.7 pixels at reference resolution. A thin contrast edge helps against a white uniform. The ground shadow follows the ball’s horizontal coordinates and softens with height. It is a depth cue, independent of the stadium light direction. [Hitting checks](../tests/hitting.mjs) cover field landmarks, apparent diameter, aim inversion, mirrored Offset views and unchanged simulation results for a slower take.

## Hitting difficulty

We tested whether a wider barrel and more time near the plate could help players with aim and timing errors while preserving the pitch path, bat speed and ability to miss. Easy multiplies barrel width and time in the zone by 1.5. Arcade doubles them. The first implementation left the last section of the collision surface at standard width. A measured disagreement of 0.056 feet near the end of the Easy bat exposed the bug. Tests now cover the last ring and axial reach.

The [hitting regression](../tests/hitting.mjs) repeats the seed 42 four-seam pitch above with 13 vertical aim offsets from −0.36 to +0.36 feet and 21 timing offsets from −100 to +100 ms, for 273 swings per cell. Each cell lists total contacts and fair balls.

| Pitch speed | Realistic | Easy | Arcade |
| --- | --- | --- | --- |
| 1× | 49 / 23 | 76 / 38 | 105 / 47 |
| 0.3× | 111 / 49 | 178 / 86 | 230 / 125 |
| 0.2× | 150 / 71 | 210 / 113 | 245 / 148 |

These counts measure forgiveness on one pitch. Human timing, horizontal aim, other pitches and fielding will affect in-game outcomes. The checks also compare clock progression at 30, 60 and 144 Hz, simulated controller flicks and checks, and replay of inputs that change difficulty between pitches.

## Live Auto-play

The goal was to generate contact from an individual bat sweep without choosing the play outcome first. We kept the pitch sampler and introduced a pitch-only query, then replayed the same pitch with the batter's response. Each test game verifies that the release and resolved pitch agree on location and speed, that a probe leaves the count and score unchanged, that a foul or fair ball has an impact and that the saved inputs reproduce the final game.

We applied a smooth speed adjustment above 106 mph to the outgoing velocity vector, approaching 122.9 mph. [MLB's Statcast leaderboard article](https://www.mlb.com/news/speediest-plays-in-statcast-history) informed this modeling choice. The ceiling is empirical. Flight and replay use the resulting velocity. With a 0.72 ft width parameter for barrel restitution, nine exploratory games averaged 93.7 mph on fair contact. Narrowing it to 0.44 ft yielded 90.0 mph over six games but only one homer. A lower aim point can help an accurate swing get under the ball. We tried three combinations on the same five seeds, 117–121.

| Aim below center (ft) | Vertical error factor (ft) | Base tempo | Mean EV (mph) | HR |
| --- | --- | --- | --- | --- |
| 0.109 | 0.255 | 1.036 | 88.74 | 1 |
| 0.099 | 0.228 | 1.048 | 90.86 | 1 |
| 0.120 | 0.241 | 1.044 | 90.26 | 7 |

We selected the last combination for the larger share of airborne hard contact. Each trial changes multiple inputs, so we cannot isolate the effect of aim. On ten fresh seeds (144–153), 2,684 pitches produced 495 fouls, 510 fair contacts, 154 strikeouts, 62 walks, five home runs and 48 runs. Mean fair EV was 89.24 mph (historical reference 88.71), with a peak of 118.86 mph. Each five-game batch had at least 144 distinct foul directions rounded to whole degrees. These are small samples. Run scoring and home runs remain low, and replay consistency does not establish statistical validity. Inspect launch angles, spin, carry and fielding conversion on a larger split before using this mode for projections.
