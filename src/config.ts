import { JUMP } from './game/jump';
import { fbm } from './scene/util';

const SLOPE = 0.165;

const smoothstep = (edge0: number, edge1: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));

export const CONFIG = {
  brand: {
    name: 'SNOWLINE', title: '雪线速降', category: '3D 竞速场景',
    subtitle: '一滑到底，把无聊甩在身后。',
    trailName: '白松速降', headline: ['FULL', 'SEND.'],
  },
  text: {
    start: '开始速降', loading: '正在布置雪道',
    pause: '暂停比赛', resume: '继续比赛', paused: '在旗门之间，喘口气。',
    pausedHint: '计时与雪道已经暂停，准备好了再出发。',
    result: '把风留在身后。', resultSubtitle: '这一趟，属于你。', replay: '再滑一次',
    mute: '关闭声音', unmute: '开启声音', motion: '减弱动态', motionOff: '恢复标准动态',
    time: '比赛用时', score: '比赛得分', gates: '通过旗门', ramps: '完成跳台',
    collisions: '失误次数', crystals: '拾取冰晶', topSpeed: '最高时速', tricks: '空翻',
    grounded: '贴雪滑行', airborne: '腾空', grab: '抓板', flip: '空翻',
    finish: '抵达终点', boundary: '已回到安全雪道', collision: '撞到小乌龟 · {points}',
    obstacleHit: '撞到小乌龟 · {points}', barrierHit: '撞上雪障 · {points}', crystal: '冰晶 · {points}', gate: '漂亮过门 · {points}',
    gateOutside: '偏出旗门 · 不计分', ramp: '稳稳落地 · {points}', rampKick: '跳台 · 空中双击空翻',
    rampMiss: '跳台未完成空翻', turtleHop: '越过小乌龟 · {points}', barrierClear: '跳过雪障 · {points}',
    jumpHint: '单击空格起跳 · 双击空格空翻', desktopHelp: '← → 转向 · 空格起跳 · 双击空格空翻 · 按住空格滑水 · Esc 暂停',
    mobileHelp: '左侧转向 · 右侧起跳；双击起跳键空翻，落水后按住滑水',
    flipHint: '双击空格 空翻', flipTooLate: '即将落地 · 下次起跳再试',
    stageMid: '进入中级道 · 速度提升', stageHigh: '进入高级道 · 全速', stageBeginner: '初级道 · 先找走线',
    finalPrompt: '大跳台 · 双击空格空翻入水', finalPrepare: '下落 · 准备入水', finalPrepared: '入水姿势就绪',
    finalPassed: '空翻入水 · {points}', finalFailed: '入水失败 · {points}', finalHint: '没完成空翻 · 仍然可以滑水',
    waterHint: '按住空格 · 滑过水面', waterScored: '滑水 {meters} m', waterStop: '水面上停了下来',
    waterSide: '撞到池边', waterMissed: '没能落到水里', shore: '滑上对岸 · {points}', shoreApproach: '成功上岸 · 冲向终点',
    startMarker: 'START', finishMarker: 'FINISH', rampMarker: 'KICKER ↗', finalMarker: 'BIG AIR / 大跳台',
    diveMarker: 'DIVE / 俯冲', warning: '小乌龟 / 绕行',
    error: '雪场暂时无法开启', retry: '重新加载',
    webglError: '当前浏览器无法建立 WebGL 2 场景。请启用硬件加速，或换用新版 Chrome / Safari / Edge。',
    contextLost: '图形上下文已中断，比赛已停止。请重新加载雪场。',
    loadError: '3D 引擎未能加载，请检查网络或本地服务后重试。',
    preparing: '雕琢雪面 · 校准旗门', pauseLabel: 'TAKE A BREATH', resultLabel: 'RUN COMPLETE / 04',
  },
  lighting: {
    sunDirection: [-0.64, 0.60, -0.48],
    sunColor: '#ffe0c1', sunIntensity: 5.2,
    skyColor: '#9cbdec', bounceColor: '#e5e0e5', ambientIntensity: 1.3,
    exposure: 1.16,
  },
  colors: {
    skyTop: '#36abe8', skyMid: '#89d2ed', skyBottom: '#d4edf1', fog: '#b7dbef',
    sunGlow: '#fff0d9', cloud: '#fff9f0', cloudShade: '#9db6d1',
    snow: '#fffaf3', snowShade: '#9fc6e6', snowDeep: '#639ecb', snowWarm: '#ffe8cd',
    mountain: '#769dbb', mountainSnow: '#f4f4ee', haze: '#c0dfee',
    pine: '#65a4a8', pineLight: '#91b9b8', bark: '#695744',
    rock: '#809da8', rockLight: '#b9ced7',
    outfit: '#eee5d4', outfitLight: '#d67a27', pants: '#343336', helmet: '#e8892c',
    equipmentTrim: '#f3cfad', goggles: '#9a4619', board: '#eee1c7',
    gate: '#ff6a3d', gateAlt: '#1f8f9e', gatePassed: '#85c9b2', pole: '#fbf8ee',
    ramp: '#b9dce8', rampLip: '#ff8a4c', ink: '#173540', inkSoft: '#3f6472',
    water: '#55aec6', waterDeep: '#256d88', waterFoam: '#eaf9fd',
    crystal: '#8fe3f2', crystalCore: '#2a9fc4', shell: '#7fa06a', shellDark: '#5c7d50',
    turtleSuit: '#e9a23f', skin: '#e6b392', sock: '#e8edf0',
  },
  course: {
    length: 2062, halfWidth: 18, poolHalfWidth: 17, poolDepth: 3.2,
    lipS: 1900, poolEnd: 2052, finishS: 2056, diveStart: 1740, diveEnd: 1900, diveDrop: 20,
  },
  stages: [
    { id: 'beginner', startS: 0, name: '初级道', english: 'JUNIOR', note: '宽弯 · 慢速', multiplier: 1, turn: 1, gateWidth: 10.5 },
    { id: 'mid', startS: 620, name: '中级道', english: 'INTERMEDIATE', note: '连续大弯 · 提速', multiplier: 1.46, turn: 1.3, gateWidth: 9.5 },
    { id: 'high', startS: 1320, name: '高级道', english: 'ADVANCED', note: '高速 · 窄门', multiplier: 2.18, turn: 1.7, gateWidth: 8.5 },
  ],
  physics: {
    step: 1 / 120, maxFrameDelta: 0.25, speed: 24, startSpeed: 9, acceleration: 4.6,
    turnSpeed: 8, turnResponse: 7, turnRelease: 7, turnDrag: 0.08,
    carveSlope: 0.48, carveMax: 30, carveAccel: 42,
    airTurnRatio: 0.35, airTurnResponse: 5, radius: 0.52, landingBuffer: 0.15,
    diveBoost: 1.14, diveAccel: 10,
  },
  kicker: { base: 6.7, lift: 0.074, min: 7.4, max: 13.6, finalMax: 14.5, upgradeWindow: 0.6 },
  mistake: { delta: -50, speed: 10, recoveryAccel: 8, recoveryTarget: 20, protection: 0.9, boundarySpeed: 8 },
  tricks: { doubleTapWindow: 0.3, flipDuration: 0.5, minFlipDuration: 0.24, landingMargin: 0.08, grabSpeed: 9, entryAttitudeLimit: 20 },
  water: {
    dragHold: 1.3, dragRelease: 9.5, entrySpeed: 34, minSpeed: 9, turnSpeed: 2.6, turnResponse: 8, turnDrag: 0.6,
    entryGrace: 0.6, releaseGrace: 0.12, stableHold: 0.5, shoreTime: 1.2, bob: 0.04, entryBlend: 0.2,
  },
  scoring: { crystal: 15, gate: 100, flip: 120, rampFlip: 400, finalFlip: 500, turtleHop: 60, barrierClear: 80, waterMeter: 4, shore: 300 },
  combo: { firstTier: 3, secondTier: 6, firstMultiplier: 1.5, secondMultiplier: 2 },
  pickup: { height: 0.6, radius: 1.1 },
  obstacleClearance: 0.1,
  camera: {
    height: 5.4, distance: 7.3, lookAhead: 19, follow: 6.2, fov: 54, speedFov: 6,
    finalPullback: 2.2, waterHeight: 3.1, waterDistance: 7.3,
  },
  audio: { volume: 0.3, wind: 0.2, turn: 0.08, impact: 0.2 },
  quality: {
    desktop: { dpr: 1.6, snow: 110, spray: 130, shadowSize: 2048, shadows: true, treeStep: 1 },
    mobile: { dpr: 1.2, snow: 45, spray: 60, shadowSize: 1024, shadows: true, treeStep: 2 },
  },
  jump: JUMP,
} as const;

