import { uniformKit } from './uniformKit.ts';
import { perimeter, stations, penSection, plateSeat } from './stadiumMap.ts';
import type { Member } from './roster.ts';
import { dugoutPoint, turf } from './dugout.ts';
import * as T from 'three';
import { fieldingGlove } from './glove.ts';
import { box, plateWidth } from './homePlate.ts';
import { getTeamColorPalette } from '../../utils/teamColors.js';
import type { Flight, Team } from './types';

export const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const up = v(0, 1, 0);
export type V = T.Vector3;
export type Model = ReturnType<typeof models>;

// The shirt and its print must follow the same taper below the chest.
export const jerseyProfile = [
  [0.49, -0.06],
  [0.59, 0.04],
  [0.53, 0.19],
  [0.59, 0.71],
  [0.77, 1.46],
  [0.75, 1.68],
  [0.63, 1.8],
  [0.32, 1.93],
];
export const jerseyDepth = 0.67;

function jerseyRadius(height: number) {
  for (let i = 1; i < jerseyProfile.length; i++) {
    const [r, y] = jerseyProfile[i];
    if (height > y) continue;
    const [prevR, prevY] = jerseyProfile[i - 1];
    return prevR + (r - prevR) * ((height - prevY) / (y - prevY));
  }
  return jerseyProfile[jerseyProfile.length - 1][0];
}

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
  function pinstripes(count: number) {
    const key = 'pinstripes-' + count;
    if (!paints.has(key)) {
      const map = texture(64, 8, (c) => {
        c.fillStyle = '#ffffff';
        c.fillRect(0, 0, 64, 8);
        c.fillStyle = '#0c2340';
        c.fillRect(30, 0, 4, 8);
      });
      map.wrapS = T.RepeatWrapping;
      map.repeat.x = count;
      paints.set(key, new T.MeshLambertMaterial({ map }));
    }
    return paints.get(key)!;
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
  const badges = new Map<number, T.Texture>();
  function badge(team: Team) {
    if (!badges.has(team.id)) {
      const tex = texture(256, 256, (c) => {
        c.font = '900 128px system-ui';
        c.textAlign = 'center';
        c.fillStyle = '#fff';
        c.fillText(team.code, 128, 178, 249);
      });
      badges.set(team.id, tex);
      const img = new Image(256, 256);
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const c = (tex.image as HTMLCanvasElement).getContext('2d')!;
        c.clearRect(0, 0, 256, 256);
        c.drawImage(img, 0, 0, 256, 256);
        tex.needsUpdate = true;
      };
      img.src = 'https://www.mlbstatic.com/team-logos/team-cap-on-dark/' + team.id + '.svg';
    }
    return badges.get(team.id)!;
  }
  // Wrap the print around the torso so the digits stay on the shirt in profile.
  const backs = new Map<string, T.PlaneGeometry>();
  function lettering(
    parent: T.Group,
    at: V,
    ink: string,
    cut: 'kit' | 'bench' | 'field' = 'bench',
    kit?: ReturnType<typeof uniformKit>,
  ) {
    const tex = texture(256, 256, () => {});
    if (!backs.has(cut)) {
      const geo = new T.PlaneGeometry(1, 1.32, 24, 14);
      const attr = geo.getAttribute('position');
      const field = cut === 'field';
      for (let i = 0; i < attr.count; i++) {
        const y = attr.getY(i);
        const curve = Math.sqrt(1 - ((y + (field ? 0.02 : 0.05)) / (field ? 1.31 : 1.14)) ** 2);
        const r =
          cut === 'kit' ? jerseyRadius(at.y + y) : (field ? 0.77 : 0.76) * curve;
        const angle = attr.getX(i) * 1.98;
        const depth = cut === 'kit' ? r * jerseyDepth : curve * (field ? 0.58 : 0.49);
        attr.setXYZ(i, (r + 0.012) * Math.sin(angle), y, (depth + 0.012) * Math.cos(angle));
      }
      backs.set(cut, geo);
    }
    const plate = mesh(
      parent,
      backs.get(cut)!,
      new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
      at,
    );
    plate.rotation.y = Math.PI;
    let last: Member | undefined;
    let lastKit: ReturnType<typeof uniformKit> | undefined;
    return (member?: Member, outlined = kit) => {
      if (last === member && outlined === lastKit) return;
      lastKit = outlined;
      last = member;
      const c = (tex.image as HTMLCanvasElement).getContext('2d')!;
      c.clearRect(0, 0, 256, 256);
      if (member) {
        c.textAlign = 'center';
        c.fillStyle = outlined?.ink ?? ink;
        c.font = '900 40px Arial, sans-serif';
        if (outlined) {
          c.strokeStyle = outlined.outline;
          c.lineWidth = 7;
          c.strokeText(member.back, 128, 43, 248);
          c.strokeStyle = outlined.edge;
          c.lineWidth = 3;
          c.strokeText(member.back, 128, 43, 248);
        }
        c.fillText(member.back, 128, 43, 248);
        c.font = '900 217px Arial, sans-serif';
        c.strokeStyle = outlined?.outline ?? ink;
        c.lineJoin = 'round';
        c.lineWidth = outlined ? 10 : 4;
        c.strokeText(member.number, 128, 229, 211);
        if (outlined) {
          c.strokeStyle = outlined.edge;
          c.lineWidth = 5;
          c.strokeText(member.number, 128, 229, 211);
        }
        c.fillText(member.number, 128, 229, 211);
      }
      tex.needsUpdate = true;
    };
  }
  const roots = new Map<T.Group, { member: Member; kind: string; point?: V; angle: number }>();
  function locate(group: T.Group, member: Member | undefined, kind: string, point?: V, angle = 0) {
    if (!member) {
      roots.delete(group);
      return;
    }
    const link = roots.get(group);
    if (link) {
      link.member = member;
      link.kind = kind;
      link.point = point;
      link.angle = angle;
    } else roots.set(group, { member, kind, point, angle });
  }
  return { pinstripes, mesh, oval, block, tube, span, panel, paint, badge, lettering, locate, roots };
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

    for (let row = 0; row < 6; row++) {
      c.save();
      c.beginPath();
      c.rect(0, row * 84, 1536, 84);
      c.clip();
      for (let i = 0; i < 24; i++) {
        const x = i * 64 + 30 + rnd() * 4,
          y = row * 84 + 33 + rnd() * 7;
        if (rnd() < 0.12 || i === 5) continue;
        const shirt = shirts[Math.floor(rnd() * shirts.length)];
        const face = rnd() > 0.42 ? '#dda681' : '#9f6752';
        oval(x, y + 57, 28, 36, shirt);
        oval(x, y, 16, 23, '#382929');
        oval(x, y + 6, 15, 18, face);
        for (const d of [-1, 1]) {
          oval(x + d * 6, y + 5, 2, 2, '#2e2025');
        }
        oval(x, y + 15, 5, 1, '#663526');
        if (rnd() < 0.68) {
          oval(x, y - 9, 17, 12, shirt);
          oval(x, y - 4, 21, 4, '#13273a');
        }
      }
      c.restore();
    }
  });
}

