# Seager swing studio

Open `/mlb-stat-underground/engine/tests/seager.html?compare&edit` in the Vite development server. Load the existing 29.21-second local reference clip if you have it. The video is not uploaded.

## Editing

- Select a frame or click a diamond in the animation timeline. Key times are seconds relative to contact; the timeline labels show milliseconds.
- Select a motion track. Numeric inputs and sliders edit the canonical motion, and automatically insert a key at an interpolated time. The independent 3D preview has orbit and preset views. Click a colored handle to select a supported target; drag its gizmo or use the inspector.
- The pelvis/chest rotation gizmo edits the focused yaw field. Grip and elbow handles are approximate targets that pass through the existing solver. Contact and some phase boundaries are protected.
- Use Undo/Redo, Reset track, or Reset swing. Browser drafts persist across reloads; reset restores the currently loaded source motion.
- Export JSON for a portable draft, or Copy TS for the full simulator motion module. Save to source opens a browser file picker where supported; choose the existing `src/features/simulation/motions/corey-seager.ts` file. Otherwise replace that file with the downloaded TypeScript. Review the diff before committing. This does not commit to Git automatically.
- Mark footage lets you select a landmark and click its actual position in the main video. Yellow points are observations; white outlines and pink residual lines show the projected model. Observations are local per camera/frame and can be exported. RMS is in source-image pixels, not a biomechanical measurement.

## Anatomical pose mode

The default Body parts tab exposes independent local XYZ move and rotation corrections for 16 anatomical targets (including the bat). The Motion tracks tab retains the previous procedural editor. Select a body part with the dropdown or its colored marker, then choose Move or Rotate. All changes are additive to the procedural pose and are saved with the same motion file.

- Rotation is hierarchical FK: parent joints carry their descendants; e.g. shoulder rotation moves the elbow and wrist. Local Y follows the limb segment for shoulder/elbow/hip/knee, so it controls axial twist.
- Local/world selects the gizmo coordinate space. Numeric values remain local correction offsets (feet/degrees). Chest rotation pivots around the pelvis.
- Free translation can deliberately change limb lengths or detach a hand. Enable IK wrist/ankle targets to solve the limb to an edited endpoint, or use the independent grip/foot locks. Foot locks hold that instant's procedural foot position, not an absolute position for the entire swing. Grip lock follows the bat. Unreachable targets prioritize endpoints and display a reach warning.
- Turn on All joint axes to inspect rotation, and Adjacent key ghosts to see neighboring poses on the selected correction track.
- Corrections fade to the baseline over 80 ms outside their keyed range. Zero this correction inserts a zero-offset key; Reset correction track restores the loaded source.
- Anatomical corrections are authored for the reference player's batting side; the opposite-handed fallback remains procedural. They are applied to full swings, not bunt/take motions. Manual overrides can alter pitch contact; this is intentional and should be checked in the reference view.

## Tests

```sh
node --test engine/tests/swingStudioData.test.mjs
node --experimental-strip-types --test engine/tests/poseRig.test.ts
npm run check:sim
```

Manually verify playback, frame seeking, angle switching, gizmo editing, reset, reload, and saving in a browser with the exact source video.

Camera fits, slow-motion rates, body proportions and hand/bend-hint targets remain approximate. The editor supports independent axial corrections, but the existing procedural meshes are not a skinned human model. It does not automatically optimize the motion. It is a manual calibration tool using the existing procedural athlete.
