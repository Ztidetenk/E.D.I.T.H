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
  scene.add(tilt, bezel, inner, outer, lock, orbit);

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
    scene.traverse((o) => {
      if (o instanceof THREE.LineSegments || o instanceof THREE.Mesh) {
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
