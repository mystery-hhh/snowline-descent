import * as THREE from 'three';
import {
  CONFIG, CRYSTALS, GATES, OBSTACLES, RAMPS, SECTIONS, WATER_LEVEL, centerAt, centerSlope, groundHeight,
  isPool, rampActiveZone, rampLip, surfaceHeight, terrainHeight, xAt,
  type Gate, type Ramp,
} from '../config';
import type { RunState } from '../game/rules';
import { clamp, fbm, seeded, smoothstep } from './util';
import {
  createCourseFlag, createSceneryMaterial, createSnowRockGeometry, createSnowTreeGeometry, SNOW_TREE_HEIGHT,
} from './scenery-models';
import {
  bannerTexture, chevronTexture, diveSignTexture, gatePlateTexture,
  packedIceTexture, snowNormalTexture, snowTexture, turtleSignTexture, jumpSignTexture, glowTexture,
} from './textures';

const c = CONFIG.colors;
const SUN = new THREE.Vector3(...CONFIG.lighting.sunDirection).normalize();

function material(color: string, options: THREE.MeshStandardMaterialParameters = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...options });
}

function mesh(geometry: THREE.BufferGeometry, mat: THREE.Material, cast = true, receive = true) {
  const object = new THREE.Mesh(geometry, mat);
  object.castShadow = cast;
  object.receiveShadow = receive;
  return object;
}

/** Text boards need a real front and back, otherwise the reverse side reads mirrored. */
function bannerPlane(width: number, height: number, texture: THREE.Texture) {
  const group = new THREE.Group();
  const front = mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture }), false, false);
  const back = mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture }), false, false);
  back.rotation.y = Math.PI;
  back.position.z = -0.02;
  group.add(front, back);
  return group;
}

