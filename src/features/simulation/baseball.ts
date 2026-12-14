import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetUrl } from '../../utils/baseUrl.js';

// Unit radius, just like the physics and camera code expects. Keep a visible
// stitched ball while loading, including when a replay is paused or offline.
export function baseball(parent: T.Scene, redraw: () => void) {
  const ball = new T.Group();
  parent.add(ball);
  const proxy = new T.Mesh(
    new T.SphereGeometry(1, 32, 20),
    new T.MeshLambertMaterial({ color: 0xfffcf3 }),
  );
  const path = Array.from({ length: 96 }, (_, i) => {
    const a = (2 * Math.PI * i) / 96;
    const latitude = 0.83 * Math.cos(2 * a);
    return new T.Vector3(
      Math.cos(a) * Math.cos(latitude),
      Math.sin(latitude),
      Math.sin(a) * Math.cos(latitude),
    );
  });
  const seam = new T.Mesh(
    new T.TubeGeometry(new T.CatmullRomCurve3(path, true), 96, 0.035, 6, true),
    new T.MeshLambertMaterial({ color: 0xbb2128 }),
  );
  proxy.add(seam);
  ball.add(proxy);
  // Only the back faces show around the edge of the opaque ball. This keeps a
  // white pitch legible over a white jersey without painting over the seams.
  const edge = new T.Mesh(
    proxy.geometry,
    new T.MeshBasicMaterial({
      color: 0x10171f,
      side: T.BackSide,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );
  edge.visible = false;
  ball.add(edge);
  let disposed = false;
  const loader = new GLTFLoader();
  loader.load(
    assetUrl('baseball-centered.glb'),
    ({ scene: model }) => {
      if (disposed) {
        disposeModel(model);
        return;
      }
      const bounds = new T.Box3().setFromObject(model, true);
      const center = bounds.getCenter(new T.Vector3());
      const size = bounds.getSize(new T.Vector3());
      const fit = 2 / Math.max(size.x, size.y, size.z);
      model.position.sub(center).multiplyScalar(fit);
      model.scale.multiplyScalar(fit);
      model.traverse((part) => {
        if (!(part instanceof T.Mesh)) return;
        for (const mat of [part.material].flat()) {
          if (mat instanceof T.MeshStandardMaterial && mat.map) {
            mat.metalness = 0;
            mat.emissiveMap = mat.map;
            // The leather texture averages down to gray at pitching distance.
            // Light the texture itself so the white stays legible and the seams stay red.
            mat.emissive.setRGB(1.5, 1.5, 1.5);
          }
        }
      });
      ball.add(model);
      proxy.visible = false;
      redraw();
    },
    undefined,
    () => {
      /* The stitched mesh remains usable if the asset is unavailable. */
    },
  );
  return {
    ball,
    edge,
    dispose: () => {
      disposed = true;
      ball.removeFromParent();
      disposeModel(ball);
    },
  };
}

export function disposeModel(root: T.Object3D) {
  const textures = new Set<T.Texture>();
  root.traverse((part) => {
    if (!(part instanceof T.Mesh)) return;
    part.geometry.dispose();
    for (const mat of [part.material].flat()) {
      for (const value of Object.values(mat)) if (value instanceof T.Texture) textures.add(value);
      mat.dispose();
    }
  });
  for (const texture of textures) texture.dispose();
}
