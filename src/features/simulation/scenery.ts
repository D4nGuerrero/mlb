import * as T from 'three';
import { texture } from './diamond3d';

export const horizons = ['City skyline', 'Alpine peaks', 'Pine hills', 'Open sky'] as const;
export type Horizon = (typeof horizons)[number];

export function scenery(scene: T.Scene, horizon: Horizon, night: boolean, roof: boolean) {
  const sky = night ? '#06112f' : '#65afe4';
  scene.background = new T.Color(sky);
  // A continuous panorama surrounds every camera. Seeded silhouettes stay put in replays.
  const map = texture(4096, 1024, (c) => {
    let seed = 71;
    const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
    const gradient = c.createLinearGradient(0, 270, 0, 720);
    gradient.addColorStop(0, sky);
    gradient.addColorStop(0.66, night ? '#243b73' : '#a2d6fa');
    gradient.addColorStop(1, night ? '#986886' : '#ffebd2');
    c.fillStyle = gradient;
    c.fillRect(0, 0, 4096, 1024);
    if (night) {
      for (let i = 0; i < 1600; i++) {
        c.fillStyle = 'rgba(223,237,255,' + rand() * 0.84 + ')';
        c.fillRect(rand() * 4096, rand() * 610, 1.3, 1.3);
      }
    } else {
      for (let i = 0; i < 56; i++) {
        const x = rand() * 4096,
          y = 310 + rand() * 310;
        c.fillStyle = 'rgba(255,255,255,.36)';
        c.beginPath();
        for (let j = -3; j <= 3; j++) {
          c.moveTo(x + j * 18, y);
          c.ellipse(x + j * 18, y, 25, 6 + rand() * 6 + (3 - Math.abs(j)) * 4, 0, 0, Math.PI * 2);
        }
        c.fill();
      }
    }
    if (horizon === 'Open sky') return;
    // Day clouds and night stars consume different amounts of random data.
    seed = 71;
    for (let layer = 0; layer < 3; layer++) {
      const color = (
        night
          ? ['#314677', '#1d3052', '#132742']
          : horizon === 'Pine hills'
            ? ['#779fab', '#4b827f', '#275f58']
            : ['#88a8bf', '#627e9d', '#385771']
      )[layer];
      for (let x = 0; x < 4096; ) {
        const u = (x * Math.PI) / 2048;
        c.fillStyle = color;
        if (horizon === 'City skyline') {
          const w = 15 + Math.floor(rand() * 34);
          const y = Math.round(
            586 - 55 * rand() + layer * 32 + 23 * Math.sin(u * 13) + 20 * Math.cos(u * 23),
          );
          c.fillRect(x, y, w, 900 - y);
          c.fillRect(x + w * 0.2, y - 6, w * 0.53, 7);
          if (rand() < 0.3) c.fillRect(x + w * 0.42, y - 32, 2, 32);
          c.fillStyle = 'rgba(0,15,46,.27)';
          c.fillRect(x, y, w * 0.26, 900 - y);
          for (let row = y + 6; row < 701; row += 7)
            for (let j = x + 4; j < x + w - 3; j += 6) {
              c.fillStyle = rand() < 0.38 ? (night ? '#ffda94' : '#cde7ed') : 'rgba(13,30,59,.32)';
              c.fillRect(j, row, 3, 3);
            }
          x += w + 2;
        } else {
          const alpine = horizon === 'Alpine peaks';
          const y =
            566 +
            layer * 46 +
            (alpine ? 60 : 32) * Math.sin(u * 10 + layer) +
            21 * Math.sin(u * 31) +
            6 * Math.sin(u * 78) +
            rand() * 4;
          c.fillRect(x, y, 2, 900 - y);
          if (alpine && y < 548) {
            c.fillStyle = night ? '#879cc1' : '#f2f8fa';
            c.fillRect(x, y, 2, (548 - y) * 0.56 + 6 * Math.sin(u * 67) + rand() * 7);
          } else if (layer > 0 && rand() < 0.38) {
            c.beginPath();
            c.moveTo(x - 8, y + 10);
            c.lineTo(x, y - 10 - rand() * 32);
            c.lineTo(x + 8, y + 10);
            c.fill();
          }
          x += 2;
        }
      }
    }
  });
  const panorama = new T.Mesh(
    new T.CylinderGeometry(650, 650, 1024, 128, 1, true),
    new T.MeshBasicMaterial({ map, side: T.BackSide, fog: false, depthWrite: false }),
  );
  panorama.renderOrder = -100;
  scene.add(panorama);
  if (night) {
    // Cross lighting for the plate and infield, sharing the existing key shadow.
    for (const sign of [-1, 1]) {
      const light = new T.PointLight(0xe1efff, 65000, 510, 2);
      light.position.set(sign * 155, 138, -65);
      scene.add(light);
    }
  }
  if (!roof) {
    const lamps = texture(512, 256, (c) => {
      c.fillStyle = '#25334a';
      c.fillRect(49, 51, 414, 154);
      for (let i = 0; i < 12; i++)
        for (let j = 0; j < 4; j++) {
          c.fillStyle = night ? '#ffffff' : '#adc3cc';
          c.beginPath();
          c.arc(69 + i * 34, 74 + j * 36, 13, 0, Math.PI * 2);
          c.fill();
        }
      if (night) {
        c.scale(2, 1);
        const halo = c.createRadialGradient(128, 128, 18, 128, 128, 128);
        halo.addColorStop(0, '#fff');
        halo.addColorStop(0.68, '#d0efffb0');
        halo.addColorStop(1, '#92ceff00');
        c.fillStyle = halo;
        c.fillRect(0, 0, 256, 256);
      }
    });
    const panel = new T.MeshBasicMaterial({
      map: lamps,
      transparent: true,
      side: T.DoubleSide,
      fog: false,
    });
    const steel = new T.MeshStandardMaterial({ color: '#526174' });
    for (const angle of [-2.4, -1.25, -0.69, -0.29, 0.29, 0.69, 1.25, 2.4]) {
      const radius = Math.abs(angle) < 0.8 ? 475 : 235;
      const tower = new T.Group();
      tower.position.set(Math.sin(angle) * radius, 0, -Math.cos(angle) * radius);
      tower.rotation.y = -angle;
      const board = new T.Mesh(new T.PlaneGeometry(68, 34), panel);
      board.position.y = radius * 0.285;
      tower.add(board);
      for (const x of [-14, 14]) {
        const pole = new T.Mesh(new T.CylinderGeometry(1, 1.7, board.position.y, 8), steel);
        pole.position.set(x, board.position.y / 2, -2);
        tower.add(pole);
      }
      scene.add(tower);
    }
  }
  return (camera: T.Camera) => {
    panorama.position.copy(camera.position);
    panorama.position.y += 200;
    panorama.updateMatrixWorld(true);
  };
}
