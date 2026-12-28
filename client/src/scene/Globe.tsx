import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { mesh } from "topojson-client";
import type { Topology } from "topojson-specification";
import land from "world-atlas/land-110m.json";
import { getHud, pillOf, reticle } from "../lib/store";

const ICE = new THREE.Color("#38bdf8");
const OPTIC = new THREE.Color("#f0f9ff");
const CRIMSON = new THREE.Color("#ef4444");
const DORMANT = new THREE.Color("#4b6479");

type Pair = [number, number, number];

function onSphere(lon: number, lat: number, r = 1): Pair {
  const phi = THREE.MathUtils.degToRad(lat);
  const lam = THREE.MathUtils.degToRad(lon);
  return [r * Math.cos(phi) * Math.sin(lam), r * Math.sin(phi), r * Math.cos(phi) * Math.cos(lam)];
}

function segments(points: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  return g;
}

function graticule() {
  const p: number[] = [];
  for (let lon = -180; lon < 180; lon += 15)
    for (let lat = -75; lat < 75; lat += 5) p.push(...onSphere(lon, lat), ...onSphere(lon, lat + 5));
  for (let lat = -75; lat <= 75; lat += 15)
    for (let lon = -180; lon < 180; lon += 5) p.push(...onSphere(lon, lat), ...onSphere(lon + 5, lat));
  return segments(p);
}

function coastlines() {
  const topo = land as unknown as Topology;
  const p: number[] = [];
  for (const line of mesh(topo).coordinates)
    for (let i = 1; i < line.length; i++)
      p.push(...onSphere(line[i - 1][0], line[i - 1][1], 1.004), ...onSphere(line[i][0], line[i][1], 1.004));
  return segments(p);
}

/** Radial tick marks, like the bezel of a scope. */
function ticks(count: number, inner: number, short: number, long: number, every: number) {
  const p: number[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const outer = i % every === 0 ? long : short;
    p.push(Math.cos(a) * inner, Math.sin(a) * inner, 0, Math.cos(a) * outer, Math.sin(a) * outer, 0);
  }
  return segments(p);
}

function arcs(radius: number, spans: [number, number][]) {
  const p: number[] = [];
  for (const [from, to] of spans)
    for (let d = from; d < to; d += 2) {
      const a = THREE.MathUtils.degToRad(d);
      const b = THREE.MathUtils.degToRad(Math.min(d + 2, to));
      p.push(Math.cos(a) * radius, Math.sin(a) * radius, 0, Math.cos(b) * radius, Math.sin(b) * radius, 0);
    }
  return segments(p);
}

/** Four corner brackets that close in on the globe when a run starts. */
function brackets(size: number, arm: number) {
  const p: number[] = [];
  for (const x of [-1, 1])
    for (const y of [-1, 1]) {
      const cx = x * size;
      const cy = y * size;
      p.push(cx, cy, 0, cx - x * arm, cy, 0, cx, cy, 0, cx, cy - y * arm, 0);
    }
  return segments(p);
}

/** A comet: a bright head with a tail that fades out behind it along the orbit. */
function comet(radius: number, tail: number) {
  const p: number[] = [];
  const fade: number[] = [];
  const steps = 48;
  for (let i = 0; i < steps; i++)
    for (const k of [i, i + 1]) {
      const a = THREE.MathUtils.degToRad((k / steps) * tail);
      p.push(Math.cos(a) * radius, Math.sin(a) * radius, 0);
      const c = (k / steps) ** 2;
      fade.push(c, c, c);
    }
  const g = segments(p);
  g.setAttribute("color", new THREE.Float32BufferAttribute(fade, 3));
  return g;
}

/** A signal hopping between two random places on the globe. */
const HOP_STEPS = 40;
function hop() {
  const place = () =>
    new THREE.Vector3(...onSphere(Math.random() * 360, THREE.MathUtils.randFloat(-55, 65))).normalize();
  const from = place();
  let to = place();
  while (from.angleTo(to) < 0.5 || from.angleTo(to) > 2) to = place();
  const angle = from.angleTo(to);
  const at = (t: number) =>
    from
      .clone()
      .multiplyScalar(Math.sin((1 - t) * angle))
      .add(to.clone().multiplyScalar(Math.sin(t * angle)))
      .divideScalar(Math.sin(angle))
      .multiplyScalar(1.01 + Math.sin(t * Math.PI) * angle * 0.16);
  const p: number[] = [];
  for (let i = 0; i < HOP_STEPS; i++) p.push(...at(i / HOP_STEPS), ...at((i + 1) / HOP_STEPS));
  return p;
}

function dust(count: number) {
  const p: number[] = [];
  for (let i = 0; i < count; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(THREE.MathUtils.randFloat(1.25, 3.4));
    p.push(v.x, v.y, v.z);
  }
  return segments(p);
}

