import * as THREE from 'three';
import { CONFIG, surfaceHeight } from '../config';
import type { RunState } from '../game/rules';
import { seeded } from './util';

function pointMaterial(size: number, opacity: number) {
  const material = new THREE.PointsMaterial({
    color: '#ffffff', size, transparent: true, opacity, depthWrite: false, sizeAttenuation: true,
  });
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      diffuseColor.a *= 1.0 - smoothstep(0.08, 0.5, length(gl_PointCoord - vec2(0.5)));
      #include <opaque_fragment>
    `);
  };
  return material;
}

export class SnowParticles {
  private snow: THREE.Points;
  private spray: THREE.Points;
  private glints: THREE.Points;
  private glintPositions: Float32Array;
  private glintColors: Float32Array;
  private glintSeeds: Float32Array;
  private glintTimer = 0;
  private positions: Float32Array;
  private flakes: Float32Array;
  private lives: Float32Array;
  private velocities: Float32Array;
  private random = seeded(885);
  private cursor = 0;
  private budget = 0;
  private eventCursor = 0;
  private time = 0;
  private tracks: THREE.InstancedMesh;
  private trackCursor = 0;
  private lastTrack: { x: number; s: number } | null = null;
  private dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene, mobile: boolean) {
    const quality = mobile ? CONFIG.quality.mobile : CONFIG.quality.desktop;
    this.flakes = new Float32Array(quality.snow * 3);
    for (let i = 0; i < this.flakes.length; i++) this.flakes[i] = this.random();
    const snowGeometry = new THREE.BufferGeometry();
    snowGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.flakes.length), 3));
    this.snow = new THREE.Points(snowGeometry, pointMaterial(0.075, 0.62));
    this.snow.frustumCulled = false;
    scene.add(this.snow);

    this.positions = new Float32Array(quality.spray * 3).fill(-10000);
    this.lives = new Float32Array(quality.spray);
    this.velocities = new Float32Array(quality.spray * 3);
    const sprayGeometry = new THREE.BufferGeometry();
    sprayGeometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.spray = new THREE.Points(sprayGeometry, pointMaterial(0.13, 0.7));
    this.spray.frustumCulled = false;
    scene.add(this.spray);

    // Sunlit crystals scattered across the surface: the glance of light that sells snow.
    const glintCount = mobile ? 60 : 120;
    this.glintSeeds = new Float32Array(glintCount * 3);
    for (let i = 0; i < this.glintSeeds.length; i++) this.glintSeeds[i] = this.random();
    this.glintPositions = new Float32Array(glintCount * 3).fill(-10000);
    this.glintColors = new Float32Array(glintCount * 3);
    const glintGeometry = new THREE.BufferGeometry();
    glintGeometry.setAttribute('position', new THREE.BufferAttribute(this.glintPositions, 3));
    glintGeometry.setAttribute('color', new THREE.BufferAttribute(this.glintColors, 3));
    const glintMaterial = pointMaterial(0.085, 0.65);
    glintMaterial.vertexColors = true;
    glintMaterial.blending = THREE.AdditiveBlending;
    this.glints = new THREE.Points(glintGeometry, glintMaterial);
    this.glints.frustumCulled = false;
    scene.add(this.glints);

    this.tracks = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.3, 1),
      new THREE.MeshBasicMaterial({ color: CONFIG.colors.snowShade, transparent: true, opacity: 0.4, depthWrite: false }),
      460,
    );
    this.tracks.frustumCulled = false;
    scene.add(this.tracks);
    this.reset();
  }

  reset() {
    this.positions.fill(-10000);
    this.lives.fill(0);
    this.cursor = 0;
    this.eventCursor = 0;
    this.budget = 0;
    this.trackCursor = 0;
    this.lastTrack = null;
    this.time = 0;
    this.glintTimer = 0;
    this.glintPositions.fill(-10000);
    (this.glints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.dummy.position.set(0, -10000, 0);
    this.dummy.scale.set(0, 0, 0);
    this.dummy.updateMatrix();
    for (let i = 0; i < this.tracks.count; i++) this.tracks.setMatrixAt(i, this.dummy.matrix);
    this.tracks.instanceMatrix.needsUpdate = true;
  }

  private emit(state: RunState, count: number, burst: boolean) {
    for (let n = 0; n < count; n++) {
      const i = this.cursor++ % this.lives.length;
      const j = i * 3;
      this.lives[i] = 0.3 + this.random() * 0.6;
      this.positions[j] = state.x + (this.random() - 0.5) * 0.9;
      this.positions[j + 1] = state.y + 0.12;
      this.positions[j + 2] = -state.s + 0.3;
      this.velocities[j] = (this.random() - 0.5) * (burst ? 7 : 3) - state.vx * 0.4;
      this.velocities[j + 1] = this.random() * (burst ? 4 : 2.2);
      this.velocities[j + 2] = 2 + this.random() * 3;
    }
  }

  update(state: RunState, dt: number, reduced: boolean) {
    if (state.phase === 'paused') return;
    const active = state.phase === 'running';
    this.time += dt;
    const snowPosition = this.snow.geometry.attributes.position as THREE.BufferAttribute;
    const drift = reduced ? 0.25 : 0.5;
    for (let i = 0; i < this.flakes.length / 3; i++) {
      const j = i * 3;
      snowPosition.setXYZ(
        i,
        state.x + (this.flakes[j] * 58 - 29) + Math.sin(this.time * 0.24 + i) * 0.8,
        state.y + (((this.flakes[j + 1] * 26 - this.time * drift) % 26) + 26) % 26 - 3,
        -state.s - this.flakes[j + 2] * 84 + 12,
      );
    }
    snowPosition.needsUpdate = true;

    this.glintTimer += dt;
    if (this.glintTimer > 0.05) {
      this.glintTimer = 0;
      const positions = this.glints.geometry.attributes.position as THREE.BufferAttribute;
      const colors = this.glints.geometry.attributes.color as THREE.BufferAttribute;
      for (let i = 0; i < this.glintSeeds.length / 3; i++) {
        const a = this.glintSeeds[i * 3];
        const b = this.glintSeeds[i * 3 + 1];
        const offset = this.glintSeeds[i * 3 + 2];
        const s = Math.min(CONFIG.course.length, Math.max(0, state.s + 5 + offset * 56));
        const x = state.x + (a - 0.5) * 46;
        positions.setXYZ(i, x, surfaceHeight(s, x) + 0.05, -s);
        const twinkle = Math.pow(Math.max(0, Math.sin(this.time * (1.4 + b * 1.6) + a * 42)), 7);
        const light = 0.12 + twinkle * 0.88;
        colors.setXYZ(i, light, light * 0.95, light * 0.82);
      }
      positions.needsUpdate = true;
      colors.needsUpdate = true;
    }

    if (state.events.length < this.eventCursor) this.eventCursor = 0;
    for (const event of state.events.slice(this.eventCursor)) {
      if (event.kind === 'land' || event.kind === 'mistake' || event.kind === 'water') {
        this.emit(state, reduced ? 16 : (event.kind === 'water' ? 52 : 34), true);
      }
      if (event.kind === 'gate' || event.kind === 'ramp' || event.kind === 'crystal') {
        this.emit(state, reduced ? 6 : 12, true);
      }
    }
    this.eventCursor = state.events.length;

    if (active && state.grounded && state.segment === 'snow') {
      this.budget += dt * (5 + Math.abs(state.vx) * 3) * (reduced ? 0.5 : 1);
      const count = Math.floor(this.budget);
      this.budget -= count;
      this.emit(state, count, false);
      if (!this.lastTrack) this.lastTrack = { x: state.x, s: state.s };
      const distance = Math.hypot(state.x - this.lastTrack.x, state.s - this.lastTrack.s);
      if (distance > 0.8) {
        const x = (state.x + this.lastTrack.x) / 2;
        const s = (state.s + this.lastTrack.s) / 2;
        this.dummy.position.set(x, surfaceHeight(s, x) + 0.028, -s);
        this.dummy.rotation.set(-Math.PI / 2, 0, Math.atan2(state.x - this.lastTrack.x, state.s - this.lastTrack.s));
        this.dummy.scale.set(1, distance + 0.08, 1);
        this.dummy.updateMatrix();
        this.tracks.setMatrixAt(this.trackCursor++ % this.tracks.count, this.dummy.matrix);
        this.tracks.instanceMatrix.needsUpdate = true;
        this.lastTrack = { x: state.x, s: state.s };
      }
    } else if (active && state.segment === 'water') {
      this.budget += dt * 22;
      const count = Math.floor(this.budget);
      this.budget -= count;
      for (let n = 0; n < count; n++) {
        const i = this.cursor++ % this.lives.length;
        const j = i * 3;
        this.lives[i] = 0.4 + this.random() * 0.5;
        this.positions[j] = state.x + (this.random() - 0.5) * 1.6;
        this.positions[j + 1] = state.y + 0.05;
        this.positions[j + 2] = -state.s + 0.4;
        this.velocities[j] = (this.random() - 0.5) * 5;
        this.velocities[j + 1] = 1.4 + this.random() * 2.6;
        this.velocities[j + 2] = 3 + this.random() * 5;
      }
      this.lastTrack = null;
    } else {
      this.lastTrack = null;
    }

    for (let i = 0; i < this.lives.length; i++) {
      if (this.lives[i] <= 0) continue;
      this.lives[i] -= dt;
      const j = i * 3;
      if (this.lives[i] <= 0) { this.positions[j + 1] = -10000; continue; }
      this.velocities[j + 1] -= 4 * dt;
      for (let k = 0; k < 3; k++) this.positions[j + k] += this.velocities[j + k] * dt;
    }
    this.spray.geometry.attributes.position.needsUpdate = true;
  }

  diagnostics() {
    return {
      flakes: this.flakes.length / 3,
      spray: this.lives.length,
      tracks: this.tracks.count,
      glints: this.glintSeeds.length / 3,
      active: [...this.lives].filter(life => life > 0).length,
    };
  }
}
