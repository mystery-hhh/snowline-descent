import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createRider, createRiderAnimations } from './scene/rider';
import { createCloudModel, createMountainModel } from './scene/environment';
import { createSnowTree, createSnowRock, createCourseFlag } from './scene/scenery-models';

export function startModelPreview(host: HTMLElement) {
  document.title = 'SNOWLINE · 3D 模型预览';
  host.innerHTML = `<style>
    .model-page{position:fixed;inset:0;background:#e3edf0;color:#253e48;font-family:Arial,"PingFang SC",sans-serif}
    .model-stage{position:absolute;inset:0}.model-stage canvas{display:block;width:100%;height:100%;touch-action:none}
    .model-top{position:absolute;left:32px;right:32px;top:26px;display:flex;align-items:center;justify-content:space-between;gap:16px;pointer-events:none}
    .model-top a,.model-top select,.model-tools button{pointer-events:auto;color:inherit;font:inherit;text-decoration:none;border:1px solid #345c6726;border-radius:24px;background:#ffffffc9;padding:10px 18px;cursor:pointer}
    .model-brand{font-size:13px;font-weight:700;letter-spacing:3px}.model-brand small{display:block;font-size:10px;font-weight:400;letter-spacing:1px;margin-top:8px}
    .model-tools{position:absolute;bottom:30px;left:50%;transform:translateX(-50%);display:flex;gap:8px;white-space:nowrap}
    .model-tools button{font-size:12px}.model-tools button[aria-pressed=true]{background:#254651;color:white}.model-tools button:hover,.model-top a:hover{background:#fff}
    .model-caption{position:absolute;left:32px;bottom:34px;pointer-events:none}.model-caption h1{font-size:22px;font-weight:500;margin:0 0 9px}.model-caption p{font-size:11px;letter-spacing:.5px;margin:0;opacity:.6}
    .model-note{position:absolute;right:32px;bottom:36px;font-size:10px;opacity:.55}
    .model-select{max-width:190px}.model-link{font-size:12px!important}
    @media(max-width:760px){.model-top{left:18px;right:18px;top:18px;flex-wrap:wrap}.model-brand{font-size:11px}.model-top a,.model-top select{font-size:11px;padding:8px 12px}.model-caption{left:20px;bottom:110px}.model-caption h1{font-size:18px}.model-tools{bottom:28px;gap:5px}.model-tools button{padding:10px 11px;font-size:11px}.model-note{right:18px;bottom:91px;font-size:9px}}
  </style><div class="model-page"><div class="model-stage"></div>
    <header class="model-top"><div class="model-brand">SNOWLINE<small>REALTIME MODEL STUDIO / 实时三维模型</small></div>
      <select class="model-select" aria-label="选择模型"><option value="rider">01 / 橘猫滑手</option><option value="tree">02 / 披雪松树</option><option value="rock">03 / 覆雪岩石</option><option value="flag">04 / 赛道旗帜</option><option value="cloud">05 / 立体云团</option><option value="mountains">06 / 全景远山</option></select><a class="model-link" href="./">进入游戏 →</a></header>
    <section class="model-caption"><h1>橘猫滑手</h1><p>拖动旋转 · 滚轮缩放 · 双指缩放</p></section>
    <div class="model-tools"><button data-view="front">正面</button><button data-view="back">背面</button><button data-action="rotate" aria-pressed="false">自动旋转</button><button data-action="animate" aria-pressed="false">滑行动作</button><button data-action="export">导出 GLB</button></div>
    <output class="model-note" aria-live="polite"></output></div>`;
  const stage = host.querySelector<HTMLElement>('.model-stage')!;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e3edf0'); scene.fog = new THREE.Fog('#e3edf0', 13, 30);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 100);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;
  controls.minDistance = 3; controls.maxDistance = 12; controls.maxPolarAngle = Math.PI * 0.51;
  controls.autoRotateSpeed = 1.25;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04);
  scene.environment = environment.texture; scene.environmentIntensity = 0.4;
  room.dispose(); pmrem.dispose();
  scene.add(new THREE.HemisphereLight('#f0f7ff', '#90a9b9', 1.7));
  const key = new THREE.DirectionalLight('#ffe9cc', 3.2); key.position.set(-3.5, 7, -5); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.camera.left = key.shadow.camera.bottom = -4;
  key.shadow.camera.right = key.shadow.camera.top = 4; key.shadow.normalBias = 0.014;
  key.shadow.bias = -0.00015; scene.add(key);
  const fill = new THREE.DirectionalLight('#c9e7ff', 0.8); fill.position.set(4, 3, 3); scene.add(fill);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: '#e5eef0', roughness: 1 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.035; floor.receiveShadow = true; scene.add(floor);
  const root = new THREE.Group(); scene.add(root);
  const rider = createRider(); root.add(rider.group);
  const models = new Map<string, THREE.Object3D>([['rider', rider.group]]);
  const factories: Record<string, { label: string; create: () => THREE.Object3D }> = {
    rider: { label: '橘猫滑手', create: () => rider.group },
    tree: { label: '披雪松树', create: () => createSnowTree() },
    rock: { label: '覆雪岩石', create: () => createSnowRock() },
    flag: { label: '赛道旗帜', create: () => createCourseFlag() },
    cloud: { label: '立体积云', create: () => createCloudModel(9.1) },
    mountains: { label: '全景远山环', create: createMountainModel },
  };
  const target = new THREE.Vector3(0, 1.29, 0);
  let asset = 'rider';
  let animate = false, time = 0, last = performance.now();
  const note = host.querySelector<HTMLOutputElement>('.model-note')!;
  const setView = (view: string) => {
    controls.target.copy(target);
    const distance = innerWidth < 760 ? 1.15 : 1;
    camera.position.set((view === 'back' ? 3.7 : -3.8) * distance, target.y + (asset === 'mountains' ? 5 : 1.81) * distance, (view === 'back' ? 5.8 : -5.8) * distance);
    controls.update();
  };
  setView('front');
  const stats = () => {
    let triangles = 0, meshes = 0;
    root.traverse(object => { if (object instanceof THREE.Mesh) { meshes++; triangles += (object.geometry.index?.count ?? object.geometry.getAttribute('position').count) / 3; } });
    return { asset, meshes, triangles, calls: renderer.info.render.calls, bounds: new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3()).toArray() };
  };
  const selectModel = (name: string) => {
    const factory = factories[name];
    if (!factory) return;
    asset = name; animate = false;
    const animationButton = host.querySelector<HTMLButtonElement>('[data-action="animate"]')!;
    animationButton.disabled = name !== 'rider'; animationButton.setAttribute('aria-pressed', 'false');
    root.clear(); root.scale.setScalar(1); root.position.set(0, 0, 0);
    if (!models.has(name)) models.set(name, factory.create());
    const model = models.get(name)!;
    root.add(model);
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
    if (name !== 'rider') {
      const scale = Math.min(3.5 / Math.max(size.x, size.z), 2.65 / size.y);
      root.scale.setScalar(scale); root.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
      target.set(0, size.y * scale / 2 + 0.15, 0);
    } else { rider.animate(0, false, 0, 0, 0, null); target.set(0, 1.29, 0); }
    host.querySelector('h1')!.textContent = factory.label;
    host.querySelector<HTMLSelectElement>('.model-select')!.value = name;
    note.textContent = `${Math.round(stats().triangles).toLocaleString()} TRIANGLES · WEBGL`;
    setView('front');
  };
  host.querySelector<HTMLSelectElement>('.model-select')!.onchange = event => selectModel((event.currentTarget as HTMLSelectElement).value);
  const exportModel = async () => {
    const wasAnimated = animate; animate = false;
    const rotation = root.rotation.y, scale = root.scale.clone(), position = root.position.clone();
    root.rotation.y = 0; root.scale.setScalar(1); root.position.set(0, 0, 0);
    try {
      const animations = asset === 'rider' ? createRiderAnimations(rider) : [];
      root.updateMatrixWorld(true);
      return await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: true, animations }) as ArrayBuffer;
    } finally { root.rotation.y = rotation; root.scale.copy(scale); root.position.copy(position); animate = wasAnimated; }
  };
  host.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(button => button.onclick = () => setView(button.dataset.view!));
  host.querySelector<HTMLButtonElement>('[data-action="rotate"]')!.onclick = event => {
    controls.autoRotate = !controls.autoRotate;
    (event.currentTarget as HTMLButtonElement).setAttribute('aria-pressed', String(controls.autoRotate));
  };
  host.querySelector<HTMLButtonElement>('[data-action="animate"]')!.onclick = event => {
    animate = !animate; (event.currentTarget as HTMLButtonElement).setAttribute('aria-pressed', String(animate));
    if (!animate) rider.animate(0, false, 0, 0, 0, null);
  };
  host.querySelector<HTMLButtonElement>('[data-action="export"]')!.onclick = async event => {
    const button = event.currentTarget as HTMLButtonElement; button.disabled = true;
    try {
      const binary = await exportModel();
      const url = URL.createObjectURL(new Blob([binary], { type: 'model/gltf-binary' }));
      const link = document.createElement('a'); link.href = url; link.download = `snowline-${asset}.glb`; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      note.textContent = '已导出真实网格与材质';
    } catch { note.textContent = '导出失败，请重试'; }
    finally { button.disabled = false; }
  };
  const resize = () => { const w = stage.clientWidth, h = stage.clientHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  window.addEventListener('resize', resize); resize();
  const info = stats(); note.textContent = `${Math.round(info.triangles).toLocaleString()} TRIANGLES · WEBGL`;
  Object.assign(window, { __modelPreview: { stats, setView, selectModel, exportModel, group: root, renderer, camera } });
  renderer.setAnimationLoop(now => {
    const dt = Math.min((now - last) / 1000, 0.05); last = now; time += dt;
    if (animate) rider.animate(Math.sin(time * 1.5) * 0.8, false, 0, time, 0, null);
    controls.update(); renderer.render(scene, camera);
  });
  window.addEventListener('pagehide', () => {
    renderer.setAnimationLoop(null); controls.dispose(); window.removeEventListener('resize', resize);
    const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>(), textures = new Set<THREE.Texture>();
    const collect = (object: THREE.Object3D) => { if (object instanceof THREE.Mesh) { geometries.add(object.geometry); for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material); } };
    scene.traverse(collect); models.forEach(model => model.traverse(collect));
    materials.forEach(material => { Object.values(material).forEach(value => { if (value instanceof THREE.Texture) textures.add(value); }); material.dispose(); });
    geometries.forEach(geometry => geometry.dispose()); textures.forEach(texture => texture.dispose()); environment.dispose(); renderer.dispose();
  }, { once: true });
}