function start(host: HTMLElement): () => void {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  const tint = ICE.clone();
  const materials: { mat: THREE.LineBasicMaterial; base: number }[] = [];
  const line = (geo: THREE.BufferGeometry, opacity: number, depthTest = true) => {
    const mat = new THREE.LineBasicMaterial({ transparent: true, opacity, depthTest, depthWrite: false });
    mat.color = tint; // shared, so one lerp recolours the whole reticle
    materials.push({ mat, base: opacity });
    return new THREE.LineSegments(geo, mat);
  };

  const globe = new THREE.Group();
  const grid = graticule();
  const coast = coastlines();
  // An invisible solid sphere hides the far side; a faint second pass shows it through.
  const occluder = new THREE.Mesh(
    new THREE.SphereGeometry(0.995, 48, 32),
    new THREE.MeshBasicMaterial({ colorWrite: false }),
  );
  occluder.renderOrder = -1;
  globe.add(occluder, line(grid, 0.26), line(coast, 0.95), line(grid, 0.05, false), line(coast, 0.13, false));
  const tilt = new THREE.Group();
  tilt.rotation.set(0.32, 0, 0.22);
  tilt.add(globe);

  const bezel = line(ticks(180, 1.3, 1.325, 1.36, 15), 0.6);
  const inner = line(arcs(1.2, [[8, 82], [98, 172], [188, 262], [278, 352]]), 0.75);
  const outer = line(arcs(1.46, [[20, 70], [140, 160], [200, 250], [320, 340]]), 0.5);
  const lock = line(brackets(1.32, 0.16), 0.9);
  const orbit = line(arcs(1.12, [[0, 360]]), 0.35);
  orbit.rotation.set(1.25, 0.35, 0);

  const headDot = new THREE.PointsMaterial({ size: 0.045, transparent: true, depthWrite: false, color: OPTIC });
  const comets = [
    { radius: 1.12, tail: 100, turn: [1.25, 0.35], pace: 1.1 },
    { radius: 1.18, tail: 80, turn: [1.75, -0.7], pace: -0.8 },
    { radius: 1.4, tail: 60, turn: [1.45, 0.95], pace: 0.55 },
  ].map(({ radius, tail, turn, pace }) => {
    const trail = line(comet(radius, tail), 1);
    const end = THREE.MathUtils.degToRad(tail);
    const head = new THREE.Points(segments([Math.cos(end) * radius, Math.sin(end) * radius, 0]), headDot);
    trail.add(head);
    trail.material.vertexColors = true;
    trail.material.blending = THREE.AdditiveBlending;
    const plane = new THREE.Group();
    plane.rotation.set(turn[0], turn[1], 0);
    plane.add(trail);
    // The tail trails behind the head whichever way it flies.
    if (pace < 0) trail.scale.y = -1;
    scene.add(plane);
    return { trail, pace };
  });

  const beam = line(arcs(1, [[0, 360]]), 0.8);
  beam.rotation.x = Math.PI / 2;
  tilt.add(beam);
  const waves = [0, 1].map(() => ({ ring: line(arcs(1.05, [[0, 360]]), 0), age: 9 }));
  const hops = Array.from({ length: 10 }, () => {
    const geo = segments(new Array(HOP_STEPS * 6).fill(0));
    const trace = line(geo, 0.95);
    trace.frustumCulled = false; // its points move, so the cached bounds would be wrong
    trace.visible = false;
    globe.add(trace);
    return { trace, geo, age: 9 };
  });
  const motes = new THREE.PointsMaterial({ size: 0.018, transparent: true, opacity: 0.55, depthWrite: false });
  motes.color = tint;
  const cloud = new THREE.Points(dust(700), motes);
  const world = new THREE.Group();
  world.add(tilt, bezel, inner, outer, lock, orbit, ...waves.map((w) => w.ring), ...scene.children.slice());
  scene.add(world, cloud);

  const aim = { x: 0, y: 0 };
  const onPointer = (e: PointerEvent) => {
    aim.x = e.clientX / innerWidth - 0.5;
    aim.y = e.clientY / innerHeight - 0.5;
  };
  addEventListener("pointermove", onPointer, { passive: true });
  const baseOf = (l: THREE.LineSegments) => materials.find((m) => m.mat === l.material)!;

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    // Keep the 1.55-unit reticle inside whichever side is shorter.
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    camera.position.z = 1.6 / (half * Math.min(1, camera.aspect));
    camera.updateProjectionMatrix();
  };
  const watcher = new ResizeObserver(resize);
  watcher.observe(host);
  resize();

  let last = performance.now();
  let level = 0;
  let speed = 0.1;
  let grip = 1;
  let arrive = still.matches ? 1 : 0;
  let clock = 0;
  let nextHop = 0;
  let wasBusy = false;
  let wasLocked = false;
  let wasBooted = false;
  const shock = () => {
    const free = waves.reduce((a, b) => (a.age > b.age ? a : b));
    free.age = 0;
  };
  globe.rotation.y = -0.3;

  renderer.setAnimationLoop((now) => {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const hud = getHud();
    const pill = pillOf(hud);
    const busy = pill === "ANALYZING" || pill === "EXECUTING";
    const dormant = pill === "OFFLINE" || pill === "CONNECTING";
    const ease = 1 - Math.exp(-dt * 6);

    reticle.pulse *= Math.exp(-dt * 3.5);
    level += (reticle.level - level) * (1 - Math.exp(-dt * 14));
    const target = hud.gate ? CRIMSON : dormant ? DORMANT : pill === "EXECUTING" ? OPTIC : ICE;
    tint.lerp(target, ease);

    const wanted = hud.gate || still.matches ? 0 : dormant ? 0.03 : busy ? 0.55 : 0.1;
    speed += (wanted - speed) * ease;
    globe.rotation.y += speed * dt;
    inner.rotation.z -= speed * 1.6 * dt;
    outer.rotation.z += speed * 1.1 * dt;
    bezel.rotation.z += speed * 0.25 * dt;
    orbit.rotation.z += speed * 0.5 * dt;

    clock += dt;
    if (!still.matches) {
      // Arrival: the globe spins up from a point as the panels deploy.
      if (hud.booted) arrive += (1 - arrive) * (1 - Math.exp(-dt * 3.2));
      world.scale.setScalar(Math.max(0.001, arrive));
      globe.rotation.y += (1 - arrive) * 6 * dt;
      if (hud.booted !== wasBooted || busy !== wasBusy || !!hud.gate !== wasLocked) shock();
      wasBooted = hud.booted;
      wasBusy = busy;
      wasLocked = !!hud.gate;

      world.rotation.y += (aim.x * 0.35 - world.rotation.y) * (1 - Math.exp(-dt * 4));
      world.rotation.x += (aim.y * 0.25 - world.rotation.x) * (1 - Math.exp(-dt * 4));
      cloud.rotation.y += (0.02 + speed * 0.08) * dt;

      const rush = hud.gate ? 0 : dormant ? 0.35 : busy ? 2.6 : 1;
      for (const { trail, pace } of comets) trail.rotation.z += pace * rush * dt;

      const lat = Math.sin(clock * (busy ? 2 : 0.7));
      beam.position.y = lat;
      beam.scale.setScalar(Math.max(0.001, Math.sqrt(1 - lat * lat) * 1.008));

      if (!hud.gate && !dormant && clock > nextHop) {
        nextHop = clock + (busy ? 0.16 : 1.1) * (0.6 + Math.random() * 0.8);
        const idle = hops.find((h) => h.age > 1.6);
        if (idle) {
          idle.age = 0;
          const position = idle.geo.getAttribute("position") as THREE.BufferAttribute;
          position.set(hop());
          position.needsUpdate = true;
        }
      }
    }
    for (const h of hops) {
      h.age += dt;
      h.trace.visible = h.age < 1.6;
      // The front runs ahead, then the back catches up.
      const front = Math.min(1, h.age / 0.7);
      const back = Math.min(1, Math.max(0, (h.age - 0.6) / 0.9));
      const first = Math.floor(back * HOP_STEPS);
      h.geo.setDrawRange(first * 2, Math.max(0, Math.ceil(front * HOP_STEPS) - first) * 2);
    }
    for (const w of waves) {
      w.age += dt;
      const t = Math.min(1, w.age / 1.1);
      w.ring.scale.setScalar(1 + (1 - (1 - t) ** 3) * 0.75);
      baseOf(w.ring).base = still.matches ? 0 : (1 - t) ** 2;
    }
    beam.visible = !still.matches && !dormant;
    for (const { trail } of comets) trail.visible = !still.matches;
    motes.opacity = dormant ? 0.25 : 0.55;

    grip += ((busy || hud.gate ? 0.9 : 1) - grip) * ease;
    lock.scale.setScalar(grip);
    const swell = still.matches ? 0 : level * 0.12 + reticle.pulse * 0.035;
    inner.scale.setScalar(1 + swell);
    bezel.scale.setScalar(1 + swell * 0.6);
    const alarm = hud.gate && !still.matches ? 0.75 + 0.35 * Math.sin(now / 160) : 1;
    const talk = pill === "SPEAKING" && !still.matches ? 0.25 + 0.25 * Math.sin(now / 90) : 0;
    const glow = (dormant ? 0.8 : 0.88) + reticle.pulse * 0.35 + level * 0.3 + talk * 0.4;
    for (const { mat, base } of materials) mat.opacity = Math.min(1, base * glow * alarm);

    renderer.render(scene, camera);
  });

  return () => {
    renderer.setAnimationLoop(null);
    watcher.disconnect();
    removeEventListener("pointermove", onPointer);
    scene.traverse((o) => {
      if (o instanceof THREE.LineSegments || o instanceof THREE.Mesh || o instanceof THREE.Points) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    renderer.dispose();
    renderer.domElement.remove();
  };
}

export function Globe() {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    try {
      return start(host.current!);
    } catch (err) {
      console.error("Globe could not start", err);
      setFailed(true);
    }
  }, []);
  return (
    <div ref={host} className="absolute inset-x-0 top-0 bottom-28 overflow-hidden" aria-hidden={!failed}>
      {failed && (
        <p className="absolute inset-0 grid place-content-center text-center text-ice-soft">
          The 3D globe needs WebGL, which this browser has turned off.
        </p>
      )}
    </div>
  );
}