export type Ramp = {
  id: string; s: number; u: number; width: number; length: number; height: number;
  activeLength: number; stage: number; final: boolean;
};
export type ObstacleKind = 'turtle' | 'barrier';
export type Obstacle = { id: string; s: number; u: number; width: number; height: number; thickness: number; stage: number; kind: ObstacleKind };
export type Gate = { id: string; s: number; u: number; width: number; stage: number; group: number };
export type Stage = typeof CONFIG.stages[number];

/** Eight named sections of a Streif-shaped downhill, compressed into one 2 km run. */
export const SECTIONS = [
  { id: 'startschuss', s: 0, en: 'START SCHUSS', zh: '起跑直坠', note: 'STRAIGHT · 全速起跑', side: 1 },
  { id: 'mausefalle', s: 190, en: 'MAUSEFALLE', zh: '毛瑟陷阱', note: 'STEEP LEFT · 陡降左弯', side: 1 },
  { id: 'karusell', s: 370, en: 'KARUSELL', zh: '卡鲁塞尔', note: 'LONG RIGHT · 长右弯', side: -1 },
  { id: 'steilhang', s: 660, en: 'STEILHANG', zh: '陡壁', note: 'STEEP LEFT · 陡壁左切', side: 1 },
  { id: 'brueckl', s: 880, en: 'BRÜCKL', zh: '布吕克尔', note: 'S-TURN · 压缩弯', side: -1 },
  { id: 'hausberg', s: 1120, en: 'HAUSBERGKANTE', zh: '豪斯山脊', note: 'DROP · 山脊落差', side: -1 },
  { id: 'traverse', s: 1440, en: 'TRAVERSE', zh: '横切', note: 'TRAVERSE · 高速横切', side: 1 },
  { id: 'zielschuss', s: 1670, en: 'ZIELSCHUSS', zh: '终点冲刺', note: 'STRAIGHT · 终点冲刺', side: 1 },
] as const;

