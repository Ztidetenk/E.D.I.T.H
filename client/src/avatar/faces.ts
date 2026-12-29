import { VRMExpression, VRMExpressionMorphTargetBind, type VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

/** Shapes that VRoid models have in their files, but not on the list of a VRM's expressions. */
const EXTRA = {
  /** One corner of the mouth goes up, on her left. */
  smirk: { of: [["MTH_Fun", 1]], half: true },
  /** The eyebrow on the same side. */
  brow: { of: [["BRW_Surprised", 1]], half: true },
  fang: { of: [["HA_Fung1_Up", 1]], half: false },
  grin: { of: [["MTH_Joy", 0.5], ["MTH_Fun", 0.5]], half: false },
} as const;
export type Extra = keyof typeof EXTRA;

/** Half of a shape: all of it on her left, nothing on her right, and a soft change between them. */
function halfOf(shape: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, at: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, left: number) {
  const out = new Float32Array(shape.count * 3);
  for (let i = 0; i < shape.count; i++) {
    const w = THREE.MathUtils.smoothstep(at.getX(i) * left, -0.012, 0.014);
    out.set([shape.getX(i) * w, shape.getY(i) * w, shape.getZ(i) * w], i * 3);
  }
  return new THREE.BufferAttribute(out, 3);
}

/** Adds the shapes to her list. Returns the ones that this model has. */
export function learnFaces(gltf: GLTF, vrm: VRM): Set<Extra> {
  const known = new Set<Extra>();
  const manager = vrm.expressionManager;
  if (!manager) return known;
  const left = vrm.meta.metaVersion === "0" ? -1 : 1;
  const meshes: { mesh: THREE.Mesh; names: string[] }[] = [];
  vrm.scene.traverse((o) => {
    const from = gltf.parser.associations.get(o)?.meshes;
    if (!(o instanceof THREE.Mesh) || !o.morphTargetInfluences || from === undefined) return;
    const made = gltf.parser.json.meshes[from];
    const names: unknown = made.extras?.targetNames ?? made.primitives[0].extras?.targetNames;
    if (Array.isArray(names)) meshes.push({ mesh: o, names: names.map(String) });
  });
  for (const [name, { of, half }] of Object.entries(EXTRA) as [Extra, (typeof EXTRA)[Extra]][]) {
    const expression = new VRMExpression(name);
    let found = 0;
    for (const { mesh, names } of meshes)
      for (const [shape, weight] of of) {
        let index = names.findIndex((n) => n.endsWith(`Fcl_${shape}`));
        const { position, normal } = mesh.geometry.morphAttributes;
        if (index < 0 || !position?.[index]) continue;
        if (half) {
          const at = mesh.geometry.getAttribute("position");
          // Every kind of shape needs the same count, or three.js mixes them up.
          position.push(halfOf(position[index]!, at, left));
          if (normal?.[index]) normal.push(halfOf(normal[index]!, at, left));
          index = mesh.morphTargetInfluences!.push(0) - 1;
        }
        expression.addBind(new VRMExpressionMorphTargetBind({ primitives: [mesh], index, weight }));
        found++;
      }
    if (!found) continue;
    manager.registerExpression(expression);
    known.add(name);
  }
  return known;
}
