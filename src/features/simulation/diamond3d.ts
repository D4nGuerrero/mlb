import * as T from 'three';
import { fieldingGlove } from './glove.ts';
import { box, plateWidth } from './homePlate.ts';
import { getTeamColorPalette } from '../../utils/teamColors.js';
import type { Flight, Team } from './types';

export const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const up = v(0, 1, 0);
export type V = T.Vector3;
export type Model = ReturnType<typeof models>;

// Reuse primitives and materials across players and dispose them with this scene.
export function models() {
  const geometries = new Map<string, T.BufferGeometry>();
  const paints = new Map<string, T.Material>();
  const sphere = new T.SphereGeometry(1, 16, 12);
  const box = new T.BoxGeometry();
  const plane = new T.PlaneGeometry();
  function paint(color: string) {
    if (!paints.has(color)) paints.set(color, new T.MeshLambertMaterial({ color }));
    return paints.get(color)!;
  }
  function mesh(parent: T.Object3D, geo: T.BufferGeometry, material: string | T.Material, pos: V) {
    const m = new T.Mesh(geo, typeof material === 'string' ? paint(material) : material);
    parent.add(m);
    m.position.copy(pos);
    return m;
  }
  function oval(parent: T.Object3D, color: string, pos: V, x: number, y: number, z: number) {
    const m = mesh(parent, sphere, color, pos);
    m.scale.set(x, y, z);
    return m;
  }
  function block(parent: T.Object3D, color: string, pos: V, x: number, y: number, z: number) {
    const m = mesh(parent, box, color, pos);
    m.scale.set(x, y, z);
    return m;
  }
  function tube(parent: T.Object3D, color: string, bottom: number, top = bottom) {
    const key = bottom + '/' + top;
    if (!geometries.has(key)) geometries.set(key, new T.CylinderGeometry(top, bottom, 1, 14));
    return mesh(parent, geometries.get(key)!, color, v());
  }
  function span(parent: T.Object3D, color: string, r: number, a: V, b: V, r2 = r) {
    return connect(tube(parent, color, r, r2), a, b);
  }
  function panel(parent: T.Object3D, map: T.Texture, pos: V, w: number, h: number, alpha = false) {
    const m = mesh(
      parent,
      plane,
      new T.MeshBasicMaterial({ map, transparent: alpha, side: T.DoubleSide, depthWrite: !alpha }),
      pos,
    );
    m.scale.set(w, h, 1);
    return m;
  }
  return { mesh, oval, block, tube, span, panel, paint };
}

export function connect(m: T.Mesh, a: V, b: V) {
  m.position.lerpVectors(a, b, 0.5);
  const delta = b.clone().sub(a);
  m.scale.y = delta.length();
  if (m.scale.y > 0.0001) m.quaternion.setFromUnitVectors(up, delta.normalize());
  return m;
}

