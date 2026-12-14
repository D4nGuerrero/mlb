import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { athlete, armJoints, torsoRotation } from '../../src/features/simulation/athlete.ts';
import { models, v } from '../../src/features/simulation/diamond3d.ts';
import { createBat } from '../../src/features/simulation/batModel.ts';
import { poseKey } from '../../src/features/simulation/batting.ts';
import { sample } from '../../src/features/simulation/play3d.ts';
import { rigFrames } from '../../src/features/simulation/poseRig.ts';
import {
  RIG_PARTS,
  RIG_TRACKS,
  rigKey,
  isRigTrack,
  rigValues,
} from '../../src/features/simulation/rigData.mjs';
import { pixels, pointAtDepth, referenceSwing } from './seagerReference.mjs';
import {
  TRACKS,
  ALL_TRACKS,
  trackRows,
  copyMotion,
  keyTime,
  keyIndex,
  canEdit,
  upsertKey,
  deleteKey,
  validateMotion,
  sourceText,
  displayValue,
  rawValue,
  mirroredYawDelta,
  mirroredPositionDelta,
} from './swingStudioData.mjs';

const partNames = Object.fromEntries(
  RIG_PARTS.map(([id, label]) => [
    id,
    label
      .split(' / ')[0]
      .replace('Right ', 'Front ')
      .replace('Left ', 'Back ')
      .replace('ankle', 'foot')
      .replace('wrist', 'hand'),
  ]),
);
const relatedTracks = {
  pelvis: 'hips',
  chest: 'turns',
  head: 'spine',
  rightHip: 'leadLeg',
  rightKnee: 'leadLeg',
  rightAnkle: 'leadFoot',
  leftHip: 'rearLeg',
  leftKnee: 'rearLeg',
  leftAnkle: 'rearLeg',
  rightShoulder: 'leadElbow',
  rightElbow: 'leadElbow',
  leftShoulder: 'rearElbow',
  leftElbow: 'rearElbow',
  rightWrist: 'grip',
  leftWrist: 'grip',
  bat: 'barrel',
};
const shortcuts = {
  hips: 'Hip position',
  pelvisTilt: 'Pelvis tilt',
  turns: 'Hip & chest turn',
  spine: 'Torso & head',
  leadLeg: 'Front leg',
  rearLeg: 'Back leg',
  leadFoot: 'Stride',
  leadPivot: 'Foot pivot',
};
const STORAGE = 'mlb.swing-studio.seager.v1';
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const wrap = (n) => Math.atan2(Math.sin(n), Math.cos(n));
const cubic = new Set(['barrel', 'launch', 'follow']);
function valuesAt(motion, track, t) {
  const rows = trackRows(motion, track);
  if (isRigTrack(track)) return rigValues(rows, t);
  const key = rows[keyIndex(rows, t)];
  return key ? key.slice(1) : (cubic.has(track) ? sample(t, rows) : poseKey(rows, t)).toArray();
}
function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function makeViewport(host, select, start, change, end) {
  const scene = new T.Scene();
  scene.background = new T.Color(0x101a29);
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.domElement.setAttribute('aria-label', '3D joint editor');
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.append(renderer.domElement);
  const camera = new T.PerspectiveCamera(38, 1, 0.1, 100);
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.target.set(2.7, 3, 1);
  const m = models();
  const player = athlete(scene, m, { id: 140, code: 'TEX' }, true, 'hitter', true);
  const bat = createBat(scene, () => render());
  const sun = new T.DirectionalLight(0xffffff, 2);
  sun.position.set(5, 12, -6);
  scene.add(sun, new T.HemisphereLight(0xffffff, 0xd3dbeb, 2));
  scene.add(new T.GridHelper(16, 16, 0x50657d, 0x26374a));
  scene.add(
    new T.LineLoop(
      new T.BufferGeometry().setFromPoints([
        v(-17 / 24, 0.02, 0),
        v(17 / 24, 0.02, 0),
        v(17 / 24, 0.02, 17 / 24),
        v(0, 0.02, 17 / 12),
        v(-17 / 24, 0.02, 17 / 24),
      ]),
      new T.LineBasicMaterial({ color: 0x65ffc2 }),
    ),
  );
  const pelvisAxes = new T.AxesHelper(0.9),
    chestAxes = new T.AxesHelper(1.1);
  scene.add(pelvisAxes, chestAxes);
  const anchor = new T.Object3D();
  scene.add(anchor);
  const gizmo = new TransformControls(camera, renderer.domElement);
  gizmo.setSize(0.58);
  scene.add(gizmo.getHelper());
  const markers = {};
  for (const [name, color] of Object.entries({
    hips: 0xffbc64,
    chest: 0x51eaff,
    leadFoot: 0x51eaff,
    grip: 0xf9d161,
    barrel: 0xf9d161,
    leadElbow: 0x51eaff,
    rearElbow: 0xff9349,
  })) {
    const mesh = new T.Mesh(
      new T.SphereGeometry(0.095, 12, 8),
      new T.MeshBasicMaterial({ color, depthTest: false }),
    );
    mesh.renderOrder = 2;
    mesh.userData.target = name;
    scene.add(mesh);
    markers[name] = mesh;
  }
  const rigMarkers = {},
    rigAxes = {};
  for (const [name] of RIG_PARTS) {
    const color = name.startsWith('right')
      ? 0x51eaff
      : name.startsWith('left')
        ? 0xff9349
        : name === 'bat'
          ? 0xf9d161
          : 0xb7c9e2;
    const marker = new T.Mesh(
      new T.SphereGeometry(0.076, 12, 8),
      new T.MeshBasicMaterial({ color, depthTest: false }),
    );
    marker.renderOrder = 3;
    marker.userData.target = 'rig:' + name;
    scene.add(marker);
    rigMarkers[name] = marker;
    const axes = new T.AxesHelper(0.38);
    scene.add(axes);
    rigAxes[name] = axes;
  }
  const ghostGroup = new T.Group();
  scene.add(ghostGroup);
  const edges = [
    ['pelvis', 'chest'],
    ['chest', 'head'],
    ['chest', 'rightShoulder'],
    ['chest', 'leftShoulder'],
    ['pelvis', 'rightHip'],
    ['pelvis', 'leftHip'],
    ...['right', 'left'].flatMap((side) => [
      [side + 'Shoulder', side + 'Elbow'],
      [side + 'Elbow', side + 'Wrist'],
      [side + 'Hip', side + 'Knee'],
      [side + 'Knee', side + 'Ankle'],
    ]),
  ];
  function drawGhosts(ghosts) {
    for (const child of [...ghostGroup.children]) {
      child.geometry.dispose();
      child.material.dispose();
      ghostGroup.remove(child);
    }
    for (const [swing, color] of ghosts) {
      const f = rigFrames(swing).frames,
        pts = edges.flatMap(([a, b]) => [f[a].position, f[b].position]);
      pts.push(swing.grip, swing.grip.clone().addScaledVector(swing.axis, 2.47));
      const line = new T.LineSegments(
        new T.BufferGeometry().setFromPoints(pts),
        new T.LineBasicMaterial({ color, transparent: true, opacity: 0.45, depthTest: false }),
      );
      ghostGroup.add(line);
    }
  }
  const render = () => renderer.render(scene, camera);
  function preset(name) {
    const offsets = {
      Orbit: v(-8.4, 3.9, -6),
      Top: v(0, 10, 0.001),
      Front: v(0, 1, -11.8),
      Side: v(-12.2, 1, 0),
    };
    orbit.target.set(2.25, 2.95, 1.1);
    camera.position.copy(orbit.target).add(offsets[name] ?? offsets.Orbit);
    camera.up.set(0, 1, 0);
    orbit.update();
    render();
    host.parentNode
      .querySelectorAll('[data-presets] button')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === name)));
  }
  orbit.addEventListener('change', render);
  orbit.addEventListener('start', () =>
    host.parentNode
      .querySelectorAll('[data-presets] button')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === 'Orbit'))),
  );
  gizmo.addEventListener('change', render);
  gizmo.addEventListener('mouseDown', () => {
    orbit.enabled = false;
    start(anchor);
  });
  gizmo.addEventListener('objectChange', () => change(anchor));
  gizmo.addEventListener('mouseUp', () => {
    orbit.enabled = true;
    end();
  });
  const ray = new T.Raycaster();
  let down;
  renderer.domElement.addEventListener('pointerdown', (e) => {
    down = [e.clientX, e.clientY];
  });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (
      !down ||
      Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 ||
      gizmo.dragging ||
      gizmo.axis
    )
      return;
    const rect = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(
      new T.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((e.clientY - rect.top) / rect.height) * 2,
      ),
      camera,
    );
    const hit = ray.intersectObjects(
      [...Object.values(markers), ...Object.values(rigMarkers)].filter((m) => m.visible),
    )[0];
    if (hit) select(hit.object.userData.target);
  });
  const resize = () => {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    render();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  preset('Orbit');
  function update(result, track, component, editable, dragging, options) {
    const { pose, grip, axis } = result;
    player.pose(pose);
    const at = (d) => grip.clone().addScaledVector(axis, d);
    bat.pose(grip, axis);
    pelvisAxes.position.copy(pose.hip);
    pelvisAxes.quaternion.copy(rigFrames(result).frames.pelvis.rotation);
    chestAxes.position.copy(pose.shoulders);
    chestAxes.quaternion.copy(torsoRotation(pose));
    const arms = armJoints(pose);
    const positions = {
      hips: pose.hip,
      chest: pose.shoulders,
      leadFoot: pose.feet[0],
      grip,
      barrel: at(2.47),
      leadElbow: arms[0].elbow,
      rearElbow: arms[1].elbow,
    };
    for (const [name, p] of Object.entries(positions)) markers[name].position.copy(p);
    const anatomy = isRigTrack(track),
      frames = rigFrames(result).frames;
    for (const [name, marker] of Object.entries(markers)) marker.visible = !anatomy;
    pelvisAxes.visible = chestAxes.visible = !anatomy;
    for (const [name, marker] of Object.entries(rigMarkers)) {
      marker.visible = anatomy;
      marker.position.copy(frames[name].position);
      marker.scale.setScalar(anatomy && RIG_TRACKS[track].part === name ? 1.4 : 1);
      rigAxes[name].visible = anatomy && options.axes;
      rigAxes[name].position.copy(frames[name].position);
      rigAxes[name].quaternion.copy(frames[name].rotation);
    }
    drawGhosts(options.ghosts);
    if (!dragging && anatomy) {
      const meta = RIG_TRACKS[track],
        f = frames[meta.part];
      if (editable) {
        anchor.position.copy(
          meta.part === 'chest' && meta.mode === 'rotate' ? frames.pelvis.position : f.position,
        );
        anchor.quaternion.copy(meta.mode === 'move' ? f.parentRotation : f.rotation);
        gizmo.setMode(meta.mode === 'move' ? 'translate' : 'rotate');
        gizmo.setSpace(options.space);
        gizmo.showX = gizmo.showY = gizmo.showZ = true;
        gizmo.attach(anchor);
      } else gizmo.detach();
    } else if (!dragging) {
      const translate = [
        'hips',
        'leadFoot',
        'gather',
        'launch',
        'follow',
        'leadElbow',
        'rearElbow',
      ].includes(track);
      const rotate = (track === 'turns' && component < 2) || track === 'barrel';
      if (editable && (translate || rotate)) {
        const target =
          track === 'turns'
            ? component === 0
              ? 'hips'
              : 'chest'
            : ['gather', 'launch', 'follow'].includes(track)
              ? 'grip'
              : track;
        anchor.position.copy(track === 'barrel' ? grip : positions[target]);
        anchor.quaternion.identity();
        if (track === 'barrel')
          anchor.quaternion.setFromUnitVectors(v(1, 0, 0), axis.clone().normalize());
        gizmo.setMode(rotate ? 'rotate' : 'translate');
        gizmo.setSpace('world');
        gizmo.showX = gizmo.showZ = track !== 'turns';
        gizmo.showY = true;
        gizmo.attach(anchor);
      } else gizmo.detach();
    }
    render();
  }
  return {
    update,
    preset,
    resize,
    dispose() {
      observer.disconnect();
      gizmo.dispose();
      orbit.dispose();
      bat.dispose();
      renderer.dispose();
    },
  };
}

