import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function fabricNormal() {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    data[i] = 128 + Math.round(Math.sin(x * Math.PI / 2) * 28);
    data[i + 1] = 128 + Math.round(Math.cos(y * Math.PI / 2) * 28);
    data[i + 2] = 250; data[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(6, 6);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function packRigidParts(group: THREE.Group) {
  const buckets = new Map<THREE.Material, THREE.Mesh[]>();
  for (const child of group.children) {
    if (!(child instanceof THREE.Mesh) || Array.isArray(child.material)) continue;
    const bucket = buckets.get(child.material) ?? [];
    bucket.push(child); buckets.set(child.material, bucket);
  }
  for (const [material, meshes] of buckets) {
    if (meshes.length < 2) continue;
    const sources = meshes.map(mesh => {
      mesh.updateMatrix();
      const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      return geometry.applyMatrix4(mesh.matrix);
    });
    const geometry = mergeGeometries(sources);
    sources.forEach(source => source.dispose());
    if (!geometry) continue;
    const combined = new THREE.Mesh(geometry, material);
    combined.name = `${group.name}-${material.name}`;
    combined.castShadow = true; combined.receiveShadow = true;
    meshes.forEach(mesh => { group.remove(mesh); mesh.geometry.dispose(); });
    group.add(combined);
  }
}

function earOutline(width: number, height: number) {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.bezierCurveTo(-width * 0.62, height * 0.24, -width * 0.25, height * 0.85, -width * 0.07, height);
  shape.bezierCurveTo(width * 0.06, height * 1.08, width * 0.35, height * 0.46, width / 2, height * 0.05);
  shape.quadraticCurveTo(0, -height * 0.08, -width / 2, 0);
  return shape;
}

export function createRider() {
  const weave = fabricNormal();
  const cloth = (name: string, color: string) => {
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.88, normalMap: weave, normalScale: new THREE.Vector2(0.13, 0.13) });
    material.name = name;
    return material;
  };
  const smooth = (name: string, color: string, roughness = 0.65, metalness = 0) => {
    const material = new THREE.MeshStandardMaterial({ color, roughness, metalness });
    material.name = name;
    return material;
  };
  const mats = {
    ivory: cloth('ivory-nylon', '#eee5d4'), seam: cloth('warm-seams', '#cfbea6'),
    charcoal: cloth('charcoal-nylon', '#343336'), rubber: smooth('rubber', '#23262a'),
    orange: cloth('ginger-orange', '#dd6914'), stripe: cloth('tabby-stripe', '#8e3614'),
    innerEar: cloth('cream-ear', '#f3cfad'), pack: cloth('orange-backpack', '#c9681f'),
    hair: smooth('ash-brown-hair', '#796049', 0.93), hairLight: smooth('hair-highlights', '#a18361', 0.9),
    skin: smooth('skin', '#efb38c', 0.94), blush: smooth('cheeks', '#e99780'),
    eyeWhite: smooth('eye-white', '#fff6e6'), iris: smooth('amber-iris', '#ad6729', 0.38),
    pupil: smooth('pupil', '#302722'), glint: smooth('lens-glint', '#fff3d9', 0.24),
    metal: smooth('brass-hardware', '#db9d48', 0.32, 0.6),
    lens: smooth('amber-goggle-lens', '#9a4619', 0.18, 0.58),
    board: smooth('ivory-board', '#eee1c7', 0.46),
  };
  const group = new THREE.Group(); group.name = 'snowboarder';
  group.userData.design = 'orange-tabby / oversized ears / ivory puffer';
  const addGroup = (parent: THREE.Object3D, name: string, x = 0, y = 0, z = 0) => {
    const child = new THREE.Group(); child.name = name; child.position.set(x, y, z); parent.add(child); return child;
  };
  const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
  };
  const box = (w: number, h: number, d: number, r = 0.035) => new RoundedBoxGeometry(w, h, d, 3, r);
  const oval = (parent: THREE.Object3D, material: THREE.Material, position: number[], scale: number[], segments = 20) => {
    const mesh = add(parent, new THREE.SphereGeometry(1, segments, 14), material, ...position as [number, number, number]);
    mesh.scale.set(...scale as [number, number, number]); return mesh;
  };
  const tube = (parent: THREE.Object3D, points: THREE.Vector3[], radius: number, material: THREE.Material) =>
    add(parent, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 16, radius, 6, false), material);
  const flipPivot = addGroup(group, 'flip-pivot', 0, 0.8);
  const stance = addGroup(flipPivot, 'sideways-stance', 0, -0.8);
  stance.rotation.y = Math.PI / 2;
  const edge = addGroup(stance, 'board-edge');
  const pose = addGroup(edge, 'body-pose');
  const board = addGroup(edge, 'single-snowboard');
  const boardShape = new THREE.Shape();
  boardShape.moveTo(-0.8, -0.255);
  boardShape.bezierCurveTo(-1.28, -0.26, -1.28, 0.26, -0.8, 0.255);
  boardShape.lineTo(0.8, 0.255);
  boardShape.bezierCurveTo(1.28, 0.26, 1.28, -0.26, 0.8, -0.255);
  boardShape.closePath();
  const boardGeo = new THREE.ExtrudeGeometry(boardShape, { depth: 0.045, bevelEnabled: true, bevelThickness: 0.013, bevelSize: 0.012, bevelSegments: 2, steps: 1, curveSegments: 16 });
  boardGeo.rotateX(-Math.PI / 2);
  const bp = boardGeo.getAttribute('position');
  for (let i = 0; i < bp.count; i++) bp.setY(i, bp.getY(i) + 0.045 + Math.pow(Math.max(0, Math.abs(bp.getX(i)) - 0.74), 2) * 0.85);
  boardGeo.computeVertexNormals();
  const boardPixels = new Uint8Array(256 * 96 * 4);
  for (let row = 0; row < 96; row++) for (let column = 0; column < 256; column++) {
    const x = column / 255 * 2.36 - 1.18, z = row / 95 * 0.53 - 0.265;
    const edgePattern = Math.sin(x * 13 + z * 9) + Math.cos(x * 6 - z * 18) + Math.sin(x * 35 + z * 22) * 0.2;
    const color = Math.abs(x) > 0.78 + Math.sin(z * 20) * 0.09 ? [221, 115, 34] : edgePattern > 0.5 ? [52, 51, 54] : [238, 225, 199];
    boardPixels.set([...color, 255], (row * 256 + column) * 4);
  }
  const boardMap = new THREE.DataTexture(boardPixels, 256, 96);
  boardMap.colorSpace = THREE.SRGBColorSpace; boardMap.magFilter = THREE.LinearFilter;
  boardMap.minFilter = THREE.LinearMipmapLinearFilter; boardMap.generateMipmaps = true; boardMap.needsUpdate = true;
  const boardUV = boardGeo.getAttribute('uv');
  for (let i = 0; i < bp.count; i++) boardUV.setXY(i, (bp.getX(i) + 1.18) / 2.36, (bp.getZ(i) + 0.265) / 0.53);
  const boardMaterial = mats.board.clone(); boardMaterial.color.set('#ffffff'); boardMaterial.map = boardMap;
  add(board, boardGeo, boardMaterial);
  for (const side of [-1, 1]) {
    const detail = add(board, box(0.37, 0.01, 0.39, 0.04), mats.orange, side * 0.73, 0.092, 0);
    detail.rotation.z = side * 0.13;
    const stripe = add(board, box(0.17, 0.012, 0.46, 0.02), mats.charcoal, side * 0.29, 0.087, 0);
    stripe.rotation.y = -0.35;
  }
  packRigidParts(board);

  add(pose, box(0.56, 0.32, 0.38, 0.1), mats.charcoal, 0, 0.95, 0.04).name = 'hips';
  const torso = addGroup(pose, 'jacket-torso', 0, 1.03, 0.01);
  add(torso, box(0.72, 0.67, 0.49, 0.155), mats.ivory, 0, 0.25, 0);
  add(torso, box(0.71, 0.075, 0.47, 0.035), mats.seam, 0, -0.047, 0.01);
  add(torso, box(0.69, 0.07, 0.47, 0.035), mats.ivory, 0, -0.027, 0.008);
  for (const side of [-1, 1]) {
    const chest = add(torso, box(0.18, 0.24, 0.035, 0.018), mats.charcoal, side * 0.105, 0.43, -0.242);
    chest.rotation.z = side * -0.12;
    const pocket = add(torso, box(0.135, 0.025, 0.028, 0.01), mats.orange, side * 0.21, 0.1, -0.247);
    pocket.rotation.z = side * 0.42;
    for (const y of [0.13, 0.32]) tube(torso, [V(side * 0.04, y, -0.25), V(side * 0.24, y - 0.012, -0.228), V(side * 0.354, y, 0), V(side * 0.22, y + 0.02, 0.23)], 0.0035, mats.seam);
  }
  tube(torso, [V(0, -0.06, -0.246), V(0, 0.27, -0.253), V(0, 0.56, -0.228)], 0.009, mats.rubber);
  add(torso, box(0.029, 0.048, 0.022, 0.009), mats.metal, 0, 0.39, -0.267);
  const hood = add(torso, new THREE.TorusGeometry(0.245, 0.085, 10, 28), mats.ivory, 0, 0.57, 0.035);
  hood.rotation.x = Math.PI / 2; hood.scale.set(1.14, 0.92, 1);
  add(torso, box(0.33, 0.19, 0.08, 0.05), mats.charcoal, 0, 0.565, -0.145);

  const pack = addGroup(torso, 'backpack', 0, 0.27, 0.30);
  add(pack, box(0.465, 0.545, 0.185, 0.085), mats.rubber);
  add(pack, box(0.45, 0.53, 0.235, 0.09), mats.pack, 0, 0.005, 0.033);
  add(pack, box(0.365, 0.24, 0.045, 0.058), mats.rubber, 0, 0.14, 0.14);
  add(pack, box(0.34, 0.216, 0.044, 0.051), mats.orange, 0, 0.151, 0.153);
  add(pack, box(0.33, 0.17, 0.025, 0.035), mats.pack, 0, -0.13, 0.15);
  tube(pack, [V(-0.1, 0.255, 0), V(-0.075, 0.315, 0), V(0.075, 0.315, 0), V(0.1, 0.255, 0)], 0.016, mats.rubber);
  oval(pack, mats.stripe, [0, 0.12, 0.181], [0.042, 0.031, 0.007], 12);
  for (const [x, y] of [[-0.052, 0.157], [-0.02, 0.183], [0.021, 0.183], [0.052, 0.157]]) oval(pack, mats.stripe, [x, y, 0.183], [0.013, 0.019, 0.008], 12);
  for (const side of [-1, 1]) {
    add(pack, box(0.044, 0.021, 0.045, 0.008), mats.rubber, side * 0.218, 0.04, 0.12);
    const strap = tube(torso, [V(side * 0.19, -0.015, -0.245), V(side * 0.24, 0.3, -0.26), V(side * 0.24, 0.58, -0.13), V(side * 0.23, 0.59, 0.1), V(side * 0.21, 0.4, 0.29)], 0.036, mats.pack);
    strap.name = `backpack-strap-${side}`;
    add(torso, box(0.075, 0.052, 0.03, 0.008), mats.metal, side * 0.235, 0.255, -0.28);
  }
  packRigidParts(pack);

  const head = addGroup(torso, 'rider-head', 0, 0.89, -0.035);
  const face = oval(head, mats.skin, [0, -0.055, -0.055], [0.293, 0.31, 0.265], 32);
  face.name = 'sculpted-face';
  for (const side of [-1, 1]) {
    oval(head, mats.skin, [side * 0.279, -0.06, -0.038], [0.055, 0.088, 0.038]);
    oval(head, mats.blush, [side * 0.184, -0.128, -0.251], [0.048, 0.019, 0.008]);
    const eye = addGroup(head, `eye-${side}`, side * 0.118, -0.024, -0.287);
    eye.rotation.y = -side * 0.18;
    oval(eye, mats.pupil, [0, 0.002, 0], [0.084, 0.089, 0.018]);
    oval(eye, mats.eyeWhite, [0, -0.009, -0.012], [0.073, 0.072, 0.012]);
    oval(eye, mats.iris, [-side * 0.009, -0.008, -0.025], [0.045, 0.061, 0.009]);
    oval(eye, mats.pupil, [-side * 0.009, 0.002, -0.034], [0.023, 0.043, 0.006]);
    oval(eye, mats.glint, [-0.018, 0.026, -0.042], [0.013, 0.018, 0.004], 12);
    oval(eye, mats.glint, [0.016, -0.034, -0.039], [0.006, 0.007, 0.003], 10);
    tube(eye, [V(-0.078, 0.048, -0.014), V(0, 0.083, -0.014), V(0.077, 0.044, -0.014)], 0.01, mats.pupil);
    packRigidParts(eye);
  }
  oval(head, mats.skin, [0, -0.11, -0.318], [0.027, 0.023, 0.037], 16);
  const smile = new THREE.Shape();
  smile.moveTo(-0.068, 0); smile.quadraticCurveTo(0, -0.023, 0.067, 0.014);
  smile.quadraticCurveTo(0.04, -0.075, -0.022, -0.06); smile.quadraticCurveTo(-0.055, -0.051, -0.068, 0);
  const mouth = add(head, new THREE.ShapeGeometry(smile, 16), mats.pupil, 0, -0.178, -0.304);
  mouth.rotation.y = Math.PI;
  oval(head, mats.blush, [0.013, -0.214, -0.307], [0.032, 0.014, 0.004], 12);
  add(head, box(0.06, 0.012, 0.009, 0.004), mats.eyeWhite, -0.008, -0.183, -0.309);

  oval(head, mats.hair, [0, 0.038, 0.035], [0.318, 0.279, 0.283], 28);
  function hairLock(points: THREE.Vector3[], width: number, material: THREE.Material) {
    const curve = new THREE.CatmullRomCurve3(points);
    const frames = curve.computeFrenetFrames(10, false);
    const positions: number[] = [], uv: number[] = [], indices: number[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10, center = curve.getPoint(t);
      const radius = width * (0.32 + Math.sin(t * Math.PI * 0.85) * 0.68) * Math.pow(1 - t, 0.55) + 0.002;
      for (let j = 0; j <= 8; j++) {
        const angle = j / 8 * Math.PI * 2;
        const point = center.clone().addScaledVector(frames.normals[i], Math.cos(angle) * radius).addScaledVector(frames.binormals[i], Math.sin(angle) * radius * 0.55);
        positions.push(point.x, point.y, point.z); uv.push(j / 8, t);
        if (i < 10 && j < 8) { const a = i * 9 + j; indices.push(a, a + 1, a + 9, a + 1, a + 10, a + 9); }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices); geometry.computeVertexNormals(); add(head, geometry, material);
  }
  for (let i = 0; i < 9; i++) {
    const x = (i - 4) * 0.063;
    hairLock([V(x - 0.045, 0.2, -0.207), V(x + 0.022, 0.095, -0.3), V(x + 0.009, 0.045 - (i % 3) * 0.021, -0.317), V(x - 0.045, 0.04 - (i % 3) * 0.05, -0.313)], 0.056, i % 3 ? mats.hair : mats.hairLight);
  }
  for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
    const z = -0.18 + i * 0.082;
    hairLock([V(side * 0.26, 0.15, z), V(side * 0.319, -0.04, z + 0.018), V(side * (0.32 + (i % 2) * 0.035), -0.15, z + 0.008), V(side * 0.39, -0.11 - (i % 3) * 0.025, z + 0.065)], 0.056, i % 2 ? mats.hair : mats.hairLight);
  }
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 0.11;
    hairLock([V(x, 0.11, 0.254), V(x, -0.11, 0.31), V(x + 0.05, -0.17, 0.345)], 0.069, mats.hair);
  }

  const hat = addGroup(head, 'orange-tabby-hat', 0, 0.14, 0.01);
  const shell = add(hat, new THREE.SphereGeometry(0.342, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.54), mats.orange);
  shell.scale.set(1.04, 0.88, 1);
  const brim = add(hat, new THREE.TorusGeometry(0.327, 0.031, 8, 36), mats.pack, 0, -0.033, 0);
  brim.rotation.x = Math.PI / 2; brim.scale.set(1.065, 1, 1);
  for (const phi of [1.13, 1.57, 2.01, 4.27, 4.71, 5.15]) {
    const geometry = new THREE.SphereGeometry(0.344, 5, 15, phi, 0.125, 0.16, 1.22);
    geometry.scale(1.04, 0.88, 1); add(hat, geometry, mats.stripe);
  }
  for (const side of [-1, 1]) {
    const ear = addGroup(hat, side < 0 ? 'cat-ear-left' : 'cat-ear-right', side * 0.24, 0.2, 0.015);
    ear.rotation.z = -side * 0.19;
    const outer = new THREE.ExtrudeGeometry(earOutline(0.285, 0.45), { depth: 0.072, bevelEnabled: true, bevelSize: 0.026, bevelThickness: 0.024, bevelSegments: 3, curveSegments: 12, steps: 1 });
    add(ear, outer, mats.orange, 0, 0, -0.048);
    const inner = new THREE.ExtrudeGeometry(earOutline(0.192, 0.318), { depth: 0.008, bevelEnabled: true, bevelSize: 0.014, bevelThickness: 0.012, bevelSegments: 3, curveSegments: 10, steps: 1 });
    add(ear, inner, mats.innerEar, -0.008, 0.068, -0.079);
    packRigidParts(ear);
  }
  const strap = add(hat, new THREE.CylinderGeometry(0.35, 0.35, 0.075, 40, 1, true), mats.pack, 0, -0.008, 0);
  strap.scale.z = 1.025;
  for (const side of [-1, 1]) add(hat, box(0.019, 0.092, 0.10, 0.008), mats.metal, side * 0.349, -0.005, -0.08);
  const goggles = addGroup(head, 'amber-goggles', 0, 0.235, -0.289);
  const goggleShape = new THREE.Shape();
  goggleShape.moveTo(-0.27, 0.105); goggleShape.quadraticCurveTo(0, 0.175, 0.27, 0.105);
  goggleShape.quadraticCurveTo(0.318, 0.052, 0.265, -0.095);
  goggleShape.quadraticCurveTo(0.17, -0.15, 0.065, -0.075);
  goggleShape.quadraticCurveTo(0, -0.005, -0.065, -0.075);
  goggleShape.quadraticCurveTo(-0.17, -0.15, -0.265, -0.095);
  goggleShape.quadraticCurveTo(-0.318, 0.052, -0.27, 0.105);
  for (const [scale, depth, material] of [[1.06, 0.047, mats.rubber], [0.98, 0.026, mats.metal], [0.9, 0.005, mats.lens]] as const) {
    const geometry = new THREE.ExtrudeGeometry(goggleShape, { depth: 0.026, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.008, bevelSegments: 2, curveSegments: 12, steps: 1 });
    geometry.scale(scale, scale, 1);
    const p = geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + p.getX(i) ** 2 * 0.7);
    geometry.computeVertexNormals(); add(goggles, geometry, material, 0, 0, -0.08 + depth);
  }
  const reflection = add(goggles, box(0.047, 0.165, 0.008, 0.012), mats.glint, -0.14, 0.014, -0.073);
  reflection.rotation.z = -0.22;
  const reflection2 = add(goggles, box(0.012, 0.115, 0.006, 0.004), mats.metal, 0.19, 0.02, -0.055);
  reflection2.rotation.z = -0.23;
  packRigidParts(goggles); packRigidParts(hat); packRigidParts(head); packRigidParts(torso);

  function limb(parent: THREE.Object3D, name: string, radius: number, material: THREE.Material, padded = false) {
    const link = addGroup(parent, name);
    const points: THREE.Vector2[] = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      const rounding = 0.80 + 0.20 * Math.sin(t * Math.PI);
      const quilting = padded ? 1 + Math.sin(t * Math.PI * 8) * 0.018 : 1 + Math.sin(t * 14 + 0.3) * 0.025;
      points.push(new THREE.Vector2(radius * rounding * quilting, t));
    }
    add(link, new THREE.LatheGeometry(points, 16), material);
    if (padded) for (const y of [0.28, 0.55, 0.78]) {
      const seam = add(link, new THREE.TorusGeometry(radius * Math.pow(Math.sin(y * Math.PI), 0.23), 0.003, 4, 16), mats.seam, 0, y, 0);
      seam.rotation.x = Math.PI / 2;
    }
    packRigidParts(link);
    const direction = new THREE.Vector3();
    const up = V(0, 1, 0);
    return {
      group: link,
      set(from: THREE.Vector3, to: THREE.Vector3) {
        link.position.copy(from); link.scale.y = from.distanceTo(to);
        link.quaternion.setFromUnitVectors(up, direction.subVectors(to, from).normalize());
      },
    };
  }
  const legs = [-1, 1].map(side => {
    const upper = limb(pose, `upper-leg-${side}`, 0.19, mats.charcoal);
    const lower = limb(pose, `lower-leg-${side}`, 0.172, mats.charcoal);
    const knee = oval(pose, mats.charcoal, [side * 0.34, 0.56, -0.14], [0.18, 0.175, 0.17]);
    const pocket = add(lower.group, box(0.08, 0.27, 0.15, 0.027), mats.charcoal, side * 0.14, 0.53, 0.005);
    pocket.name = 'cargo-pocket';
    const boot = addGroup(edge, `boot-${side}`, side * 0.44, 0.13, -0.025);
    boot.rotation.y = side * 0.15;
    add(boot, box(0.31, 0.08, 0.42, 0.045), mats.rubber, 0, 0, -0.015);
    add(boot, box(0.285, 0.05, 0.4, 0.04), mats.ivory, 0, 0.035, -0.015);
    add(boot, box(0.275, 0.19, 0.36, 0.075), mats.rubber, 0, 0.13, -0.025);
    add(boot, box(0.24, 0.19, 0.23, 0.042), mats.charcoal, 0, 0.245, 0.028);
    add(boot, box(0.24, 0.072, 0.095, 0.025), mats.ivory, 0, 0.105, -0.173);
    add(boot, box(0.29, 0.055, 0.105, 0.02), mats.rubber, 0, 0.194, -0.045);
    add(boot, box(0.24, 0.037, 0.029, 0.008), mats.metal, 0, 0.227, -0.062);
    add(boot, box(0.235, 0.2, 0.034, 0.02), mats.rubber, 0, 0.19, 0.17);
    for (let i = 0; i < 3; i++) add(boot, box(0.18, 0.013, 0.016, 0.005), mats.pack, 0, 0.275 - i * 0.039, -0.096 - i * 0.026);
    packRigidParts(boot);
    return { side, upper, lower, knee };
  });
  const arms = [-1, 1].map(side => {
    const upper = limb(torso, `upper-arm-${side}`, 0.16, mats.ivory, true);
    const lower = limb(torso, `forearm-${side}`, 0.145, mats.ivory, true);
    const elbowJoint = oval(torso, mats.ivory, [0, 0, 0], [0.147, 0.135, 0.146]);
    const glove = addGroup(torso, `glove-${side}`);
    oval(glove, mats.rubber, [0, -0.02, -0.025], [0.116, 0.127, 0.093]);
    oval(glove, mats.rubber, [-side * 0.085, -0.025, -0.086], [0.046, 0.069, 0.045]);
    add(glove, box(0.16, 0.037, 0.15, 0.018), mats.charcoal, 0, 0.08, 0);
    add(glove, box(0.055, 0.012, 0.06, 0.008), mats.pack, 0, 0.104, -0.005);
    packRigidParts(glove);
    return { side, upper, lower, elbowJoint, glove };
  });
  const boardToTorso = new THREE.Matrix4();
  const grip = new THREE.Vector3(), grabElbow = new THREE.Vector3();
  const shoulder = new THREE.Vector3(), elbow = new THREE.Vector3(), hand = new THREE.Vector3();
  const hip = new THREE.Vector3(), ankle = new THREE.Vector3(), knee = new THREE.Vector3();
  const animate = (turn: number, airborne: boolean, landing: number, time: number, grab: number, flipProgress: number | null) => {
    const crouch = 0.065 + (airborne ? 0.06 : 0) + grab * 0.40 + landing * 0.17;
    pose.position.y = -crouch;
    torso.rotation.x = THREE.MathUtils.lerp(-0.07 + turn * 0.12, -0.62, grab);
    torso.rotation.z = THREE.MathUtils.lerp(airborne ? -0.04 : -0.08, -0.12, grab);
    torso.rotation.y = -0.2 + turn * 0.08;
    head.rotation.y = -Math.PI / 2 - torso.rotation.y;
    head.rotation.z = Math.sin(time * 2.5) * 0.012;
    edge.rotation.x = turn * 0.1; edge.rotation.z = airborne ? -0.06 : 0;
    flipPivot.rotation.x = flipProgress === null ? 0 : -Math.PI * 2 * THREE.MathUtils.smoothstep(flipProgress, 0, 1);
    pose.updateMatrix(); torso.updateMatrix();
    boardToTorso.multiplyMatrices(pose.matrix, torso.matrix).invert();
    grip.set(-0.16, 0.14, -0.27).applyMatrix4(boardToTorso);
    grabElbow.set(-0.58, 0.49, -0.38).applyMatrix4(boardToTorso);
    for (const arm of arms) {
      const side = arm.side;
      shoulder.set(side * 0.315, 0.46, 0);
      elbow.set(side * (airborne ? 0.59 : 0.52), 0.23 + (airborne ? 0.12 : 0) + side * turn * 0.12, -0.055);
      hand.set(side * (airborne ? 0.84 : 0.73), 0.11 + (airborne ? 0.22 : 0) + side * turn * 0.18, -0.23);
      if (side === -1) { elbow.lerp(grabElbow, grab); hand.lerp(grip, grab); }
      arm.upper.set(shoulder, elbow); arm.lower.set(elbow, hand); arm.elbowJoint.position.copy(elbow); arm.glove.position.copy(hand);
      arm.glove.rotation.z = side * 0.25;
    }
    for (const leg of legs) {
      const side = leg.side;
      knee.set(side * 0.35, 0.59 + crouch * THREE.MathUtils.lerp(-0.1, 0.75, grab), -0.16 - crouch * 0.65);
      hip.set(side * 0.2, 0.98, 0.045); ankle.set(side * 0.44, 0.34 + crouch, 0.02);
      leg.upper.set(hip, knee); leg.lower.set(knee, ankle); leg.knee.position.copy(knee);
    }
  };
  animate(0, false, 0, 0, 0, null);
  return { group, animate };
}

