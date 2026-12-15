import { cutImportedDugouts } from './dugout';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetUrl } from '../../utils/baseUrl.js';
import { disposeModel } from './baseball.ts';
import { plateWidth } from './homePlate.ts';

export function loadGlobeLifeField(scene: T.Scene, generic: T.Group, redraw: () => void) {
  let disposed = false;
  let stadium: T.Group | undefined;
  new GLTFLoader().load(
    assetUrl('globe_life_field.glb'),
    ({ scene: root }) => {
      if (disposed) {
        disposeModel(root);
        return;
      }
      // Both diamonds face -Z. The model uses meters from the back tip of
      // home plate. The simulation uses feet from its pitcher-facing edge.
      root.scale.setScalar(1 / 0.3048);
      root.position.set(0, -0.02, plateWidth);
      // Use the game's plate, lines, mound and bags at their gameplay coordinates.
      for (const name of ['Field_Details', 'Field_Markings']) {
        const object = root.getObjectByName(name);
        if (object) object.visible = false;
      }
      root.getObjectByName('Playing_Field')?.traverse((part) => {
        if (part instanceof T.Mesh) part.receiveShadow = true;
      });
      cutImportedDugouts(root);
      stadium = root;
      scene.add(root);
      generic.visible = false;
      redraw();
    },
    undefined,
    (error) => {
      if (!disposed)
        console.warn('Globe Life Field unavailable. Using the generic stadium.', error);
    },
  );
  return {
    dispose() {
      disposed = true;
      if (stadium) {
        stadium.removeFromParent();
        disposeModel(stadium);
      }
    },
  };
}