export function createSwingStudio({ root, initial, onChange, seekTime, pause }) {
  const $ = (s) => document.querySelector(s);
  // Normalize track order and optional v1 fields before comparing drafts.
  initial = validateMotion(initial);
  const testSession = new URLSearchParams(location.search).has('sandbox');
  if (testSession)
    $('[data-storage]').textContent =
      'Practice session. Motion edits are temporary. Export JSON to keep a copy.';
  const projections = [];
  let expanded = false;
  let motion = copyMotion(initial),
    undo = [],
    redo = [],
    track = rigKey('pelvis', 'rotate'),
    component = 0,
    time = 0,
    result;
  let drag = null,
    sliderStart = null,
    active = false,
    timelineDirty = true,
    planeDrag;
  const status = (message) => {
    $('[data-status]').textContent = message;
  };
  try {
    $('[data-state]').textContent = testSession ? 'Practice session' : 'Source motion';
    const draft = !testSession && localStorage.getItem(STORAGE);
    if (draft) {
      motion = validateMotion(JSON.parse(draft));
      $('[data-state]').textContent = 'Browser draft';
      status('Restored draft. File → Preview source opens the latest saved motion separately.');
    }
  } catch {
    status('Stored draft could not be loaded; using source motion.');
  }
  const persist = () => {
    if (testSession) {
      status('Practice session · Export JSON to keep these edits.');
      return;
    }
    try {
      const changed = JSON.stringify(motion) !== JSON.stringify(initial);
      if (changed) localStorage.setItem(STORAGE, JSON.stringify(motion));
      else localStorage.removeItem(STORAGE);
      $('[data-state]').textContent = changed ? 'Saved locally' : 'Source motion';
      status(
        changed
          ? 'Browser draft · Use File to export or save to the simulator.'
          : 'Showing source motion.',
      );
    } catch {
      $('[data-state]').textContent = 'Unsaved';
      status('Browser storage unavailable. Export JSON to keep your work.');
    }
  };
  function push(before) {
    if (JSON.stringify(before) === JSON.stringify(motion)) return;
    undo.push(before);
    if (undo.length > 80) undo.shift();
    redo = [];
    persist();
  }
  function setMotion(next, { record = true } = {}) {
    const checked = validateMotion(next);
    const before = motion;
    motion = checked;
    if (record) push(before);
    timelineDirty = true;
    onChange();
  }
  function edit(values, base = motion, record = true) {
    const next = copyMotion(base);
    const fields = ALL_TRACKS[track].fields;
    const safe = values.map((n, i) => Number(clamp(n, fields[i][2], fields[i][3]).toFixed(6)));
    try {
      upsertKey(next, track, time, safe);
      setMotion(next, { record });
      return true;
    } catch (e) {
      status(e.message);
      return false;
    }
  }
  const selectTrack = $('[data-track]');
  for (const [name, meta] of Object.entries(TRACKS)) selectTrack.add(new Option(meta.label, name));
  selectTrack.value = 'turns';
  for (const b of root.querySelectorAll('[data-part]')) {
    b.title = RIG_PARTS.find(([name]) => name === b.dataset.part)[1];
    b.setAttribute('aria-label', partNames[b.dataset.part]);
    b.onclick = () => select(rigKey(b.dataset.part, mode));
  }
  for (const [name, label] of Object.entries(shortcuts)) {
    const b = document.createElement('button');
    b.textContent = label;
    b.dataset.shortcut = name;
    b.onclick = () => select(name);
    $('.quick').append(b);
  }
  $('[data-link]').onclick = () => select(related());
  function related() {
    if (part === 'rightAnkle' && time >= 0) return 'leadPivot';
    if (part === 'pelvis' && mode === 'rotate') return 'pelvisTilt';
    return relatedTracks[part];
  }
  let part = 'pelvis',
    mode = 'rotate',
    proceduralTrack = 'turns';
  function select(name) {
    pause();
    if (name.startsWith('rig:')) name = rigKey(name.slice(4), mode);
    if (isRigTrack(name)) {
      track = name;
      part = RIG_TRACKS[name].part;
      mode = RIG_TRACKS[name].mode;
      for (const b of root.querySelectorAll('[data-part]'))
        b.setAttribute('aria-pressed', String(b.dataset.part === part));
    } else {
      if (name === 'grip')
        name = time < 0 ? (time <= motion.gather.at(-1)[0] ? 'gather' : 'launch') : 'follow';
      component = name === 'chest' ? 1 : 0;
      track = name === 'chest' ? 'turns' : name;
      selectTrack.value = track;
      proceduralTrack = track;
    }
    for (const b of root.querySelectorAll('[data-shortcut]'))
      b.setAttribute('aria-pressed', String(b.dataset.shortcut === track));
    const anatomy = isRigTrack(track);
    $('[data-anatomy]').setAttribute('aria-pressed', String(anatomy));
    $('[data-procedural]').setAttribute('aria-pressed', String(!anatomy));
    $('[data-anatomy-controls]').hidden = !anatomy;
    $('[data-procedural-controls]').hidden = anatomy;
    $('[data-move]').setAttribute('aria-pressed', String(mode === 'move'));
    $('[data-rotate]').setAttribute('aria-pressed', String(mode === 'rotate'));
    timelineDirty = true;
    buildFields();
    if (active) onChange();
  }
  const viewport = makeViewport(
    $('[data-viewport]'),
    select,
    (anchor) => {
      if (!canEdit(motion, track, time)) return;
      pause();
      drag = {
        before: copyMotion(motion),
        values: valuesAt(motion, track, time),
        start: anchor.position.clone(),
        axis: result.axis.clone(),
      };
      if (isRigTrack(track)) {
        const f = rigFrames(result).frames[RIG_TRACKS[track].part];
        drag.basis = f.parentRotation.clone();
        drag.startRotation = anchor.quaternion.clone();
      }
    },
    (anchor) => {
      if (!drag) return;
      const values = drag.values.slice();
      if (isRigTrack(track)) {
        if (RIG_TRACKS[track].mode === 'move') {
          const delta = anchor.position
            .clone()
            .sub(drag.start)
            .applyQuaternion(drag.basis.clone().invert())
            .toArray();
          for (let i = 0; i < 3; i++) values[i] += delta[i];
        } else {
          const old = new T.Quaternion().setFromEuler(
            new T.Euler(...drag.values.map(T.MathUtils.degToRad), 'XYZ'),
          );
          const correction = old.multiply(
            drag.startRotation.clone().invert().multiply(anchor.quaternion),
          );
          const e = new T.Euler().setFromQuaternion(correction, 'XYZ');
          [values[0], values[1], values[2]] = [e.x, e.y, e.z].map(T.MathUtils.radToDeg);
        }
      } else if (track === 'turns') {
        const q = anchor.quaternion;
        values[component] += mirroredYawDelta(2 * Math.atan2(q.y, q.w));
      } else if (track === 'barrel') {
        const now = v(1, 0, 0).applyQuaternion(anchor.quaternion);
        const az = (a) => Math.atan2(a.z, -a.x),
          el = (a) => Math.asin(clamp(a.y, -1, 1));
        values[0] += (wrap(az(now) - az(drag.axis)) * 180) / Math.PI;
        values[1] += ((el(now) - el(drag.axis)) * 180) / Math.PI;
      } else {
        const delta = mirroredPositionDelta(anchor.position.clone().sub(drag.start).toArray());
        for (let i = 0; i < 3; i++) values[i] += delta[i];
      }
      edit(values, drag.before, false);
    },
    () => {
      if (!drag) return;
      push(drag.before);
      drag = null;
      refresh();
    },
  );
  $('[data-presets]').addEventListener('click', (e) => {
    if (e.target.tagName === 'BUTTON') viewport.preset(e.target.textContent);
  });
  selectTrack.onchange = () => select(selectTrack.value);

  $('[data-anatomy]').onclick = () => select(rigKey(part, mode));
  $('[data-procedural]').onclick = () => select(proceduralTrack);
  $('[data-move]').onclick = () => select(rigKey(part, 'move'));
  $('[data-rotate]').onclick = () => select(rigKey(part, 'rotate'));
  $('[data-space]').onchange = refresh;
  $('[data-axes]').onchange = refresh;
  $('[data-ghosts]').onchange = refresh;
  for (const box of root.querySelectorAll('[data-lock]'))
    box.onchange = () => {
      pause();
      const next = copyMotion(motion);
      (next.rigLocks ??= {})[box.dataset.lock] = box.checked;
      setMotion(next);
    };
  function buildFields() {
    const host = $('[data-fields]');
    host.replaceChildren();
    ALL_TRACKS[track].fields.forEach(([label, unit, min, max, step], i) => {
      if (unit === 'none') return;
      const row = document.createElement('div');
      row.className = 'studio-field' + (isRigTrack(track) ? ' axis' : '');
      const heading = document.createElement('label');
      heading.textContent =
        label +
        (isRigTrack(track)
          ? ''
          : ' · ' + (unit === 'rad' || unit === 'deg' ? '°' : unit === 'fraction' ? '%' : unit));
      const number = document.createElement('input');
      number.type = 'number';
      number.title = unit === 'deg' || unit === 'rad' ? 'Degrees' : unit;
      number.setAttribute('aria-label', label);
      const range = document.createElement('input');
      range.type = 'range';
      range.setAttribute('aria-label', label + ' slider');
      for (const input of [number, range]) {
        input.min = displayValue(min, unit);
        input.max = displayValue(max, unit);
        input.step = unit === 'rad' || unit === 'deg' ? 0.1 : unit === 'fraction' ? 1 : step;
        input.dataset.field = i;
        input.addEventListener('focus', () => {
          component = i;
          refresh();
        });
      }
      number.onchange = () => {
        pause();
        if (number.value === '') {
          number.value = displayValue(valuesAt(motion, track, time)[i], unit);
          return;
        }
        const vals = valuesAt(motion, track, time);
        vals[i] = rawValue(Number(number.value), unit);
        edit(vals);
        number.value = displayValue(valuesAt(motion, track, time)[i], unit).toFixed(3);
        refresh();
      };
      range.oninput = () => {
        pause();
        sliderStart ??= copyMotion(motion);
        const vals = valuesAt(motion, track, time);
        vals[i] = rawValue(Number(range.value), unit);
        edit(vals, motion, false);
      };
      const finish = () => {
        if (sliderStart) {
          push(sliderStart);
          sliderStart = null;
          refresh();
        }
      };
      range.onchange = finish;
      range.onblur = finish;
      heading.append(number);
      row.append(heading, range);
      host.append(row);
    });
  }
  function drawTimeline() {
    const host = $('[data-timeline]');
    host.replaceChildren();
    const header = document.createElement('div');
    header.className = 'studio-track-row studio-timeline-header';
    const name = document.createElement('span');
    name.textContent = 'Keyframes · ms';
    header.append(name);
    const ruler = document.createElement('div');
    ruler.className = 'studio-ruler';
    for (const t of [-0.8, -0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6, 0.8]) {
      const tick = document.createElement('span');
      tick.style.left = ((t + 1) / 2) * 100 + '%';
      tick.textContent = Math.round(t * 1000);
      ruler.append(tick);
    }
    header.append(ruler);
    host.append(header);
    const jump = (e) => {
      if (e.target.closest('button')) return;
      const r = e.currentTarget.getBoundingClientRect();
      seekTime(Math.round(2000 * clamp((e.clientX - r.left) / r.width, 0, 1) - 1000) / 1000);
    };
    ruler.onclick = jump;
    const all = isRigTrack(track) ? RIG_TRACKS : TRACKS;
    const shown = Object.entries(all).filter(
      ([name, meta]) => expanded || name === track || (isRigTrack(track) && meta.part === part),
    );
    for (const [name, meta] of shown) {
      const row = document.createElement('div');
      row.className = 'studio-track-row';
      const label = document.createElement('button');
      label.textContent = meta.part ? partNames[meta.part] + ' · ' + meta.mode : meta.label;
      label.title = meta.label;
      label.onclick = () => select(name);
      label.setAttribute('aria-pressed', String(name === track));
      row.append(label);
      const lane = document.createElement('div');
      lane.className = 'studio-lane';
      lane.onclick = jump;
      const contact = document.createElement('i');
      contact.className = 'studio-contact';
      lane.append(contact);
      for (const key of trackRows(motion, name)) {
        const b = document.createElement('button');
        b.className = 'studio-key';
        b.style.left = clamp(((key[0] + 1) / 2) * 100, 0, 100) + '%';
        b.title = meta.label + ' · ' + Math.round(key[0] * 1000) + ' ms';
        b.setAttribute('aria-label', b.title);
        b.dataset.time = key[0];
        b.dataset.track = name;
        b.onclick = () => {
          select(name);
          seekTime(key[0]);
        };
        lane.append(b);
      }
      const cursor = document.createElement('i');
      cursor.className = 'studio-cursor';
      lane.append(cursor);
      row.append(lane);
      host.append(row);
    }
    timelineDirty = false;
  }
  function refresh() {
    if (!active || !result) return;
    const t = keyTime(time),
      anatomy = isRigTrack(track);
    const locks = motion.rigLocks || {};
    const pinned =
      anatomy &&
      mode === 'move' &&
      ((part === 'rightAnkle' && locks.rightFoot) ||
        (part === 'leftAnkle' && locks.leftFoot) ||
        (part.endsWith('Wrist') && locks.hands));
    const editable = canEdit(motion, track, t) && !pinned;
    const index = keyIndex(trackRows(motion, track), t),
      values = valuesAt(motion, track, t);
    $('[data-title]').textContent = anatomy
      ? partNames[part] + ' · ' + (mode === 'rotate' ? 'degrees' : 'feet')
      : 'Values';
    $('[data-time]').textContent = Math.round(t * 1000) + ' ms · ' + (index >= 0 ? 'key' : 'auto');
    $('[data-key-prev]').disabled = !neighbor(-1);
    $('[data-key-next]').disabled = !neighbor(1);
    $('[data-link]').hidden = !anatomy;
    $('[data-link]').textContent = 'Edit ' + (TRACKS[related()]?.label ?? 'grip path') + ' →';
    $('[data-count]').textContent = Object.keys(locks).length + ' active';
    $('[data-ghosts]').disabled = $('[data-axes]').disabled = !anatomy;
    for (const input of root.querySelectorAll('[data-field]')) {
      const i = Number(input.dataset.field),
        unit = ALL_TRACKS[track].fields[i][1];
      if (document.activeElement !== input || input.type === 'range')
        input.value = Number(displayValue(values[i], unit).toFixed(3));
      input.disabled = !editable;
    }
    $('[data-insert]').disabled = !editable || index >= 0;
    $('[data-delete]').disabled =
      index < 0 || !editable || !deleteKey(copyMotion(motion), track, t);
    $('[data-undo]').disabled = !undo.length;
    $('[data-redo]').disabled = !redo.length;
    $('[data-zero]').hidden = !anatomy;
    $('[data-zero]').disabled = !editable;
    for (const box of root.querySelectorAll('[data-lock]'))
      box.checked = !!motion.rigLocks?.[box.dataset.lock];
    $('[data-warning]').textContent = pinned
      ? 'Unpin this endpoint in Constraints to move it.'
      : result.pose.rig?.warnings.join(' · ') || '';
    $('[data-hint]').textContent = anatomy
      ? (mode === 'rotate'
          ? 'Rotate the rings or adjust local angles. Child joints follow.'
          : 'Drag a joint in the video or use the 3D arrows. Free moves can stretch limbs.') +
        ' Edits add a key here.'
      : !editable
        ? track === 'leadFoot'
          ? 'The front heel is planted. Use Front leg for knee direction or Foot pivot after contact.'
          : 'Outside this track’s phase or locked at contact. Choose a key below.'
        : track === 'leadLeg'
          ? 'Turn the front knee around the hip–ankle line. The cleat stays planted.'
          : track === 'pelvisTilt'
            ? 'Raise the front hip relative to the back hip or tip the belt forward. Both knees follow. Use Hip & chest turn for rotation.'
            : track === 'leadPivot'
              ? 'Open the front toe, lift it or roll the shoe around the outside of the planted heel.'
              : track === 'rearLeg'
                ? 'Knee drive sets the bend direction. Toe drag moves the back foot toward the pitcher.'
                : track === 'turns'
                  ? 'Select a yaw field to rotate that joint in 3D. Rear foot pivot is a percentage.'
                  : track === 'barrel'
                    ? 'Rotate the bat around the grip. Contact stays locked to the pitch.'
                    : track.includes('Elbow')
                      ? 'The bend hint guides the elbow while the hands stay on the bat.'
                      : 'Values use the right-handed source coordinates. The 3D view mirrors them for Seager.';
    if (timelineDirty) drawTimeline();
    for (const c of root.querySelectorAll('.studio-cursor'))
      c.style.left = clamp(((t + 1) / 2) * 100, 0, 100) + '%';
    for (const b of root.querySelectorAll('.studio-key'))
      b.classList.toggle(
        'selected',
        b.dataset.track === track && Math.abs(Number(b.dataset.time) - t) < 0.000001,
      );
    const ghosts = [];
    if ($('[data-ghosts]').checked && anatomy) {
      const rows = trackRows(motion, track),
        prev = rows.filter((k) => k[0] < t - 0.000001).at(-1),
        next = rows.find((k) => k[0] > t + 0.000001);
      if (prev) ghosts.push([referenceSwing(prev[0], motion), 0x51eaff]);
      if (next) ghosts.push([referenceSwing(next[0], motion), 0xff9349]);
    }
    viewport.update(result, track, component, editable, !!drag, {
      space: $('[data-space]').value,
      axes: $('[data-axes]').checked,
      ghosts,
    });
  }
  function neighbor(dir) {
    const keys = trackRows(motion, track);
    return dir < 0
      ? keys.findLast((k) => k[0] < time - 0.0000005)
      : keys.find((k) => k[0] > time + 0.0000005);
  }
  for (const [selector, dir] of [
    ['[data-key-prev]', -1],
    ['[data-key-next]', 1],
  ]) {
    $(selector).onclick = () => {
      const key = neighbor(dir);
      if (key) seekTime(key[0]);
    };
  }
  $('[data-expand]').onclick = (e) => {
    expanded = !expanded;
    e.currentTarget.setAttribute('aria-pressed', String(expanded));
    e.currentTarget.textContent = expanded ? 'Selected only' : 'All tracks';
    timelineDirty = true;
    refresh();
  };
  function applyHistory(from, to) {
    if (!from.length) return;
    pause();
    to.push(motion);
    motion = from.pop();
    timelineDirty = true;
    persist();
    onChange();
  }
  $('[data-undo]').onclick = () => applyHistory(undo, redo);
  $('[data-redo]').onclick = () => applyHistory(redo, undo);
  $('[data-insert]').onclick = () => {
    pause();
    edit(valuesAt(motion, track, time));
  };
  $('[data-delete]').onclick = () => {
    pause();
    const next = copyMotion(motion);
    if (deleteKey(next, track, time)) setMotion(next);
  };
  $('[data-zero]').onclick = () => {
    pause();
    edit([0, 0, 0]);
  };
  $('[data-reset]').onclick = () => {
    pause();
    const next = copyMotion(motion);
    if (isRigTrack(track)) {
      next.rig ??= {};
      if (initial.rig?.[track]) next.rig[track] = copyMotion(initial.rig[track]);
      else delete next.rig[track];
    } else next[track] = copyMotion(initial[track]);
    try {
      setMotion(next);
    } catch (e) {
      status(e.message);
    }
  };
  $('[data-reset-all]').onclick = () => {
    if (confirm('Reset all motion tracks to the loaded source? You can undo this.')) {
      pause();
      setMotion(initial);
    }
  };
  $('[data-export]').onclick = () =>
    download('corey-seager.json', JSON.stringify(motion, null, 2) + '\n', 'application/json');
  $('[data-copy]').onclick = async () => {
    try {
      await navigator.clipboard.writeText(sourceText(motion));
      status('Copied complete corey-seager.ts source.');
    } catch {
      download('corey-seager.ts', sourceText(motion), 'text/plain');
      status('Clipboard unavailable; downloaded TypeScript instead.');
    }
  };
  $('[data-save]').onclick = async () => {
    try {
      const source = sourceText(motion);
      if (!window.showSaveFilePicker) {
        download('corey-seager.ts', source, 'text/plain');
        status('Downloaded source. Replace src/features/simulation/motions/corey-seager.ts.');
        return;
      }
      const file = await window.showSaveFilePicker({
        suggestedName: 'corey-seager.ts',
        types: [{ description: 'TypeScript motion', accept: { 'text/plain': ['.ts'] } }],
      });
      if (file.name !== 'corey-seager.ts') {
        status('Choose corey-seager.ts in src/features/simulation/motions. Nothing written.');
        return;
      }
      const stream = await file.createWritable();
      await stream.write(source);
      await stream.close();
      status('Wrote ' + file.name + '. Verify its folder and commit the file in Git.');
    } catch (e) {
      if (e.name !== 'AbortError') status('Could not save: ' + e.message);
    }
  };
  $('[data-import]').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > 2e6) throw Error('Motion file is too large.');
      pause();
      setMotion(JSON.parse(await file.text()));
    } catch (err) {
      status('Import rejected: ' + err.message);
    }
  };
  window.addEventListener('keydown', (e) => {
    if (
      !active ||
      drag ||
      planeDrag ||
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLSelectElement ||
      e.target instanceof HTMLTextAreaElement
    )
      return;
    if (!e.ctrlKey && !e.metaKey && !e.altKey && ['g', 'r'].includes(e.key.toLowerCase()))
      select(rigKey(part, e.key.toLowerCase() === 'g' ? 'move' : 'rotate'));
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      applyHistory(e.shiftKey ? redo : undo, e.shiftKey ? undo : redo);
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      $('[data-save]').click();
    }
  });
  select(track);
  return {
    get motion() {
      return motion;
    },
    project(ctx, camera) {
      projections.length = 0;
      if (!active || !result || !isRigTrack(track)) return;
      const frames = rigFrames(result).frames;
      for (const [name, frame] of Object.entries(frames)) {
        const [x, y] = pixels(camera, frame.position);
        projections.push({ name, x, y });
        if (name === part) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(x, y, 10, 0, Math.PI * 2);
          ctx.lineWidth = 6;
          ctx.strokeStyle = '#0b1425';
          ctx.stroke();
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#7dffcd';
          ctx.stroke();
          ctx.restore();
        }
      }
    },
    pick(x, y, r, camera) {
      if (!active || !isRigTrack(track) || drag || planeDrag) return;
      const point = projections
        .map((p) => ({ ...p, d: Math.hypot(p.x - x, p.y - y) }))
        .sort((a, b) => a.d - b.d)[0];
      if (!point || point.d > r) return;
      select(rigKey(point.name, mode));
      if (mode !== 'move' || $('[data-field]').disabled) return;
      const frame = rigFrames(result).frames[part];
      const lens = camera.clone();
      const start = pointAtDepth(lens, frame.position, x, y);
      const before = motion,
        values = valuesAt(motion, track, time);
      const basis = frame.parentRotation.clone().invert();
      planeDrag = {
        before,
        update: (u, w) => {
          const delta = pointAtDepth(lens, frame.position, u, w).sub(start).applyQuaternion(basis);
          edit(delta.add(v(...values)).toArray(), before, false);
        },
      };
      return true;
    },
    slide(x, y) {
      planeDrag?.update(x, y);
    },
    release(cancel) {
      if (!planeDrag) return;
      if (cancel) {
        motion = planeDrag.before;
        timelineDirty = true;
        onChange();
      } else push(planeDrag.before);
      planeDrag = null;
      refresh();
    },
    setActive(value) {
      active = value;
      root.hidden = !value;
      if (value) {
        viewport.resize();
        refresh();
      }
    },
    render(t, pose) {
      time = keyTime(t);
      result = pose;
      refresh();
    },
    dispose() {
      viewport.dispose();
    },
  };
}
