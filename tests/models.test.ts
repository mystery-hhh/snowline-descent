import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createRider, createRiderAnimations } from '../src/scene/rider';
import { createCloudModel, createMountainModel } from '../src/scene/environment';
import { createSnowTree, createSnowRock, createCourseFlag } from '../src/scene/scenery-models';
import { WATER_LEVEL } from '../src/config';

const dispose = (root: THREE.Object3D) => {
  const materials = new Set<THREE.Material>(), textures = new Set<THREE.Texture>();
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
  });
  materials.forEach(material => {
    Object.values(material).forEach(value => { if (value instanceof THREE.Texture) textures.add(value); });
    material.dispose();
  });
  textures.forEach(texture => texture.dispose());
};

test('tabby rider has volumetric ears, equipment and a single attached snowboard', () => {
  const rider = createRider();
  for (const name of ['cat-ear-left', 'cat-ear-right', 'orange-tabby-hat', 'amber-goggles', 'backpack', 'boot--1', 'boot-1', 'single-snowboard']) {
    const node = rider.group.getObjectByName(name);
    assert.ok(node, name);
    const size = new THREE.Box3().setFromObject(node).getSize(new THREE.Vector3());
    assert.ok(size.x > 0.03 && size.y > 0.03 && size.z > 0.03, `${name} has depth`);
  }
  const bounds = new THREE.Box3().setFromObject(rider.group);
  assert.ok(bounds.max.y > 2.5 && bounds.max.y < 2.9);
  let meshes = 0, triangles = 0;
  rider.group.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    meshes++;
    assert.ok(Array.from(object.geometry.getAttribute('position').array).every(Number.isFinite));
    assert.ok(Array.from(object.geometry.getAttribute('normal').array).every(Number.isFinite));
    triangles += (object.geometry.index?.count ?? object.geometry.getAttribute('position').count) / 3;
  });
  assert.ok(meshes < 100 && triangles < 85000);
  dispose(rider.group);
});

test('carving, grabbing, landing and flipping preserve finite attached limb transforms', () => {
  const rider = createRider();
  for (let i = 0; i < 160; i++) {
    const t = i / 159;
    rider.animate(Math.sin(t * Math.PI * 4), i % 2 === 0, t, t * 7, t, i % 3 ? t : null);
    rider.group.updateMatrixWorld(true);
    rider.group.traverse(object => assert.ok(object.matrixWorld.elements.every(Number.isFinite), object.name));
    for (const side of [-1, 1]) {
      const leg = rider.group.getObjectByName(`lower-leg-${side}`)!;
      const end = new THREE.Vector3(0, 1, 0).applyMatrix4(leg.matrixWorld);
      const boot = rider.group.getObjectByName(`boot-${side}`)!;
      const bootTop = new THREE.Vector3(0, 0.21, 0.045).applyMatrix4(boot.matrixWorld);
      assert.ok(end.distanceTo(bootTop) < 0.06, `ankle ${side} remains attached`);
    }
  }
  dispose(rider.group);
});

test('GLB animation clips contain real transform tracks and restore the neutral stance', () => {
  const rider = createRider();
  const clips = createRiderAnimations(rider);
  assert.deepEqual(clips.map(clip => clip.name), ['Carve', 'Jump', 'Flip']);
  for (const clip of clips) {
    assert.ok(clip.tracks.length > 8);
    for (const track of clip.tracks) {
      assert.ok(Array.from(track.values).every(Number.isFinite));
      assert.equal(track.times.length, 61);
    }
  }
  assert.equal(rider.group.position.y, 0);
  assert.equal(rider.group.getObjectByName('flip-pivot')!.rotation.x, 0);
  dispose(rider.group);
});

