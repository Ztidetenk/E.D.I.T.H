import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";
import * as THREE from "three";

const RIGHT = new THREE.Vector3(-1, 0, 0);
const FRONT = new THREE.Vector3(0, 0, 1);
const PALM = new THREE.Vector3(0, -1, 0);

/** The turn that takes the directions `a` and `b` to `toA` and, as far as it can, `toB`. */
function aim(a: THREE.Vector3, b: THREE.Vector3, toA: THREE.Vector3, toB: THREE.Vector3): THREE.Quaternion {
  const frame = (x: THREE.Vector3, y: THREE.Vector3) => {
    const first = x.clone().normalize();
    const third = first.clone().cross(y).normalize();
    return new THREE.Matrix4().makeBasis(first, third.clone().cross(first), third);
  };
  return new THREE.Quaternion().setFromRotationMatrix(frame(toA, toB).multiply(frame(a, b).transpose()));
}

/**
 * Brings her right hand to her chin. It is worked out from where her head and shoulder are in this moment, so it fits
 * bodies of any size and follows her head.
 */
export function chinHand(vrm: VRM, tall: number): (weight: number) => void {
  const bone = (name: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(name);
  const [head, upper, lower, hand] = (["head", "rightUpperArm", "rightLowerArm", "rightHand"] as const).map(bone);
  if (!head || !upper || !lower || !hand) return () => {};
  const place = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
  const long = place(upper).distanceTo(place(lower));
  const short = place(lower).distanceTo(place(hand));
  const rest = vrm.scene.getWorldQuaternion(new THREE.Quaternion());
  const size = tall / 1.7;
  const set = (o: THREE.Object3D, world: THREE.Quaternion, weight: number) => {
    o.parent!.updateWorldMatrix(true, false);
    const local = o.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world).multiply(rest);
    o.quaternion.slerp(local, weight);
    o.updateWorldMatrix(false, false);
  };
  return (weight) => {
    if (weight <= 0) return void hand.quaternion.identity();
    upper.updateWorldMatrix(true, false);
    head.updateWorldMatrix(true, false);
    const facing = head.getWorldQuaternion(new THREE.Quaternion()).multiply(rest.clone().invert());
    const from = place(upper);
    const wrist = new THREE.Vector3(-0.05, -0.118, 0.12).multiplyScalar(size).applyQuaternion(facing).add(place(head));
    // An arm that is too short points at her chin.
    const reach = Math.min(from.distanceTo(wrist), (long + short) * 0.999);
    const line = wrist.clone().sub(from).normalize();
    wrist.copy(from).addScaledVector(line, reach);
    const along = (long ** 2 - short ** 2 + reach ** 2) / (2 * reach);
    const out = Math.sqrt(Math.max(0, long ** 2 - along ** 2));
    // The elbow hangs down, a little away from her body.
    const down = new THREE.Vector3(-0.45, -1, 0.25).projectOnPlane(line).normalize();
    const elbow = from.clone().addScaledVector(line, along).addScaledVector(down, out);
    const palm = new THREE.Vector3(0.55, 0.1, -0.85);
    const shin = wrist.clone().sub(elbow);
    set(upper, aim(RIGHT, FRONT, elbow.clone().sub(from), shin), weight);
    set(lower, aim(RIGHT, PALM, shin, palm), weight);
    set(hand, aim(RIGHT, PALM, new THREE.Vector3(0.35, 1, 0), palm), weight);
  };
}