export function sectionAt(s: number) {
  let index = 0;
  for (let i = 0; i < SECTIONS.length; i++) if (s >= SECTIONS[i].s) index = i;
  return SECTIONS[index];
}

// A downhill race line is a chain of long, connected arcs. Each entry is one
// sweeping turn: its angle is exact, and the smoothstep shoulders make the
// entry and exit clothoid-soft instead of snapping between radii.
const ROUTE_TURNS = [
  { from: 190, to: 370, angle: -0.45, blend: 40 },  // Mausefalle
  { from: 370, to: 660, angle: 0.65, blend: 55 },    // Karusell
  { from: 660, to: 880, angle: -0.65, blend: 50 },   // Steilhang
  { from: 880, to: 1000, angle: 0.5, blend: 35 },    // Brückl / Gschöss right
  { from: 1010, to: 1100, angle: -0.25, blend: 28 }, // Brückl left
  { from: 1120, to: 1290, angle: 0.5, blend: 40 },   // Hausbergkante right
  { from: 1300, to: 1420, angle: -0.3, blend: 32 },  // Hausbergkante left
  { from: 1440, to: 1560, angle: -0.3, blend: 32 },  // Traverse left
  { from: 1570, to: 1670, angle: 0.3, blend: 30 },   // Traverse right
] as const;

export function routeCurvature(s: number) {
  let curvature = 0;
  for (const turn of ROUTE_TURNS) {
    if (s <= turn.from || s >= turn.to) continue;
    const easeIn = smoothstep(turn.from, turn.from + turn.blend, s);
    const easeOut = 1 - smoothstep(turn.to - turn.blend, turn.to, s);
    curvature += turn.angle * easeIn * easeOut / (turn.to - turn.from - turn.blend);
  }
  return curvature;
}

