import * as THREE from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG, WATER_LEVEL } from '../config';
import { fbm, seeded, smoothstep } from './util';
import { glowTexture } from './textures';

const c = CONFIG.colors;
const CENTER = { x: 0, z: -1050 };
const RING_INNER = 2000;
const RING_OUTER = 4400;
const SUN_DIR = new THREE.Vector3(...CONFIG.lighting.sunDirection).normalize();

const SUMMITS = Array.from({ length: 18 }, (_, i) => {
  const random = seeded(731 + i * 193);
  const angle = (i + (random() - 0.5) * 0.6) / 18 * Math.PI * 2;
  const radius = 3300 + random() * 620;
  return {
    x: Math.sin(angle) * radius, z: -Math.cos(angle) * radius,
    sin: Math.sin(angle), cos: Math.cos(angle),
    width: 530 + random() * 340, depth: 680 + random() * 350,
    height: 390 + random() * 270,
  };
});

function rangeHeight(x: number, z: number) {
  const d = Math.hypot(x, z);
  const broad = fbm(x * 0.0007 + 12.3, z * 0.0007 - 4.7, 3);
  const wx = x + 65 * Math.sin(z * 0.0017 + broad * 2);
  const wz = z + 55 * Math.sin(x * 0.0019 - broad * 2);
  let ridge = 0;
  for (const summit of SUMMITS) {
    const dx = wx - summit.x, dz = wz - summit.z;
    const along = (dx * summit.cos + dz * summit.sin) / summit.width;
    const across = (dx * summit.sin - dz * summit.cos) / summit.depth;
    const radius = Math.sqrt(along * along + across * across + 0.008);
    const angle = Math.atan2(across, along);
    const spurs = 1 + (Math.sin(angle * 5 + broad) * 0.1 + Math.cos(angle * 3 - 0.7) * 0.08)
      * smoothstep(0.08, 0.6, radius);
    const shoulder = Math.max(0, 1 - radius * spurs * 0.7);
    if (shoulder === 0) continue;
    const peak = summit.height * Math.pow(shoulder, 1.35);
    const blend = Math.max(0, 1 - Math.abs(ridge - peak) / 120);
    ridge = Math.max(ridge, peak) + blend * blend * 30;
  }
  const foothills = -40 + 70 * broad;
  const folds = 16 * Math.sin(x * 0.006 + z * 0.003 + broad * 3)
    * Math.sin(z * 0.005 - x * 0.002);
  let h = foothills + ridge + folds * smoothstep(70, 380, ridge);
  h *= 1 - smoothstep(RING_OUTER - 250, RING_OUTER, d) * 0.8;
  // The inner edge is below even the finish terrain, never a floating snow shelf.
  h = THREE.MathUtils.lerp(WATER_LEVEL - 180, h, smoothstep(RING_INNER, RING_INNER + 850, d));
  return h;
}

