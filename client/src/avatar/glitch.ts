import * as THREE from "three";

/** Seconds that a glitch lasts. */
const LENGTH = 0.55;

/**
 * A short digital glitch: the colours of the picture come apart and thin strips of it slip sideways. It works on the
 * finished picture, so it costs nothing while it does not play.
 */
export class Glitch {
  #left = 0;
  #strength = 0;
  #picture: THREE.FramebufferTexture | null = null;
  readonly #size = new THREE.Vector2();
  readonly #scene = new THREE.Scene();
  readonly #camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly #material = new THREE.ShaderMaterial({
    uniforms: { picture: { value: null }, amount: { value: 0 }, seed: { value: 0 } },
    vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `
      uniform sampler2D picture; uniform float amount; uniform float seed; varying vec2 at;
      float chance(float n) { return fract(sin(n * 91.3458 + seed * 17.13) * 47453.5453); }
      void main() {
        float strip = floor(at.y * 46.0);
        float slip = (chance(strip) - 0.5) * step(0.8, chance(strip + 7.0)) * 0.09 * amount;
        vec2 p = vec2(at.x + slip, at.y);
        vec2 apart = vec2(0.011 * amount * (0.6 + chance(3.0)), 0.0);
        vec4 red = texture2D(picture, p + apart);
        vec4 mid = texture2D(picture, p);
        vec4 blue = texture2D(picture, p - apart);
        gl_FragColor = vec4(red.r, mid.g, blue.b, max(mid.a, max(red.a, blue.a)));
      }`,
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  readonly #sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.#material);

  constructor() {
    this.#sheet.frustumCulled = false;
    this.#scene.add(this.#sheet);
  }

  /** Starts one, or ends the one that plays if `strength` is 0. */
  play(strength: number) {
    this.#left = strength > 0 ? LENGTH : 0;
    this.#strength = strength;
  }

  /** Call it right after the picture was drawn. */
  draw(renderer: THREE.WebGLRenderer, dt: number) {
    if (this.#left <= 0) return;
    this.#left -= dt;
    const { uniforms } = this.#material;
    uniforms.amount!.value = this.#strength * Math.max(0, this.#left / LENGTH);
    // The strips change about 20 times per second at any frame rate.
    uniforms.seed!.value = Math.floor(this.#left * 20);
    renderer.getDrawingBufferSize(this.#size);
    if (this.#picture?.image.width !== this.#size.x || this.#picture.image.height !== this.#size.y) {
      this.#picture?.dispose();
      this.#picture = new THREE.FramebufferTexture(this.#size.x, this.#size.y);
      uniforms.picture!.value = this.#picture;
    }
    renderer.copyFramebufferToTexture(this.#picture);
    renderer.render(this.#scene, this.#camera);
  }

  dispose() {
    this.#picture?.dispose();
    this.#material.dispose();
    this.#sheet.geometry.dispose();
  }
}