export function createRiderAnimations(rider: ReturnType<typeof createRider>) {
  const nodes: THREE.Object3D[] = [];
  rider.group.traverse(node => { if (node instanceof THREE.Group) nodes.push(node); });
  const sampleClip = (name: string, duration: number, poseAt: (t: number) => void) => {
    const times: number[] = [];
    const samples = nodes.map(() => ({ position: [] as number[], quaternion: [] as number[], scale: [] as number[] }));
    for (let frame = 0; frame <= 60; frame++) {
      const t = frame / 60; times.push(t * duration); poseAt(t);
      nodes.forEach((node, i) => {
        node.position.toArray(samples[i].position, frame * 3);
        node.quaternion.toArray(samples[i].quaternion, frame * 4);
        node.scale.toArray(samples[i].scale, frame * 3);
      });
    }
    const tracks: THREE.KeyframeTrack[] = [];
    nodes.forEach((node, i) => {
      for (const property of ['position', 'quaternion', 'scale'] as const) {
        const values = samples[i][property], width = property === 'quaternion' ? 4 : 3;
        if (!values.some((value, j) => Math.abs(value - values[j % width]) > 0.00001)) continue;
        const Track = property === 'quaternion' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
        tracks.push(new Track(`${node.name}.${property}`, times, values));
      }
    });
    return new THREE.AnimationClip(name, duration, tracks);
  };
  const clips = [
    sampleClip('Carve', 2.4, t => rider.animate(Math.sin(t * Math.PI * 2) * 0.85, false, 0, t * 2.4, 0, null)),
    sampleClip('Jump', 1.2, t => {
      const air = t > 0.08 && t < 0.86;
      rider.animate(0, air, t > 0.86 ? (1 - t) / 0.14 : 0, t * 1.2, 0, null);
      rider.group.position.y = Math.sin(Math.PI * t) * 0.8;
    }),
    sampleClip('Flip', 1.2, t => {
      rider.animate(0, t > 0.02 && t < 0.97, 0, t * 1.2, Math.sin(Math.PI * t) * 0.72, t);
      rider.group.position.y = Math.sin(Math.PI * t) * 1.4;
    }),
  ];
  rider.group.position.y = 0;
  rider.animate(0, false, 0, 0, 0, null);
  return clips;
}