test('clouds are closed volumes with normalized normals and baked tonal depth', () => {
  for (const seed of [3.7, 9.1, 42.2]) {
    const cloud = createCloudModel(seed);
    const geometry = cloud.geometry;
    const position = geometry.getAttribute('position');
    const normals = geometry.getAttribute('normal');
    const colors = geometry.getAttribute('color');
    assert.ok(Array.from(position.array).every(Number.isFinite));
    const keys = Array.from({ length: position.count }, (_, i) =>
      [position.getX(i), position.getY(i), position.getZ(i)].map(v => Math.round(v * 10000)).join(','));
    const edges = new Map<string, number>();
    const indices = geometry.index!;
    for (let i = 0; i < indices.count; i += 3) {
      const triangle = [indices.getX(i), indices.getX(i + 1), indices.getX(i + 2)].map(j => keys[j]);
      if (new Set(triangle).size < 3) continue;
      for (let e = 0; e < 3; e++) {
        const edge = [triangle[e], triangle[(e + 1) % 3]].sort().join('|');
        edges.set(edge, (edges.get(edge) ?? 0) + 1);
      }
    }
    assert.ok([...edges.values()].every(count => count === 2), 'no open cloud boundary');
    for (let i = 0; i < normals.count; i++) {
      assert.ok(Math.abs(Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i)) - 1) < 0.001);
    }
    const reds = Array.from({ length: colors.count }, (_, i) => colors.getX(i));
    assert.ok(Math.max(...reds) - Math.min(...reds) > 0.4);
    assert.ok(indices.count / 3 < 20000);
    dispose(cloud);
  }
});

test('mountain ring has a continuous seam and submerged inner apron', () => {
  const mountain = createMountainModel();
  const geometry = mountain.geometry;
  for (const name of ['position', 'normal', 'color']) {
    const attribute = geometry.getAttribute(name);
    assert.ok(Array.from(attribute.array).every(Number.isFinite));
    for (let row = 0; row <= 56; row++) {
      const first = row * 257, last = first + 256;
      for (let component = 0; component < 3; component++) {
        assert.equal(attribute.getComponent(first, component), attribute.getComponent(last, component));
      }
    }
  }
  for (let i = 0; i <= 256; i++) assert.ok(geometry.getAttribute('position').getY(i) < WATER_LEVEL - 150);
  assert.equal(geometry.index!.count / 3, 28672);
  dispose(mountain);
});

test('scenery uses one mesh per tree or rock and progressively cheaper tree detail', () => {
  for (let variant = 0; variant < 3; variant++) {
    let previous = Infinity;
    for (const detail of ['near', 'far', 'distant'] as const) {
      const tree = createSnowTree(variant, detail);
      assert.equal(tree.children.length, 1);
      const mesh = tree.children[0] as THREE.Mesh;
      const triangles = mesh.geometry.index!.count / 3;
      assert.ok(triangles < previous);
      previous = triangles;
      assert.ok(Math.abs(new THREE.Box3().setFromObject(tree).max.y - 5.2) < 0.001);
      assert.ok(Array.from(mesh.geometry.getAttribute('position').array).every(Number.isFinite));
      dispose(tree);
    }
    const rock = createSnowRock(variant);
    assert.equal(rock.children.length, 1);
    const size = new THREE.Box3().setFromObject(rock).getSize(new THREE.Vector3());
    assert.ok(size.x > 1 && size.y > 1 && size.z > 1);
    dispose(rock);
  }
});

test('flags preserve gate dye changes with thick curved cloth on either side', () => {
  for (const direction of [-1, 1] as const) {
    const material = new THREE.MeshStandardMaterial({ color: '#ff6a3d' });
    const flag = createCourseFlag('#ff6a3d', { direction, material });
    assert.equal(flag.cloth.material, material);
    const bounds = new THREE.Box3().setFromObject(flag.cloth);
    assert.ok(bounds.getSize(new THREE.Vector3()).z > 0.03);
    assert.ok(bounds.getCenter(new THREE.Vector3()).x * direction > 0.2);
    material.color.set('#85c9b2');
    assert.equal(flag.cloth.material.color.getHexString(), '85c9b2');
    dispose(flag);
  }
});
