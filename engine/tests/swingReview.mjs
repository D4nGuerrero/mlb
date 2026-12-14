import * as T from 'three';
import { createSwingStudio } from './swingStudio.mjs';
import { createObservations, drawObservations, landmarkNames } from './swingLandmarks.mjs';
import { battingMotionFor } from '../../src/features/simulation/batting.ts';
import {
  angles,
  cameraFor,
  joints,
  pixels,
  distortion,
  trackCamera,
  fps,
  outline,
  referenceSwing,
} from './seagerReference.mjs';
import { athlete } from '../../src/features/simulation/athlete.ts';
import { models, v } from '../../src/features/simulation/diamond3d.ts';
import { createBat } from '../../src/features/simulation/batModel.ts';
import { box, plateWidth } from '../../src/features/simulation/homePlate.ts';
const $ = (s) => document.querySelector(s);
const video = $('video'),
  canvas = $('canvas'),
  frame = $('#frame'),
  choose = $('#angle');
const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
renderer.setSize(1280, 720, false);
const scene = new T.Scene(),
  m = models();
const sun = new T.DirectionalLight(0xffffff, 2.1);
sun.position.set(5, 16, -6);
scene.add(new T.HemisphereLight(0xffffff, 0xe9eeee, 1.9), sun);
const hitter = athlete(scene, m, { id: 140, code: 'TEX' }, true, 'hitter', true);
const bat = createBat(scene, paint);
const chalk = new T.Group();
scene.add(chalk);
const h = plateWidth / 2;
for (const pts of [
  outline(box, 1),
  outline(box, -1),
  [v(-h), v(h), v(h, 0, h), v(0, 0, 2 * h), v(-h, 0, h), v(-h)],
]) {
  // Subdivide straight chalk so the wide umpire lens can bend the edges.
  const vertices = pts
    .slice(1)
    .flatMap((end, i) => Array.from({ length: 33 }, (_, j) => pts[i].clone().lerp(end, j / 32)));
  const shape = new T.Line(
    new T.BufferGeometry().setFromPoints(vertices),
    new T.LineBasicMaterial({ color: 0x65ffc2 }),
  );
  chalk.add(shape);
}
// Only the perspective lens uses radial distortion. Keep all world coordinates shared.
scene.traverse(({ material }) => {
  if (!material) return;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      #include <project_vertex>
      if (projectionMatrix[2][3] < 0.0 && gl_Position.w > 0.) {
        vec2 px = vec2(640.,360.) * gl_Position.xy / gl_Position.w;
        gl_Position.xy *= 1.0 + ${distortion} * min(dot(px,px), 950000.);
      }
    `,
    );
  };
});
const dots = document.createElement('canvas');
dots.width = 1280;
dots.height = 720;
canvas.after(dots);
const ctx = dots.getContext('2d');
const observations = createObservations();
for (const [id, label] of landmarkNames) $('#landmark').add(new Option(label, id));
let annotating = false;
const phases = [
  ['Stance', -0.85],
  ['Load', -0.55],
  ['Leg lift', -0.4],
  ['Stride', -0.33],
  ['Plant', -0.116],
  ['Launch', -0.079],
  ['Contact', 0],
  ['Extension', 0.071],
  ['Finish', 0.24],
  ['Wrap', 0.32],
];
let angle,
  camera,
  phase,
  raf,
  loaded = false;
let comparing = false;
let studio;
function crop(view, a, enlarge) {
  view.classList.toggle('detail', enlarge && (a === angles[0] || !!a.crop));
  const [zoom, x, y] = a.crop ?? [2.1, 6, 29];
  view.style.setProperty('--zoom', zoom);
  view.style.setProperty('--origin', x + '% ' + y + '%');
}
const views = angles.map((a, i) => {
  choose.add(new Option(a.name, i));
  const tile = document.createElement('button');
  tile.className = 'tile';
  const clip = document.createElement('video');
  clip.muted = true;
  clip.playsInline = true;
  const overlay = document.createElement('canvas');
  overlay.width = 640;
  overlay.height = 360;
  const lines = overlay.cloneNode();
  const caption = document.createElement('span');
  tile.append(clip, overlay, lines, caption);
  $('#others').append(tile);
  crop(tile, a, true);
  tile.onclick = () => {
    choose.selectedIndex = i;
    switchAngle();
  };
  clip.addEventListener('seeked', () => {
    if (comparing && angle && raf === undefined) paint();
  });
  const context = overlay.getContext('2d');
  return {
    a,
    tile,
    clip,
    overlay,
    caption,
    context,
    lines: lines.getContext('2d'),
    lens: cameraFor(a),
  };
});
function drawJoints(ctx, lens, limbs) {
  ctx.save();
  const scale = ctx.canvas.width / 1280;
  ctx.scale(scale, scale);
  ctx.lineWidth = 3;
  for (const [i, limb] of limbs.entries()) {
    const coords = limb.map((p) => pixels(lens, p));
    ctx.strokeStyle = i ? '#ff9349' : '#51eaff';
    ctx.beginPath();
    for (const [x, y] of coords) ctx.lineTo(x, y);
    ctx.stroke();
    for (const [x, y] of coords) {
      ctx.fillStyle = '#081022';
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}
function render(lens, view, n) {
  trackCamera(lens, view, n);
  renderer.render(scene, lens);
}
function comparisons(t, limbs, swing) {
  for (const { a, tile, clip, overlay, caption, context, lens, lines } of views) {
    tile.hidden = a === angle;
    if (tile.hidden) continue;
    const index = Math.round(a.hit + t * fps * a.rate);
    const available = index >= a.start && index <= a.end;
    const show = available && loaded;
    tile.disabled = false;
    caption.textContent = a.name + (available ? ' · ' + index : ' · 3D');
    tile.title = a.name + (available ? ' · frame ' + index : ' · model only');
    clip.hidden = !show;
    if (show) {
      if (clip.src !== video.src) clip.src = video.src;
      if (Math.abs(clip.currentTime - (index + 0.3) / fps) > 0.45 / fps)
        clip.currentTime = (index + 0.3) / fps;
    }
    render(lens, a, index);
    overlay.style.opacity = show ? $('#opacity').value : 1;
    context.clearRect(0, 0, 640, 360);
    context.drawImage(canvas, 0, 0, 640, 360);
    lines.clearRect(0, 0, 640, 360);
    if (limbs) drawJoints(lines, lens, limbs);
    if (show && $('#marks').checked)
      drawObservations(lines, lens, swing, observations.get(a, index));
    const waiting = show && clip.seeking;
    overlay.style.visibility = lines.canvas.style.visibility = waiting ? 'hidden' : 'visible';
    if (waiting) caption.textContent += ' · seeking…';
  }
}
const toFrame = (t) => Math.round(angle.hit + t * fps * angle.rate);
for (const [name, t] of phases) {
  const b = document.createElement('button');
  b.textContent = name;
  b.onclick = () => seekSwingTime(t);
  $('#phases').append(b);
}
function paint() {
  const n = frame.valueAsNumber,
    t = phase ?? (n - angle.hit) / (fps * angle.rate);
  const swing = referenceSwing(t, studio?.motion);
  const { pose, grip, axis } = swing;
  const available = toFrame(t) >= angle.start && toFrame(t) <= angle.end;
  video.hidden = !available || !loaded;
  if (studio) studio.render(t, swing);
  const limbs = $('#joints').checked ? joints(pose) : null;
  hitter.pose(pose);
  bat.pose(grip, axis);
  chalk.visible = $('#chalk').checked;
  if (comparing) comparisons(t, limbs, swing);
  render(camera, angle, n);
  canvas.style.opacity = loaded && available ? $('#opacity').value : 1;
  const pending = loaded && available && video.seeking;
  canvas.style.visibility = dots.style.visibility = pending ? 'hidden' : 'visible';
  $('#source-label').textContent =
    (loaded && available ? (pending ? 'Seeking…' : 'Local video') : 'Model only') +
    (available ? '  /  ' + n : '');
  $('#clock').value = (t > 0 ? '+' : '') + Math.round(t * 1000) + ' ms';
  if (document.activeElement !== $('#frame-number')) $('#frame-number').value = available ? n : '';
  $('#annotate').disabled = !annotating && (!loaded || !available);
  $('#opacity').disabled = !loaded || !available;
  $('#percent').value = Math.round((loaded && available ? $('#opacity').value : 1) * 100) + '%';
  const markedFrames = observations.frames(angle);
  $('#next-mark').hidden = !markedFrames.length || !$('#marks').checked;
  ctx.clearRect(0, 0, 1280, 720);
  if (limbs) drawJoints(ctx, camera, limbs);
  if (!annotating) studio?.project(ctx, camera);
  const observed = available ? observations.get(angle, n) : {};
  const error =
    $('#marks').checked && available
      ? drawObservations(ctx, camera, swing, observed)
      : { count: 0, rms: 0 };
  $('#mark-summary').value = error.count
    ? error.count + ' points · ' + error.rms.toFixed(1) + ' px RMS'
    : 'No marked points';
  $('#remove-mark').disabled = !loaded || !available || pending || !observed[$('#landmark').value];
  dots.style.cursor =
    annotating && loaded && available && !pending
      ? 'crosshair'
      : document.body.classList.contains('editing') &&
          $('[data-anatomy]').getAttribute('aria-pressed') === 'true'
        ? $('[data-move]').getAttribute('aria-pressed') === 'true'
          ? 'grab'
          : 'pointer'
        : '';
  for (const [i, b] of [...$('#phases').children].entries()) {
    const distance = Math.abs(t - phases[i][1]);
    b.setAttribute(
      'aria-pressed',
      String(distance <= 0.5 / (fps * angle.rate) || distance < 0.000001),
    );
  }
  $('#prev').disabled = n === angle.start;
  $('#next').disabled = n === angle.end;
}
function stop() {
  cancelAnimationFrame(raf);
  raf = undefined;
  video.pause();
  $('#play').textContent = 'Play';
}
function seek(n, exactPhase) {
  stop();
  phase = exactPhase;
  frame.value = n;
  if (loaded) video.currentTime = (frame.valueAsNumber + 0.3) / fps;
  paint();
}
function switchAngle() {
  const old = phase ?? (angle ? (frame.valueAsNumber - angle.hit) / (fps * angle.rate) : 0);
  angle = angles[choose.selectedIndex];
  camera = views[choose.selectedIndex].lens;
  frame.min = angle.start;
  frame.max = angle.end;
  $('#detail').hidden = angle !== angles[0] && !angle.crop;
  crop($('main'), angle, $('#detail').getAttribute('aria-pressed') === 'true');
  const target = toFrame(old);
  // Changing the primary angle keeps subframe pose time. Only its
  // source video rounds to the nearest available frame.
  seek(Math.max(angle.start, Math.min(angle.end, target)), old);
}
function seekSwingTime(t) {
  const available = (a) => {
    const n = Math.round(a.hit + t * fps * a.rate);
    return n >= a.start && n <= a.end;
  };
  if (!available(angle)) {
    const i = angles.findIndex(available);
    if (i >= 0) {
      choose.selectedIndex = i;
      switchAngle();
    }
  }
  seek(Math.max(angle.start, Math.min(angle.end, toFrame(t))), t);
}
$('#play').onclick = async () => {
  if (raf !== undefined) {
    seek(frame.valueAsNumber);
    return;
  }
  if (
    frame.valueAsNumber >= angle.end ||
    toFrame(phase ?? 0) < angle.start ||
    toFrame(phase ?? 0) > angle.end
  )
    seek(angle.start);
  phase = undefined;
  const from = frame.valueAsNumber;
  if (loaded && !comparing) {
    try {
      video.playbackRate = Number($('#speed').value);
      await video.play();
    } catch {
      $('#status').textContent =
        'Playback unavailable at this speed. Try another speed or step through the frames.';
      return;
    }
  }
  let start = performance.now();
  $('#play').textContent = 'Pause';
  function tick(now) {
    // In comparison mode let each local decoder catch up before stepping.
    const pending =
      comparing &&
      loaded &&
      (video.seeking ||
        views.some(({ clip, tile }) => !tile.hidden && !clip.hidden && clip.seeking));
    const step = 1000 / (fps * Number($('#speed').value));
    const n = comparing
      ? frame.valueAsNumber + (!pending && now - start >= step ? 1 : 0)
      : loaded
        ? Math.floor(video.currentTime * fps)
        : Math.floor(from + (now - start) / step);
    if (n >= angle.end) {
      seek(angle.end);
      return;
    }
    if (n !== frame.valueAsNumber) {
      if (comparing) start = now;
      phase = undefined;
      frame.value = n;
      if (comparing && loaded) video.currentTime = (n + 0.3) / fps;
      paint();
    }
    raf = requestAnimationFrame(tick);
  }
  raf = requestAnimationFrame(tick);
};
choose.onchange = switchAngle;
$('#speed').onchange = () => {
  if (raf !== undefined) {
    stop();
    $('#play').click();
  }
};
$('#frame-number').onchange = (e) => {
  const n = Math.round(e.target.valueAsNumber),
    i = angles.findIndex((a) => n >= a.start && n <= a.end);
  if (i < 0) {
    $('#status').textContent =
      'Choose a recorded frame. ' +
      angles.map((a) => a.name + ' ' + a.start + '–' + a.end).join(' · ');
    e.target.value = frame.value;
    return;
  }
  if (choose.selectedIndex !== i) {
    choose.selectedIndex = i;
    switchAngle();
  }
  seek(n);
};
$('#frame-number').onkeydown = (e) => {
  if (e.key === 'Enter') e.target.blur();
};
$('#done-mark').onclick = () => $('#annotate').click();
window.addEventListener('keydown', (e) => {
  if (
    held ||
    e.target.matches('input,select,textarea,summary') ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey
  )
    return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    seek(frame.valueAsNumber + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 1));
  }
  if (e.code === 'Space' && !e.target.matches('button')) {
    e.preventDefault();
    $('#play').click();
  }
});
document.addEventListener('click', (e) => {
  for (const menu of document.querySelectorAll('.menu[open]')) {
    if (!menu.contains(e.target) || e.target.closest('button,.file')) menu.open = false;
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') for (const menu of document.querySelectorAll('.menu')) menu.open = false;
});
function overlayPoint(e) {
  const rect = dots.getBoundingClientRect();
  return [
    ((e.clientX - rect.left) * 1280) / rect.width,
    ((e.clientY - rect.top) * 720) / rect.height,
    Math.max(9, (12 * 1280) / rect.width),
  ];
}
let held = null;
dots.addEventListener('pointerdown', (e) => {
  if (annotating || video.seeking || held || !e.isPrimary || e.button !== 0) return;
  if (studio?.pick(...overlayPoint(e), camera)) {
    held = { id: e.pointerId, x: e.clientX, y: e.clientY };
    dots.setPointerCapture(e.pointerId);
  }
});
dots.addEventListener('pointermove', (e) => {
  if (held?.id !== e.pointerId) return;
  if (!held.moved && Math.hypot(e.clientX - held.x, e.clientY - held.y) < 3) return;
  held.moved = true;
  studio.slide(...overlayPoint(e));
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
  dots.addEventListener(event, (e) => {
    if (held?.id !== e.pointerId) return;
    held = null;
    studio.release(event !== 'pointerup');
  });
frame.oninput = () => seek(frame.valueAsNumber);
$('#prev').onclick = () => seek(frame.valueAsNumber - 1);
$('#next').onclick = () => seek(frame.valueAsNumber + 1);
$('#next-mark').onclick = () => {
  const marked = observations.frames(angle);
  if (marked.length) seek(marked.find((n) => n > frame.valueAsNumber) ?? marked[0]);
};
$('#annotate').onclick = () => {
  stop();
  annotating = !annotating;
  $('#annotate').setAttribute('aria-pressed', String(annotating));
  $('#annotation-tools').hidden = !annotating;
  $('#annotate').textContent = annotating ? 'Stop marking' : 'Mark footage';
  if (annotating) $('#marks').checked = true;
  paint();
};
$('#landmark').onchange = paint;
dots.addEventListener('click', (e) => {
  if (!annotating || !loaded || video.hidden || video.seeking) return;
  stop();
  const rect = dots.getBoundingClientRect();
  const p = [
    ((e.clientX - rect.left) / rect.width) * 1280,
    ((e.clientY - rect.top) / rect.height) * 720,
  ].map((x) => Math.round(x * 10) / 10);
  if (!observations.set(angle, frame.valueAsNumber, $('#landmark').value, p))
    $('#status').textContent =
      'Point stored for this session; browser storage unavailable or point outside frame.';
  $('#marks').checked = true;
  paint();
});
$('#remove-mark').onclick = () => {
  if (!loaded || video.hidden || video.seeking) return;
  observations.set(angle, frame.valueAsNumber, $('#landmark').value, null);
  paint();
};
$('#export-marks').onclick = () => {
  const url = URL.createObjectURL(
    new Blob([observations.exportData()], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'seager-observations.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('#detail').onclick = (e) => {
  e.currentTarget.setAttribute('aria-pressed', String($('main').classList.toggle('detail')));
};
$('#compare').onclick = (e) => {
  stop();
  comparing = document.body.classList.toggle('compare');
  e.currentTarget.setAttribute('aria-pressed', String(comparing));
  paint();
};
$('#joints').onchange = $('#marks').onchange = $('#chalk').onchange = $('#opacity').oninput = paint;
$('#video-file').onchange = (e) => {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = '';
  if (annotating) $('#done-mark').click();
  stop();
  loaded = false;
  $('#file-name').textContent = 'Open video';
  for (const { clip } of views) {
    clip.removeAttribute('src');
    clip.load();
  }
  if (video.src) URL.revokeObjectURL(video.src);
  video.src = URL.createObjectURL(file);
};
video.onloadedmetadata = () => {
  if (Math.abs(video.duration - 29.213) > 0.4) {
    $('#status').textContent = 'This calibration needs the 29.21 second cut of 3rd HR.mp4.';
    URL.revokeObjectURL(video.src);
    video.removeAttribute('src');
    video.load();
    paint();
    return;
  }
  loaded = true;
  $('#file-name').textContent = 'Video loaded';
  $('#status').textContent = 'Local video loaded. The clip stays on this device.';
  seek(frame.valueAsNumber, phase);
};
video.onerror = () => {
  $('#status').textContent = 'This browser could not play the selected file.';
};
window.addEventListener('pagehide', () => {
  stop();
  if (video.src) URL.revokeObjectURL(video.src);
  studio?.dispose();
  bat.dispose();
  renderer.dispose();
});
video.addEventListener('seeked', () => {
  if (angle && raf === undefined) paint();
});
studio = createSwingStudio({
  root: $('#studio'),
  initial: battingMotionFor(608369),
  onChange: paint,
  seekTime: seekSwingTime,
  pause: stop,
});
$('#edit').onclick = () => {
  stop();
  const active = document.body.classList.toggle('editing');
  $('#edit').setAttribute('aria-pressed', String(active));
  $('#edit').textContent = active ? 'Review only' : 'Edit swing';
  studio.setActive(active);
  paint();
};
const params = new URLSearchParams(location.search);
const requested = Number(params.get('frame'));
const selected = angles.findIndex((a) => requested >= a.start && requested <= a.end);
choose.selectedIndex = selected >= 0 ? selected : 1;
switchAngle();
if (selected >= 0) seek(requested);
if (params.has('compare')) $('#compare').click();
if (params.has('edit') || (!params.has('review') && !params.has('frame') && !params.has('compare')))
  $('#edit').click();
