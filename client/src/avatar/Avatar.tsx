import { MToonMaterial, VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { chipName, DETAIL, Pacer, rendering } from "../lib/frameRate";
import { lookOf } from "../lib/mood";
import { getHud, pillOf, reticle } from "../lib/store";
import { glowTexture, restingBox } from "../scene/OrbitalReticle";
import { glitchOf, lidsAt, mouthFor, Moves, stanceOf, type Turn } from "./acting";
import { type Extra, learnFaces } from "./faces";
import { type AvatarFile, refuse } from "./files";
import { Glitch } from "./glitch";
import { chinHand } from "./hand";

const CRIMSON = new THREE.Color("#ef4444");
/** Most pixels to draw per frame, as for the core. */
const PIXEL_BUDGET = 2_400_000;
/** Part of her height that shows, from the top of her head down. The rest fades out behind the footer. */
const SHOWN = 0.52;
/** Longest step of the hair, in seconds. A longer one would make it jump. */
const STEP = 1 / 30;

interface Model {
  vrm: VRM;
  extras: Set<Extra>;
}

async function loadModel(data: ArrayBuffer): Promise<Model> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(data, "");
  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) throw new Error("This file has no VRM character in it.");
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.rotateVRM0(vrm);
  // She is always in view, and a moving arm may leave the box that this check uses.
  vrm.scene.traverse((o) => (o.frustumCulled = false));
  return { vrm, extras: learnFaces(gltf, vrm) };
}

