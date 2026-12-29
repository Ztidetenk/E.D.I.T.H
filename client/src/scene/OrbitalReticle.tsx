import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { chipName, DETAIL, Pacer, rendering } from "../lib/frameRate";
import { lookOf, type MoodLook, PLAIN_LOOK } from "../lib/mood";
import { getHud, pillOf, reticle } from "../lib/store";

const CRIMSON = new THREE.Color("#ef4444");
const WHITE = new THREE.Color("#ffffff");

/** The shaders write to the screen directly, so they need the colours as the screen shows them. */
const screen = (c: THREE.Color) => c.clone().convertLinearToSRGB();

/** What a dot is made of: how much of the mood's main, accent and hot colour. The mood itself is one uniform. */
const MAIN = new THREE.Color(1, 0, 0);
const ACCENT = new THREE.Color(0, 1, 0);
const HOT = new THREE.Color(0, 0, 1);

/** The colours of a look, ready for the shaders. Made once for each look. */
const COLORS = new Map<MoodLook, Record<"main" | "accent" | "hot" | "aura", THREE.Color>>();
function colorsOf(look: MoodLook) {
  let colors = COLORS.get(look);
  if (!colors) {
    const [main, accent, hot, aura] = [look.main, look.accent, look.hot, look.aura].map((c) => screen(new THREE.Color(c)));
    COLORS.set(look, (colors = { main: main!, accent: accent!, hot: hot!, aura: aura! }));
  }
  return colors;
}
const S_CRIMSON = screen(CRIMSON);

const PARTICLES = 3900;
const NODES = 720;
/** Most pixels to draw per frame. A 4K window renders a little softer instead of slower. */
const PIXEL_BUDGET = 2_400_000;
/**
 * Size of the canvas in core radii. It covers the core and its rings, not the
 * window: every pixel of a moving canvas costs time, also the empty ones.
 */
const REACH = { x: 3.9, y: 3.3 };
const DETAIL_KEY = "edith.detail";

/** A soft round glow, so that no particle ever shows as a square. It fills its
 * square, because the clear rim around a dot costs as much to draw as the dot. */
export function glowTexture(): THREE.Texture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d")!;
  const fill = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  fill.addColorStop(0, "rgba(255,255,255,1)");
  fill.addColorStop(0.17, "rgba(255,255,255,0.85)");
  fill.addColorStop(0.43, "rgba(255,255,255,0.26)");
  fill.addColorStop(0.8, "rgba(255,255,255,0.05)");
  fill.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = fill;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Shared by the particles and the links, so a link always ends on its nodes.
 * Everything moves here on the graphics card; the page only sets a few numbers.
 */
const MOTION = /* glsl */ `
  uniform float uTime, uBreath, uLevel, uVoice, uWave, uWaveGain, uSpread;
  uniform mat3 uPalette;
  attribute float aSeed;
  varying float vHeat;
  vec3 drift(vec3 p) {
    float r = length(p);
    vec3 n = p / max(r, 0.001);
    // Every particle wanders around its own place.
    vec3 q = p + 0.028 * vec3(
      sin(uTime * 0.42 + aSeed * 40.0),
      cos(uTime * 0.37 + aSeed * 71.0),
      sin(uTime * 0.31 + aSeed * 113.0));
    // Sound runs over the surface as ripples.
    float ripple = sin(n.y * 9.0 + n.x * 4.0 - uTime * 7.0) * 0.5 + 0.5;
    float swell = uLevel * (0.10 + 0.20 * ripple) + uVoice * (0.05 + 0.09 * ripple);
    // Work sends energy outwards from the centre in shells.
    float shell = exp(-pow((r - uWave) * 7.0, 2.0)) * uWaveGain;
    vHeat = shell + swell * 1.6;
    return q * (1.0 + uBreath + swell * smoothstep(0.1, 0.9, r) + shell * 0.05) * uSpread;
  }
  // Light fades out before the edge of the canvas, so the edge never shows.
  float inside(vec4 p) {
    return 1.0 - smoothstep(0.8, 0.98, length(p.xy / p.w));
  }
`;