const ROUTE_STEP = 0.5;
const ROUTE_END = CONFIG.course.lipS;
const ROUTE_COUNT = Math.round(ROUTE_END / ROUTE_STEP) + 1;
const ROUTE_X = new Float64Array(ROUTE_COUNT);
const ROUTE_HEADING = new Float64Array(ROUTE_COUNT);
{
  let x = 0, heading = 0;
  for (let i = 0; i < ROUTE_COUNT; i++) {
    ROUTE_X[i] = x;
    ROUTE_HEADING[i] = heading;
    const before = heading;
    heading += routeCurvature((i + 0.5) * ROUTE_STEP) * ROUTE_STEP;
    x += Math.sin((before + heading) / 2) * ROUTE_STEP;
  }
}

/** Racing line sampled from the curvature profile, cubic-Hermite between samples. */
export const centerAt = (s: number) => {
  if (s <= 0) return ROUTE_X[0] + Math.sin(ROUTE_HEADING[0]) * s;
  if (s >= ROUTE_END) return ROUTE_X[ROUTE_COUNT - 1];
  const f = s / ROUTE_STEP;
  const i = Math.floor(f);
  const t = f - i;
  const t2 = t * t, t3 = t2 * t;
  const p0 = ROUTE_X[i], p1 = ROUTE_X[i + 1];
  const m0 = Math.sin(ROUTE_HEADING[i]) * ROUTE_STEP;
  const m1 = Math.sin(ROUTE_HEADING[i + 1]) * ROUTE_STEP;
  return (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * m0
    + (-2 * t3 + 3 * t2) * p1 + (t3 - t2) * m1;
};
export const centerSlope = (s: number) => (centerAt(s + 0.5) - centerAt(s - 0.5));

/** A shallow velodrome bank on the piste: high on the outside, low on the apex. */
export function turnBank(s: number, u: number) {
  const au = Math.abs(u);
  if (au < 1) return 0;
  return clamp(-routeCurvature(s) * u * 14, -2.6, 2.6) * smoothstep(1, 13, au);
}
export const uAt = (s: number, x: number) => x - centerAt(s);
export const xAt = (s: number, u: number) => centerAt(s) + u;

export function diveDrop(s: number) {
  const { diveStart, diveEnd, diveDrop: drop } = CONFIG.course;
  if (s <= diveStart || s >= diveEnd) return 0;
  const wave = Math.sin(Math.PI * (s - diveStart) / (diveEnd - diveStart));
  return -drop * wave * wave;
}

function rawBase(s: number) {
  return -s * SLOPE + Math.sin(s / 135 + 0.3) * 1.2 + diveDrop(s);
}

export const WATER_LEVEL = rawBase(CONFIG.course.lipS) - 0.6;

export function baseHeight(s: number) {
  if (s <= CONFIG.course.lipS) return rawBase(s);
  if (s <= CONFIG.course.poolEnd) return WATER_LEVEL;
  return WATER_LEVEL + 0.9 * smoothstep(CONFIG.course.poolEnd, CONFIG.course.poolEnd + 8, s);
}

export function isPool(s: number, x: number) {
  const u = Math.abs(uAt(s, x));
  return s > CONFIG.course.lipS && s <= CONFIG.course.poolEnd && u <= CONFIG.course.poolHalfWidth;
}

export const poolFloorHeight = (s: number, x: number) =>
  isPool(s, x) ? WATER_LEVEL - CONFIG.course.poolDepth : groundHeight(s, x);

/** Side slopes, knolls and bowls: the piste sits in an open snow valley. */
export function sideRelief(s: number, u: number) {
  const au = Math.abs(u) || 1e-6;
  const sign = u < 0 ? -1 : 1;
  let h = 10 * smoothstep(24, 74, au) + 20 * smoothstep(82, 205, au)
    + 28 * smoothstep(230, 430, au) + 34 * smoothstep(440, 720, au);
  // The far shoulder falls away again: its crest hides the mesh edge instead of
  // leaving a flat grey wall down the side of the valley.
  h -= 68 * smoothstep(780, 1020, au);
  h += smoothstep(30, 120, au) * (5 * Math.sin(s * 0.019 + sign * 1.4) + 2.4 * Math.sin(s * 0.047 - u * 0.055));
  h += smoothstep(28, 90, au) * (1.8 * Math.sin(u * 0.09 + s * 0.031) + 1.0 * Math.sin(s * 0.11 + u * 0.14));
  // Ridges and saddles instead of a constant wall, strongest far from the piste.
  const far = smoothstep(120, 300, au);
  h += far * (10 * (fbm(s * 0.0055 + 3.1, sign * 2.7 + au * 0.003, 3) - 0.5)
    + 12 * Math.sin(s * 0.0065 + sign * 1.8));
  h += smoothstep(210, 520, au) * 16 * (fbm(s * 0.0032 + 8.4, sign * 5.3, 2) - 0.5);
  // Three wind bowls and two shoulders per side, placed by hand along the course.
  h -= 8 * Math.exp(-(((s - 430) / 120) ** 2 + ((au - 88) / 30) ** 2));
  h -= 11 * Math.exp(-(((s - 1080) / 150) ** 2 + ((au - 120) / 42) ** 2));
  h -= 7 * Math.exp(-(((s - 1660) / 110) ** 2 + ((au - 76) / 26) ** 2));
  h += 12 * Math.exp(-(((s - 760) / 140) ** 2 + ((au - 160) / 52) ** 2));
  h += 14 * Math.exp(-(((s - 1430) / 150) ** 2 + ((au - 184) / 60) ** 2));
  return h;
}

export function groundHeight(s: number, x: number) {
  const u = uAt(s, x);
  const piste = 0.18 * Math.sin(s * 0.07 + u * 0.13) + 0.1 * Math.sin(s * 0.17 - u * 0.21);
  const inPool = s > CONFIG.course.lipS && s <= CONFIG.course.poolEnd;
  const poolBank = inPool
    ? 1.7 * smoothstep(CONFIG.course.poolHalfWidth, CONFIG.course.poolHalfWidth + 5, Math.abs(u))
      * (1 - smoothstep(CONFIG.course.poolHalfWidth + 24, CONFIG.course.poolHalfWidth + 58, Math.abs(u)))
    : 0;
  const bank = inPool ? 0 : turnBank(s, u);
  return baseHeight(s) + piste + poolBank + bank + sideRelief(s, u);
}

export function terrainHeight(s: number, x: number) {
  return isPool(s, x) ? WATER_LEVEL - CONFIG.course.poolDepth : groundHeight(s, x);
}

export function slopeAt(s: number) {
  return (baseHeight(s + 0.05) - baseHeight(s - 0.05)) / 0.1;
}

export const RAMP_ACTIVE_RATIO = 0.42;

const ramp = (id: string, s: number, u: number, width: number, length: number, height: number, stage: number): Ramp =>
  ({ id, s, u, width, length, height, activeLength: length * RAMP_ACTIVE_RATIO, stage, final: false });

export const RAMPS: Ramp[] = [
  ramp('BR', 1000, -3, 11, 20, 1.8, 1),
  ramp('HK', 1350, 2, 10.5, 22, 2.1, 2),
  { id: 'RF', s: 1842, u: 0, width: 36, length: 58, height: 5.6, activeLength: 26, stage: 2, final: true },
];

const turtle = (id: string, s: number, u: number, stage: number): Obstacle =>
  ({ id, s, u, width: 1.8, height: 1.05, thickness: 1.5, stage, kind: 'turtle' });

const barrier = (id: string, s: number, u: number, stage: number): Obstacle =>
  ({ id, s, u, width: 8.5, height: 1.15, thickness: 0.7, stage, kind: 'barrier' });

export const OBSTACLES: Obstacle[] = [
  turtle('O1', 250, -2, 0), turtle('O2', 470, -7, 0), turtle('O3', 700, -2, 1),
  turtle('O4', 930, -2, 1), turtle('O5', 1175, 0, 1), turtle('O6', 1290, -2, 2),
  turtle('O7', 1510, -2, 2),
  barrier('B1', 390, -3, 0), barrier('B2', 590, 5, 0), barrier('B3', 1105, 4, 1),
  barrier('B4', 1425, -5, 2), barrier('B5', 1725, 0, 2),
].sort((a, b) => a.s - b.s);

// Gates sit on the racing line: three or four per classic section, swinging to
// the outside of each arc so the line is readable long before the apex.
const GATE_SPECS: [number, number][] = [
  [85, 0], [160, -4],
  [235, -7], [300, -9], [350, -5],
  [420, -2], [485, 3], [550, 7], [620, 8],
  [690, 3], [760, -4], [835, -9],
  [910, -7], [960, -3], [1080, 4], [1130, 6],
  [1190, 7], [1260, 8], [1325, 5], [1410, -5],
  [1480, -8], [1550, -6], [1620, -2],
  [1740, 3],
];

export const GATES: Gate[] = GATE_SPECS.map(([s, u], index) => {
  const stage = s >= 1320 ? 2 : s >= 620 ? 1 : 0;
  return { id: `g${index + 1}`, s, u, width: CONFIG.stages[stage].gateWidth, stage, group: Math.floor(index / 3) };
});

export type Crystal = { id: string; s: number; u: number; y: number };

export const CRYSTALS: Crystal[] = GATES.map((gate, index) => ({
  id: `c${index + 1}`,
  s: gate.s,
  u: gate.u,
  y: surfaceHeight(gate.s, xAt(gate.s, gate.u)) + 1.05,
}));

export const ROUTE: { s: number; u: number }[] = [
  { s: 0, u: 0 },
  ...GATES.map(gate => ({ s: gate.s, u: gate.u })),
  ...RAMPS.map(r => ({ s: rampLip(r), u: r.u })),
  { s: CONFIG.course.lipS, u: 0 },
  { s: CONFIG.course.poolEnd, u: 0 },
];

export function stageAt(s: number) {
  let index = 0;
  for (let i = 0; i < CONFIG.stages.length; i++) if (s >= CONFIG.stages[i].startS) index = i;
  return index;
}
export const stageMultiplier = (stage: number) => CONFIG.stages[clamp(stage, 0, 2)].multiplier;
export const stageTurn = (stage: number) => CONFIG.stages[clamp(stage, 0, 2)].turn;
export const stageSpeed = (stage: number) => CONFIG.physics.speed * stageMultiplier(stage);
export const stageName = (stage: number) => CONFIG.stages[clamp(stage, 0, 2)].name;

export function rampAt(s: number, x: number): Ramp | undefined {
  return RAMPS.find(r => s >= r.s && s <= rampLip(r) && Math.abs(uAt(s, x) - r.u) <= r.width / 2);
}
export function rampLip(r: Ramp) { return r.s + r.length; }
export function rampRise(r: Ramp, s: number) {
  return r.height * clamp((s - r.s) / (r.length - r.activeLength), 0, 1);
}
export const rampActiveZone = (r: Ramp) => ({ start: rampLip(r) - r.activeLength, end: rampLip(r) });

export function surfaceHeight(s: number, x: number) {
  if (isPool(s, x)) return WATER_LEVEL;
  const r = rampAt(s, x);
  return groundHeight(s, x) + (r ? rampRise(r, s) : 0);
}

export function kickerPop(speed: number, final = false) {
  const k = CONFIG.kicker;
  return Math.max(k.min, Math.min(final ? k.finalMax : k.max, k.base + speed * k.lift));
}

export function obstacleBand(o: Obstacle) {
  const half = o.thickness / 2 + CONFIG.physics.radius;
  return { start: o.s - half, end: o.s + half };
}

/** The ramp arc the scene previews: the kicker launch, upgraded mid-flight. */
export function rampLanding(r: Ramp, speed: number) {
  const lip = rampLip(r);
  const x = xAt(lip, r.u);
  const pop = kickerPop(speed, r.final);
  for (let t = CONFIG.physics.step; t <= 8; t += CONFIG.physics.step) {
    const s = lip + speed * t;
    const height = pop * t - CONFIG.jump.gravity * t * t / 2;
    if (surfaceHeight(s, x) >= surfaceHeight(lip, x) + slopeAt(lip) * (s - lip) + height) {
      return { time: t, s };
    }
  }
  return null;
}

export { clamp, smoothstep };
