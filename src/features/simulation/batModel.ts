import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetUrl } from '../../utils/baseUrl.js';
import { disposeModel } from './baseball.ts';
import { batProfile } from './batProfile.ts';
import { barrelWeight, assistance, type Difficulty } from './difficulty.ts';

const up = new T.Vector3(0, 1, 0);

// The local Y axis runs from knob to cap. Only displace the two radial
// coordinates, leaving the grip in the hands and preserving the bat length.
function prepareBarrel(root: T.Object3D, feetPerUnit: number) {
  const meshes: T.Mesh[] = [];
  root.traverse((mesh) => {
    if (!(mesh instanceof T.Mesh)) return;
    const geo = mesh.geometry;
    const pos = geo.getAttribute('position');
    const delta = new T.BufferAttribute(new Float32Array(pos.count * 3), 3);
    for (let i = 0; i < pos.count; i++) {
      const weight = barrelWeight(pos.getY(i) * feetPerUnit);
      delta.setXYZ(i, pos.getX(i) * weight, 0, pos.getZ(i) * weight);
    }
    geo.morphTargetsRelative = true;
    geo.morphAttributes.position = [delta];
    mesh.updateMorphTargets();
    meshes.push(mesh);
  });
  return (level?: Difficulty) => {
    for (const mesh of meshes) mesh.morphTargetInfluences![0] = assistance(level) - 1;
  };
}

// Simple Bat by Blender3D, CC BY 4.0. Static mesh with its local origin
// between the hands and +Y along the barrel. GLB units are meters.
export function batMesh() {
  const outline = batProfile.map(([y, r]) => new T.Vector2(r, y));
  outline.unshift(new T.Vector2(0, batProfile[0][0]));
  outline.push(new T.Vector2(0, batProfile.at(-1)![0]));
  return new T.Mesh(
    new T.LatheGeometry(outline, 24),
    new T.MeshStandardMaterial({ color: 0xc79363 }),
  );
}

export function createBat(scene: T.Scene, redraw: () => void) {
  const group = new T.Group();
  scene.add(group);
  const proxy = batMesh();
  group.add(proxy);
  let difficulty: Difficulty | undefined;
  let setBarrel = prepareBarrel(proxy, 1);
  let disposed = false;
  new GLTFLoader().load(
    assetUrl('simple-bat.glb'),
    ({ scene: model }) => {
      if (disposed) {
        disposeModel(model);
        return;
      }
      model.scale.setScalar(1 / 0.3048);
      setBarrel = prepareBarrel(model, 1 / 0.3048);
      setBarrel(difficulty);
      group.remove(proxy);
      disposeModel(proxy);
      group.add(model);
      redraw();
    },
    undefined,
    (error) => console.warn('Using measured bat outline while Simple Bat is unavailable.', error),
  );
  return {
    group,
    pose(grip: T.Vector3, axis: T.Vector3, level?: Difficulty) {
      if (level !== difficulty) {
        difficulty = level;
        setBarrel(level);
      }
      group.position.copy(grip);
      group.quaternion.setFromUnitVectors(up, axis);
    },
    dispose() {
      disposed = true;
      group.removeFromParent();
      disposeModel(group);
    },
  };
}