function strip(rows: THREE.Vector3[][]) {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const cols = rows[0].length;
  rows.forEach((row, r) => row.forEach((point, i) => {
    positions.push(point.x, point.y, point.z);
    uvs.push(i / (cols - 1), r / Math.max(1, rows.length - 1));
  }));
  for (let r = 0; r < rows.length - 1; r++) for (let i = 0; i < cols - 1; i++) {
    const a = r * cols + i;
    const b = a + 1;
    const d = a + cols;
    const e = d + 1;
    indices.push(a, b, d, b, e, d);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function groundPoint(s: number, u: number, lift = 0) {
  const x = xAt(s, u);
  return new THREE.Vector3(x, surfaceHeight(s, x) + lift, -s);
}

// ------------------------------------------------------------------ terrain

function pisteColumns() {
  const set = new Set<number>();
  for (let u = -18; u <= 18.001; u += 2.25) set.add(Number(u.toFixed(3)));
  for (const u of [-16.9, -16.75, 16.75, 16.9, 18.5, 19.4]) set.add(u);
  const sides = [21, 24, 27, 30.5, 34.5, 39, 44, 50, 57, 65, 74, 85, 98, 113, 131, 152, 177, 206, 240, 281, 330, 388, 440, 500, 570, 650, 730, 810, 890, 985];
  for (const u of sides) { set.add(u); set.add(-u); }
  return [...set].sort((a, b) => a - b);
}

function courseRows() {
  const set = new Set<number>();
  for (let s = -90; s <= 3200; s += 3.5) set.add(Number(s.toFixed(3)));
  for (const s of [1898.4, 1899.5, 1900, 1900.35, 1901.2, 2050.5, 2051.6, 2052, 2052.4, 2054, 2058, 2062]) set.add(s);
  return [...set].sort((a, b) => a - b);
}

function addTerrain(scene: THREE.Scene) {
  const U = pisteColumns();
  const S = courseRows();
  const positions = new Float32Array(U.length * S.length * 3);
  const uvs = new Float32Array(U.length * S.length * 2);
  const indices: number[] = [];
  for (let j = 0; j < S.length; j++) {
    for (let i = 0; i < U.length; i++) {
      const s = S[j];
      const u = U[i];
      const x = xAt(s, u);
      const y = terrainHeight(s, x);
      const k = j * U.length + i;
      positions[k * 3] = x;
      positions[k * 3 + 1] = y;
      positions[k * 3 + 2] = -s;
      uvs[k * 2] = u / 7.5;
      uvs[k * 2 + 1] = s / 7.5;
    }
  }
  for (let j = 0; j < S.length - 1; j++) for (let i = 0; i < U.length - 1; i++) {
    const a = j * U.length + i;
    const b = a + 1;
    const d = a + U.length;
    const e = d + 1;
    indices.push(a, b, d, b, e, d);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal') as THREE.BufferAttribute;

  const white = new THREE.Color(c.snow);
  const shade = new THREE.Color(c.snowShade);
  const deep = new THREE.Color(c.snowDeep);
  const warm = new THREE.Color(c.snowWarm);
  const rock = new THREE.Color(c.rock);
  const pool = new THREE.Color('#2f738b');
  const poolDeep = new THREE.Color('#1f5b74');
  const colors = new Float32Array(U.length * S.length * 3);
  const tone = new THREE.Color();
  for (let j = 0; j < S.length; j++) {
    const s = S[j];
    for (let i = 0; i < U.length; i++) {
      const u = U[i];
      const x = xAt(s, u);
      const k = j * U.length + i;
      const au = Math.abs(u);
      tone.copy(white);
      tone.lerp(shade, smoothstep(22, 110, au) * 0.12);
      const nx = normals.getX(k);
      const ny = normals.getY(k);
      const nz = normals.getZ(k);
      const slope = Math.hypot(nx, nz) / Math.max(0.05, ny);
      if (slope > 0.85) tone.lerp(deep, smoothstep(0.85, 1.4, slope) * 0.24);
      if (slope > 1.35) tone.lerp(rock, smoothstep(1.35, 2.2, slope) * 0.55);
      const drift = Math.sin(s * 0.021 + u * 0.028 + 1.2) * Math.cos(s * 0.013 - u * 0.011 - 0.4);
      tone.lerp(shade, clamp(drift * 0.06, 0, 0.06));
      const facing = nx * SUN.x + ny * SUN.y + nz * SUN.z;
      tone.lerp(warm, smoothstep(0.15, 0.9, facing) * 0.12);
      tone.lerp(shade, (1 - smoothstep(-0.25, 0.25, facing)) * 0.32);
      if (isPool(s, x)) {
        const depth = smoothstep(WATER_LEVEL - 0.4, WATER_LEVEL - CONFIG.course.poolDepth, terrainHeight(s, x));
        tone.copy(pool).lerp(poolDeep, depth);
        tone.lerp(white, 0.05);
      }
      colors[k * 3] = tone.r;
      colors[k * 3 + 1] = tone.g;
      colors[k * 3 + 2] = tone.b;
    }
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const snow = snowTexture();
  snow.repeat.set(1, 1);
  const normalMap = snowNormalTexture();
  normalMap.repeat.set(3, 3);
  const ground = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    vertexColors: true, map: snow, normalMap, normalScale: new THREE.Vector2(0.2, 0.2),
    roughness: 0.78, metalness: 0,
  }));
  ground.name = 'piste-terrain';
  ground.receiveShadow = true;
  scene.add(ground);
  return ground;
}

// ------------------------------------------------------------------ gates

function gateRibbon(gate: Gate) {
  const rows = [-0.22, 0.22].map(offset => {
    const row: THREE.Vector3[] = [];
    for (let i = 0; i <= 10; i++) {
      const u = gate.u - gate.width / 2 + (gate.width * i) / 10;
      row.push(groundPoint(gate.s + offset, u, 0.035));
    }
    return row;
  });
  return strip(rows);
}

function addGates(scene: THREE.Scene) {
  const materials = new Map<string, { flag: THREE.MeshStandardMaterial; line: THREE.MeshBasicMaterial }>();
  for (const [index, gate] of GATES.entries()) {
    const group = new THREE.Group();
    group.name = `course-gate-${gate.id}`;
    const base = groundHeight(gate.s, xAt(gate.s, gate.u));
    group.position.set(xAt(gate.s, gate.u), base, -gate.s);
    const flag = new THREE.MeshStandardMaterial({ color: c.gate, roughness: 0.84 });
    flag.name = `gate-${gate.id}-mutable-cloth`;
    const line = new THREE.MeshBasicMaterial({ color: c.gate, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false });
    materials.set(gate.id, { flag, line });
    for (const side of [-1, 1] as const) {
      const u = side * gate.width / 2;
      const x = xAt(gate.s, gate.u + u);
      const baseY = surfaceHeight(gate.s, x) - base;
      const marker = createCourseFlag(c.gate, {
        height: 3.5, width: 1.2, clothHeight: 1.0, direction: side, material: flag,
      });
      marker.name = `gate-${gate.id}-${side < 0 ? 'left' : 'right'}`;
      // Keep the exact pole anchors and gate opening; cloth extends OUT of the opening.
      marker.position.set(u, baseY, 0);
      group.add(marker);
    }
    const plate = mesh(new THREE.PlaneGeometry(0.95, 0.59), new THREE.MeshBasicMaterial({
      map: gatePlateTexture(index + 1, CONFIG.stages[gate.stage].english), side: THREE.DoubleSide, transparent: true,
    }), false, false);
    plate.position.set(-gate.width / 2 - 0.05, 2.15, 0.05);
    group.add(plate);
    const ribbon = mesh(gateRibbon(gate), line, false, false);
    ribbon.position.set(-xAt(gate.s, gate.u), -base, gate.s);
    group.add(ribbon);
    scene.add(group);
  }
  return materials;
}

// ------------------------------------------------------------------ ramps

function addRamp(scene: THREE.Scene, ramp: Ramp) {
  const lip = rampLip(ramp);
  const half = ramp.width / 2;
  const deckRows: THREE.Vector3[][] = [];
  const steps = ramp.final ? 48 : 26;
  for (let i = 0; i <= steps; i++) {
    const s = ramp.s + (ramp.length * i) / steps;
    const row: THREE.Vector3[] = [];
    for (let k = 0; k <= 6; k++) row.push(groundPoint(s, ramp.u - half + (ramp.width * k) / 6, 0.025));
    deckRows.push(row);
  }
  const ice = packedIceTexture();
  ice.repeat.set(3, 1);
  const deck = mesh(strip(deckRows), new THREE.MeshStandardMaterial({
    map: ice, color: ramp.final ? '#e8f5fa' : '#d6ecf4', roughness: 0.62, metalness: 0.02,
  }));
  deck.name = `ramp-deck-${ramp.id}`;
  scene.add(deck);

  const sideMat = material(c.ramp, { roughness: 0.8, side: THREE.DoubleSide });
  for (const side of [-1, 1]) {
    const rows: THREE.Vector3[][] = [];
    for (let i = 0; i <= steps; i++) {
      const s = ramp.s + (ramp.length * i) / steps;
      const u = ramp.u + side * half;
      const x = xAt(s, u);
      const top = surfaceHeight(s, x) + 0.01;
      const bottom = groundHeight(s, x) - 0.05;
      rows.push([new THREE.Vector3(x, bottom, -s), new THREE.Vector3(x, top, -s)]);
    }
    scene.add(mesh(strip(rows), sideMat));
    // A rolled snow shoulder outside the sampled riding surface; no collision changes.
    const rimPath = new THREE.CatmullRomCurve3(rows.map(row => row[1].clone().add(new THREE.Vector3(side * 0.1, 0, 0))));
    const snowRim = mesh(new THREE.TubeGeometry(rimPath, steps * 2, 0.14, 8, false), material(c.snow));
    snowRim.name = `ramp-${ramp.id}-rolled-snow-${side}`;
    scene.add(snowRim);
  }
  const lipTop = surfaceHeight(lip, xAt(lip, ramp.u));
  const lipBottom = groundHeight(lip, xAt(lip, ramp.u));
  const lipFace = strip([
    [new THREE.Vector3(xAt(lip, ramp.u - half), lipTop + 0.02, -lip), new THREE.Vector3(xAt(lip, ramp.u + half), lipTop + 0.02, -lip)],
    [new THREE.Vector3(xAt(lip, ramp.u - half), lipBottom, -lip), new THREE.Vector3(xAt(lip, ramp.u + half), lipBottom, -lip)],
  ]);
  scene.add(mesh(lipFace, material(c.rampLip, { roughness: 0.7, side: THREE.DoubleSide })));

  const bar = mesh(new THREE.BoxGeometry(ramp.width, 0.14, 0.44), material(c.rampLip, { roughness: 0.5 }));
  bar.position.set(xAt(lip, ramp.u), lipTop + 0.06, -lip + 0.2);
  bar.castShadow = true;
  scene.add(bar);

  const chevron = new THREE.MeshStandardMaterial({ map: chevronTexture(), roughness: 0.7, side: THREE.DoubleSide });
  chevron.map!.repeat.set(ramp.width / 2.4, 1);
  const warnRows = [lip - 2.8, lip - 0.8].map(s => {
    const row: THREE.Vector3[] = [];
    for (let k = 0; k <= 6; k++) row.push(groundPoint(s, ramp.u - half + 0.3 + ((ramp.width - 0.6) * k) / 6, 0.04));
    return row;
  });
  const warn = mesh(strip(warnRows), chevron, false, false);
  scene.add(warn);

  const zone = rampActiveZone(ramp);
  for (const side of [-1, 1]) {
    const rows: THREE.Vector3[][] = [zone.start, zone.end].map(s => {
      const u = ramp.u + side * (half - 0.42);
      return [groundPoint(s, u - 0.12, 0.05), groundPoint(s, u + 0.12, 0.05)];
    });
    scene.add(mesh(strip(rows), new THREE.MeshBasicMaterial({ color: c.rampLip, side: THREE.DoubleSide }), false, false));
  }

  for (const side of [-1, 1] as const) {
    const x = xAt(lip - 0.5, ramp.u + side * (half + 0.5));
    const flag = createCourseFlag(c.rampLip, { height: 2.6, width: 0.9, clothHeight: 0.6, direction: side });
    flag.name = `ramp-${ramp.id}-flag-${side}`;
    flag.position.set(x, surfaceHeight(lip - 0.5, x), -lip + 0.5);
    scene.add(flag);
  }

  if (!ramp.final) {
    const sign = bannerPlane(3.4, 1.0, bannerTexture('KICKER ↗', '双击空格 · 空翻', { background: c.ink, ink: c.snow, accent: c.rampLip }));
    const sx = xAt(ramp.s + 4, ramp.u + half + 3.4);
    sign.position.set(sx, surfaceHeight(ramp.s + 4, sx) + 2.4, -(ramp.s + 4));
    sign.rotation.y = -0.2;
    scene.add(sign);
  }
}

// ------------------------------------------------------------------ pool

function waterSurface() {
  const uniforms = { uTime: { value: 0 } };
  const shader = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorld;
      float ripple(vec2 p, vec2 dir, float speed, float freq) {
        return sin(dot(p, dir) * freq + uTime * speed);
      }
      void main() {
        vec2 p = vec2(vWorld.x * 0.16, vWorld.z * 0.16);
        float r = ripple(p, normalize(vec2(1.0, 0.35)), 1.9, 2.6)
                + ripple(p, normalize(vec2(-0.4, 1.0)), 1.5, 4.1) * 0.65
                + ripple(p, normalize(vec2(0.8, -0.8)), 2.4, 7.0) * 0.32;
        float edgeX = smoothstep(0.0, 0.045, vUv.x) * (1.0 - smoothstep(0.955, 1.0, vUv.x));
        float edgeY = smoothstep(0.0, 0.03, vUv.y) * (1.0 - smoothstep(0.97, 1.0, vUv.y));
        float edge = 1.0 - edgeX * edgeY;
        float foam = smoothstep(0.72, 1.0, edge) * 0.75;
        vec3 deep = vec3(0.10, 0.35, 0.45);
        vec3 shallow = vec3(0.32, 0.68, 0.76);
        vec3 color = mix(deep, shallow, 0.5 + 0.32 * r);
        color = mix(color, vec3(0.83, 0.95, 0.99), 0.16 + 0.1 * r);
        color = mix(color, vec3(0.94, 0.99, 1.0), foam);
        gl_FragColor = vec4(color, 0.9);
      }
    `,
  });
  return { uniforms, shader };
}

function addPool(scene: THREE.Scene) {
  const { start, end } = { start: CONFIG.course.lipS, end: CONFIG.course.poolEnd };
  const width = CONFIG.course.poolHalfWidth * 2;
  const center = centerAt((start + end) / 2);
  const { uniforms, shader } = waterSurface();
  const geometry = new THREE.PlaneGeometry(width, end - start, 20, 90);
  const water = new THREE.Mesh(geometry, shader);
  water.rotation.x = -Math.PI / 2;
  water.position.set(center, WATER_LEVEL - 0.02, -(start + end) / 2);
  water.name = 'pool-water';
  water.renderOrder = 2;
  scene.add(water);

  const edge = new THREE.MeshBasicMaterial({ color: c.waterFoam, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false });
  for (const side of [-1, 1]) {
    const rows: THREE.Vector3[][] = [start + 0.3, end].map(s => {
      const u = side * (CONFIG.course.poolHalfWidth - 0.1);
      return [
        new THREE.Vector3(xAt(s, u - 0.16), WATER_LEVEL + 0.01, -s),
        new THREE.Vector3(xAt(s, u + 0.16), WATER_LEVEL + 0.01, -s),
      ];
    });
    const foam = mesh(strip(rows), edge, false, false);
    foam.renderOrder = 3;
    scene.add(foam);
  }
  const entryRows = [start + 0.1, start + 0.6].map(s => {
    const row: THREE.Vector3[] = [];
    for (let i = 0; i <= 16; i++) {
      const u = -CONFIG.course.poolHalfWidth + (width * i) / 16;
      row.push(new THREE.Vector3(xAt(s, u), WATER_LEVEL + 0.02, -s));
    }
    return row;
  });
  const entry = mesh(strip(entryRows), edge, false, false);
  entry.renderOrder = 3;
  scene.add(entry);

  const ringMat = new THREE.MeshBasicMaterial({ color: c.waterFoam, transparent: true, opacity: 0.52, side: THREE.DoubleSide, depthWrite: false });
  const rings: THREE.Mesh[] = [];
  for (const [radius, s] of [[9.5, 1952], [5.2, 1952]] as const) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.16, 6, 72), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(xAt(s, 0), WATER_LEVEL + 0.035, -s);
    ring.renderOrder = 3;
    scene.add(ring);
    rings.push(ring);
  }
  const buoyMat = material('#ff7a3d', { roughness: 0.5 });
  const buoys: THREE.Mesh[] = [];
  for (const side of [-1, 1]) for (let s = start + 22; s < end - 8; s += 26) {
    const buoy = mesh(new THREE.SphereGeometry(0.28, 10, 8), buoyMat);
    buoy.position.set(xAt(s, side * (CONFIG.course.poolHalfWidth - 1.4)), WATER_LEVEL + 0.16, -s);
    scene.add(buoy);
    buoys.push(buoy);
  }

  const sign = bannerPlane(3.6, 1.8, diveSignTexture());
  const signS = CONFIG.course.diveStart + 24;
  const sx = xAt(signS, CONFIG.course.halfWidth + 5);
  sign.position.set(sx, surfaceHeight(signS, sx) + 2.8, -signS);
  sign.rotation.y = -0.28;
  scene.add(sign);

  return { uniforms, rings, buoys };
}

// ------------------------------------------------------------------ turtles

type Placement = {
  geometry: THREE.BufferGeometry;
  mat: THREE.Material;
  at: [number, number, number];
  rot?: [number, number, number];
  scale?: [number, number, number];
  color?: THREE.Color;
};

/** A patroller who sat down in the piste: shell pack, helmet, goggles, skis still on.
 *  They face downhill, so the arriving rider reads the shell first. */
function addTurtles(scene: THREE.Scene) {
  const turtles = OBSTACLES.filter(obstacle => obstacle.kind === 'turtle');
  if (!turtles.length) return;
  const blob = new THREE.SphereGeometry(1, 16, 12);
  const armGeo = new THREE.CapsuleGeometry(0.075, 0.3, 3, 8);
  const legGeo = new THREE.CapsuleGeometry(0.088, 0.32, 3, 8);
  const headGeo = new THREE.SphereGeometry(0.165, 14, 10);
  const helmetGeo = new THREE.SphereGeometry(0.205, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const goggleGeo = new THREE.BoxGeometry(0.31, 0.09, 0.07);
  const strapGeo = new THREE.TorusGeometry(0.195, 0.026, 5, 16);
  const skiGeo = new THREE.BoxGeometry(0.14, 0.05, 1.55);
  const poleGeo = new THREE.CylinderGeometry(0.022, 0.022, 1.2, 5);
  const shellMat = material(c.shell, { roughness: 0.58 });
  const rimMat = material(c.shellDark, { roughness: 0.85 });
  const suitMat = material(c.turtleSuit, { roughness: 0.92 });
  const pantsMat = material(c.pants, { roughness: 0.95 });
  const faceMat = material(c.skin, { roughness: 0.82 });
  const helmetMat = material(c.helmet, { roughness: 0.5 });
  const goggleMat = material(c.goggles, { roughness: 0.22, metalness: 0.4 });
  const skiMat = material(c.board, { roughness: 0.7 });
  const moundMat = material(c.snowShade, { roughness: 1 });
  const darkMat = material(c.ink, { roughness: 0.8 });
  const placements: Placement[] = [];
  const put = (geometry: THREE.BufferGeometry, mat: THREE.Material, at: [number, number, number],
    scale: [number, number, number] = [1, 1, 1], rot: [number, number, number] = [0, 0, 0]) =>
    placements.push({ geometry, mat, at, rot, scale });
  const both = (build: (side: number) => void) => { build(-1); build(1); };

  put(blob, moundMat, [0, 0.02, 0.03], [0.64, 0.07, 0.82]);
  // Shell pack, rim, scutes and a little tail.
  put(blob, rimMat, [0, 0.76, 0.27], [0.49, 0.5, 0.2]);
  put(blob, shellMat, [0, 0.76, 0.23], [0.45, 0.46, 0.2]);
  put(new THREE.TorusGeometry(0.41, 0.055, 7, 22), rimMat, [0, 0.76, 0.2], [1.06, 1.06, 1]);
  for (const [x, y, z, s] of [
    [0, 0.98, 0.44, 0.12], [-0.25, 0.84, 0.44, 0.1], [0.25, 0.84, 0.44, 0.1],
    [0, 0.7, 0.46, 0.11], [-0.22, 1.0, 0.4, 0.09], [0.22, 1.0, 0.4, 0.09],
  ] as const) put(blob, rimMat, [x, y, z], [s, s, s * 0.45]);
  put(new THREE.ConeGeometry(0.07, 0.22, 6), rimMat, [0, 0.5, 0.48], [1, 1, 1], [1.2, 0, 0]);
  // Padded body leaning into the turn.
  put(blob, suitMat, [0, 0.67, -0.01], [0.3, 0.35, 0.23]);
  put(new THREE.BoxGeometry(0.05, 0.3, 0.03), darkMat, [0.02, 0.68, -0.23]);
  both(side => put(blob, suitMat, [side * 0.27, 0.81, 0.01], [0.13, 0.13, 0.14]));
  both(side => put(armGeo, suitMat, [side * 0.33, 0.65, -0.1], [1, 1, 1], [-0.86, 0, -side * 0.34]));
  both(side => put(blob, darkMat, [side * 0.37, 0.49, -0.31], [0.1, 0.1, 0.1]));
  both(side => put(new THREE.BoxGeometry(0.05, 0.4, 0.04), darkMat, [side * 0.14, 0.82, -0.15], [1, 1, 1], [0.28, 0, 0]));
  // Legs out front, boots, skis.
  both(side => put(legGeo, pantsMat, [side * 0.17, 0.37, -0.25], [1, 1, 1], [-1.28, 0, -side * 0.12]));
  both(side => put(new THREE.BoxGeometry(0.2, 0.16, 0.34), darkMat, [side * 0.18, 0.15, -0.47], [1, 1, 1], [0.12, side * 0.08, 0]));
  both(side => put(skiGeo, skiMat, [side * 0.19, 0.05, -0.6]));
  both(side => put(new THREE.BoxGeometry(0.15, 0.05, 0.3), skiMat, [side * 0.19, 0.11, -1.31], [1, 1, 1], [0.28, 0, 0]));
  both(side => put(poleGeo, material(c.pole), [side * 0.48, 0.55, -0.42], [1, 1, 1], [1.35, 0, side * 0.3]));
  // Head: a real face under the helmet, goggles up on the brow.
  put(headGeo, faceMat, [0, 1.06, -0.05], [1, 1, 1], [0, 0.12, 0]);
  put(new THREE.BoxGeometry(0.25, 0.1, 0.06), darkMat, [0, 0.995, -0.2], [1, 1, 1], [0, 0.12, 0]);
  put(helmetGeo, helmetMat, [0, 1.075, -0.045], [1, 1, 1], [0, 0.12, 0]);
  put(goggleGeo, goggleMat, [0, 1.11, -0.205], [1, 1, 1], [0, 0.12, 0]);
  put(strapGeo, goggleMat, [0, 1.11, -0.04], [1, 1, 1], [Math.PI / 2, 0, 0]);
  put(blob, faceMat, [0, 1.03, -0.22], [0.055, 0.06, 0.05]);
  // Patrol pole with a little orange pennant.
  put(new THREE.CylinderGeometry(0.018, 0.022, 1.5, 5), material(c.pole), [0.4, 1.05, 0.34]);
  put(new THREE.PlaneGeometry(0.52, 0.32), new THREE.MeshStandardMaterial({ color: c.gate, side: THREE.DoubleSide }), [0.66, 1.66, 0.34]);
  put(new THREE.PlaneGeometry(0.82, 0.4), new THREE.MeshBasicMaterial({ map: turtleSignTexture(), side: THREE.DoubleSide }),
    [0.88, 0.62, -0.42], [1, 1, 1], [0.12, -0.45, 0]);

  const groups = new Map<string, Placement[]>();
  for (const part of placements) {
    const key = `${part.geometry.uuid}:${part.mat.uuid}`;
    const group = groups.get(key);
    if (group) group.push(part);
    else groups.set(key, [part]);
  }
  const root = new THREE.Object3D();
  const local = new THREE.Object3D();
  const combined = new THREE.Matrix4();
  const random = seeded(6411);
  const origins = turtles.map(obstacle => {
    const x = xAt(obstacle.s, obstacle.u);
    return {
      x,
      y: groundHeight(obstacle.s, x),
      z: -obstacle.s,
      yaw: (random() - 0.5) * 0.24,
    };
  });
  for (const group of groups.values()) {
    const instanced = new THREE.InstancedMesh(group[0].geometry, group[0].mat, group.length * turtles.length);
    let index = 0;
    for (const part of group) {
      local.position.set(...part.at);
      local.rotation.set(...(part.rot ?? [0, 0, 0]));
      local.scale.set(...(part.scale ?? [1, 1, 1]));
      local.updateMatrix();
      for (const origin of origins) {
        root.position.set(origin.x, origin.y, origin.z);
        root.rotation.set(0, origin.yaw, 0);
        root.updateMatrix();
        instanced.setMatrixAt(index++, combined.multiplyMatrices(root.matrix, local.matrix));
      }
    }
    instanced.castShadow = true;
    instanced.receiveShadow = true;
    instanced.computeBoundingSphere();
    instanced.name = 'turtle-patrol';
    scene.add(instanced);
  }
}

// ------------------------------------------------------------------ jump barriers

function addJumpBarriers(scene: THREE.Scene) {
  const barriers = OBSTACLES.filter(obstacle => obstacle.kind === 'barrier');
  const orange = material(c.gate, { roughness: 0.72 });
  const snow = material(c.snow, { roughness: 0.96 });
  const dark = material(c.ink, { roughness: 0.8 });
  const signTexture = jumpSignTexture();

  for (const obstacle of barriers) {
    const x = xAt(obstacle.s, obstacle.u);
    const y = groundHeight(obstacle.s, x);
    const yaw = -Math.atan(centerSlope(obstacle.s));
    const group = new THREE.Group();
    group.name = `jump-barrier-${obstacle.id}`;
    group.position.set(x, y, -obstacle.s);
    group.rotation.y = yaw;

    for (const height of [0.5, 0.94]) {
      const rail = mesh(new THREE.BoxGeometry(obstacle.width, 0.2, 0.28), orange);
      rail.position.y = height;
      group.add(rail);
      const cap = mesh(new THREE.BoxGeometry(obstacle.width + 0.08, 0.09, 0.34), snow);
      cap.position.y = height + 0.14;
      group.add(cap);
    }
    const top = mesh(new THREE.BoxGeometry(obstacle.width, 0.18, 0.7), snow);
    top.position.y = obstacle.height - 0.09;
    group.add(top);

    for (const side of [-1, 0, 1]) {
      const localU = side * (obstacle.width / 2 - 0.18);
      const ground = groundHeight(obstacle.s, xAt(obstacle.s, obstacle.u + localU)) - y;
      const post = mesh(new THREE.BoxGeometry(0.18, obstacle.height - ground, 0.22), dark);
      post.position.set(localU, ground + (obstacle.height - ground) / 2, 0);
      group.add(post);
    }

    const panel = bannerPlane(3.1, 0.82, signTexture);
    panel.position.set(0, 0.7, 0.39);
    group.add(panel);
    scene.add(group);

    const signS = obstacle.s - 22;
    const signU = obstacle.u + obstacle.width / 2 + 2.2;
    const signX = xAt(signS, signU);
    const signY = surfaceHeight(signS, signX);
    const marker = new THREE.Group();
    marker.position.set(signX, signY, -signS);
    marker.rotation.y = -Math.atan(centerSlope(signS));
    const pole = mesh(new THREE.CylinderGeometry(0.055, 0.07, 2.2, 7), dark);
    pole.position.y = 1.1;
    marker.add(pole);
    const board = bannerPlane(2.25, 1.12, signTexture);
    board.position.y = 1.85;
    marker.add(board);
    scene.add(marker);
  }
}

// ------------------------------------------------------------------ arches & finish

function addArch(scene: THREE.Scene, s: number, title: string, subtitle: string, options: {
  span?: number; height?: number; accent?: string; stamp?: string;
}) {
  const span = options.span ?? 34;
  const height = options.height ?? 7.6;
  const group = new THREE.Group();
  const centerX = xAt(s, 0);
  const centerY = surfaceHeight(s, centerX);
  group.position.set(centerX, centerY, -s);
  group.rotation.y = -Math.atan(centerSlope(s));
  const pylonMat = material(c.pole, { roughness: 0.5 });
  for (const side of [-1, 1]) {
    const u = side * span / 2;
    const groundY = surfaceHeight(s, xAt(s, u)) - centerY;
    const pylon = mesh(new THREE.CylinderGeometry(0.18, 0.26, height, 8), pylonMat);
    pylon.position.set(u, groundY + height / 2, 0);
    group.add(pylon);
    const foot = mesh(new THREE.CylinderGeometry(0.7, 0.9, 0.5, 10), material(c.ink));
    foot.position.set(u, groundY + 0.25, 0);
    group.add(foot);
    for (let i = 0; i < 6; i++) {
      const flag = mesh(new THREE.PlaneGeometry(0.6, 0.36), new THREE.MeshStandardMaterial({
        color: i % 2 ? c.snow : (options.accent ?? c.gate), side: THREE.DoubleSide,
      }), false, false);
      flag.position.set(u + side * 0.5, groundY + 1.4 + i * 0.62, 0);
      group.add(flag);
    }
  }
  const banner = bannerPlane(span - 1.2, 2.2, bannerTexture(title, subtitle, {
    background: c.ink, ink: c.snow, accent: options.accent ?? c.gate, stamp: options.stamp,
    aspect: (span - 1.2) / 2.2,
  }));
  banner.position.set(0, height - 0.3, 0);
  group.add(banner);
  const beam = mesh(new THREE.BoxGeometry(span, 0.16, 0.16), pylonMat);
  beam.position.set(0, height + 0.85, 0);
  group.add(beam);
  scene.add(group);
  return group;
}

/** A low race banner on the outside of the turn, naming each classic section. */
function addSectionSign(scene: THREE.Scene, section: typeof SECTIONS[number], index: number) {
  const s = section.s + 12;
  const side = section.side;
  const u = side * (CONFIG.course.halfWidth + 5);
  const x = xAt(s, u);
  const base = surfaceHeight(s, x);
  const group = new THREE.Group();
  group.position.set(x, base, -s);
  group.rotation.y = -side * 0.3;
  const poleMat = material(c.pole, { roughness: 0.5 });
  for (const offset of [-2.35, 2.35]) {
    const pole = mesh(new THREE.CylinderGeometry(0.055, 0.075, 2.9, 6), poleMat);
    pole.position.set(offset, 1.4, 0);
    group.add(pole);
  }
  const board = bannerPlane(5.4, 1.29, bannerTexture(section.en, `${section.zh} · ${section.note}`, {
    background: c.ink, ink: c.snow, accent: c.gate, stamp: `SECTION 0${index + 1}`,
  }));
  board.position.set(0, 2.55, 0);
  group.add(board);
  const foot = mesh(new THREE.BoxGeometry(5.1, 0.16, 0.5), material(c.ink), false, true);
  foot.position.set(0, 0.08, 0);
  group.add(foot);
  scene.add(group);
}

function addFinishLine(scene: THREE.Scene) {
  const s = CONFIG.course.poolEnd;
  const tiles = 24;
  for (let i = 0; i < tiles; i++) {
    const u0 = -CONFIG.course.halfWidth + (CONFIG.course.halfWidth * 2 * i) / tiles;
    const u1 = -CONFIG.course.halfWidth + (CONFIG.course.halfWidth * 2 * (i + 1)) / tiles;
    for (let j = 0; j < 2; j++) {
      const from = s + 1.4 + j * 0.55;
      const to = from + 0.55;
      const quad = strip([
        [groundPoint(from, u0, 0.045), groundPoint(from, u1, 0.045)],
        [groundPoint(to, u0, 0.045), groundPoint(to, u1, 0.045)],
      ]);
      const tile = mesh(quad, new THREE.MeshBasicMaterial({
        color: (i + j) % 2 ? c.ink : c.snow, side: THREE.DoubleSide,
      }), false, false);
      scene.add(tile);
    }
  }
}

// ------------------------------------------------------------------ plants & props

type Tree = { x: number; s: number; y: number; height: number; radius: number };

function plantTrees(mobile: boolean) {
  const random = seeded(40217);
  const trees: Tree[] = [];
  for (let s = -70; s < 2140; s += 5.2) {
    for (const side of [-1, 1]) {
      if (random() < 0.26) continue;
      const layers = random() < 0.52 ? 1 : 2;
      for (let layer = 0; layer < layers; layer++) {
        const au = 24 + layer * 42 + random() * 44 + (random() < 0.18 ? random() * 170 : 0)
          + (random() < 0.1 ? random() * 400 : 0);
        if (mobile && random() < 0.45) continue;
        const ss = s + random() * 5;
        const x = xAt(ss, side * au);
        if (isPool(ss, x)) continue;
        if (ss > 1840 && ss < 1910 && au < 60) continue;
        const y = groundHeight(ss, x);
        const nx = (groundHeight(ss, x + 1.4) - groundHeight(ss, x - 1.4)) / 2.8;
        const ns = (groundHeight(ss + 1.4, x) - groundHeight(ss - 1.4, x)) / 2.8;
        const slope = Math.hypot(nx, ns);
        if (slope > 0.72) continue;
        trees.push({ x, s: ss, y, height: 7.5 + random() * 9 + layer * 1.6, radius: 0.65 + random() * 0.5 });
      }
    }
  }
  return trees;
}

type SceneryPlacement = {
  position: THREE.Vector3;
  scale: THREE.Vector3;
  yaw: number;
  variant: number;
  color?: THREE.Color;
};
type SceneryPart = {
  geometry: THREE.BufferGeometry;
  farGeometry?: THREE.BufferGeometry;
  distantGeometry?: THREE.BufferGeometry;
  material: THREE.Material;
  tint?: boolean;
};

// Spatial batches allow frustum culling instead of submitting the entire forest.
function addSceneryChunks(scene: THREE.Scene, name: string, placements: SceneryPlacement[],
  models: SceneryPart[][], lodDistance?: number) {
  const cellSize = 128;
  const chunks = new Map<string, SceneryPlacement[]>();
  for (const item of placements) {
    const key = `${Math.floor(item.position.x / cellSize)}:${Math.floor(item.position.z / cellSize)}`;
    const chunk = chunks.get(key);
    if (chunk) chunk.push(item);
    else chunks.set(key, [item]);
  }
  const root = new THREE.Group();
  root.name = `${name}-spatial-batches`;
  const dummy = new THREE.Object3D();
  for (const [key, items] of chunks) {
    const bounds = new THREE.Box3().setFromPoints(items.map(item => item.position));
    const origin = bounds.getCenter(new THREE.Vector3());
    const chunk = lodDistance === undefined ? new THREE.Group() : new THREE.LOD();
    chunk.name = `${name}-cell-${key}`;
    chunk.position.copy(origin);
    const levels = lodDistance === undefined ? ['near'] as const
      : models.some(parts => parts.some(part => part.distantGeometry)) ? ['near', 'far', 'distant'] as const
        : ['near', 'far'] as const;
    for (const detail of levels) {
      const level = new THREE.Group();
      level.name = `${chunk.name}-${detail}`;
      for (const [variant, parts] of models.entries()) {
        const instances = items.filter(item => item.variant === variant);
        if (!instances.length) continue;
        for (const [partIndex, part] of parts.entries()) {
          const geometry = detail === 'distant' ? (part.distantGeometry ?? part.farGeometry ?? part.geometry)
            : detail === 'far' ? (part.farGeometry ?? part.geometry) : part.geometry;
          const batch = new THREE.InstancedMesh(geometry, part.material, instances.length);
          batch.name = `${level.name}-v${variant}-part${partIndex}`;
          instances.forEach((item, index) => {
            dummy.position.copy(item.position).sub(origin);
            dummy.rotation.set(0, item.yaw, 0);
            dummy.scale.copy(item.scale);
            dummy.updateMatrix();
            batch.setMatrixAt(index, dummy.matrix);
            if (part.tint && item.color) batch.setColorAt(index, item.color);
          });
          batch.instanceMatrix.needsUpdate = true;
          if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
          batch.castShadow = detail !== 'distant';
          batch.receiveShadow = true;
          batch.frustumCulled = true;
          batch.computeBoundingBox();
          batch.computeBoundingSphere();
          level.add(batch);
        }
      }
      if (chunk instanceof THREE.LOD) {
        chunk.addLevel(level, detail === 'near' ? 0 : detail === 'far' ? lodDistance! : 520, 0.15);
      } else chunk.add(level);
    }
    root.add(chunk);
  }
  scene.add(root);
}

function addForest(scene: THREE.Scene, trees: Tree[], mobile: boolean) {
  const random = seeded(2213);
  const snowPine = createSceneryMaterial();
  const models: SceneryPart[][] = [0, 1, 2].map(variant => [{
    geometry: createSnowTreeGeometry(variant, 'near'),
    farGeometry: createSnowTreeGeometry(variant, 'far'),
    distantGeometry: createSnowTreeGeometry(variant, 'distant'),
    material: snowPine,
  }]);
  const placements = trees.map((tree): SceneryPlacement => {
    const scale = tree.height / SNOW_TREE_HEIGHT;
    // A grove shares one species, so each cell is ONE draw, not three variant draws.
    const grove = Math.abs((Math.floor(tree.x / 128) * 73856093) ^ (Math.floor(-tree.s / 128) * 19349663));
    return {
      position: new THREE.Vector3(tree.x, tree.y, -tree.s),
      scale: new THREE.Vector3(scale * tree.radius, scale, scale * tree.radius),
      yaw: random() * Math.PI * 2,
      variant: grove % models.length,
    };
  });
  addSceneryChunks(scene, 'snow-forest', placements, models, mobile ? 95 : 140);
}

function addEdgeFlags(scene: THREE.Scene) {
  const dye = new THREE.MeshBasicMaterial({ color: c.gate, transparent: true, opacity: 0.42, depthWrite: false });
  for (const side of [-1, 1]) {
    const rows: THREE.Vector3[][] = [];
    for (let s = -10; s <= 2050; s += 6) {
      const u = side * (CONFIG.course.halfWidth + 0.7);
      rows.push([groundPoint(s, u - 0.24, 0.045), groundPoint(s, u + 0.24, 0.045)]);
    }
    scene.add(mesh(strip(rows), dye, false, false));
  }
  const prototype = createCourseFlag('#ffffff');
  const models: SceneryPart[][] = [[
    { geometry: prototype.hardware.geometry, material: prototype.hardware.material },
    { geometry: prototype.cloth.geometry, material: prototype.cloth.material, tint: true },
  ]];
  const placements: SceneryPlacement[] = [];
  const colors = [new THREE.Color(c.gate), new THREE.Color(c.gateAlt)];
  for (let s = -10, i = 0; s <= 2050; s += 24, i++) {
    for (const side of [-1, 1]) {
      const u = side * (CONFIG.course.halfWidth + 1.6);
      const x = xAt(s, u);
      placements.push({
        position: new THREE.Vector3(x, groundHeight(s, x), -s),
        scale: new THREE.Vector3(1, 1, 1),
        yaw: side > 0 ? Math.PI : 0,
        variant: 0,
        color: colors[(i + (side > 0 ? 1 : 0)) % colors.length],
      });
    }
  }
  addSceneryChunks(scene, 'course-edge-flags', placements, models);
}

function addRocks(scene: THREE.Scene) {
  const random = seeded(77123);
  const stoneSnow = createSceneryMaterial();
  const models: SceneryPart[][] = [0, 1, 2].map(variant => [{
    geometry: createSnowRockGeometry(variant, 'near'),
    farGeometry: createSnowRockGeometry(variant, 'far'),
    material: stoneSnow,
  }]);
  const placements: SceneryPlacement[] = [];
  for (let i = 0; i < 160; i++) {
    const s = -40 + random() * 2140;
    const side = random() > 0.5 ? 1 : -1;
    // A readable foreground band, still outside the piste and every gameplay collider.
    const u = side * (26 + random() * (i % 3 === 0 ? 32 : 210));
    const x = xAt(s, u);
    if (isPool(s, x)) continue;
    const size = 0.7 + random() * 1.9;
    placements.push({
      position: new THREE.Vector3(x, groundHeight(s, x) - 0.04, -s),
      yaw: random() * Math.PI * 2,
      scale: new THREE.Vector3(size, size * (0.55 + random() * 0.35), size * (0.8 + random() * 0.4)),
      variant: i % models.length,
    });
  }
  addSceneryChunks(scene, 'snow-rocks', placements, models, 135);
}

// ------------------------------------------------------------------ crystals

function addCrystals(scene: THREE.Scene) {
  const geometry = new THREE.OctahedronGeometry(0.34, 0);
  const coreMat = new THREE.MeshStandardMaterial({
    color: c.crystal, emissive: c.crystalCore, emissiveIntensity: 0.85, roughness: 0.2, metalness: 0.1,
    transparent: true, opacity: 0.94,
  });
  const haloMat = new THREE.SpriteMaterial({
    map: glowTexture(), color: c.crystal, transparent: true, opacity: 0.55,
    depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const items = CRYSTALS.map(crystal => {
    const group = new THREE.Group();
    const x = xAt(crystal.s, crystal.u);
    group.position.set(x, crystal.y, -crystal.s);
    const core = new THREE.Mesh(geometry, coreMat);
    core.scale.set(0.8, 1.35, 0.8);
    core.castShadow = true;
    group.add(core);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.025, 5, 24), new THREE.MeshBasicMaterial({
      color: c.crystal, transparent: true, opacity: 0.6,
    }));
    ring.rotation.x = Math.PI / 2;
    group.add(ring);
    const halo = new THREE.Sprite(haloMat.clone());
    halo.scale.set(1.9, 1.9, 1);
    group.add(halo);
    scene.add(group);
    return { id: crystal.id, group, core, ring, baseY: crystal.y, phase: crystal.s * 0.03, halo };
  });
  return items;
}

// ------------------------------------------------------------------ build

export function createCourse(scene: THREE.Scene, mobile: boolean) {
  const trees = plantTrees(mobile);
  addTerrain(scene);
  const gates = addGates(scene);
  for (const ramp of RAMPS) addRamp(scene, ramp);
  const pool = addPool(scene);
  addFinishLine(scene);
  addTurtles(scene);
  addJumpBarriers(scene);
  addForest(scene, trees, mobile);
  addEdgeFlags(scene);
  addRocks(scene);
  const crystals = addCrystals(scene);

  const startArch = addArch(scene, 10, 'START SCHUSS', 'STREIF LINE · 2062 M', { span: 36, height: 8.4, accent: c.gate, stamp: 'SNOWLINE 04' });
  addArch(scene, CONFIG.stages[1].startS, 'STAGE 02', '中级道 · KARUSELL 长右弯', { span: 32, height: 8.2, accent: c.gateAlt });
  addArch(scene, CONFIG.stages[2].startS, 'STAGE 03', '高级道 · HAUSBERGKANTE', { span: 30, height: 8.2, accent: c.gate });
  addArch(scene, CONFIG.course.lipS, 'BIG AIR', '双击 · 空翻入水', { span: 42, height: 12.4, accent: c.rampLip, stamp: 'FINAL JUMP' });
  const finishArch = addArch(scene, CONFIG.course.poolEnd, 'FINISH', 'STREIF LINE · 全程 2062 M', { span: 34, height: 8.6, accent: c.gateAlt });
  SECTIONS.forEach((section, index) => {
    if (section.id !== 'startschuss' && section.id !== 'mausefalle') addSectionSign(scene, section, index);
  });
  const mausefalle = SECTIONS.find(section => section.id === 'mausefalle')!;
  addArch(scene, mausefalle.s + 4, 'MAUSEFALLE', 'STEEP LEFT · 陡降左弯', { span: 30, height: 7.4, accent: c.gate, stamp: 'STREIF 01' });

  const startGateMat = new THREE.MeshBasicMaterial({ color: c.gate, transparent: true, opacity: 0.5, side: THREE.DoubleSide });
  const startRows = [-0.3, 0.3].map(offset => {
    const row: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const u = -CONFIG.course.halfWidth + (CONFIG.course.halfWidth * 2 * i) / 12;
      row.push(groundPoint(offset, u, 0.04));
    }
    return row;
  });
  scene.add(mesh(strip(startRows), startGateMat, false, false));

  const gateColor = new THREE.Color(c.gate);
  const gatePassed = new THREE.Color(c.gatePassed);
  const gateMissed = new THREE.Color('#7e939c');

  return {
    gates,
    startArch,
    finishArch,
    update(state: RunState, elapsed: number) {
      for (const [id, mats] of gates) {
        const color = state.gates.includes(id) ? gatePassed : state.missed.includes(id) ? gateMissed : gateColor;
        mats.flag.color.copy(color);
        mats.line.color.copy(color);
      }
      for (const item of crystals) {
        const alive = !state.crystals.includes(item.id);
        item.group.visible = alive;
        if (!alive) continue;
        const bob = Math.sin(elapsed * 2.2 + item.phase) * 0.12;
        item.group.position.y = item.baseY + bob;
        item.core.rotation.y = elapsed * 1.4 + item.phase;
        item.ring.rotation.z = elapsed * 0.9 + item.phase;
        item.halo.material.opacity = 0.45 + Math.sin(elapsed * 3 + item.phase) * 0.14;
      }
      pool.uniforms.uTime.value = elapsed;
      const pulse = 1 + Math.sin(elapsed * 1.6) * 0.02;
      pool.rings.forEach((ring, i) => ring.scale.setScalar(pulse - i * 0.01));
      pool.buoys.forEach((buoy, i) => { buoy.position.y = WATER_LEVEL + 0.16 + Math.sin(elapsed * 2 + i) * 0.05; });
    },
    diagnostics() {
      return {
        trees: trees.length,
        gates: gates.size,
        crystals: crystals.length,
        turtles: OBSTACLES.filter(obstacle => obstacle.kind === 'turtle').length,
        barriers: OBSTACLES.filter(obstacle => obstacle.kind === 'barrier').length,
        ramps: RAMPS.length,
      };
    },
  };
}
