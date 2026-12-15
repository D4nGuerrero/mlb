import * as T from 'three';

// Local +Z faces the field, +X runs along the padded rail. Units are feet.
export const depth = 3.5;
export const yaw = (d: number) => -d * Math.PI * 0.75;
export const dugoutPoint = (d: number, x: number, y: number, z: number) =>
  new T.Vector3(x, y, z)
    .applyAxisAngle(new T.Vector3(0, 1, 0), yaw(d))
    .add(new T.Vector3(78 * d, 0, -12));

export function turf() {
  const grass = new T.Shape();
  grass.moveTo(-570, -570);
  grass.lineTo(-570, 570);
  grass.lineTo(570, 570);
  grass.lineTo(570, -570);
  grass.closePath();
  for (const d of [-1, 1]) {
    const hole = new T.Path();
    for (const [i, [x, z]] of [
      [-31, -26],
      [-25, -26],
      [-25, -6.5],
      [25, -6.5],
      [25, -26],
      [31, -26],
      [31, 6.5],
      [-31, 6.5],
    ].entries()) {
      const p = dugoutPoint(d, x, 0, z);
      if (!i) hole.moveTo(p.x, -170 - p.z);
      else hole.lineTo(p.x, -170 - p.z);
    }
    hole.closePath();
    grass.holes.push(hole);
  }
  const geometry = new T.ShapeGeometry(grass);
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + uv.getX(i) / 1140, 0.5 + uv.getY(i) / 1140);
  return geometry;
}

// The imported park has its own combined turf and foundation meshes.
export function cutImportedDugouts(root: T.Object3D) {
  const adapted = new Set<T.Material>();
  root.traverse((node) => {
    if (!(node instanceof T.Mesh)) return;
    for (const material of [node.material].flat()) {
      if (adapted.has(material)) continue;
      adapted.add(material);
      material.onBeforeCompile = (shader: T.WebGLProgramParametersWithUniforms) => {
        shader.vertexShader =
          'varying vec3 fieldPoint;\n' +
          shader.vertexShader.replace(
            '#include <project_vertex>',
            '#include <project_vertex>\nfieldPoint = (modelMatrix*vec4(transformed,1.)).xyz;',
          );
        shader.fragmentShader =
          'varying vec3 fieldPoint;\n' +
          shader.fragmentShader.replace(
            '#include <clipping_planes_fragment>',
            `
          #include <clipping_planes_fragment>
          vec2 local = vec2(abs(fieldPoint.x)-78., fieldPoint.z+12.);
          float along = abs(local.x-local.y)*.70710678;
          float front = -(local.x+local.y)*.70710678;
          float rear = along > 25. ? -26. : -6.5;
          if(fieldPoint.y<5.3 && along<31. && front<6.5 && front>rear) discard;
        `,
          );
      };
    }
  });
}
