import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { Reach, Turn } from "./body";

const DOWN = new THREE.Vector3(0, -1, 0);
const FRONT = new THREE.Vector3(0, 0, 1);

/** The turn that takes the directions `a` and `b` to `toA` and, as far as it can, `toB`. */
function aim(a: THREE.Vector3, b: THREE.Vector3, toA: THREE.Vector3, toB: THREE.Vector3): THREE.Quaternion {
  const frame = (x: THREE.Vector3, y: THREE.Vector3) => {
    const first = x.clone().normalize();
    const third = first.clone().cross(y).normalize();
    return new THREE.Matrix4().makeBasis(first, third.clone().cross(first), third);
  };
  return new THREE.Quaternion().setFromRotationMatrix(frame(toA, toB).multiply(frame(a, b).transpose()));
}

const place = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

/** Where the joint in the middle of a limb goes, for an end at `target`. A limb that is too short points at it. */
function joint(from: THREE.Vector3, target: THREE.Vector3, long: number, short: number, side: THREE.Vector3) {
  const line = target.clone().sub(from);
  const reach = THREE.MathUtils.clamp(line.length(), Math.abs(long - short) * 1.01, (long + short) * 0.9995);
  line.normalize();
  const end = from.clone().addScaledVector(line, reach);
  const along = (long ** 2 - short ** 2 + reach ** 2) / (2 * reach);
  const out = Math.sqrt(Math.max(0, long ** 2 - along ** 2));
  const middle = from.clone().addScaledVector(line, along).addScaledVector(side.clone().projectOnPlane(line).normalize(), out);
  return { middle, end };
}

/**
 * Puts hands and feet in places, and works out the joints between. That fits bodies of any size, keeps her feet on the
 * floor while her hips move, and keeps a hand at her face while her head turns.
 */
export class Limbs {
  readonly #bone: (name: VRMHumanBoneName) => THREE.Object3D | null;
  readonly #rest: THREE.Quaternion;
  readonly #size: number;
  readonly #root: THREE.Object3D;
  readonly #legs: { upper: THREE.Object3D; lower: THREE.Object3D; foot: THREE.Object3D; thigh: THREE.Vector3; shin: THREE.Vector3; at: THREE.Vector3 }[] = [];

  /** The model has to stand in its resting pose. */
  constructor(vrm: VRM, tall: number) {
    this.#bone = (name) => vrm.humanoid.getNormalizedBoneNode(name);
    this.#root = vrm.scene;
    this.#rest = vrm.scene.getWorldQuaternion(new THREE.Quaternion());
    this.#size = tall / 1.7;
    for (const side of ["left", "right"] as const) {
      const [upper, lower, foot] = ([`${side}UpperLeg`, `${side}LowerLeg`, `${side}Foot`] as const).map(this.#bone);
      if (!upper || !lower || !foot) continue;
      const at = place(foot);
      this.#legs.push({ upper, lower, foot, thigh: place(lower).sub(place(upper)), shin: at.clone().sub(place(lower)), at });
    }
  }

  #set(o: THREE.Object3D, world: THREE.Quaternion, weight: number) {
    o.parent!.updateWorldMatrix(true, false);
    const local = o.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world).multiply(this.#rest);
    o.quaternion.slerp(local, weight);
    o.updateWorldMatrix(false, false);
  }

  /** Brings a hand to a place near her chest or head. */
  arm(side: "left" | "right", to: Reach, weight: number) {
    const [upper, lower, hand] = ([`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`] as const).map(this.#bone);
    const other = this.#bone(side === "left" ? "rightUpperArm" : "leftUpperArm");
    const base = this.#bone(to.from) ?? this.#bone("spine");
    if (weight <= 0 || !upper || !lower || !hand || !other || !base) return;
    for (const o of [upper, other, base]) o.updateWorldMatrix(true, false);
    const long = lower.position.length();
    const short = hand.position.length();
    const sign = side === "left" ? -1 : 1;
    const facing = base.getWorldQuaternion(new THREE.Quaternion()).multiply(this.#rest.clone().invert());
    // Places are written for her right hand, and mirrored for the left one.
    const way = ([x, y, z]: Turn) => new THREE.Vector3(x * sign, y, z).applyQuaternion(facing);
    const from = place(upper);
    const origin = to.from === "head" ? place(base) : from.clone().add(place(other)).multiplyScalar(0.5);
    const { middle, end } = joint(from, way(to.wrist).multiplyScalar(this.#size).add(origin), long, short, way(to.elbow));
    const shin = end.clone().sub(middle);
    const out = new THREE.Vector3(-sign, 0, 0);
    const palm = way(to.palm);
    this.#set(upper, aim(out, FRONT, middle.clone().sub(from), shin), weight);
    this.#set(lower, aim(out, DOWN, shin, palm), weight);
    this.#set(hand, aim(out, DOWN, way(to.point), palm), weight);
  }

  /** Keeps her feet where they stand, or lifts them by `up`. */
  stand(up: readonly [left: number, right: number]) {
    if (!this.#legs.length) return;
    this.#root.updateWorldMatrix(true, false);
    const spin = this.#root.getWorldQuaternion(new THREE.Quaternion()).multiply(this.#rest.clone().invert());
    const center = place(this.#root);
    const front = FRONT.clone().applyQuaternion(spin);
    for (const [i, { upper, lower, foot, thigh, shin, at }] of this.#legs.entries()) {
      upper.updateWorldMatrix(true, false);
      const from = place(upper);
      const target = at.clone().sub(center).applyQuaternion(spin).add(center);
      target.y += (up[i] ?? 0) * this.#size;
      const { middle, end } = joint(from, target, thigh.length(), shin.length(), front);
      this.#set(upper, aim(thigh, FRONT, middle.clone().sub(from), front), 1);
      this.#set(lower, aim(shin, FRONT, end.sub(middle), front), 1);
      this.#set(foot, spin, 1);
    }
  }
}