function start(host: HTMLElement, { vrm, extras }: Model, own: boolean): () => void {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" });
  const canvas = renderer.domElement;
  canvas.className = "avatar-canvas absolute";
  host.append(canvas);
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  rendering.gpu = chipName(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 30);

  const key = new THREE.DirectionalLight("#ffffff", 2.4);
  key.position.set(0.7, 1.4, 2);
  const air = new THREE.AmbientLight("#dbeafe", 0.75);
  /** The colour of the mood, from behind. */
  const rim = new THREE.DirectionalLight("#38bdf8", 1.2);
  rim.position.set(-1.2, 1.6, -1.6);
  scene.add(key, air, rim, vrm.scene);

  const humanoid = vrm.humanoid;
  const bone = (name: VRMHumanBoneName) => humanoid.getNormalizedBoneNode(name);
  // Models of the older format are built facing the other way.
  const flip = vrm.meta.metaVersion === "0" ? -1 : 1;
  const turn = (name: VRMHumanBoneName, x: number, y: number, z: number) => bone(name)?.rotation.set(x * flip, y, z * flip, "ZYX");

  vrm.scene.updateMatrixWorld(true);
  const headAt = bone("head")!.getWorldPosition(new THREE.Vector3());
  const box = new THREE.Box3().setFromObject(vrm.scene);
  // Hair or a hat may tower over her, but not without limit.
  const top = Math.min(box.max.y, headAt.y * 1.3);
  const floor = box.min.y;
  const tall = top - floor;
  const middle = top - (tall * SHOWN) / 2 + tall * 0.02;

  const gaze = new THREE.Object3D();
  scene.add(gaze);
  if (vrm.lookAt) vrm.lookAt.target = gaze;

  // Light behind her, and a ring that sweeps up her as she appears.
  const glow = glowTexture();
  const light = new THREE.SpriteMaterial({ map: glow, transparent: true, depthWrite: false, opacity: 0.3, blending: THREE.AdditiveBlending });
  const halo = new THREE.Sprite(light);
  halo.position.set(headAt.x, headAt.y - tall * 0.12, headAt.z - tall * 0.5);
  halo.scale.setScalar(tall * 0.95);
  const sweepLight = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const sweep = new THREE.Mesh(new THREE.RingGeometry(tall * 0.255, tall * 0.262, 96), sweepLight);
  sweep.rotation.x = Math.PI / 2;
  scene.add(halo, sweep);
  const cut = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
  renderer.localClippingEnabled = true;
  const materials: THREE.Material[] = [];
  vrm.scene.traverse((o) => {
    if (o instanceof THREE.Mesh) materials.push(...(Array.isArray(o.material) ? o.material : [o.material]));
  });
  const reveal = (on: boolean) => {
    for (const m of new Set(materials)) {
      m.clippingPlanes = on ? [cut] : null;
      if (m instanceof MToonMaterial) m.clipping = on;
      m.needsUpdate = true;
    }
  };

  const pacer = new Pacer(0);
  rendering.detail = DETAIL[pacer.level]!;
  let stale = true;
  const resize = () => {
    const open = document.querySelector<HTMLElement>("[data-core]");
    const area = host.getBoundingClientRect();
    const stage = open ? restingBox(open) : area;
    // She may be as wide as the stage, but the empty air beside her is not drawn.
    const height = Math.round(stage.height);
    const width = Math.round(Math.min(stage.width, height * 1.05));
    if (width < 2 || height < 2) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(PIXEL_BUDGET / (width * height))) * rendering.detail);
    renderer.setSize(width, height);
    canvas.style.left = `${Math.round(stage.x + (stage.width - width) / 2 - area.x)}px`;
    canvas.style.top = `${Math.round(stage.y - area.y)}px`;
    camera.aspect = width / height;
    camera.position.set(headAt.x, middle, (tall * SHOWN * 0.5) / Math.tan(THREE.MathUtils.degToRad(10)));
    camera.lookAt(headAt.x, middle, headAt.z);
    camera.updateProjectionMatrix();
    stale = true;
  };
  const watcher = new ResizeObserver(resize);
  watcher.observe(host);
  const stageElement = document.querySelector("[data-core]");
  if (stageElement) watcher.observe(stageElement);
  resize();

  const aim = { x: 0, y: 0 };
  const onPointer = (e: PointerEvent) => {
    aim.x = e.clientX / innerWidth - 0.5;
    aim.y = e.clientY / innerHeight - 0.5;
  };
  addEventListener("pointermove", onPointer, { passive: true });

  const face = { happy: 0, angry: 0, sad: 0, relaxed: 0, surprised: 0 };
  const mouth = mouthFor(0, 0);
  const pose = { head: [0, 0, 0], chest: [0, 0, 0], leftArm: [0, 0, 0], leftElbow: [0, 0, 0], rightArm: [0, 0, 0], rightElbow: [0, 0, 0] };
  const parts = Object.keys(pose) as (keyof typeof pose)[];
  const wit = { smirk: 0, brow: 0, fang: 0 };
  const moves = new Moves();
  const toChin = chinHand(vrm, tall);
  const glitch = new Glitch();
  let tip = 0;
  const tint = new THREE.Color();
  const look = { x: 0, y: 0 };
  const expressions = vrm.expressionManager;
  // Older models carry this one under a name of their own.
  const surprised = expressions?.getExpression("surprised") ? "surprised" : "Surprised";

  let last = performance.now();
  const settled = last + 4000;
  let clock = 0;
  let lungs = 0;
  let blinkAt = 2;
  let work = 0;
  let nod = 0;
  let shown = getHud().lowMotion ? 1 : 0;
  let revealing = shown < 1;
  let drawn = "";
  let first = true;
  const moodOf = (hud: ReturnType<typeof getHud>) => (hud.persona === "LIVELY" ? hud.mood : null);
  let felt = moodOf(getHud());
  if (revealing) reveal(true);

  const act = (dt: number, still: boolean) => {
    const hud = getHud();
    const pill = pillOf(hud);
    const stance = stanceOf(moodOf(hud), own);
    const alarm = hud.gate !== null || pill === "ERROR";
    const busy = pill === "ANALYZING" || pill === "EXECUTING";
    const toward = (rate: number) => (still || first ? 1 : 1 - Math.exp(-dt * rate));

    clock += dt;
    lungs += dt * stance.breath;
    work += ((busy ? 1 : 0) - work) * toward(2.5);
    const voice = still ? 0 : reticle.voice;
    nod += (voice - nod) * toward(7);
    if (!still) moves.step(dt, voice, stance);
    // A question on the screen is no time for jokes.
    const play = still || alarm ? 0 : 1;
    const { wink, grin, chin, tilt } = moves.now;
    tip += ((moves.lean + tilt * 1.5 * (moves.lean < 0 ? -1 : 1) + wink * 0.8) * play - tip) * toward(4.5);
    for (const part of parts) {
      const to: Turn = stance[part];
      for (let i = 0; i < 3; i++) pose[part][i]! += (to[i]! - pose[part][i]!) * toward(3);
    }

    const s = still ? 0 : stance.sway;
    const drift = (pace: number, at: number) => Math.sin(clock * pace + at) * 0.6 + Math.sin(clock * pace * 0.43 + at * 2.1) * 0.4;
    const breath = still ? 0 : Math.sin(lungs);
    // While she works she looks up and aside, and she leans in to listen.
    const listen = pill === "LISTENING" && !still ? 1 : 0;
    look.x += ((still ? 0 : aim.x) - look.x) * toward(4);
    look.y += ((still ? 0 : aim.y) - look.y) * toward(4);
    const [hx, hy, hz] = pose.head as [number, number, number];
    const [cx, cy, cz] = pose.chest as [number, number, number];
    turn("hips", 0, drift(0.35, 1) * 0.02 * s, drift(0.5, 0) * 0.012 * s);
    turn("spine", cx * 0.4 + listen * 0.03, cy * 0.4, cz - drift(0.5, 0) * 0.015 * s);
    turn("chest", cx * 0.6 + breath * 0.012, cy * 0.6 + drift(0.31, 4) * 0.02 * s, 0);
    turn("neck", hx * 0.4 + look.y * 0.12, hy * 0.4 + look.x * 0.22, hz * 0.4 + tip * 0.04);
    turn(
      "head",
      hx * 0.6 + look.y * 0.18 + drift(0.6, 2) * 0.02 * s - nod * 0.05 - work * 0.06,
      hy * 0.6 + look.x * 0.32 + drift(0.42, 5) * 0.045 * s + work * 0.12,
      hz * 0.6 + drift(0.37, 3) * 0.025 * s + nod * 0.03 * Math.sin(clock * 1.7) + listen * 0.06 + tip * 0.09,
    );
    const [lx, ly, lz] = pose.leftArm as [number, number, number];
    const [rx, ry, rz] = pose.rightArm as [number, number, number];
    turn("leftShoulder", 0, 0, breath * 0.012);
    turn("rightShoulder", 0, 0, -breath * 0.012);
    turn("leftUpperArm", lx, ly, lz + breath * 0.01);
    turn("rightUpperArm", rx, ry + nod * 0.06, rz - breath * 0.01 - nod * 0.04);
    turn("leftLowerArm", ...(pose.leftElbow as [number, number, number]));
    const elbow = pose.rightElbow as [number, number, number];
    turn("rightLowerArm", elbow[0], elbow[1] + nod * 0.25 + work * 0.1, elbow[2]);
    for (const [side, sign] of [["left", -1], ["right", 1]] as const)
      for (const [i, finger] of (["Index", "Middle", "Ring", "Little"] as const).entries()) {
        const curl = (0.22 + i * 0.07) * sign;
        turn(`${side}${finger}Proximal`, 0, 0, curl);
        turn(`${side}${finger}Intermediate`, 0, 0, curl * 1.2);
      }
    const rest = chin * play;
    toChin(rest);
    if (rest > 0)
      for (const [i, finger] of (["Index", "Middle", "Ring", "Little"] as const).entries()) {
        const curl = THREE.MathUtils.lerp(0.22 + i * 0.07, 0.7 + i * 0.12, rest);
        turn(`right${finger}Proximal`, 0, 0, curl);
        turn(`right${finger}Intermediate`, 0, 0, curl * 1.3);
      }

    // Her eyes meet the viewer, and wander off now and then.
    const away = Math.sin(clock * 0.23) > 0.93 && !still ? 0.35 : 0;
    gaze.position.set(camera.position.x + look.x * 2.4 + (away + work * 0.5) * tall, headAt.y - look.y * 1.6 + work * 0.5 * tall, camera.position.z);

    if (expressions) {
      const feel = alarm ? { angry: 0.5 } : stance.face;
      const quiet = 1 - nod * 0.5;
      const lit = {
        smirk: Math.max(stance.smirk, wink) * (1 - grin) * quiet,
        brow: Math.max(stance.brow, tilt * 0.6) * (1 - wink),
        fang: stance.fang,
      };
      for (const name of Object.keys(wit) as (keyof typeof wit)[]) {
        wit[name] += (lit[name] * (alarm ? 0 : 1) - wit[name]) * toward(8);
        if (extras.has(name)) expressions.setValue(name, wit[name]);
      }
      // Without this shape of its own, a model smiles instead.
      const smile = grin * play * (1 - nod * 0.8);
      if (extras.has("grin")) expressions.setValue("grin", smile);
      for (const name of Object.keys(face) as (keyof typeof face)[]) {
        // A strong face would fight with the shapes of speech.
        const to = (feel[name] ?? 0) * (1 - nod * 0.35);
        face[name] += (to - face[name]) * toward(5);
        expressions.setValue(name === "surprised" ? surprised : name, face[name]);
      }
      const shape = mouthFor(voice, reticle.tone);
      for (const name of Object.keys(shape) as (keyof typeof shape)[]) {
        mouth[name] += (shape[name] - mouth[name]) * toward(22);
        expressions.setValue(name, mouth[name]);
      }
      if (clock > blinkAt + 0.2) blinkAt = clock + stance.blink * (0.4 + Math.random() * 1.2);
      expressions.setValue("blink", still ? 0 : lidsAt(clock - blinkAt) * (1 - wink * play));
      // The eye on her left, which no look hides behind hair.
      expressions.setValue("blinkLeft", wink * play);
    }

    const mood = lookOf(hud);
    tint.set(alarm ? CRIMSON : mood.aura);
    rim.color.lerp(tint, toward(2.5));
    light.color.copy(rim.color);
    sweepLight.color.copy(rim.color);
    light.opacity = 0.26 * mood.glow + (still ? 0 : work * 0.06 + nod * 0.1 + breath * 0.02);
    first = false;
  };

  /** She builds up from the floor to the top of her head, behind a ring of light. */
  const appear = (dt: number) => {
    if (getHud().booted) shown = Math.min(1, shown + dt / 1.5);
    const eased = 1 - (1 - shown) ** 2;
    const from = top - tall * SHOWN * 1.05;
    const at = from + (top + tall * 0.05 - from) * eased;
    cut.constant = at;
    sweep.position.set(headAt.x, at, headAt.z);
    sweepLight.opacity = shown > 0 && shown < 1 ? 0.9 * Math.min(1, (1 - shown) * 5) : 0;
    if (shown < 1) return;
    revealing = false;
    reveal(false);
  };

  // Her hair and clothes settle before anyone sees her.
  act(0, getHud().lowMotion);
  for (let i = 0; i < 45; i++) vrm.update(STEP);

  renderer.setAnimationLoop((now) => {
    const hud = getHud();
    const elapsed = Math.min((now - last) / 1000, 0.1);
    if (hud.lowMotion) {
      // Nothing moves, so she is only drawn again when something about her changed.
      const view = [hud.mood, hud.persona, hud.gate !== null, pillOf(hud) === "ERROR"].join();
      last = now;
      if (view === drawn && !stale) return;
      if (revealing) {
        shown = 1;
        appear(0);
      }
      act(0, true);
      for (let i = 0; i < 30; i++) vrm.update(STEP);
      drawn = view;
    } else {
      drawn = "";
      // The first seconds are busy with loading, and say little about the machine.
      if (now > settled && pacer.frame(now - last)) {
        rendering.detail = DETAIL[pacer.level]!;
        resize();
      }
      const dt = Math.min(elapsed, STEP);
      last = now;
      if (revealing) appear(elapsed);
      act(dt, false);
      vrm.update(dt);
    }
    stale = false;
    renderer.render(scene, camera);
    const mood = moodOf(hud);
    if (mood !== felt) {
      felt = mood;
      glitch.play(glitchOf(mood));
    }
    // One left over from before low motion would stay in the still picture.
    if (hud.lowMotion) glitch.play(0);
    else glitch.draw(renderer, elapsed);
  });

  return () => {
    renderer.setAnimationLoop(null);
    watcher.disconnect();
    removeEventListener("pointermove", onPointer);
    glitch.dispose();
    VRMUtils.deepDispose(vrm.scene);
    sweep.geometry.dispose();
    sweepLight.dispose();
    light.dispose();
    glow.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  };
}

/** E.D.I.T.H. as a character, standing where the core would be. */
export default function Avatar({ file }: { file: AvatarFile }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let stop = () => {};
    let gone = false;
    loadModel(file.data)
      .then((model) => {
        if (gone) VRMUtils.deepDispose(model.vrm.scene);
        else stop = start(host.current!, model, file.character === "own");
      })
      .catch((error: unknown) => {
        console.error("The avatar could not start", error);
        if (!gone) refuse(`The model could not be shown: ${error instanceof Error ? error.message : String(error)}`);
      });
    return () => {
      gone = true;
      stop();
    };
  }, [file]);
  return <div ref={host} className="core-canvas fixed inset-0 overflow-hidden" aria-hidden />;
}
