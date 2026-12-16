# Diamond baseball engine

The published model simulates a 2023-style MLB regular season. The [validation report](research/accuracy.md) compares 50 seasons to 2025 MLB data. The [research log](research/log.md) records the model choices and the [calibration tables](research/calibration.md) compare alternatives on 2024.

## Run locally

From the repository root, install the app dependencies with `npm ci`, run `npm run dev` and open **More → Games → Underground Baseball** at `/underground-baseball`. The former `/simulator` path also works. The app uses the checked-in WebAssembly binary. The model data are embedded in the binary. Logos come from the app's normal MLB image service.

- **Game setup** selects the two teams, each leadoff hitter and starter, the seed, wind, temperature, steal multiplier, field alignment, starter hook and extra-inning runner. A reserve selected as leadoff replaces the first regular. A starting nine selection swaps batting order slots.
- **Ballpark** follows the home club by default. Choose any of the 30 parks from the 2023 MLB dataset to use its fence distances, wall profile and elevation for the matchup, benchmarks and every game in a season.
- **Pitch** advances one event. An intentional walk, pickoff, balk or automatic count change can happen between deliveries. **Auto-play** runs the live contact model and waits for each play. **Fast-forward** goes to the end of the at-bat, half-inning or game. Pitch and Fast-forward use the statistical model for new pitches, so changing modes can change subsequent results.
- **Presentation** defaults to Broadcast. The TV control saves your choice for the next play. Fast play shortens the breaks. For camera cuts, choose the Broadcast camera too. Broadcast includes a return to the mound after routine catches and a throw around the infield on a bases-empty strikeout with fewer than three outs. The next hitter starts walking during the relay. The camera cuts to him after the shortstop fields the ball and returns to the mound for the last throw. Fixed cameras and Spectator use the same clock. The walk-up also overlaps a runner heading to first on a walk, the return from home to the dugout and an opening pitching change. Replays of defensive plays require a successful dive, slide or wall play without a bobble. That is a difficulty heuristic.
- **Spectator** picks a seat. Drag or use the arrow keys to look around, zoom with the wheel or pinch, and choose **New seat** to move. For presentation examples, try **Test plays → Pitch → Around the horn**, **Pitching change** and **Contact → No-doubt home run**. Switch Home and Away to compare reactions.
- **Camera angle** is in the upper left of the picture. **Broadcast** opens from center field and follows fair contact. **Center field** keeps a wider view on the opposite side of the mound. **Pitcher** looks toward the strike zone. **Behind plate**, **First base**, and **Third base** show the same delivery from the other side and the two baselines.
- **Pitcher side** follows the delivery from the angle of the slow-motion reference. Use **Pitch** to see the complete motion and **Replay** to watch it at half speed. Test plays skip the early windup.
- **Umpire** looks over the catcher's inside shoulder. **Catcher** sits at mask height with the mitt in view. On fair contact, the batter drops the bat and starts toward first. The home run graphic appears as the ball crosses the fence.
- **Landscape fullscreen** puts playback shortcuts on the left. In Hitter, tap the crosshair to inspect your swing or try a sample hit. During a replay the buttons play or pause, restart, step back 1 ms, jump to contact or plate crossing, step forward 1 ms and toggle the side camera. Pitcher mode centers the crosshair shortcut on release. Game mode offers a half-speed replay of the last play.
- **Broadcast** follows the flight, the defender's approach, possession, transfers and throws. On high flies, the ground ring marks the play and the camera cuts to the fielder as the ball comes down. The score updates after the play is decided.
- **Pitcher** opens a separate delivery viewer. Drag to orbit, scroll or pinch to zoom, or focus the field and use the arrow keys, plus, minus and Home. Choose a pitcher from either roster, a preset view and a phase, or scrub the timeline. Playback loops by default. Choose a pitch type and use **Follow throwing hand** or **Follow ball to plate**. The preview aims at the middle of the zone using the selected pitcher's average velocity, spin and movement. It leaves the game untouched. The **Pitcher only** live camera uses the actual pitch.
- **Baserunning** shows the full diamond. Broadcast cuts to a runner after contact or follows the catcher's throw on a steal. Try **First to third**, **Tag up**, **Stolen base** and **Caught stealing** at half speed.
- **Test plays** lets you filter simulated plays by contact, fielding, baserunning or pitch. Try **Running → Play at home** for either call, or choose **Safe at home** or **Out at home**. **New play** searches up to 320 independently seeded games in the selected park and skips the previous pitch. **Replay last** repeats the exact sample at the selected speed. Neither changes the live game. [Fielding review](tests/infield.html) shows individual frames at the first step, pickup, release, catch and call.
- **Replay** shows the last animated play at half speed. Switch angles mid-pitch without restarting playback. **Skip** or **End replay** returns to the current game. Reduced-motion preferences turn off automatic animations. Replay remains available on demand. Browsers without WebGL 2 use a 2D center-field view that cuts to the infield and first base for these plays.
- **Step up to bat** opens Hitter. Start a pitch with Space. Aim the sweet spot with the mouse, touch, WASD or arrows. Shift makes smaller adjustments. Click, tap or press Space on **blue** to start a swing. **Yellow** spans the estimated earliest and latest contact with good aim. The white line marks the front of the plate. Let the pitch pass to take it.
- **Swing mode** starts on **Manual PCI**. Choose **Directional** to focus on timing. Click, tap or press Space on blue. On a controller, press A or Cross to start the pitch and again to swing. The PCI appears when you commit. Its position is near the pitch with a random horizontal and vertical error, limited by normal reach. The game seed and pitch step determine that error. The recorded aim stays fixed in replays.
- **Hitting difficulty** starts on **Realistic**. **Easy** gives you a 1.5× wider barrel and 1.5× as much time in the zone. **Arcade** doubles both. Switch between pitches using Hitter controls or the gauge on the left in landscape fullscreen. The browser remembers your choice. Replays use the difficulty recorded for that pitch.
- **Show pitch target** draws the projected crossing after release. **Pitch speed** slows only the incoming ball. A mouse or keyboard swing always runs at 1× in live play. The timing cue moves closer to plate crossing on slower settings. **Inspect sample hit** uses a separate game. After a live swing, **Inspect swing** scrubs around contact or plate crossing in 1 ms increments. **Slow replay** slows both the pitch and swing without changing the score.
- **Pitch type** in Hitter lets you choose four-seam, sinker, cutter, slider, sweeper, curveball, changeup or splitter. Auto mix uses the pitcher’s repertoire, count and matchup. Both practice selectors label a missing offering and substitute the average for that family across same-handed pitchers in the roster.
- **Controller** detection uses the browser [Gamepad API](https://developer.mozilla.org/en-US/docs/Web/API/Gamepad_API/Using_the_Gamepad_API). Focus the page and press a button. A or Cross starts a pitch. The left stick moves the PCI. Pull the right stick down to load, return it to center for a check, then drive it forward. The rate of travel controls bat speed within the joint speed limit. Sideways deflection tilts the barrel. Full forward flicks can spring back without interrupting the swing. Uncheck **Use controller** between pitches for mouse or keyboard input. The layout assumes standard dual sticks on axes 0–3 and a primary button at index 0.
- **Swing feedback** uses the bat and ball at first contact. The cyan mark identifies the location on the bat and the card shows distance from the tip, exit velocity and launch angle. Misses show the intended aim and ball at plate crossing. On Realistic, on time spans ±12 ms from plate arrival and early or late extends to 45 ms. Easy and Arcade multiply those thresholds by 1.5 and 2 respectively.
- **Hitter camera** starts on **Wide**, a low view that keeps home plate, the front chalk and the ball’s ground shadow in frame. **Zone** enlarges the strike zone. **Offset** looks across the plate from the hitter’s side and mirrors for lefties. **Classic** keeps the previous high, tight framing. **1st person** and **Catcher** move with the player’s head. The browser saves your live choice. **Slow replay** starts on that camera, while **Inspect** opens the free camera. Changing angles during replay leaves your live choice alone.
- **Free camera** in Game and Hitter replay supports orbit by dragging, right-drag or Shift-drag to pan, wheel or pinch to zoom, WASD to move, Shift to move faster and Q/E to lower or raise the focus. F follows the ball. The ground ring marks the point below the focus. Hitter replay can pause, scrub the full play, return to contact and step 1 ms with a focused timeline.
- **Reset** starts a fresh game with a new seed and the same matchup, venue and conditions. A seed reproduces automatic play. Reproducing a controlled game also requires the inputs, which the app retains in memory until a restart or reload.
- **Box score** shows live lines. Pitch charts use the catcher's view. Ball flight shows projected air distance through the ground intercept, even if a player catches the ball earlier. Positive spray is toward right field.
- **Season** uses all 2,430 fixtures and cycles the starters. The lineup varies with playing time. Strategy and weather settings apply across the league.
- **Benchmark** repeats the configured matchup for up to 25,000 games. The comparison column is the MLB-wide 2025 baseline. Select a team in the results to inspect its player lines. The reported speed covers the WebAssembly simulation and serialization.

## Swing profiles and video review

In Hitter, open **Inspect sample hit** or **Inspect swing** and select **Side view**. Restart includes the stance before the leg lift. The same [batting profile](../src/features/simulation/batting.ts) supplies poses for play, replay and the bat samples used for controlled contact. The profile key `corey-seager` is assigned to player 608369. Until another profile is added to `battingLibrary` and the player assignment table, other hitters use the same motion mirrored for their batting side. Keys use feet and seconds relative to contact.

With the development server running, open [Swing Studio](tests/seager.html?edit&frame=122) under the app base path. Choose the local 29.21-second cut of **3rd HR.mp4**. The clip stays on the device. **Joints** shows the lead side in cyan and the rear side in orange. **Compare** renders one pose through five cameras. Click a thumbnail to promote it while retaining pose time. Each video uses its nearest available frame. A 3D label indicates that the shot does not cover this instant.

See the [editing guide](tests/SWING-STUDIO.md) for keyframes, dragging joints over video and saving changes to the [Seager profile](../src/features/simulation/motions/corey-seager.ts). [Preview the saved finish](tests/seager.html?edit&frame=122&sandbox) without loading a local motion draft.

Run `node --experimental-strip-types engine/tests/seager.mjs` from the repository root to check the fitted landmarks and joint motion without the recording. See the [research log](research/log.md) for the fit and limitations.

## Controlled contact

The game request accepts an optional ordered `inputs` array. Each entry contains a one-based event `step`. Omit `swing` for a take. For a swing, [hitting.ts](../src/features/simulation/hitting.ts) sends the aim, timing offset, pitch rate, release point and paired grip and barrel-end positions sampled from the displayed pose. Samples span −40 to +40 ms of pitch time, with at most one millisecond between poses on the swing clock. The mouse and keyboard swing cue allows 135 ms of real time for the bat to arrive at every live pitch speed. Rust searches for contact on the pitch clock and computes bat velocity on the swing clock. The worker first prepares a take. Swinging replays the same pitch with the new command before committing the event once. CPU pitches, benchmarks and seasons keep the statistically fitted contact model.

The optional `difficulty` field on each input accepts `Realistic` (default), `Easy` or `Arcade`. [The pitch clock](../src/features/simulation/difficulty.ts) applies extra time gradually from 120 to 40 ms before plate arrival, measured in pitch time. The multiplier stays constant through the contact sweep, then turns off at impact or the end of the playable window. The same factor widens the bat from the grip to the shoulder, leaving length and handle unchanged. The mesh, PCI, feedback and Rust contact solver use the same measured barrel profile. An ellipsoidal collision cap keeps the tip at its original distance.

[The timing strip](../src/features/simulation/batGuide.ts) samples the pitched ball every 0.5 ms and the hitter's bat every 2 ms of swing time. It tests the ball against the finite, tapered segment with aim near the projected crossing, allowing small height adjustments. Yellow shows the estimated overlap range, which can extend both in front of and behind the plate. Blue spans 10, 15 or 20 ms on either side of the estimated swing start for Realistic, Easy or Arcade. For a controller this assumes a loaded full flick. A slower stick motion, changed aim or barrel tilt changes actual contact. Rust stores the interpolated grip, cap and ball center on the first collision so replay and feedback agree.

[contact.rs](src/contact.rs) reconstructs the incoming pitch in feet and seconds, searches the moving tapered bat for the first sphere contact and solves a normal impulse in the moving surface frame. The impulse uses an estimated location-dependent restitution and effective mass, with a bounded tangential friction impulse. The resulting velocity sets exit speed, launch and spray. Fair contact starts the existing air-flight integrator at the impact point, with the selected park, temperature and wind. Fielding and runner advancement still use the game model.

Analog inputs record swing-clock time, pose phase, aim and tilt. [The stick model](../src/features/simulation/stick.ts) interpolates these samples for both collision and playback. The input window closes at the mitt or 40 ms after plate crossing, whichever comes first. The check decision uses the furthest pose reached, with a 26 ms pre-contact pose threshold. The umpire does not judge wrist rotation.

For controlled contact, induced break estimates the pitch spin axis. Surface slip contributes to friction and the angular impulse updates a solid-sphere approximation. Signed transverse spin and relative airspeed set the lift coefficient in the spray plane. The seams follow the wrist before release and use separate airborne intervals for pitches, batted balls and throws. CPU contact and defensive throws have estimated spin. Held balls stop rotating when possession begins.

The physical parameters are gameplay estimates. The model omits bat flex, gyrospin, lateral Magnus deflection after contact and a variable umpire zone. It uses the displayed rectangular strike zone on takes, initial spray for fouls and a simplified foul trajectory. Human pitches bypass automatic bunts, hit-by-pitch sampling and catcher interference. The historical accuracy report covers the original automatic model with live defense off.

## Rebuild and verify

Use Rust stable with Cargo, Node 22 and npm. The native CLI and browser share the library in [src/lib.rs](src/lib.rs). The browser worker uses a length-delimited JSON buffer exported by the library. Native builds use Rayon across ordered chunks. Browser runs use one dedicated worker to keep the main thread responsive.

```sh
rustup target add wasm32-unknown-unknown
cargo build --release --locked --manifest-path engine/Cargo.toml
cargo test --release --locked --manifest-path engine/Cargo.toml
cargo clippy --manifest-path engine/Cargo.toml --all-targets -- -D warnings
npm run build:engine
node engine/tests/wasm.mjs
node --experimental-strip-types engine/tests/animation.mjs
node --experimental-strip-types engine/tests/hitting.mjs
node --experimental-strip-types engine/tests/fielding.mjs
npm run check:sim
npm run build --ignore-scripts
```

Rebuild both targets after changes to Rust or `engine/league.json`. The last command builds Vite with the repository's existing prospect rankings. The standard prebuild normally refreshes that unrelated data.

### Animation model

To inspect a swing frame by frame in development, open `/mlb-stat-underground/engine/tests/swing.html` on the Vite dev server. The test page shows twelve poses at fixed times relative to plate crossing. Switch between first base and third base to check the elbows, hand path and bat motion from both sides. The fixtures use synthetic pitches. The animation test also samples both arms every 2 ms through representative swings, takes and bunts.

**Video overlay** on that page lets you load the reference MP4 locally, step frames and blend in the model. The side and umpire presets use approximate contact times of 5.69 and 1.99 seconds for the supplied two-angle clip. The video is not bundled.

Open [Fielding review](tests/infield.html) from the swing review page on the Vite dev server. Each scenario uses a seeded WebAssembly sample. Select a camera and batting side, then click a frame to enlarge it. Times are seconds relative to plate crossing. The 5–3, 6–3 and 4–3 plays show throws from third, short and second. The 3U play shows an unassisted out at first.

The renderer consumes the worker's existing play log and never advances the simulation or draws from its random stream. When stepping one pitch at a time, the score and count update at the umpire's call for plays at first, at the bag for steals and tag-ups, and generally at plate crossing otherwise. The pitcher and batter in a replay come from that play's roster indices, including after a pitching change or a third out. Players are original stylized models with team colors and mirrored throwing and batting mechanics.

#### Pitcher motion profiles

The internal default in [pitching.ts](../src/features/simulation/pitching.ts) is **Nathan Eovaldi**. All pitchers use it for now, with a reflected skeleton for left-handers. To add another motion, register its keys, camera, timing and limb lengths in `motionLibrary`. Assign a motion key to an MLB pitcher ID in `assignments` or change `defaultId`. The live pitch, replay and 2D fallback all resolve the current pitcher's profile. The ball starts at the throwing hand, then follows the simulated pitch's movement, speed and target.

Open [Pitch overlay](tests/pitch.html) in development and choose the supplied slow-motion fastball clip. The viewer also picks up a local `engine/research/cache/eovaldi-reference.webm` if available. This optional conversion uses FFmpeg with the original timestamps. The footage stays out of the app build. Use **Landmark check** to see the 51 manually annotated frames, and the phase buttons to inspect foot plant at frame 332 and release at frame 375 (6.256 s in the source).

The [offline fitter](research/fit_eovaldi.py) uses the [landmarks](research/eovaldi.tsv), a panning camera model, segment lengths, depth estimates and motion smoothness. To regenerate [the motion asset](../src/features/simulation/eovaldi.ts) run `python engine/research/fit_eovaldi.py` with NumPy and PyTorch installed. The browser only needs the resulting keys. Source playback runs at 59.94 fps. Game playback assumes about 320 source frames per second of real motion from the visible fastball travel. The game retains its existing release time. The final step into a fielding stance extends beyond the recording.

The [pitching regression](tests/pitching.mjs) runs with the animation tests. On 12 additional frames from this same take, 54 hand-marked points gave a 3.34 px root-mean-square projection error and 7.66 px maximum at 480 × 270. Those figures describe alignment in the reference view. The rear view from the Tampa Bay game supplies soft horizontal constraints aligned by delivery phase. It shows a different pitch, so these measurements do not validate exact 3D depth.

The Three.js scene uses feet with home plate at the origin, +X toward first base, +Y up, and −Z toward center field. The pitch interpolates between an estimated release point and the simulated location, with curvature from the horizontal and vertical movement and gravity. The flight time assumes a mean velocity of 95% of release speed. Fair contact uses the engine's 160 ms trajectory samples and final partial step. Live defenders use actual flight seconds. The home run and legacy broadcast clocks compress longer flights. The ball is enlarged for legibility, particularly in the tracking view.

The browser enables `settings.live_defense` for single games, fast-forward, previews and Hitter. [Fielding](src/fielding.rs) compares nine starting positions and acceleration profiles against the sampled flight, bounce and roll. A settled fielder gets priority on a high fly. Forces, double plays, tags at home and cutoff throws use runner and possession times. [The renderer](../src/features/simulation/fielding.ts) reconstructs poses from the recorded route and possession events, with each throw connecting the release hand and receiving glove. Ratings are position and team estimates. Throws, wall reactions and baserunner decisions remain approximations. Season, Benchmark and default native requests retain the previously calibrated model.

The Rust trace records each runner's roster index, speed estimate in feet per second, start, destination and out status before clearing the bases. Zero represents the batter and four represents home. [Baserunning](../src/features/simulation/baserunning.ts) reconstructs movement between those endpoints, fitting steps to 90-foot legs and rounding intermediate bases. The live first-base clock uses the same acceleration and speed limits in Rust and TypeScript. Slides, leads, tag timing, throws on steals and the fly-ball catch time are estimates. A home run trot speeds up after four seconds. These animations do not decide the result of a play.

Texas home games default to Globe Life Field. In **Game setup → Ballpark**, choose **TEX · Globe Life Field** for any matchup or **Generic stadium** to use the original stadium with the home team's dimensions. The game loads `public/globe_life_field.glb` on demand and keeps the generic stadium visible if loading fails. Both views use the game's mound, bases and chalk. The engine uses five fence distances and does not simulate collisions with the roof or individual wall sections in the model.

The stands, wall heights in the scene, player motion and foul paths are illustrative. On other plays, the camera follows projected flight, which can extend beyond an actual catch. The play log and box score provide the official simulated result. The automated animation check uses 15 seeded games to verify release continuity, handedness, plate crossings, swing contact, signed landing coordinates, glove transfers, foot contact at first and safe/out timing.

### Native API

Run `engine/target/release/diamond` (Windows uses `diamond.exe`). It reads one JSON object per line from standard input and flushes one response per line. Invalid input stops the CLI with a diagnostic. Requests can also go directly to `diamond_core::run` as UTF-8 bytes.

```json
{"mode":"rosters"}
{"mode":"game","settings":{"teams":[18,3],"seed":42,"leadoff":[0,1],"starters":[0,2]},"steps":1}
{"mode":"game","settings":{"teams":[18,3],"seed":42},"pa":1}
{"mode":"game","settings":{"teams":[18,3],"seed":42}}
{"mode":"game","settings":{"teams":[18,3],"park":7,"seed":42}}
{"mode":"season","settings":{"seed":5000}}
{"mode":"benchmark","games":10000,"offset":0,"settings":{"teams":[18,3],"temperature":70,"wind":8,"seed":123}}
```

Team and player references are zero-based positions in the roster response. The first index is away, the second is home. Roster objects also contain permanent MLB IDs. Game requests replay deterministically from the beginning until the first supplied event or PA limit, or the final out or walk-off. Batch requests omit the pitch log, retain the team and player lines and return distribution counts. Native benchmarks accept 1–100,000 games per request. Batch seeds mix the 32-bit seed and the game index plus offset through SplitMix64. Use disjoint offsets for repeated batches. Set `RAYON_NUM_THREADS` to limit concurrency. The reducer merges games in fixture order. Reproducibility assumes identical model and build, since floating-point functions can vary across targets.

The defaults and optional research parameters live in [model.rs](src/model.rs). The optional `settings.park` uses a zero-based team index from the roster response. Omit it or use `null` for the scheduled home park. Positive wind in mph blows toward center. Positive alignment rotates defenders toward right field. The hook is a pitch target with earlier removal possible after runs allowed or at an inning boundary. The research-only `settings.tuning` object accepts partial overrides for calibration.

## Rebuild the experiment

Use a Python environment with the [analysis dependencies](research/requirements.txt). The original run used Python 3.9, NumPy 2.0.2, pandas 2.3.3, PyArrow 21.0.0 and requests 2.27.1.

```sh
python -m pip install -r engine/research/requirements.txt
python engine/research/download.py
python engine/research/train.py
cargo build --release --locked --manifest-path engine/Cargo.toml
python engine/research/calibrate.py
python engine/research/validate.py
npm run build:engine
```

The download step caches public MLB Stats API and Baseball Savant data under ignored `engine/research/cache`. It retries individual five-day requests and atomically replaces completed files. Upstream data can be corrected. The fitted snapshot has SHA-256 `f6ef37bc5baffa6d6566f6fd78a7d78eedaef4dda3df5158528ede7c9d5d559f`. Validation refreshes both the report and the historical reference JSON for the interface. Training only reads 2023. Calibration scores fixed alternatives and leaves model selection explicit. The holdout supplies no simulation coefficients.

## Live contact and broadcast playback

In Auto-play, a probe returns the pitch without changing the score or count. At 95 ms after release the batter estimates plate location with seeded error and commits to a take or swing. The current model uses the sampled pitch parameters, count, discipline, miss tendency, power, pull and loft. It approximates perception with noise. Near plate crossing the worker repeats the same delivery with the recorded bat sweep. A moving-bat collision yields exit velocity, spin, launch angle and direction. The game uses these to resolve flight and fielding before displaying the remainder of the play. Foul balls can bounce but foul catches remain unmodeled. A replay changes only the camera and picture time.

The season validation report covers the statistical engine. See the [live experiment](research/log.md#live-auto-play) for separate results. From the repository root run `node --experimental-strip-types engine/tests/live.mjs 27 10` for ten games, including deterministic replay, or `node --experimental-strip-types engine/tests/animation.mjs` for presentation tests. The two optional live test arguments are the starting offset from seed 117 and the game count.

The **Dugout** and **Bullpen** cameras include a live roster. [uniforms.py](research/uniforms.py) builds the offline uniform and coaching data from 2023 club records. The game uses season rosters. It estimates defensive positions from the selected lineup and player positions. Missing numbers get an unused random number at setup, marked with an asterisk and reproducible with the same game seed. The scene tracks people by MLB ID, including two-way players.

The hitter preparing on deck moves from his seat to the rack, up the steps and out to the circle at an individual pace. He can get ready while another hitter walks to the plate. During a pitching change the pitching coach uses the wall phone beside the clubhouse tunnel and a coach answers in the bullpen.

The original running style remains available as **original funny**. Home-run trots last 22–26 seconds. The home crowd reserves its big reaction for home-team homers. The glove throw begins half a second after contact on homers carrying at least 40 feet past the fence.

The PA player requests individual files from `public/pa` as needed. [The generation script](../scripts/park-pa.py) reduces crowd noise and reverberation, then conditions local Pocket TTS on a short excerpt of the supplied recording. Generated names can sound uneven. [The mitt script](../scripts/mitt.py) synthesizes the catch. These assets are already baked into the project.

## What the engine resolves

1. A pitcher's repertoire is reweighted by the ratio of count-and-platoon frequency to marginal pitch-family frequency. The engine resamples linked horizontal and vertical locations, mirrors left-handers and adjusts dispersion for command and fatigue. Speed, spin and movement fluctuate around pitcher-family means.
2. Twelve counts and six location bands drive conditional swing, miss given swing, foul given contact and called strike given take probabilities. Player deviations shrink toward league rates using sample size. The model treats foul tips as misses. It applies handedness, velocity and movement effects before the next count transition.
3. Fair contact samples linked exit speed, launch and spray values conditioned on pitch height and zone. Batter and pitcher adjustments move the joint sample. A 40 ms integrator advances horizontal and vertical motion with gravity, quadratic drag, approximate lift, air density and projected wind. The ball must clear an interpolated fence at the crossing. Five park distances come from MLB, with fallback dimensions for missing fields. Most wall heights are eight-foot assumptions. Boston uses a custom height profile and Colorado uses a high-altitude density adjustment.
4. A non-homer hit surface uses exit speed, launch angle and direction bins with partial pooling. The model blends this with the distance from the nearest nominal defender and time available after reaction delay. Grounders use a separate interception radius. Runner speed, depth and fielding influence base awards, steals, advances and double plays.
5. The state machine tracks lineups, counts, bases, outs, pitcher responsibility, run credits, sacrifice flies and bunts, fielder's choices, infield flies, errors, hit batters, uncaught third strikes, intentional walks, automatic count changes, pickoffs, balks, wild pitches, interference, and multi-out plays. It supports nine innings, skipped bottom halves, walk-offs, the extra-inning runner and a three-batter minimum with an inning boundary exception. Managers can change pitchers, attempt steals, order bunts and issue intentional walks.

## Coverage limits

The rules cover regular-season games with a designated hitter and contain approximations. Replay and appeals, obstruction, foul-territory catches, complex simultaneous runner and force rulings, arbitrary substitutions, injuries, ejections, rain suspensions, disengagement tracking, postseason series and official scorer discretion remain outside this model. Errors use virtual outs and runner eligibility for earned runs. Full inning reconstruction and every inherited-run exception remain incomplete.

Player pools use 13 hitters and 13 pitchers per club. Season totals determine roster assignment and playing time, including players who changed clubs. The simulation omits daily transactions, defensive-position eligibility, lineup optimization and multi-day bullpen recovery. Pitch type and location come from statistical sampling. The engine uses effective lift, generic fielders and estimated reaction times. It lacks measured batted-ball spin, individual route and throwing data, rolling-ball physics, stadium-specific wind and detailed walls. See the research log for the effect on validation.