// Draw the fan in this seat and the one in the row below. Standing heads and
// waving hands can overlap the row behind them without moving the seats.
function animateFans(
  material: T.Material,
  clock: T.IUniform<number>,
  cheer: T.IUniform<V>,
  section: number,
  bearing: number,
  frontRow?: T.IUniform<number>,
) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fanTime = clock;
    shader.uniforms.reaction = cheer;
    shader.uniforms.fanSection = { value: section };
    shader.uniforms.bearing = { value: bearing };
    shader.uniforms.earlyRise = frontRow ?? { value: 0 };
    shader.fragmentShader =
      `
      uniform float fanTime, fanSection, bearing, earlyRise;
      uniform vec3 reaction; // flight fraction, seconds since landing, spray angle
    ` +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
      vec2 scale = vec2(1536., -512.);
      vec2 pixels = vMapUv * scale + vec2(0., 512.);
      vec2 cell = vec2(64., 84.);
      vec2 seat = floor(pixels / cell);
      vec2 local = pixels - seat * cell;
      vec2 dx = dFdx(vMapUv), dy = dFdy(vMapUv);
      float edge = min(local.x, 64. - local.x);
      vec3 crowd = edge > 3. && local.y < 78. ? vec3(.034,.082,.072) : vec3(.009,.024,.03);
      float nearby = 1. - smoothstep(.06, 1.4, abs(bearing - reaction.z));
      for (int row = 0; row < 2; ++row) {
        if (seat.y >= 6. || (row == 1 && reaction.x < .24 && earlyRise == 0.)) break;
        float seed = fract(dot(seat, vec2(.754877, .56984)) + fanSection);
        float phase = fract(seed * 31.37);
        float t = fanTime * (.78 + seed * .85) + phase * 6.283185;
        float start = .24 + .28 * (1. - nearby) + .23 * seed;
        float stand = smoothstep(start, start + .19, reaction.x)
                    * (1. - smoothstep(3.8 + seed, 4.9 + seed, reaction.y));
        if (seat.y == 5. && (seat.x == 10. || seat.x == 17.)) {
          float instant = smoothstep(seat.x == 10. ? .02 : .28, 1., earlyRise);
          stand = max(stand, instant);
        }
        float age = max(0., reaction.y - .23 * phase - .23 * (1. - nearby));
        float joy = smoothstep(0., .21, age) * (1. - smoothstep(2.6, 3.8, age));
        float bounce = max(0., sin(age * (10. + 4. * seed))) * joy;
        float shift = smoothstep(.25, .96, sin(.67 * t + phase * 6.283185));
        float lean = (1.3 + 4.3 * shift) * sin(t);
        float nod = (1.2 + 2.5 * shift) * sin(2.35 * t + phase * 6.283185);
        vec2 head = vec2(lean, nod - stand * (28. + 8. * phase) - bounce * (12. + 11. * seed));
        vec2 body = local - head;
        body.x += lean * smoothstep(40., 78., body.y);
        vec2 origin = seat * cell;
        vec2 uv = (origin + clamp(body, vec2(2.), vec2(62., 76.)) - vec2(0.,512.)) / scale;
        vec4 fan = textureGrad(map, uv, dx, dy);
        if (body.y > 0. && body.x > 1. && body.x < 63.)
          crowd = mix(crowd, fan.rgb, fan.a);
        // Rotate each forearm from the shoulders into a V, with a small wave.
        vec2 arm = vec2(abs(body.x - 32.), body.y);
        vec2 shoulder = vec2(17., 61.);
        float idleLift = .22 * smoothstep(.92, 1., sin(.55 * t + phase * 6.283185));
        float raise = mix(idleLift, 1., joy);
        vec2 hand = mix(vec2(21., 74.), vec2(26. + 2. * sin(t * 6.), 1.), raise);
        vec2 segment = hand - shoulder;
        float along = clamp(dot(arm - shoulder, segment) / dot(segment, segment), 0., 1.);
        float dist = length(arm - shoulder - along * segment);
        if (dist < 5.5) {
          vec2 skinUv = (origin + vec2(32., 44.) - vec2(0.,512.)) / scale;
          vec4 skin = textureGrad(map, skinUv, dx, dy);
          crowd = mix(crowd, skin.rgb, skin.a * (1. - smoothstep(3., 5.5, dist)));
        }
        seat.y += 1.;
        local.y -= cell.y;
      }
      diffuseColor.rgb *= crowd;
    `,
      );
  };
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
export function ballpark(
  scene: T.Scene,
  m: Model,
  venue: Team,
  generic: T.Object3D = scene,
  clock = { value: 0 },
  cheer = { value: v(0, -10, 0) },
  earlyFans = { value: 0 },
) {
  const grass = surface(true);
  grass.wrapS = grass.wrapT = T.RepeatWrapping;
  grass.repeat.set(12, 12);
  const field = m.mesh(
    generic,
    turf(),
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
  // Bend each strip around the same curve so the wall, trim and first
  // row meet without overlapping rectangular crowd panels at the corners.
  const boxes = new T.Group();
  boxes.name = 'Home plate boxes';
  generic.add(boxes);
  function strip(map: T.Texture | null, color: string, point: (t: number, height: number) => V) {
    const geo = new T.PlaneGeometry(1, 1, 64, 1);
    const { position, uv } = geo.attributes;
    for (let i = 0; i < position.count; i++) {
      const p = point(1 - 2 * uv.getX(i), uv.getY(i));
      position.setXYZ(i, p.x, p.y, p.z);
    }
    geo.computeVertexNormals();
    const material = new T.MeshBasicMaterial({ map, color, side: T.DoubleSide });
    m.mesh(boxes, geo, material, v());
    return material;
  }
  strip(null, '#143e3d', (t, h) => plateSeat(t, 0).setY(h * 3.8));
  strip(sign, '#ffffff', (t, h) =>
    plateSeat(t * 0.36, 0).add(v(0, 0, -0.06)).setY(0.1 + h * 3.55),
  );
  strip(null, '#32605a', (t, h) => plateSeat(t, 0).setY(3.65 + h * 0.18).add(v(0, 0, -0.09)));
  const lowerSeats = strip(audience(134), '#ffffff', plateSeat);
  animateFans(lowerSeats, clock, cheer, 0.37, Math.PI, earlyFans);
  // Close off the wedge along each dugout roof.
  for (const side of [-1, 1]) {
    strip(null, '#143e3d', (t, h) => {
      const p = plateSeat(side, (t + 1) / 2);
      return p.setY(p.y * h);
    });
  }
  let sectionIndex = 0;
  function section(a: V, b: V, isHome = false, dugout = false) {
    const center = a.clone().lerp(b, 0.5);
    const length = a.distanceTo(b);
    const group = new T.Group();
    generic.add(group);
    group.position.copy(center);
    group.rotation.y = Math.atan2(a.z - b.z, b.x - a.x);
    const h = isHome ? 4.6 : dugout ? 5.1 : 10;
    // A lintel over the dugout leaves the two clubhouse tunnels open.
    const bottom = dugout ? 3.9 : 0;
    m.block(group, '#143e3d', v(0, (h + bottom) / 2, 0), length + 0.3, h - bottom, 0.65);
    if (!isHome) {
      m.block(group, '#ffd05a', v(0, h, 0), length, 0.32, 0.76);
      // Center-field batter's eye keeps the release clear of the crowd.
      if (Math.abs(center.x) < 40 && center.z < -300)
        m.block(group, '#092a29', v(0, h + 14, -0.65), length + 0.3, 28, 0.5);
    }
    const outward = isHome ? 1 : -1;
    const pen = penSection(center);
    const setback = pen ? 39 : 0;
    if (pen) m.block(group, '#213c40', v(0, 5, -19.5), length + 9, 9.8, 39);
    for (const level of [0, 1, 2]) {
      const w = length + 10 + level * 10;
      const panel = m.panel(
        group,
        audience(w),
        v(0, h + 8 + level * 20, outward * (setback + 6 + level * 9)),
        w,
        20,
      );
      panel.rotation.x = outward * 0.53;
      animateFans(
        panel.material as T.Material,
        clock,
        cheer,
        ++sectionIndex * 0.618034,
        Math.atan2(center.x, -center.z),
      );
      m.block(
        group,
        level ? '#23384c' : '#2c4845',
        v(0, h + 18 + level * 20, outward * (setback + 11 + level * 9)),
        length + 11 + level * 10,
        3.6,
        3.2,
      );
    }
  }
  const wall = perimeter(venue.park);
  for (let i = 1; i < wall.length; i++)
    section(wall[i - 1], wall[i], false, i === 2 || i === wall.length - 2);
  section(wall[0], wall.at(-1)!, true);
  // Approximate the first steps toward the ball from the seven fielding zones.
  const defenders = stations.map((start) => {
    const group = new T.Group();
    scene.add(group);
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
    const cap = m.oval(group, '#ffffff', v(0, 5.51, 0.3), 0.45, 0.26, 0.48);
    const surname = m.lettering(group, v(0, 3.62, 0), 'white', 'field');
    return { group, start, legs, jersey, cap, surname };
  });
  return (
    team: Team,
    flight: Flight | null,
    t: number,
    activeZone?: number,
    hidden = false,
    stealing = false,
    live?: import('./types').FieldPlay,
    horn = false,
    card: Member[] = [],
  ) => {
    const alternate = uniformKit(team);
    const striped = team.uniform === 'nyy-home';
    const color = m.paint(alternate?.jersey ?? getTeamColorPalette(team.id).primary);
    const angle = ((flight?.spray ?? 0) * Math.PI) / 180;
    const radius = flight && flight.angle < 9 ? 112 : (flight?.distance ?? 0);
    const point = v(radius * Math.sin(angle), 0, -radius * Math.cos(angle));
    for (const [i, { group, start, legs, jersey, cap, surname }] of defenders.entries()) {
      group.visible =
        !hidden &&
        !(horn && i < 4) &&
        !(stealing && i === 2) &&
        (activeZone === undefined || (i !== activeZone && i !== 3)) &&
        (!live || (live.zone !== i && !live.throws.some((leg) => leg.zone === i)));
      if (!group.visible) continue;
      surname(card[i], alternate);
      cap.material = alternate ? m.paint(alternate.cap) : color;
      for (const leg of legs) leg.material = striped ? m.pinstripes(12) : m.paint(alternate?.pants ?? '#e8e8e8');
      m.locate(group, card[i], 'field');
      for (const part of jersey) part.material = striped ? m.pinstripes(part.geometry instanceof T.SphereGeometry ? 24 : 10) : color;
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
      if (!flight) {
        group.rotation.y += 0.047 * Math.sin(clock.value * 1.67 + i * 3);
        group.scale.y = 0.996 + 0.008 * Math.sin(clock.value * 2.36 + i * 4);
      }
      const stride = distance > 0 && distance < gap ? Math.sin(distance * 1.3) : 0;
      for (const [i, leg] of legs.entries()) {
        const d = i ? 1 : -1;
        connect(leg, v(d * 0.62, 0.05, d * stride), v(d * 0.32, 2.7, 0));
      }
    }
  };
}
