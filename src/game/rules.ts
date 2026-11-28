import { CONFIG, CRYSTALS, GATES, OBSTACLES, centerAt, uAt, xAt } from '../config';
import type { Flight } from './jump';

export type Phase = 'ready' | 'running' | 'paused' | 'finishing' | 'results';
export type Segment = 'snow' | 'finalAir' | 'water' | 'shore';
export type Challenge = 'pending' | 'passed' | 'failed';
export type WaterOutcome = 'pending' | 'shore' | 'tooSlow' | 'side' | 'missed';
export type EventKind =
  | 'gate' | 'crystal' | 'turtleHop' | 'barrierClear' | 'ramp' | 'flip' | 'mistake' | 'jump' | 'land'
  | 'water' | 'shore' | 'finish' | 'stage' | 'miss';

export type GameEvent = {
  id: string; kind: EventKind; objectId: string | null; time: number; s: number; points: number;
};

export type RunState = {
  phase: Phase; segment: Segment;
  x: number; y: number; s: number; vx: number; vy: number; speed: number;
  grounded: boolean; time: number; stage: number;
  score: number; combo: number; bestCombo: number;
  gates: string[]; ramps: string[]; missed: string[]; crystals: string[]; obstacles: string[]; turtleHops: string[]; barrierClears: string[];
  mistakes: number; collisions: number; flipCount: number; topSpeed: number;
  flight: Flight | null; activeRampId: string | null; takeoffQualified: boolean;
  flipProgress: number | null; flipDuration: number; flipCompleted: boolean; flightId: number; airTaps: number;
  finalChallenge: Challenge; waterOutcome: WaterOutcome; waterDistance: number; waterScored: number;
  waterStabilized: boolean; waterEntryGrace: number; waterWarned: boolean;
  segmentTimer: number; grab: number; landing: number;
  protectionUntil: number; boundaryEpisode: boolean; recovering: boolean;
  notice: string; noticeUntil: number;
  events: GameEvent[]; eventKeys: Record<string, true>;
};

export type Position = { x: number; y: number; s: number };

export function createRun(): RunState {
  return {
    phase: 'ready', segment: 'snow',
    x: centerAt(0), y: 0, s: 0, vx: 0, vy: 0, speed: 0,
    grounded: true, time: 0, stage: 0,
    score: 0, combo: 0, bestCombo: 0,
    gates: [], ramps: [], missed: [], crystals: [], obstacles: [], turtleHops: [], barrierClears: [],
    mistakes: 0, collisions: 0, flipCount: 0, topSpeed: 0,
    flight: null, activeRampId: null, takeoffQualified: false,
    flipProgress: null, flipDuration: 0, flipCompleted: false, flightId: 0, airTaps: 0,
    finalChallenge: 'pending', waterOutcome: 'pending', waterDistance: 0, waterScored: 0,
    waterStabilized: false, waterEntryGrace: CONFIG.water.entryGrace, waterWarned: false,
    segmentTimer: 0, grab: 0, landing: 0,
    protectionUntil: 0, boundaryEpisode: false, recovering: false,
    notice: '', noticeUntil: 0,
    events: [], eventKeys: {},
  };
}

export function notice(state: RunState, text: string) {
  state.notice = text;
  state.noticeUntil = state.time + 1.8;
}

export const pointsText = (text: string, value: number) => text.replace('{points}', `+${value}`).replace('{delta}', String(value));

export function multiplierFor(combo: number) {
  return combo >= CONFIG.combo.secondTier ? CONFIG.combo.secondMultiplier
    : combo >= CONFIG.combo.firstTier ? CONFIG.combo.firstMultiplier : 1;
}

export function pushEvent(state: RunState, kind: EventKind, objectId: string | null, points: number, key?: string) {
  const eventKey = key ?? `${kind}:${objectId ?? ''}:${state.events.length}`;
  if (state.eventKeys[eventKey]) return false;
  state.eventKeys[eventKey] = true;
  state.events.push({ id: `e${state.events.length}`, kind, objectId, time: state.time, s: state.s, points });
  return true;
}

/** Gate and ramp rewards raise the combo; mistakes break it. */
export function award(state: RunState, kind: EventKind, objectId: string | null, base: number, combo = false, key?: string) {
  let multiplier = 1;
  if (combo) {
    state.combo += 1;
    state.bestCombo = Math.max(state.bestCombo, state.combo);
    multiplier = multiplierFor(state.combo);
  }
  const points = Math.round(base * multiplier);
  state.score = Math.max(0, state.score + points);
  pushEvent(state, kind, objectId, points, key);
  return points;
}

export function beginIncident(state: RunState, reason: string) {
  if (state.time < state.protectionUntil) return false;
  state.protectionUntil = state.time + CONFIG.mistake.protection;
  state.mistakes += 1;
  state.collisions += 1;
  state.combo = 0;
  state.recovering = true;
  state.score = Math.max(0, state.score + CONFIG.mistake.delta);
  pushEvent(state, 'mistake', reason, CONFIG.mistake.delta, `mistake:${state.mistakes}`);
  return true;
}

export function checkGates(state: RunState, previous: Position) {
  for (const gate of GATES) {
    if (previous.s >= gate.s || state.s < gate.s) continue;
    if (state.gates.includes(gate.id) || state.missed.includes(gate.id)) continue;
    const ratio = (gate.s - previous.s) / (state.s - previous.s);
    const crossingX = previous.x + (state.x - previous.x) * ratio;
    if (Math.abs(uAt(gate.s, crossingX) - gate.u) <= gate.width / 2) {
      state.gates.push(gate.id);
      const points = award(state, 'gate', gate.id, CONFIG.scoring.gate, true);
      notice(state, pointsText(CONFIG.text.gate, points));
    } else {
      state.missed.push(gate.id);
      if (state.phase === 'running') notice(state, CONFIG.text.gateOutside);
    }
  }
}

export function checkCrystals(state: RunState, previous: Position) {
  const pickup = CONFIG.pickup;
  const ax = previous.x, ay = previous.y + pickup.height, az = -previous.s;
  const bx = state.x, by = state.y + pickup.height, bz = -state.s;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const lengthSquared = dx * dx + dy * dy + dz * dz;
  for (const crystal of CRYSTALS) {
    if (state.crystals.includes(crystal.id)) continue;
    if (crystal.s < Math.min(previous.s, state.s) - 2 || crystal.s > Math.max(previous.s, state.s) + 2) continue;
    const cx = xAt(crystal.s, crystal.u);
    let t = lengthSquared > 1e-9 ? ((cx - ax) * dx + (crystal.y - ay) * dy + (-crystal.s - az) * dz) / lengthSquared : 0;
    t = Math.max(0, Math.min(1, t));
    const px = ax + dx * t - cx, py = ay + dy * t - crystal.y, pz = az + dz * t + crystal.s;
    if (px * px + py * py + pz * pz <= pickup.radius * pickup.radius) {
      state.crystals.push(crystal.id);
      award(state, 'crystal', crystal.id, CONFIG.scoring.crystal, false, `crystal:${crystal.id}`);
      notice(state, pointsText(CONFIG.text.crystal, CONFIG.scoring.crystal));
    }
  }
}

export const obstacleList = OBSTACLES;
