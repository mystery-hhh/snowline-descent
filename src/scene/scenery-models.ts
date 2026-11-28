import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';

export type SceneryDetail = 'near' | 'far' | 'distant';
export const SNOW_TREE_HEIGHT = 5.2;
const TAU = Math.PI * 2;

// Callers own factory resources; course instance batches share the returned geometry.
export function createSceneryMaterial() {
  const material = new THREE.MeshStandardMaterial({
    color: '#ffffff', vertexColors: true, roughness: 0.88, metalness: 0,
  });
  material.name = 'scenery-snow-pine-stone';
  return material;
}

function variantIndex(variant: number) {
  return Number.isFinite(variant) ? ((Math.floor(variant) % 3) + 3) % 3 : 0;
}

function painted(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation) {
  const tone = new THREE.Color(color);
  const count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) tone.toArray(colors, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // No UV seams or texture dependencies on these sculpted assets.
  geometry.deleteAttribute('uv');
  return geometry;
}

function combine(parts: THREE.BufferGeometry[], name: string) {
  const geometry = mergeGeometries(parts, false);
  if (!geometry) throw new Error(`Cannot merge scenery geometry: ${name}`);
  for (const part of parts) part.dispose();
  geometry.name = name;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

// Profiles must run from crown to underside to keep normals facing outward.
function radialSurface(profile: THREE.Vector3[], segments: number,
  shape: (radius: number, height: number, theta: number) => THREE.Vector3) {
  const positions: number[] = [];
  const indices: number[] = [];
  const rings: number[][] = [];
  for (const p of profile) {
    const ring: number[] = [];
    const count = Math.abs(p.x) < 1e-6 ? 1 : segments;
    for (let i = 0; i < count; i++) {
      const point = shape(Math.max(0, p.x), p.y, i * TAU / segments);
      ring.push(positions.length / 3);
      positions.push(point.x, point.y, point.z);
    }
    rings.push(ring);
  }
  for (let j = 0; j < rings.length - 1; j++) {
    const upper = rings[j], lower = rings[j + 1];
    for (let i = 0; i < segments; i++) {
      const next = (i + 1) % segments;
      if (upper.length === 1) indices.push(upper[0], lower[next], lower[i]);
      else if (lower.length === 1) indices.push(upper[i], upper[next], lower[0]);
      else indices.push(upper[i], upper[next], lower[i], upper[next], lower[next], lower[i]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function roundedProfile(points: [number, number][], steps: number) {
  const curve = new THREE.CatmullRomCurve3(points.map(([r, y]) => new THREE.Vector3(r, y, 0)));
  // Keep the closely spaced lip controls: arc-length sampling skips the rolled hem
  // and turns the snow into a thin, sharp polygon even with a high vertex count.
  const parameters = new Set(points.map((_, index) => index / (points.length - 1)));
  for (let i = 0; i <= steps; i++) parameters.add(i / steps);
  return [...parameters].sort((a, b) => a - b).map(t => curve.getPoint(t));
}

function snowFoot(radius: number, height: number, segments: number, phase = 0) {
  const profile = roundedProfile([
    [0, height], [radius * 0.4, height * 0.92], [radius * 0.84, height * 0.5],
    [radius, height * 0.13], [radius * 0.94, -height * 0.12], [0, -height * 0.14],
  ], 7);
  return painted(radialSurface(profile, segments, (r, y, theta) => {
    const drift = 1 + 0.055 * Math.sin(theta * 3 + phase) + 0.035 * Math.cos(theta * 5);
    return new THREE.Vector3(r * Math.cos(theta) * drift, y, r * Math.sin(theta) * drift * 0.88);
  }), CONFIG.colors.snow);
}

function bough(radius: number, height: number, base: number, lobes: number,
  phase: number, snow: boolean, detail: SceneryDetail) {
  const steps = detail === 'near' ? (snow ? 10 : 8) : (snow ? 5 : 4);
  const segments = detail === 'near' ? (snow ? 16 : 12) : 6;
  const profile = Array.from({ length: steps + 1 }, (_, i) => {
    const phi = Math.PI * i / steps;
    return new THREE.Vector3(Math.sin(phi), Math.cos(phi), 0);
  });
  const petals: THREE.BufferGeometry[] = [];
  for (let lobe = 0; lobe < lobes; lobe++) {
    const theta = (TAU * lobe + phase) / lobes;
    const outward = new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta));
    const tangent = new THREE.Vector3(Math.sin(theta), 0, -Math.cos(theta));
    const stem = new THREE.Vector3(-outward.x * radius * 0.5, height * 0.46, -outward.z * radius * 0.5);
    const length = stem.length();
    stem.normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, stem);
    const center = outward.clone().multiplyScalar(radius * 0.5);
    center.y = base + height * (snow ? 0.62 : 0.46);
    const petal = radialSurface(profile, segments, (r, y, phi) => {
      // An elongated, tapered cushion, not a cone. The wide lower half curls
      // into a round end; overlapping upper halves form a continuous crown.
      const taper = 0.79 - y * 0.23;
      const width = radius * (snow ? 0.435 : 0.45) * taper;
      const thickness = height * (snow ? 0.205 : 0.19) * taper;
      return center.clone()
        .addScaledVector(stem, y * length * (snow ? 0.98 : 1))
        .addScaledVector(tangent, Math.cos(phi) * r * width)
        .addScaledVector(normal, Math.sin(phi) * r * thickness);
    });
    petals.push(petal);
  }
  return combine(petals, snow ? 'snow-blanket-rounded-petals' : 'pine-bough-rounded-petals');
}

// A single coloured shell avoids sub-pixel snow/leaf overlap at a distance.
function simplifiedBough(radius: number, height: number, base: number, lobes: number,
  phase: number, pine: THREE.Color, distant: boolean) {
  const geometry = distant ? radialSurface([
    new THREE.Vector3(0, 1.08, 0), new THREE.Vector3(0.45, 0.78, 0),
    new THREE.Vector3(0.88, 0.4, 0), new THREE.Vector3(1, 0.16, 0),
    new THREE.Vector3(0.92, 0.035, 0), new THREE.Vector3(0, 0.12, 0),
  ], 10, (r, y, theta) => {
    const petal = (1 + Math.cos(theta * 5 + phase)) * 0.5;
    const rr = radius * r * (0.9 + 0.1 * petal);
    return new THREE.Vector3(Math.cos(theta) * rr, base + height * (y - r * petal * 0.06), Math.sin(theta) * rr);
  }) : bough(radius, height * 1.12, base + height * 0.02, lobes, phase, false, 'far');
  const snow = new THREE.Color(CONFIG.colors.snow);
  const tone = new THREE.Color();
  const positions = geometry.getAttribute('position');
  const colors = new Float32Array(positions.count * 3);
  for (let i = 0; i < positions.count; i++) {
    const white = THREE.MathUtils.smoothstep((positions.getY(i) - base) / height, 0.1, 0.32);
    tone.copy(pine).lerp(snow, white).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

export function createSnowTreeGeometry(variant = 0, detail: SceneryDetail = 'near') {
  const v = variantIndex(variant);
  const layers = v === 1 ? 4 : 5;
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.13, 0.21, 1.28, detail === 'near' ? 12 : 8, 2);
  trunk.translate(0, 0.61, 0);
  parts.push(painted(trunk, new THREE.Color(CONFIG.colors.bark).lerp(new THREE.Color('#826b55'), 0.48)));
  parts.push(snowFoot(1.52 + v * 0.04, 0.24, detail === 'near' ? 32 : 16, v));
  // A bank of snow wrapping the foot of the trunk, rather than a floating crown.
  const collar = new THREE.SphereGeometry(1, detail === 'near' ? 16 : 8, 6);
  collar.scale(0.37, 0.31, 0.32).translate(-0.07, 0.19, 0.02);
  parts.push(painted(collar, CONFIG.colors.snow));
  for (let layer = 0; layer < layers; layer++) {
    const t = layer / (layers - 1);
    const radius = (1.61 - 1.12 * t) * (v === 2 ? 0.94 : 1);
    const height = 1.72 - 0.76 * t;
    const base = 0.64 + 3.47 * t;
    const lobes = 8 - Math.floor(t * 2);
    const phase = layer * 1.7 + v * 0.82;
    const pine = new THREE.Color(CONFIG.colors.pine).lerp(new THREE.Color(CONFIG.colors.pineLight), 0.22 + t * 0.22);
    if (detail === 'near') {
      parts.push(painted(bough(radius, height, base, lobes, phase, false, detail), pine));
      parts.push(painted(bough(radius, height, base, lobes, phase, true, detail), CONFIG.colors.snow));
    } else {
      parts.push(simplifiedBough(radius, height, base, lobes, phase, pine, detail === 'distant'));
    }
  }
  const geometry = combine(parts, `snow-tree-v${v}-${detail}-merged`);
  // All variants have exactly the same nominal height and a ground-level origin.
  const height = geometry.boundingBox!.max.y;
  geometry.scale(1, SNOW_TREE_HEIGHT / height, 1);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData = { layers, snowCoverage: 'upper canopy 75–85%', detail };
  return geometry;
}

function modelGroup(name: string, geometry: THREE.BufferGeometry) {
  const group = new THREE.Group();
  group.name = name;
  const body = new THREE.Mesh(geometry, createSceneryMaterial());
  body.name = `${name}-merged-sculpture`;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);
  return group;
}

/** Ground origin, Y-up, height 5.2 m; one mesh. The caller owns returned resources. */
export function createSnowTree(variant = 0, detail: SceneryDetail = 'near') {
  return modelGroup(`snow-tree-v${variantIndex(variant)}`, createSnowTreeGeometry(variant, detail));
}

export function createSnowRockGeometry(variant = 0, detail: SceneryDetail = 'near') {
  const v = variantIndex(variant);
  const segments = detail === 'near' ? 36 : 18;
  const shape = (r: number, y: number, theta: number) => {
    const uneven = 1 + 0.07 * Math.sin(theta * 3 + v * 1.8) + 0.04 * Math.cos(theta * 5 - y);
    return new THREE.Vector3(r * Math.cos(theta) * uneven, y * (1 + v * 0.1),
      r * Math.sin(theta) * uneven * (0.85 + v * 0.055));
  };
  const stone = radialSurface(roundedProfile([
    [0, 1.48], [0.28, 1.43], [0.57, 1.17], [0.82, 0.8], [0.97, 0.36],
    [0.99, 0.14], [0.85, -0.03], [0, -0.035],
  ], detail === 'near' ? 14 : 8), segments, shape);
  const cap = radialSurface(roundedProfile([
    [0, 1.69], [0.34, 1.65], [0.65, 1.44], [0.87, 1.2], [0.95, 1.04],
    [0.93, 0.96], [0.84, 0.94], [0.7, 1.1], [0, 1.36],
  ], detail === 'near' ? 14 : 8), segments, (r, y, theta) => {
    const droop = 0.19 * Math.pow((1 + Math.cos(theta * 4 + v)) * 0.5, 1.5) * Math.pow(r, 1.8);
    return shape(r, y - droop, theta);
  });
  const stoneColor = new THREE.Color(CONFIG.colors.rock).lerp(new THREE.Color(CONFIG.colors.pineLight), 0.2);
  return combine([painted(stone, stoneColor), painted(cap, CONFIG.colors.snow),
    snowFoot(1.08, 0.095, segments, v)], `snow-rock-v${v}-${detail}-merged`);
}

/** Ground origin, Y-up, roughly 2 m wide; one mesh including the hanging snow cap. */
export function createSnowRock(variant = 0, detail: SceneryDetail = 'near') {
  return modelGroup(`snow-rock-v${variantIndex(variant)}`, createSnowRockGeometry(variant, detail));
}

export type CourseFlagOptions = {
  height?: number;
  width?: number;
  clothHeight?: number;
  /** +1 extends towards +X, -1 towards -X without mirrored/negative-scale normals. */
  direction?: 1 | -1;
  /** Supply the game's mutable gate material to preserve passed/missed colours. */
  material?: THREE.MeshStandardMaterial;
};

function clothGeometry(width: number, height: number, top: number, direction: number) {
  const columns = 12, rows = 4, thickness = 0.009;
  const point = (u: number, v: number) => new THREE.Vector3(
    0.04 + width * u,
    top - height * v - height * 0.09 * Math.sin(Math.PI * u),
    width * 0.085 * Math.sin(u * Math.PI * 1.35) + 0.018 * u * Math.sin(v * Math.PI + u * TAU),
  );
  const positions: number[] = [], indices: number[] = [];
  const faceSize = (columns + 1) * (rows + 1);
  for (const side of [1, -1]) for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) {
    const p = point(i / columns, j / rows);
    positions.push(p.x, p.y, p.z + side * thickness * 0.5);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const a = j * (columns + 1) + i, b = a + 1, d = a + columns + 1, e = d + 1;
    indices.push(a, d, b, b, d, e);
    indices.push(a + faceSize, b + faceSize, d + faceSize, b + faceSize, e + faceSize, d + faceSize);
  }
  const edge: number[] = [];
  for (let i = 0; i <= columns; i++) edge.push(i);
  for (let j = 1; j <= rows; j++) edge.push(j * (columns + 1) + columns);
  for (let i = columns - 1; i >= 0; i--) edge.push(rows * (columns + 1) + i);
  for (let j = rows - 1; j > 0; j--) edge.push(j * (columns + 1));
  for (let i = 0; i < edge.length; i++) {
    const a = edge[i], b = edge[(i + 1) % edge.length];
    indices.push(a, b, a + faceSize, b, b + faceSize, a + faceSize);
  }
  const fabric = new THREE.BufferGeometry();
  fabric.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  fabric.setIndex(indices);
  fabric.computeVertexNormals();
  const pieces = [fabric];
  // Raised rolled hems are geometry, share the fabric material, and survive GLB export.
  for (const v of [0, 1]) {
    const path = new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => point(i / 12, v)));
    const hem = new THREE.TubeGeometry(path, 12, 0.009, 5, false);
    hem.deleteAttribute('uv');
    pieces.push(hem);
  }
  const geometry = combine(pieces, 'course-flag-curved-thick-cloth');
  if (direction < 0) geometry.rotateY(Math.PI);
  return geometry;
}

