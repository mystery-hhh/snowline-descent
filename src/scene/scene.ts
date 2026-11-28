import * as THREE from 'three';
import { CONFIG, WATER_LEVEL, centerAt, centerSlope, surfaceHeight } from '../config';
import type { Simulation } from '../game/simulation';
import { createCourse } from './course';
import { createRider } from './rider';
import { createEnvironment } from './environment';
import { SnowParticles } from './particles';

const wrapLerp = (a: number, b: number, t: number) => {
  let difference = b - a;
  while (difference > Math.PI) difference -= Math.PI * 2;
  while (difference < -Math.PI) difference += Math.PI * 2;
  return a + difference * t;
};

export class SnowScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, 1, 0.1, 7200);
  readonly mobile: boolean;
  reducedMotion = false;
  private rider = createRider();
  private course: ReturnType<typeof createCourse>;
  private environment: ReturnType<typeof createEnvironment>;
  private particles: SnowParticles;
  private sun = new THREE.DirectionalLight(CONFIG.lighting.sunColor, CONFIG.lighting.sunIntensity);
  private fill = new THREE.DirectionalLight('#a6ceef', 0.22);
  private sunDirection = new THREE.Vector3(...CONFIG.lighting.sunDirection).normalize();
  private reflection: THREE.WebGLRenderTarget;
  private camPosition = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private desired = new THREE.Vector3();
  private look = new THREE.Vector3();
  private tangent = new THREE.Vector3();
  private riderPosition = new THREE.Vector3();
  private lastRider = new THREE.Vector3();
  private heading = 0;
  private elapsed = 0;
  private shake = 0;
  private eventCursor = 0;
  private observer: ResizeObserver;
  private disposed = false;
  private frame = { speed: 0, grounded: true, stage: 0, segment: 'snow' };

  constructor(private host: HTMLElement, onError: (message: string) => void) {
    this.mobile = matchMedia('(pointer: coarse)').matches || innerWidth < 760;
    const quality = this.mobile ? CONFIG.quality.mobile : CONFIG.quality.desktop;
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      throw new Error(CONFIG.text.webglError);
    }
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, quality.dpr));
    this.renderer.shadowMap.enabled = quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = CONFIG.lighting.exposure;
    this.renderer.domElement.setAttribute('aria-label', '白松速降三维赛道');
    this.host.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(CONFIG.colors.skyBottom);
    this.scene.fog = new THREE.Fog(CONFIG.colors.fog, 180, 3100);
    this.scene.add(new THREE.HemisphereLight(
      CONFIG.lighting.skyColor, CONFIG.lighting.bounceColor, CONFIG.lighting.ambientIntensity,
    ));
    this.scene.add(this.fill);
    this.fill.position.set(60, 40, -60);
    this.scene.add(this.fill.target);
    this.sun.castShadow = quality.shadows;
    this.sun.shadow.mapSize.set(quality.shadowSize, quality.shadowSize);
    Object.assign(this.sun.shadow.camera, { left: -64, right: 64, top: 70, bottom: -54, near: 1, far: 320 });
    this.sun.shadow.bias = -0.00012;
    this.sun.shadow.normalBias = 0.035;
    this.scene.add(this.sun, this.sun.target);

    this.course = createCourse(this.scene, this.mobile);
    this.environment = createEnvironment(this.scene);
    const skyEnvironment = new THREE.Scene();
    skyEnvironment.add(this.environment.sky.clone());
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.reflection = pmrem.fromScene(skyEnvironment, 0.04, 1, 7200);
    this.scene.environment = this.reflection.texture;
    this.scene.environmentIntensity = 0.18;
    pmrem.dispose();
    this.particles = new SnowParticles(this.scene, this.mobile);
    this.scene.add(this.rider.group);

    const lost = (event: Event) => { event.preventDefault(); onError(CONFIG.text.contextLost); };
    this.renderer.domElement.addEventListener('webglcontextlost', lost);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
  }

  private resize() {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  reset(sim: Simulation) {
    const s = sim.state;
    this.particles.reset();
    this.shake = 0;
    this.elapsed = 0;
    this.eventCursor = s.events.length;
    this.heading = -Math.atan2(s.vx, Math.max(1, s.speed));
    this.riderPosition.set(s.x, s.y, -s.s);
    this.lastRider.copy(this.riderPosition);
    const tangent = this.pathTangent(0);
    this.camPosition.set(s.x - tangent.x * 10, s.y + CONFIG.camera.height, -s.s - tangent.z * 10);
    this.camLook.set(centerAt(22), surfaceHeight(22, centerAt(22)) + 1.2, -22);
    this.camera.position.copy(this.camPosition);
    this.camera.lookAt(this.camLook);
    this.rider.group.position.set(s.x, s.y + 0.04, -s.s);
  }

  private pathTangent(s: number) {
    const slope = centerSlope(s);
    const length = Math.hypot(slope, 1);
    return this.tangent.set(slope / length, 0, -1 / length);
  }

  /** The chase camera follows the racing line, not world north: wide bends read as bends. */
  render(sim: Simulation, dt: number) {
    if (this.disposed) return;
    const state = sim.state;
    const alpha = sim.alpha;
    this.elapsed += dt;
    const x = THREE.MathUtils.lerp(sim.previous.x, state.x, alpha);
    const y = THREE.MathUtils.lerp(sim.previous.y, state.y, alpha);
    const travelled = THREE.MathUtils.lerp(sim.previous.s, state.s, alpha);
    const z = -travelled;
    const water = state.segment === 'water';
    const finalAir = state.segment === 'finalAir';
    this.rider.group.visible = true;
    const bob = water ? Math.sin(this.elapsed * 4.2) * 0.05 : 0;
    this.riderPosition.set(x, y + bob, z);

    const travelYaw = state.speed > 1.5 ? -Math.atan2(state.vx, Math.max(1, state.speed)) : this.heading;
    this.heading = wrapLerp(this.heading, travelYaw, 1 - Math.exp(-9 * dt));
    this.rider.group.position.set(x, y + bob + 0.04, z);
    this.rider.group.rotation.y = this.heading;
    this.rider.animate(
      state.vx / (water ? CONFIG.water.turnSpeed : CONFIG.physics.turnSpeed),
      !state.grounded && !water,
      state.landing,
      state.time,
      state.grab,
      state.flipProgress,
    );

    this.sun.target.position.set(x, surfaceHeight(state.s + 26, x), z - 26);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDirection, 180);
    this.sun.target.updateMatrixWorld();
    this.fill.position.set(x + 60, y + 40, z - 60);
    this.fill.target.position.set(x, y, z);
    this.fill.target.updateMatrixWorld();

    this.updateCamera(state, dt, travelled, water, finalAir);
    this.course.startArch.visible = state.phase !== 'ready' && state.phase !== 'results';
    this.course.update(state, this.elapsed);
    this.environment.update(x, y, z);
    this.particles.update(state, dt, this.reducedMotion);

    if (state.events.length < this.eventCursor) this.eventCursor = 0;
    for (const event of state.events.slice(this.eventCursor)) {
      if (event.kind === 'land') this.shake = Math.min(0.7, this.shake + 0.28);
      if (event.kind === 'mistake') this.shake = Math.min(1, this.shake + 0.55);
      if (event.kind === 'water') this.shake = Math.min(0.8, this.shake + 0.32);
    }
    this.eventCursor = state.events.length;
    const shake = this.reducedMotion ? 0 : this.shake;
    this.camera.position.x += (Math.random() - 0.5) * shake * 0.28;
    this.camera.position.y += (Math.random() - 0.5) * shake * 0.22;
    this.camera.rotateZ(-state.vx / 40 * 0.02 * (this.reducedMotion ? 0 : 1));
    this.shake = Math.max(0, this.shake - dt * 3);

    this.renderer.render(this.scene, this.camera);
    this.frame = { speed: state.speed, grounded: state.grounded, stage: state.stage, segment: state.segment };
  }

  private updateCamera(
    state: Simulation['state'], dt: number, travelled: number, water: boolean, finalAir: boolean,
  ) {
    const ready = state.phase === 'ready';
    const results = state.phase === 'results';
    if (ready || results) {
      if (ready) {
        const tangent = this.pathTangent(0);
        const drift = Math.sin(this.elapsed * 0.22) * 0.8;
        this.desired.set(
          this.riderPosition.x - tangent.x * 10 + drift,
          this.riderPosition.y + CONFIG.camera.height,
          this.riderPosition.z - tangent.z * 10,
        );
        const lookS = 22;
        this.camLook.set(centerAt(lookS), surfaceHeight(lookS, centerAt(lookS)) + 1.2, -lookS);
      } else {
        this.desired.set(this.riderPosition.x + 20, this.riderPosition.y + 11, this.riderPosition.z + 30);
        this.camLook.set(this.riderPosition.x, this.riderPosition.y + 0.9, this.riderPosition.z);
      }
      this.camPosition.lerp(this.desired, 1 - Math.exp(-2.2 * dt));
      this.look.lerp(this.camLook, 1 - Math.exp(-2.6 * dt));
      this.camera.position.copy(this.camPosition);
      this.camera.lookAt(this.look);
      const fov = CONFIG.camera.fov;
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 3);
      this.camera.updateProjectionMatrix();
      return;
    }

    const speed = state.speed;
    const ratio = Math.min(1, speed / 46);
    const tangent = this.pathTangent(travelled);
    const baseDistance = water ? CONFIG.camera.waterDistance : CONFIG.camera.distance;
    const distance = baseDistance + (water ? 0 : ratio * 1.7) + (!state.grounded && !water ? 1.1 : 0) + (finalAir ? CONFIG.camera.finalPullback : 0);
    const height = (water ? CONFIG.camera.waterHeight : CONFIG.camera.height) + (water ? 0 : ratio * 0.5) + (finalAir ? 1.1 : 0);
    this.desired.set(
      this.riderPosition.x - tangent.x * distance,
      this.riderPosition.y + height,
      this.riderPosition.z - tangent.z * distance,
    );
    const cameraS = THREE.MathUtils.clamp(-this.desired.z, -60, CONFIG.course.length + 60);
    this.desired.y = Math.max(this.desired.y, surfaceHeight(cameraS, this.desired.x) + 2.3);
    this.camPosition.lerp(this.desired, 1 - Math.exp(-CONFIG.camera.follow * dt));

    const ahead = water ? 14 : finalAir ? 20 : CONFIG.camera.lookAhead + ratio * 10;
    const lookS = travelled + ahead;
    const centerU = centerAt(lookS);
    const lookX = THREE.MathUtils.lerp(centerU, this.riderPosition.x + tangent.x * ahead, 0.36);
    let lookY = this.riderPosition.y + (water ? 1.1 : 1.6);
    if (water) lookY = Math.max(lookY, WATER_LEVEL + 1.2);
    else {
      const forwardSurface = surfaceHeight(Math.min(lookS, CONFIG.course.length), lookX) + 1.9;
      if (!finalAir) lookY = THREE.MathUtils.lerp(lookY, forwardSurface, 0.5);
      lookY = Math.max(lookY, forwardSurface);
    }
    if (finalAir) lookY = Math.min(lookY, this.riderPosition.y + 1.0);
    this.look.lerp(new THREE.Vector3(lookX, lookY, -lookS), 1 - Math.exp(-CONFIG.camera.follow * 1.15 * dt));

    this.camera.position.copy(this.camPosition);
    this.camera.lookAt(this.look);
    const fov = CONFIG.camera.fov + (this.reducedMotion ? 0 : ratio * CONFIG.camera.speedFov) + (water ? 3 : 0);
    this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 3.5);
    this.camera.updateProjectionMatrix();
  }

  diagnostics() {
    return {
      mobile: this.mobile,
      dpr: this.renderer.getPixelRatio(),
      camera: this.camera.position.toArray(),
      cameraTarget: this.look.toArray(),
      fov: this.camera.fov,
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      lighting: {
        sunDirection: this.sunDirection.toArray(),
        shadows: this.renderer.shadowMap.enabled,
        shadowMapSize: this.sun.shadow.mapSize.toArray(),
        exposure: this.renderer.toneMappingExposure,
      },
      particles: this.particles.diagnostics(),
      course: this.course.diagnostics(),
      rider: {
        model: 'orange-tabby',
        visible: this.rider.group.visible,
        ears: ['cat-ear-left', 'cat-ear-right'].map(name => {
          const ear = this.rider.group.getObjectByName(name)!;
          const world = ear.getWorldPosition(new THREE.Vector3());
          return { name, world: world.toArray(), screen: world.project(this.camera).toArray() };
        }),
      },
      frame: this.frame,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.observer.disconnect();
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    this.scene.traverse(object => {
      const m = object as THREE.Mesh;
      if (m.geometry) geometries.add(m.geometry);
      if (m.material) for (const mat of Array.isArray(m.material) ? m.material : [m.material]) materials.add(mat);
    });
    materials.forEach(mat => {
      for (const value of Object.values(mat)) if (value instanceof THREE.Texture) textures.add(value);
      mat.dispose();
    });
    geometries.forEach(geometry => geometry.dispose());
    textures.forEach(texture => texture.dispose());
    this.reflection.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
