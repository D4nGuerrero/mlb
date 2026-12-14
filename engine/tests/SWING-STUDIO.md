# Swing Studio

Open [Corey Seager in Swing Studio](seager.html?edit&frame=122) under the Vite server's `/mlb-stat-underground/engine/tests/` path. Open video accepts the local 29.21-second cut of **3rd HR.mp4**. The video stays on this device. The model works without it.

## Match a pose

1. Use **Frame** to jump across cuts, or choose a swing phase. Try 103 for contact, 122 for the live finish, 505 for center field, 686 for the high angle, 1132 for the umpire and 1378 for the side close-up. The arrows step one frame. Hold Shift to step five.
2. Turn on **Joints**. Cyan is Seager's front side (right), orange his back side (left). **Compare** shows all five cameras synchronized to one pose. Click a thumbnail to promote it. A 3D label means the clip has no recorded frame at that instant. Switching angles preserves exact pose time even when video frames round differently.
3. Start with **Motion tracks** for the overall swing. **Hip position** moves the pelvis. **Pelvis tilt** raises the lead hip or tips the belt. **Hip & chest turn** controls yaw and rear foot pivot. **Front leg** swivels the knee without changing leg length or ankle position. **Stride** positions the front ankle through plant. **Foot pivot** turns the cleat over the heel after contact. **Back leg** controls knee drive, toe drag and distance from the plate.
4. For a local correction, choose **Body parts**. Select a joint on the reference, in the 3D window or from the front/back rows. **Move** (G) lets you drag it over the video at its current camera depth. Check another angle before adjusting depth. **Rotate** (R) turns a joint and its descendants. Drag the colored 3D controls or enter numeric values. Drag empty space to orbit, right-drag to pan and scroll to zoom.
5. Click the timeline to seek. Edits create a key at the current time. Diamonds and the previous/next key buttons jump to exact keys. **All tracks** expands the current editor's lanes. **Ghosts** shows neighboring correction keys. Undo and redo use Ctrl or Cmd + Z and Shift + Ctrl or Cmd + Z.

## How the controls interact

Motion tracks use canonical right-handed coordinates. The renderer mirrors the skeleton for the left-handed batter. Corrections use the reference player's local joint axes in degrees and feet. Local/world changes the orientation of the gizmo. Local Y runs down the bone for a hip, knee, shoulder or elbow. Chest tilt rotates around the pelvis. The solver controls the bat at contact and the planted ankle, so some track fields are only available during specific phases.

Body-part corrections affect full swings on the original batting side. They fade to the procedural pose over 80 ms outside their keyed range. Free movement can stretch bones or separate hands from the bat. In **Constraints**, pin an ankle to its original position at each frame, pin hands to the moving grip, or enable arm and leg inverse kinematics to reach an edited endpoint. An unreachable target triggers a warning. **Zero offset** adds a neutral key. **Reset track** restores that channel from source.

Use the sliders menu beside **Compare** to show the chalk, inspect observations or **Mark footage**. Choose a landmark and click its location in the video. Yellow dots are observations, white circles are projections, and pink lines show disagreement. Export marks saves local observations separately from the motion. RMS is a distance in source pixels. Camera fits, proportions and replay rates are estimates.

## Keep or share edits

Browser drafts autosave locally. **File → Preview source** opens a separate practice session that ignores your motion draft and does not overwrite it. Older drafts get neutral front-leg and pelvis-tilt tracks. Use **Export JSON** for a portable backup before resetting an older draft to the latest source.

**Save to source** (Ctrl or Cmd + S) opens a file picker if supported. Choose [corey-seager.ts](../../src/features/simulation/motions/corey-seager.ts). Other browsers download the module. **Copy TypeScript** copies the same module. Saving a file does not commit it. Check the diff and rerun the tests, especially after moving the bat or changing the grip. Play, replay and controlled contact share the profile.

## Verification

```sh
node --test engine/tests/swingStudioData.test.mjs
node --experimental-strip-types --test engine/tests/poseRig.test.ts
node --experimental-strip-types engine/tests/animation.mjs
node --experimental-strip-types engine/tests/hitting.mjs
npm run check:sim
```