const pointsVertex = /* glsl */ `
  ${MOTION}
  attribute vec3 aColor;
  attribute float aSize;
  uniform float uScale;
  varying vec3 vColor;
  varying float vShine;
  void main() {
    vec4 view = modelViewMatrix * vec4(drift(position), 1.0);
    float depth = smoothstep(-1.5, 1.4, view.z + length((modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz));
    vColor = uPalette * aColor;
    vShine = (0.65 + 0.35 * sin(uTime * (0.6 + aSeed * 1.6) + aSeed * 60.0)) * mix(0.28, 1.0, depth) + vHeat * 0.8;
    gl_PointSize = aSize * 0.7 * uScale * (1.0 + vHeat * 0.5) / -view.z;
    gl_Position = projectionMatrix * view;
    vShine *= inside(gl_Position);
  }
`;

const pointsFragment = /* glsl */ `
  uniform sampler2D uGlow;
  uniform vec3 uTint;
  uniform float uTintMix, uGain;
  varying vec3 vColor;
  varying float vShine, vHeat;
  void main() {
    float a = texture2D(uGlow, gl_PointCoord).a;
    vec3 base = mix(vColor, uTint * (0.55 + 0.45 * vColor.r), uTintMix);
    gl_FragColor = vec4(mix(base, vec3(1.0), clamp(a - 0.72 + vHeat * 0.15, 0.0, 0.6)) , a * vShine * uGain);
  }
`;

const linksVertex = /* glsl */ `
  ${MOTION}
  attribute vec3 aColor;
  attribute float aLink;
  varying vec3 vColor;
  varying float vShine;
  void main() {
    vec4 view = modelViewMatrix * vec4(drift(position), 1.0);
    float depth = smoothstep(-1.5, 1.4, view.z + length((modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz));
    // Each link fades in and out in its own time, so the constellation keeps changing.
    float life = smoothstep(-0.35, 0.6, sin(uTime * (0.16 + fract(aLink * 7.0) * 0.3) + aLink * 90.0));
    vColor = uPalette * aColor;
    gl_Position = projectionMatrix * view;
    vShine = (life * mix(0.15, 1.0, depth) + vHeat * 0.6) * inside(gl_Position);
  }
`;

const linksFragment = /* glsl */ `
  uniform vec3 uTint;
  uniform float uTintMix, uGain;
  varying vec3 vColor;
  varying float vShine;
  void main() {
    gl_FragColor = vec4(mix(vColor, uTint, uTintMix), vShine * 0.42 * uGain);
  }
`;

/** A thin line with its own bloom, bright at the satellite and fading out behind it. */
const ringVertex = /* glsl */ `
  varying vec2 vAt;
  void main() {
    vAt = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const ringFragment = /* glsl */ `
  uniform float uRadius, uHead, uGain, uTintMix, uDirection;
  uniform vec3 uColor, uTint;
  varying vec2 vAt;
  void main() {
    float d = abs(length(vAt) - uRadius);
    float px = fwidth(length(vAt));
    float line = 1.0 - smoothstep(px * 0.5, px * 1.6, d);
    float glow = exp(-d * 46.0) * 0.32;
    float behind = fract((uHead - atan(vAt.y, vAt.x)) * uDirection / 6.2831853);
    float trail = 0.10 + 0.90 * pow(1.0 - behind, 5.0);
    float a = (line * 0.85 + glow) * trail * uGain;
    gl_FragColor = vec4(mix(uColor, uTint, uTintMix), a);
  }
`;

/** A glow that always faces the viewer. One texture read, as these cover the most pixels. */
const glowVertex = /* glsl */ `
  varying vec2 vAt;
  void main() {
    vAt = position.xy + 0.5;
    vec4 view = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    view.xy += position.xy * length(modelMatrix[0].xyz);
    gl_Position = projectionMatrix * view;
  }
`;
const glowFragment = /* glsl */ `
  uniform sampler2D uGlow;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vAt;
  void main() {
    gl_FragColor = vec4(uColor, texture2D(uGlow, vAt).a * uOpacity);
  }
