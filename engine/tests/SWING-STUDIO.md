# Seager swing studio

Open `/mlb-stat-underground/engine/tests/seager.html?compare&edit` in the Vite development server. Load the existing 29.21-second local reference clip if you have it. The video is not uploaded.

## Editing

- Select a frame or click a diamond in the animation timeline. Key times are seconds relative to contact; the timeline labels show milliseconds.
- Select a motion track. Numeric inputs and sliders edit the canonical motion, and automatically insert a key at an interpolated time. The independent 3D preview has orbit and preset views. Click a colored handle to select a supported target; drag its gizmo or use the inspector.
- The pelvis/chest rotation gizmo edits the focused yaw field. Grip and elbow handles are approximate targets that pass through the existing solver. Contact and some phase boundaries are protected.
- Use Undo/Redo, Reset track, or Reset swing. Browser drafts persist across reloads; reset restores the currently loaded source motion.
- Export JSON for a portable draft, or Copy TS for the full simulator motion module. Save to source opens a browser file picker where supported; choose the existing `src/features/simulation/motions/corey-seager.ts` file. Otherwise replace that file with the downloaded TypeScript. Review the diff before committing. This does not commit to Git automatically.
- Mark footage lets you select a landmark and click its actual position in the main video. Yellow points are observations; white outlines and pink residual lines show the projected model. Observations are local per camera/frame and can be exported. RMS is in source-image pixels, not a biomechanical measurement.

## Tests

```sh
node --test engine/tests/swingStudioData.test.mjs
npm run check:sim
```

Manually verify playback, frame seeking, angle switching, gizmo editing, reset, reload, and saving in a browser with the exact source video.

Camera fits, slow-motion rates, body proportions and hand/bend-hint targets remain approximate. The editor does not solve independent axial forearm twists or automatically optimize the motion. It is a manual calibration tool using the existing procedural athlete.