export function createCourseFlag(color: THREE.ColorRepresentation = CONFIG.colors.gate,
  options: CourseFlagOptions = {}) {
  const height = options.height ?? 1.75;
  const width = options.width ?? 0.62;
  const clothHeight = options.clothHeight ?? 0.42;
  const radius = height * 0.022;
  const parts: THREE.BufferGeometry[] = [];
  const pole = new THREE.CylinderGeometry(radius * 0.85, radius, height, 12);
  pole.translate(0, height * 0.5 - 0.025, 0);
  parts.push(painted(pole, CONFIG.colors.pine));
  const capRadius = Math.max(0.08, radius * 1.8);
  const cap = new THREE.SphereGeometry(capRadius, 16, 10);
  cap.scale(1, 1.06, 1).translate(0, height + capRadius * 0.25, 0);
  parts.push(painted(cap, '#f6ca68'));
  const rim = new THREE.CylinderGeometry(capRadius * 1.07, capRadius * 1.07, capRadius * 0.2, 16);
  rim.translate(0, height - capRadius * 0.2, 0);
  parts.push(painted(rim, '#f6ca68'));
  parts.push(snowFoot(height * 0.18, height * 0.045, 20));
  const hardware = new THREE.Mesh(combine(parts, 'course-flag-teal-pole-gold-cap-snow-foot'), createSceneryMaterial());
  hardware.name = 'flag-hardware';
  hardware.castShadow = hardware.receiveShadow = true;
  const mat = options.material ?? new THREE.MeshStandardMaterial({ color, roughness: 0.84, metalness: 0 });
  if (!options.material) mat.name = 'flag-cloth-dye';
  const cloth = new THREE.Mesh(clothGeometry(width, clothHeight, height - height * 0.08, options.direction ?? 1), mat);
  cloth.name = 'flag-cloth';
  cloth.castShadow = cloth.receiveShadow = true;
  const group = new THREE.Group();
  group.name = 'course-flag';
  group.add(hardware, cloth);
  return Object.assign(group, { hardware, cloth });
}