export function texture(w: number, h: number, fn: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  fn(canvas.getContext('2d')!);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function surface(ground: boolean) {
  return texture(1024, 1024, (c) => {
    let seed = 42;
    const noise = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
    c.fillStyle = ground ? '#5a883e' : '#ad6849';
    c.fillRect(0, 0, 1024, 1024);
    if (ground) {
      for (let i = 0; i < 1024; i += 256) {
        c.fillStyle = '#274d3340';
        c.fillRect(i, 0, 128, 1024);
        c.fillStyle = '#a1b1701c';
        c.fillRect(0, i, 1024, 128);
      }
    }
    for (let i = 0; i < 75000; i++) {
      c.fillStyle = noise() > 0.5 ? '#23132329' : '#fff2c52e';
      c.fillRect(noise() * 1024, noise() * 1024, noise() * 4, noise() * 3);
    }
  });
}
function fans(club: string) {
  return texture(1536, 512, (c) => {
    let s = 765;
    const rnd = () => (s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296;
    const shirts = ['#8699aa', '#f4edec', '#19334a', club, '#455d68', '#b83c3c', '#bfcedd'];
    const oval = (x: number, y: number, w: number, h: number, color: string) => {
      c.fillStyle = color;
      c.beginPath();
      c.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
      c.fill();
    };
    c.fillStyle = '#172b31';
    c.fillRect(0, 0, 1536, 512);
    for (let row = 0; row < 6; row++) {
      for (let i = 0; i < 24; i++) {
        const x = i * 64 + 32 + rnd() * 9,
          y = row * 84 + 38 + rnd() * 12;
        c.fillStyle = '#34514c';
        c.fillRect(i * 64 + 3, y + 2, 58, 78);
        if (rnd() < 0.12 || i === 5) continue;
        const shirt = shirts[Math.floor(rnd() * shirts.length)];
        const face = rnd() > 0.42 ? '#dda681' : '#9f6752';
        oval(x, y + 62, 30, 40, shirt);
        oval(x, y, 16, 23, '#382929');
        oval(x, y + 6, 15, 18, face);
        for (const d of [-1, 1]) {
          oval(x + d * 6, y + 5, 2, 2, '#2e2025');
          oval(x + d * 21, y + 63, 6, 15, face);
        }
        oval(x, y + 15, 5, 1, '#663526');
        if (rnd() < 0.68) {
          oval(x, y - 9, 17, 12, shirt);
          oval(x, y - 4, 21, 4, '#13273a');
        }
      }
      c.fillStyle = '#151e2d88';
      c.fillRect(0, row * 84 + 78, 1536, 7);
    }
  });
}

function backstop(venue: string) {
  return texture(2048, 256, (c) => {
    c.fillStyle = '#173f3e';
    c.fillRect(0, 0, 2048, 256);
    for (let j = 0; j < 12; j++)
      for (let i = 0; i < 13; i++) {
        c.fillStyle = (i + j) % 5 ? '#704f45' : '#795a4f';
        c.fillRect(570 + i * 72 + (j % 2) * 36, 12 + 20 * j, 70, 18);
      }
    c.fillStyle = '#d2c4ac';
    c.fillRect(0, 0, 2048, 12);
    c.textAlign = 'center';
    c.fillStyle = '#f3efe9';
    c.font = 'bold 65px system-ui';
    c.fillText(venue.toUpperCase(), 1050, 155, 675);
    for (const x of [0, 1540]) {
      c.fillStyle = '#0d2e3f';
      c.fillRect(x, 18, 518, 215);
      c.fillStyle = '#dce8e6';
      c.font = 'italic 900 70px system-ui';
      c.fillText('MLB LIVE', x + 250, 150, 435);
    }
  });
}

// A small penumbra directly under the ball gives a depth cue even when the
// ball is smaller than a shadow-map texel. Match the dirt, chalk and mound.
export function ballShadow(scene: T.Scene) {
  const map = texture(64, 64, (c) => {
    const gradient = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(14,9,5,1)');
    gradient.addColorStop(0.35, 'rgba(14,9,5,.74)');
    gradient.addColorStop(0.72, 'rgba(14,9,5,.23)');
    gradient.addColorStop(1, 'rgba(14,9,5,0)');
    c.fillStyle = gradient;
    c.fillRect(0, 0, 64, 64);
  });
  const shadow = new T.Mesh(
    new T.PlaneGeometry(),
    new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);
  return (point?: V) => {
    shadow.visible = !!point && point.y < 16;
    if (!point || !shadow.visible) return;
    const { x, y, z } = point;
    const mound = Math.hypot(x, (z + 60.5) / 1.08);
    const floor =
      mound < 9
        ? 0.05 + 0.84 * T.MathUtils.clamp((9 - mound) / 6, 0, 1)
        : Math.hypot(x, z) < 13
          ? 0.04
          : 0.015;
    const height = Math.max(0, y - floor);
    const size = 0.37 + 0.067 * height;
    shadow.position.set(x, floor, z);
    shadow.scale.set(size, size * 1.35, 1);
    shadow.material.opacity = 0.9 * (1 - height / 16) ** 2;
  };
}

// World coordinates are feet. Home is the origin, center field is -Z, first base is +X.
export function ballpark(scene: T.Scene, m: Model, venue: Team, generic: T.Object3D = scene) {
  const grass = surface(true);
  grass.wrapS = grass.wrapT = T.RepeatWrapping;
  grass.repeat.set(12, 12);
  const field = m.mesh(
    generic,
    new T.PlaneGeometry(1140, 1140),
    new T.MeshLambertMaterial({ map: grass, color: '#e7e7e7' }),
    v(0, -0.04, -170),
  );
  field.rotation.x = -Math.PI / 2;
  field.receiveShadow = true;
  const clay = new T.MeshLambertMaterial({ map: surface(false), color: '#e7e7e7' });
  const cream = '#fffaea';
  function disk(x: number, z: number, r: number, y: number) {
    const d = m.mesh(generic, new T.CircleGeometry(r, 96), clay, v(x, y, z));
    d.receiveShadow = true;
    d.rotation.x = -Math.PI / 2;
  }
  disk(0, 0, 13, 0.005);
  const mount = m.mesh(scene, new T.CylinderGeometry(3, 9, 0.84, 80), clay, v(0, 0.41, -60.5));
  mount.scale.z = 1.08;
  mount.receiveShadow = true;
  m.block(scene, cream, v(0, 0.847, -60.5), 2, 0.035, 0.5);
  const home = new T.Shape();
  const half = plateWidth / 2;
  home.moveTo(-half, 0);
  home.lineTo(half, 0);
  home.lineTo(half, -half);
  home.lineTo(0, -plateWidth);
  home.lineTo(-half, -half);
  home.closePath();
  m.mesh(scene, new T.ShapeGeometry(home), cream, v(0, 0.03, 0)).rotation.x = -Math.PI / 2;
  const bag = 90 / Math.SQRT2;
  for (const d of [-1, 1]) {
    for (const z of [-bag * 0.5, -bag * 1.5]) {
      const basePath = m.mesh(
        generic,
        new T.PlaneGeometry(11, 90),
        clay,
        v((d * bag) / 2, -0.008, z),
      );
      basePath.rotation.order = 'YXZ';
      basePath.rotation.set(-Math.PI / 2, ((z > -bag ? -1 : 1) * d * Math.PI) / 4, 0);
    }
    disk(bag * d, -bag, 12, 0);
    m.block(scene, cream, v(bag * d, 0.085, -bag), 1.5, 0.16, 1.5).rotation.y = Math.PI / 4;
    // Lines belong to the box. Keep their outer edges on the dimensions.
    const chalk = 0.09;
    const center = box.inside + box.width / 2;
    const length = box.back - box.front;
    for (const k of [-1, 1]) {
      m.block(
        scene,
        cream,
        v((center + (k * (box.width - chalk)) / 2) * d, 0.018, half),
        chalk,
        0.014,
        length,
      );
      m.block(
        scene,
        cream,
        v(center * d, 0.018, half + (k * (length - chalk)) / 2),
        box.width,
        0.014,
        chalk,
      );
    }
    const foul = venue.park[d < 0 ? 0 : 4];
    const pole = foul / Math.SQRT2;
    // Start at the front chalk so the stripe doesn't cut through either box.
    const start = v(d * (plateWidth - box.front), 0.016, box.front);
    const end = v(d * pole, 0.016, -pole);
    m.block(
      scene,
      cream,
      start.clone().lerp(end, 0.5),
      0.16,
      0.02,
      start.distanceTo(end),
    ).rotation.y = Math.atan2(start.x - end.x, start.z - end.z);
    m.span(generic, '#ffcb23', 0.29, v(d * pole, 0, -pole), v(d * pole, 85, -pole));
  }
  disk(0, -bag * 2, 13, 0);
  m.block(scene, cream, v(0, 0.085, -bag * 2), 1.5, 0.16, 1.5).rotation.y = Math.PI / 4;

  const crowd = fans(getTeamColorPalette(venue.id).primary);
  const rows = new Map<number, T.Texture>();
  const audience = (length: number) => {
    const repeats = Math.max(1, Math.round(length / 43));
    if (!rows.has(repeats)) {
      const tex = crowd.clone();
      tex.wrapS = T.RepeatWrapping;
      tex.repeat.x = repeats;
      rows.set(repeats, tex);
    }
    return rows.get(repeats)!;
  };
  const sign = backstop(venue.venue);
  function section(a: V, b: V, isHome = false) {
    const center = a.clone().lerp(b, 0.5);
    const length = a.distanceTo(b);
    const group = new T.Group();
    generic.add(group);
    group.position.copy(center);
    group.rotation.y = Math.atan2(a.z - b.z, b.x - a.x);
    const h = isHome ? 4.6 : 10;
    m.block(group, '#143e3d', v(0, h / 2, 0), length + 0.3, h, 0.65);
    if (isHome) {
      m.panel(group, sign, v(0, h / 2, -0.37), length, h).rotation.y = Math.PI;
    } else {
      m.block(group, '#ffd05a', v(0, h, 0), length, 0.32, 0.76);
      // Center-field batter's eye keeps the release clear of the crowd.
      if (Math.abs(center.x) < 40 && center.z < -300)
        m.block(group, '#092a29', v(0, h + 14, -0.65), length + 0.3, 28, 0.5);
    }
    const outward = isHome ? 1 : -1;
    for (const level of [0, 1, 2]) {
      const w = length + 10 + level * 10;
      const panel = m.panel(
        group,
        audience(w),
        v(0, h + 8 + level * 20, outward * (6 + level * 9)),
        w,
        20,
      );
      panel.rotation.x = outward * 0.53;
      m.block(
        group,
        level ? '#23384c' : '#2c4845',
        v(0, h + 18 + level * 20, outward * (11 + level * 9)),
        length + 11 + level * 10,
        3.6,
        3.2,
      );
    }
  }
  const wall: V[] = [v(-20, 0, 53), v(-87, 0, 43), v(-133, 0, 4)];
  for (let i = 0; i <= 24; i++) {
    const sector = i / 6,
      j = Math.min(Math.floor(sector), 3),
      angle = ((sector - 2) * Math.PI) / 8;
    const radius = T.MathUtils.lerp(venue.park[j], venue.park[j + 1], sector - j);
    wall.push(v(radius * Math.sin(angle), 0, -radius * Math.cos(angle)));
  }
  wall.push(v(133, 0, 4), v(87, 0, 43), v(20, 0, 53));
  for (let i = 1; i < wall.length; i++) section(wall[i - 1], wall[i]);
  section(wall[0], wall.at(-1)!, true);
  // Approximate the first steps toward the ball from the seven fielding zones.
  const zones = [
    [-36, 103],
    [-13, 131],
    [13, 131],
    [36, 103],
    [-28, 289],
    [0, 321],
    [28, 289],
  ];
  const defenders = zones.map(([bearing, depth]) => {
    const angle = (bearing * Math.PI) / 180;
    const group = new T.Group();
    scene.add(group);
    const start = v(depth * Math.sin(angle), 0, -depth * Math.cos(angle));
    const legs: T.Mesh[] = [],
      jersey: T.Mesh[] = [];
    for (const d of [-1, 1]) {
      legs.push(m.span(group, '#e8e8e8', 0.22, v(d * 0.63, 0.05, 0), v(d * 0.32, 2.7, 0), 0.34));
      jersey.push(m.span(group, '#ffffff', 0.18, v(d * 0.67, 4.4, 0), v(d * 0.9, 2.8, 0.45)));
    }
    const glove = fieldingGlove(m, 'outfield');
    glove.rotation.set(-0.18, -0.48, -2.75, 'YXZ');
    glove.position.set(0.9, 2.8, 0.45).add(v(0, 0.265, 0.258).applyQuaternion(glove.quaternion));
    group.add(glove);
    jersey.push(m.oval(group, '#ffffff', v(0, 3.6, 0), 0.77, 1.31, 0.58));
    m.oval(group, '#ad745a', v(0, 5.14, 0.3), 0.41, 0.54, 0.42);
    jersey.push(m.oval(group, '#ffffff', v(0, 5.51, 0.3), 0.45, 0.26, 0.48));
    return { group, start, legs, jersey };
  });
  return (
    team: Team,
    flight: Flight | null,
    t: number,
    activeZone?: number,
    hidden = false,
    stealing = false,
    live?: import('./types').FieldPlay,
  ) => {
    const color = m.paint(getTeamColorPalette(team.id).primary);
    const angle = ((flight?.spray ?? 0) * Math.PI) / 180;
    const radius = flight && flight.angle < 9 ? 112 : (flight?.distance ?? 0);
    const point = v(radius * Math.sin(angle), 0, -radius * Math.cos(angle));
    for (const [i, { group, start, legs, jersey }] of defenders.entries()) {
      group.visible =
        !hidden &&
        !(stealing && i === 2) &&
        (activeZone === undefined || (i !== activeZone && i !== 3)) &&
        (!live || (live.zone !== i && !live.throws.some((leg) => leg.zone === i)));
      if (!group.visible) continue;
      for (const part of jersey) part.material = color;
      const alignment = live?.starts[i];
      const origin = alignment ? v(alignment[0], 0, alignment[1]) : start;
      const direction = point.clone().sub(origin);
      const gap = direction.length();
      const speed = gap > 125 ? 5 : 19;
      const distance = flight
        ? Math.min(gap, speed * Math.max(t - 0.26, 0), activeZone === undefined ? Infinity : 9)
        : 0;
      // Back up the play while leaving the primary fielder a clear lane.
      group.position
        .copy(origin)
        .addScaledVector(
          direction.normalize(),
          live ? Math.min(distance, Math.max(0, gap - 19), i < 4 ? 15 : 60) : distance,
        );
      group.rotation.y = Math.atan2(direction.x, direction.z);
      const stride = distance > 0 && distance < gap ? Math.sin(distance * 1.3) : 0;
      for (const [i, leg] of legs.entries()) {
        const d = i ? 1 : -1;
        connect(leg, v(d * 0.62, 0.05, d * stride), v(d * 0.32, 2.7, 0));
      }
    }
  };
}