`;

/** Repeatable randomness, so that the core looks the same on every visit. */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Cloud {
  position: number[];
  color: number[];
  size: number[];
  seed: number[];
}

function buildCore() {
  const random = seeded(3000);
  const direction = () => {
    const z = random() * 2 - 1;
    const a = random() * Math.PI * 2;
    const s = Math.sqrt(1 - z * z);
    return new THREE.Vector3(Math.cos(a) * s, z, Math.sin(a) * s);
  };
  const cloud: Cloud = { position: [], color: [], size: [], seed: [] };
  const add = (p: THREE.Vector3, color: THREE.Color, size: number) => {
    const seed = random();
    cloud.position.push(p.x, p.y, p.z);
    cloud.color.push(color.r, color.g, color.b);
    cloud.size.push(size);
    cloud.seed.push(seed);
    return seed;
  };
  const shade = (r: number) => {
    const roll = random();
    // Hot in the middle, the main colour further out, with the accent scattered through.
    if (roll < 0.62 - r * 0.6) return HOT;
    return roll > 0.8 ? ACCENT : roll > 0.72 ? HOT : MAIN;
  };

  // The nodes that the constellation links join up.
  const nodes: { at: THREE.Vector3; color: THREE.Color; seed: number }[] = [];
  for (let i = 0; i < NODES; i++) {
    const r = 0.22 + 0.86 * Math.cbrt(random());
    const at = direction().multiplyScalar(r);
    const color = shade(r);
    nodes.push({ at, color, seed: add(at, color, 0.045 + 0.06 * random() ** 3) });
  }
  for (let i = NODES; i < PARTICLES; i++) {
    const roll = random();
    let r: number;
    if (roll < 0.2) r = 0.34 * random(); // nucleus
    else if (roll < 0.62) r = Math.cbrt(random()) * 0.92; // volume
    else if (roll < 0.94) r = 0.97 + (random() - 0.5) * 0.09; // skin
    else r = 1.06 + random() ** 2 * 0.4; // escaping sparks
    add(direction().multiplyScalar(r), shade(r), 0.017 + 0.028 * random() ** 2);
  }

  const links = { position: [] as number[], color: [] as number[], seed: [] as number[], link: [] as number[] };
  for (let i = 0; i < NODES; i++) {
    const near = nodes
      .map((node, j) => ({ j, d: node.at.distanceTo(nodes[i]!.at) }))
      .filter(({ j, d }) => j > i && d < 0.32)
      .sort((a, b) => a.d - b.d)
      .slice(0, 4);
    for (const { j } of near) {
      const link = random();
      for (const node of [nodes[i]!, nodes[j]!]) {
        links.position.push(node.at.x, node.at.y, node.at.z);
        links.color.push(node.color.r, node.color.g, node.color.b);
        links.seed.push(node.seed);
        links.link.push(link);
      }
    }
  }
  return { cloud, links };
}

function geometry(attributes: Record<string, [number[], number]>) {
  const g = new THREE.BufferGeometry();
  for (const [name, [values, size]] of Object.entries(attributes))
    g.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
  return g;
}

const HEART = 1.05;
const RINGS = [
  { radius: 1.24, tilt: 1.2, lean: 0.34, color: "main", pace: 0.42, satellites: [0, 2.3] },
  { radius: 1.34, tilt: 1.36, lean: -0.5, color: "accent", pace: -0.3, satellites: [0] },
  { radius: 1.46, tilt: 1.28, lean: 0.06, color: "hot", pace: 0.2, satellites: [0, 3.6] },
] as const;

/** Where an element sits once its entrance animation is over. */
export function restingBox(el: HTMLElement) {
  let x = 0;
  let y = 0;
  for (let at: HTMLElement | null = el; at; at = at.offsetParent as HTMLElement | null) {
    x += at.offsetLeft;
    y += at.offsetTop;
  }
  return { x, y, width: el.offsetWidth, height: el.offsetHeight };
}

function savedDetail(): number {
  try {
    const level = Number(localStorage.getItem(DETAIL_KEY));
    return level in DETAIL ? level : 0;
  } catch {
    return 0;
  }
}
function saveDetail(level: number) {
  try {
    localStorage.setItem(DETAIL_KEY, String(level));
  } catch {
    // Storage can be blocked. The level is then found again on the next visit.
  }
}

function start(host: HTMLElement): () => void {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, powerPreference: "high-performance" });
  const canvas = renderer.domElement;
  canvas.style.position = "absolute";
  host.append(canvas);
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  rendering.gpu = chipName(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 40);
  const glow = glowTexture();
  /** The colours and movement as they are now, on their way to those of the mood. */
  const first = colorsOf(PLAIN_LOOK);
  const shade = { main: first.main.clone(), accent: first.accent.clone(), hot: first.hot.clone(), aura: first.aura.clone() };
  const feel = { ...PLAIN_LOOK };

  const shared = {
    uTime: { value: 0 },
    uBreath: { value: 0 },
    uLevel: { value: 0 },
    uVoice: { value: 0 },
    uWave: { value: 2 },
    uWaveGain: { value: 0 },
    uSpread: { value: 1 },
    uScale: { value: 1 },
    uGain: { value: 1 },
    uGlow: { value: glow },
    uPalette: { value: new THREE.Matrix3() },
    uTint: { value: S_CRIMSON.clone() },
    uTintMix: { value: 0 },
  };
  const additive = { transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending };

  const { cloud, links } = buildCore();
  const core = new THREE.Group();
  const particles = new THREE.Points(
    geometry({ position: [cloud.position, 3], aColor: [cloud.color, 3], aSize: [cloud.size, 1], aSeed: [cloud.seed, 1] }),
    new THREE.ShaderMaterial({ ...additive, uniforms: shared, vertexShader: pointsVertex, fragmentShader: pointsFragment }),
  );
  const web = new THREE.LineSegments(
    geometry({ position: [links.position, 3], aColor: [links.color, 3], aSeed: [links.seed, 1], aLink: [links.link, 1] }),
    new THREE.ShaderMaterial({ ...additive, uniforms: shared, vertexShader: linksVertex, fragmentShader: linksFragment }),
  );
  core.add(web, particles);

  const quad = new THREE.PlaneGeometry(1, 1);
  const sprite = (color: THREE.Color, size: number, opacity: number) => {
    const uniforms = { uGlow: shared.uGlow, uColor: { value: color.clone() }, uOpacity: { value: opacity } };
    const mesh = new THREE.Mesh(
      quad,
      new THREE.ShaderMaterial({ ...additive, uniforms, vertexShader: glowVertex, fragmentShader: glowFragment }),
    );
    mesh.scale.setScalar(size);
    mesh.frustumCulled = false;
    return { mesh, uniforms };
  };
  // Light held inside the core, and the air glowing around it.
  const aura = sprite(shade.aura, 3.2, 0.2);
  const heart = sprite(shade.hot, HEART, 0.3);

  const rings = RINGS.map(({ radius, tilt, lean, color, pace, satellites }) => {
    const uniforms = {
      uRadius: { value: radius },
      uHead: { value: radius * 9 },
      uDirection: { value: Math.sign(pace) },
      uColor: { value: shade[color] },
      uTint: shared.uTint,
      uTintMix: shared.uTintMix,
      uGain: { value: 1 },
    };
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius - 0.07, radius + 0.07, 180, 1),
      new THREE.ShaderMaterial({
        ...additive,
        side: THREE.DoubleSide,
        uniforms,
        vertexShader: ringVertex,
        fragmentShader: ringFragment,
      }),
    );
    ring.rotation.set(tilt, 0, lean, "ZXY");
    const moons = satellites.map((offset, i) => {
      const moon = sprite(i ? shade.main : WHITE, i ? 0.035 : 0.07, i ? 0.7 : 1);
      ring.add(moon.mesh);
      return { moon, offset };
    });
    return { ring, uniforms, moons, pace, radius, tilt, lean };
  });

  const random = seeded(8);
  const far: Cloud = { position: [], color: [], size: [], seed: [] };
  for (let i = 0; i < 260; i++) {
    far.position.push((random() - 0.5) * 13, (random() - 0.5) * 7.5, -1.5 - random() * 4);
    far.color.push(MAIN.r, MAIN.g, MAIN.b);
    far.size.push(0.014 + 0.02 * random());
    far.seed.push(random());
  }
  const dust = new THREE.Points(
    geometry({ position: [far.position, 3], aColor: [far.color, 3], aSize: [far.size, 1], aSeed: [far.seed, 1] }),
    new THREE.ShaderMaterial({
      ...additive,
      // Its own still values, so that sound and work leave the background alone.
      uniforms: {
        ...shared,
        uBreath: { value: 0 },
        uLevel: { value: 0 },
        uVoice: { value: 0 },
        uWaveGain: { value: 0 },
        uSpread: { value: 1 },
        uGain: { value: 0.5 },
      },
      vertexShader: pointsVertex,
      fragmentShader: pointsFragment,
    }),
  );
  dust.frustumCulled = particles.frustumCulled = web.frustumCulled = false;

  const world = new THREE.Group();
  world.add(aura.mesh, heart.mesh, core, ...rings.map((r) => r.ring));
  scene.add(dust, world);

  const pacer = new Pacer(savedDetail());
  const applyDetail = () => {
    rendering.detail = DETAIL[pacer.level]!;
  };
  applyDetail();

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    // The core fits the open part of the center stage, and the canvas fits the core.
    const box = host.getBoundingClientRect();
    const open = document.querySelector<HTMLElement>("[data-core]");
    const stage = open ? restingBox(open) : box;
    const room = Math.max(40, Math.min(stage.width / 3.1, stage.height / 2.3));
    const width = Math.round(room * REACH.x);
    const height = Math.round(room * REACH.y);
    const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(PIXEL_BUDGET / (width * height))) * rendering.detail;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height);
    canvas.style.left = `${Math.round(stage.x + stage.width / 2 - box.x - width / 2)}px`;
    canvas.style.top = `${Math.round(stage.y + stage.height / 2 - box.y - height / 2)}px`;
    // One unit is `room` pixels at the center, seen from as far as a 30 degree view of the window.
    camera.position.z = h / (2 * Math.tan(THREE.MathUtils.degToRad(15)) * room);
    camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(REACH.y / 2 / camera.position.z));
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    shared.uScale.value = room * camera.position.z * ratio;
  };
  const watcher = new ResizeObserver(resize);
  watcher.observe(host);
  const stage = document.querySelector("[data-core]");
  if (stage) watcher.observe(stage);
  resize();

  const aim = { x: 0, y: 0 };
  const onPointer = (e: PointerEvent) => {
    aim.x = e.clientX / innerWidth - 0.5;
    aim.y = e.clientY / innerHeight - 0.5;
  };
  addEventListener("pointermove", onPointer, { passive: true });

  let last = performance.now();
  const settled = last + 4000;
  let speed = 0.07;
  let rush = 1;
  let work = 0;
  let wave = 0;
  let breath = 0;
  /** Where in a breath the core is. Kept apart, so that a new pace does not make it jump. */
  let lungs = 0;
  let look = lookOf(getHud());
  let arrive = getHud().booted || getHud().lowMotion ? 1 : 0;
  let shock = 0;
  let wasBusy = false;
  let wasLocked = false;
  core.rotation.y = 0.6;

  renderer.setAnimationLoop((now) => {
    // The first seconds are busy with loading, and say little about the machine.
    if (now > settled && pacer.frame(now - last)) {
      applyDetail();
      saveDetail(pacer.level);
      resize();
    }
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const hud = getHud();
    const pill = pillOf(hud);
    const still = hud.lowMotion;
    const busy = pill === "ANALYZING" || pill === "EXECUTING";
    const dormant = pill === "OFFLINE" || pill === "CONNECTING";
    const locked = hud.gate !== null;
    const alarm = locked || pill === "ERROR";
    const toward = (rate: number) => 1 - Math.exp(-dt * rate);

    const next = lookOf(hud);
    // The new mood goes through the core as one shell of light.
    if (next !== look) shock = 1;
    look = next;
    const colors = colorsOf(look);
    // Colour is no movement, so with motion off it simply changes.
    const blend = still ? 1 : toward(1.9);
    for (const name of ["main", "accent", "hot", "aura"] as const) shade[name].lerp(colors[name], blend);
    for (const name of ["glow", "spin", "breath", "depth", "flutter", "swell", "wave"] as const) feel[name] += (look[name] - feel[name]) * blend;
    const { main, accent, hot } = shade;
    shared.uPalette.value.set(main.r, accent.r, hot.r, main.g, accent.g, hot.g, main.b, accent.b, hot.b);

    reticle.pulse *= Math.exp(-dt * 3.5);
    shared.uTintMix.value += ((alarm ? 1 : 0) - shared.uTintMix.value) * toward(4);
    shared.uLevel.value += ((still ? 0 : reticle.level) - shared.uLevel.value) * toward(12);
    shared.uVoice.value += ((still ? 0 : reticle.voice) - shared.uVoice.value) * toward(16);
    work += ((busy ? 1 : 0) - work) * toward(3);
    const pace = still ? 0 : locked ? 0.15 : dormant ? 0.35 : busy ? 4.2 : 1;
    rush += (pace - rush) * toward(2.5);
    speed = 0.075 * rush * feel.spin;

    if (still) {
      arrive = 1;
      shared.uBreath.value = 0;
      shared.uWaveGain.value = 0;
      shock = 0;
    } else {
      shared.uTime.value += dt * (0.55 + rush * 0.45) * Math.sqrt(feel.spin);
      if (hud.booted) arrive += (1 - arrive) * toward(2.6);
      breath += dt;
      lungs += dt * feel.breath;
      // The flutter comes in short bursts, like a heart that skips.
      const flutter = feel.flutter * Math.sin(breath * 21) * Math.max(0, Math.sin(breath * 2.3));
      shared.uBreath.value = feel.depth * Math.sin(lungs) + flutter + reticle.pulse * 0.02;
      if (busy !== wasBusy || locked !== wasLocked) shock = 1;
      shock *= Math.exp(-dt * 1.8);
      // Shells of light follow each other while Claude works, and one marks each change of state.
      wave = wave > 1.55 ? 0 : wave + dt * (0.55 + work * 0.75) * feel.wave;
      shared.uWave.value = wave;
      shared.uWaveGain.value = Math.max(work * 0.75, shock * 0.8, feel.swell);
      world.rotation.y += (aim.x * 0.3 - world.rotation.y) * toward(3);
      world.rotation.x += (aim.y * 0.18 - world.rotation.x) * toward(3);
    }
    wasBusy = busy;
    wasLocked = locked;

    core.rotation.y += speed * dt * (1 + (1 - arrive) * 30);
    core.rotation.x = 0.16 + (still ? 0 : Math.sin(breath * 0.13) * 0.09);
    const grown = 0.25 + 0.75 * arrive;
    // The core gathers itself out of a wide cloud when the HUD comes up.
    shared.uSpread.value = 1 + (1 - arrive) * 1.6;
    const strength = (dormant ? 0.5 : 1) * arrive * (locked && !still ? 0.8 + 0.2 * Math.sin(now / 190) : 1);
    shared.uGain.value = strength * (0.85 + work * 0.15 + shared.uVoice.value * 0.25);

    for (const { ring, uniforms, moons, pace: own, radius, tilt, lean } of rings) {
      uniforms.uHead.value += own * rush * feel.spin * dt;
      uniforms.uGain.value = strength * (0.7 + work * 0.5);
      if (!still) ring.rotation.set(tilt + Math.sin(breath * own * 0.5) * 0.1, 0, lean + Math.sin(breath * own * 0.33) * 0.16);
      ring.scale.setScalar(grown + shared.uLevel.value * 0.06);
      for (const { moon, offset } of moons) {
        const a = uniforms.uHead.value - offset * Math.sign(own);
        moon.mesh.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
        moon.uniforms.uOpacity.value = strength * (offset ? 0.6 : 1);
        if (offset) moon.uniforms.uColor.value.lerpColors(shade.main, S_CRIMSON, shared.uTintMix.value);
      }
    }
    const lively = shared.uLevel.value * 0.5 + shared.uVoice.value * 0.35 + reticle.pulse * 0.12;
    aura.uniforms.uOpacity.value = strength * (0.2 * feel.glow + work * 0.07 + lively * 0.2 + shared.uBreath.value);
    heart.uniforms.uOpacity.value = strength * (0.26 + work * 0.14 + lively * 0.4);
    heart.mesh.scale.setScalar((HEART + lively * 0.35) * grown);
    aura.uniforms.uColor.value.lerpColors(shade.aura, S_CRIMSON, shared.uTintMix.value);
    heart.uniforms.uColor.value.lerpColors(shade.hot, S_CRIMSON, shared.uTintMix.value * 0.8);

    renderer.render(scene, camera);
  });

  return () => {
    renderer.setAnimationLoop(null);
    watcher.disconnect();
    removeEventListener("pointermove", onPointer);
    scene.traverse((o) => {
      if (o instanceof THREE.LineSegments || o instanceof THREE.Mesh || o instanceof THREE.Points) o.geometry.dispose();
      if ("material" in o) (o.material as THREE.Material).dispose();
    });
    glow.dispose();
    renderer.dispose();
    canvas.remove();
  };
}

/** E.D.I.T.H.'s core: a volume of light behind the whole HUD, centred on [data-core]. */
export function OrbitalReticle() {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    try {
      return start(host.current!);
    } catch (err) {
      console.error("The core could not start", err);
      setFailed(true);
    }
  }, []);
  return (
    <div ref={host} className="core-canvas fixed inset-0 overflow-hidden" aria-hidden={!failed}>
      {failed && (
        <p className="absolute inset-0 grid place-content-center text-center text-sm text-slate-400">
          The 3D core needs WebGL, which this browser has turned off.
        </p>
      )}
    </div>
  );
}