/** Local-origin mountain ring in metres; position at CENTER when used in the course. */
export function createMountainModel(): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const angular = 256;
  const radial = 56; // 28,672 triangles, including the submerged inner apron.
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const snow = new THREE.Color(c.mountainSnow);
  const shadow = new THREE.Color('#679bc6');
  const rock = new THREE.Color(c.mountain);
  const haze = new THREE.Color(c.haze).lerp(new THREE.Color(c.skyMid), 0.28);
  const warm = new THREE.Color(c.snowWarm);
  const normal = new THREE.Vector3();
  const tone = new THREE.Color();
  for (let j = 0; j <= radial; j++) {
    const radius = RING_INNER + (RING_OUTER - RING_INNER) * Math.pow(j / radial, 1.25);
    for (let i = 0; i <= angular; i++) {
      // Identical seam samples give both the vertex colors and normals a clean join.
      const angle = (i % angular) / angular * Math.PI * 2;
      const x = Math.sin(angle) * radius;
      const z = -Math.cos(angle) * radius;
      const y = rangeHeight(x, z);
      positions.push(x, y, z);
      const dx = (rangeHeight(x + 12, z) - rangeHeight(x - 12, z)) / 24;
      const dz = (rangeHeight(x, z + 12) - rangeHeight(x, z - 12)) / 24;
      normal.set(-dx, 1, -dz).normalize();
      normals.push(normal.x, normal.y, normal.z);
      const light = smoothstep(-0.12, 0.88, normal.dot(SUN_DIR));
      const crown = smoothstep(100, 460, y);
      tone.copy(shadow).lerp(snow, 0.04 + light * (0.58 + crown * 0.32));
      tone.lerp(warm, light * crown * 0.13);
      tone.lerp(rock, (1 - smoothstep(0.4, 0.8, normal.y)) * 0.12);
      const valleyMist = (1 - smoothstep(30, 350, y)) * 0.14;
      tone.lerp(haze, 0.06 + 0.08 * (j / radial) + valleyMist);
      colors.push(tone.r, tone.g, tone.b);
    }
  }
  for (let j = 0; j < radial; j++) for (let i = 0; i < angular; i++) {
    const a = j * (angular + 1) + i;
    const b = a + 1;
    const d = a + angular + 1;
    const e = d + 1;
    indices.push(a, b, d, b, e, d);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false });
  material.name = 'mountain-baked-snow';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'mountain-range';
  return mesh;
}

function skyDome() {
  const geometry = new THREE.SphereGeometry(5600, 48, 28);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    uniforms: {
      top: { value: new THREE.Color(c.skyTop) },
      mid: { value: new THREE.Color(c.skyMid) },
      bottom: { value: new THREE.Color(c.skyBottom) },
      sunColor: { value: new THREE.Color(c.sunGlow) },
      sunDir: { value: SUN_DIR.clone() },
    },
    vertexShader: `
      varying vec3 vPosition;
      void main() { vPosition = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; uniform vec3 sunColor; uniform vec3 sunDir;
      varying vec3 vPosition;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec3 dir = normalize(vPosition);
        float h = dir.y;
        vec3 color = mix(bottom, mid, smoothstep(-0.30, -0.09, h));
        color = mix(color, top, smoothstep(-0.10, 0.32, h));
        float sun = max(dot(dir, sunDir), 0.0);
        float sideLight = pow(max(dot(normalize(dir.xz), normalize(sunDir.xz)), 0.0), 3.0)
          * (1.0 - smoothstep(-0.08, 0.65, h));
        color = mix(color, sunColor, sideLight * 0.42 + pow(sun, 64.0) * 0.08);
        color += (hash(gl_FragCoord.xy) - 0.5) * 0.003;
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const sky = new THREE.Mesh(geometry, material);
  sky.renderOrder = -20;
  sky.frustumCulled = false;
  return sky;
}

/** A centered, closed cloud mesh, roughly 6 × 3 × 3 local units. No DOM or textures. */
export function createCloudModel(seed = 1): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const random = seeded((seed * 2654435761) >>> 0);
  const phase = random() * Math.PI * 2;
  const lobes: { x: number; y: number; z: number; ix: number; iy: number; iz: number; r: number }[] = [];
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  const addLobe = (x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
    lobes.push({ x, y, z, ix: 1 / rx, iy: 1 / ry, iz: 1 / rz, r: Math.min(rx, ry, rz) });
    min.min(new THREE.Vector3(x - rx, y - ry, z - rz));
    max.max(new THREE.Vector3(x + rx, y + ry, z + rz));
  };
  addLobe(0, -0.38, 0, 2.35, 0.65, 1.04);
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 0.96 + (random() - 0.5) * 0.24;
    const y = 0.2 + random() * 0.35 + (1 - Math.abs(i - 1.4) / 3) * 0.3;
    const z = (random() - 0.5) * 0.46;
    const ry = 0.72 + random() * 0.48 + (i === 1 ? 0.2 : 0);
    addLobe(x, y, z, 0.85 + random() * 0.3, ry, 0.8 + random() * 0.25);
    // Small, embedded curls rather than an evenly spaced stack of visible spheres.
    for (const side of [-1, 1]) {
      const r = 0.46 + random() * 0.24;
      addLobe(x + (random() - 0.5) * 0.85, y + (random() - 0.25) * ry * 0.7,
        z + side * (0.76 + random() * 0.2), r * 1.1, r, r * 0.92);
    }
  }
  for (const x of [-0.95, 0.75]) {
    addLobe(x + (random() - 0.5) * 0.4, 1.15 + random() * 0.45, -0.05,
      0.7 + random() * 0.22, 0.72 + random() * 0.18, 0.72 + random() * 0.16);
  }

  const distance = (x: number, y: number, z: number) => {
    const wx = x + 0.12 * Math.sin(y * 1.75 + phase) * Math.sin(z * 1.9 + phase);
    const wy = y + 0.1 * Math.sin(x * 1.6 - phase) * Math.cos(z * 2.1 + phase);
    const wz = z + 0.11 * Math.sin(x * 1.8 + y * 0.9 + phase);
    let field = 100;
    for (const lobe of lobes) {
      const dx = (wx - lobe.x) * lobe.ix;
      const dy = (wy - lobe.y) * lobe.iy;
      const dz = (wz - lobe.z) * lobe.iz;
      const d = (Math.sqrt(dx * dx + dy * dy + dz * dz) - 1) * lobe.r;
      const blend = Math.max(0, 1 - Math.abs(field - d) / 0.32);
      field = Math.min(field, d) - blend * blend * 0.08;
    }
    // Domain warp and shallow folds are continuous through every lobe join.
    return field + 0.038 * Math.sin(wx * 6 + phase) * Math.sin(wy * 5 + wz * 2)
      * Math.sin(wz * 6 - wx * 2) + 0.018 * Math.sin(wx * 9 - wy * 7 + phase);
  };

  min.addScalar(-0.7);
  max.addScalar(0.7);
  const size = max.clone().sub(min);
  const center = min.clone().add(max).multiplyScalar(0.5);
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false });
  material.name = 'cloud-baked-warm-blue';
  // Only used as a CPU isosurface builder; no animated MarchingCubes object survives.
  const surface = new MarchingCubes(44, material, false, false, 20000);
  surface.isolation = 0;
  const resolution = surface.resolution;
  for (let z = 0; z < resolution; z++) for (let y = 0; y < resolution; y++) for (let x = 0; x < resolution; x++) {
    surface.field[x + y * resolution + z * resolution * resolution] = -distance(
      min.x + x / resolution * size.x,
      min.y + y / resolution * size.y,
      min.z + z / resolution * size.z,
    );
  }
  surface.update();
  const raw = new THREE.BufferGeometry();
  raw.setAttribute('position', new THREE.BufferAttribute(surface.positionArray.slice(0, surface.count * 3), 3));
  raw.setAttribute('normal', new THREE.BufferAttribute(surface.normalArray.slice(0, surface.count * 3), 3));
  surface.geometry.dispose();
  raw.scale(size.x / 2, size.y / 2, size.z / 2);
  raw.translate(center.x, center.y, center.z);
  const geometry = mergeVertices(raw, 0.0001);
  raw.dispose();
  geometry.computeBoundingBox();

  const bounds = geometry.boundingBox!;
  const position = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  const colors = new Float32Array(position.count * 3);
  const white = new THREE.Color(c.cloud);
  const warm = new THREE.Color(c.snowWarm);
  const blue = new THREE.Color(c.cloudShade);
  const haze = new THREE.Color(c.haze);
  const normal = new THREE.Vector3();
  const tone = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    normal.fromBufferAttribute(normals, i).normalize();
    const height = smoothstep(bounds.min.y, bounds.max.y, y);
    // A short baked sun probe gives the billow creases gentle self-occlusion.
    const cover = smoothstep(0, 0.22, -distance(x + SUN_DIR.x * 0.6, y + SUN_DIR.y * 0.6, z + SUN_DIR.z * 0.6));
    const light = smoothstep(-0.55, 0.88, normal.dot(SUN_DIR)) * (1 - cover * 0.4);
    tone.copy(blue).lerp(white, 0.24 + height * 0.18 + light * 0.58);
    tone.lerp(warm, light * (0.55 + height * 0.45) * 0.14);
    tone.lerp(haze, 0.025 + (1 - height) * 0.06);
    colors.set([tone.r, tone.g, tone.b], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.center();
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `cumulus-volume-${seed}`;
  return mesh;
}

export function createEnvironment(scene: THREE.Scene) {
  const sky = skyDome();
  const mountains = createMountainModel();
  mountains.position.set(CENTER.x, 0, CENTER.z);
  scene.add(sky, mountains);

  const cloudModels = [3.7, 9.1, 19.7, 42.2].map(seed => createCloudModel(seed));
  const banks: [x: number, z: number, top: number, scale: number, model: number][] = [
    [-3180, -3620, 300, 235, 2],
    [-2130, -3710, 340, 230, 0],
    [-1070, -3670, 260, 225, 3],
    [0, -3740, 235, 230, 1],
    [1100, -3660, 285, 235, 2],
    [2170, -3730, 335, 225, 3],
    [3200, -3600, 315, 235, 0],
    [-2320, -3170, 345, 230, 1],
    [-1200, -3430, 170, 160, 2],
    [-170, -3440, 100, 155, 0],
    [900, -3420, 185, 170, 3],
    [2070, -3200, 350, 235, 1],
    [-2390, -2630, 320, 225, 3],
    [-2490, -2030, 270, 240, 0],
    [-2630, -1400, 310, 240, 2],
    [2440, -2660, 345, 230, 0],
    [2570, -2050, 285, 245, 2],
    [2670, -1420, 325, 235, 3],
    [-2820, -3040, 55, 220, 0],
    [-1770, -3130, 25, 215, 3],
    [-650, -3090, 65, 200, 1],
    [500, -3110, 45, 205, 2],
    [1670, -3060, 35, 220, 0],
    [2790, -3020, 60, 215, 3],
  ];
  for (const [index, [x, z, top, scale, model]] of banks.entries()) {
    const cloud = cloudModels[model].clone();
    cloud.name = `cumulus-bank-${index + 1}`;
    // Uniform scaling and no rotation preserve the baked world-space sun direction.
    cloud.scale.setScalar(scale);
    cloud.position.set(x, top - cloud.geometry.boundingBox!.max.y * scale, z);
    scene.add(cloud);
  }

  const sun = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(), color: c.sunGlow, transparent: true, depthWrite: false, fog: false,
    blending: THREE.AdditiveBlending, opacity: 0.24, toneMapped: false,
  }));
  sun.scale.set(190, 190, 1);
  sun.renderOrder = -8;
  scene.add(sun);
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(12, 48),
    new THREE.MeshBasicMaterial({
      color: '#fff4df', fog: false, depthWrite: false, transparent: true, opacity: 0.9, toneMapped: false,
    }),
  );
  disc.renderOrder = -10;
  scene.add(disc);

  const direction = SUN_DIR.clone();
  return {
    sky,
    sun,
    disc,
    direction,
    update(x: number, y: number, z: number) {
      sky.position.set(x, y, z);
      sun.position.set(x + direction.x * 2400, y + direction.y * 2400, z + direction.z * 2400);
      disc.position.copy(sun.position);
      disc.lookAt(x, y, z);
      // Cloud banks and mountains remain fixed in world space as the rider descends.
    },
  };
}
