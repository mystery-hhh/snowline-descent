import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONFIG, CRYSTALS, GATES, OBSTACLES, RAMPS, SECTIONS, WATER_LEVEL, baseHeight, centerAt, kickerPop,
  poolFloorHeight, rampLip, surfaceHeight, uAt, xAt,
} from '../src/config';
import { JUMP, activeArc, kickerArc, arcSample, type Flight } from '../src/game/jump';
import { Input } from '../src/game/input';
import { Simulation } from '../src/game/simulation';
import { award, checkCrystals, checkGates, createRun, multiplierFor } from '../src/game/rules';

const setup = () => { const input = new Input(); const sim = new Simulation(input); return { input, sim }; };
const advance = (sim: Simulation, seconds: number, fps = 60) => {
  const frames = Math.round(seconds * fps);
  for (let i = 0; i < frames; i++) sim.advance(1 / fps);
};

test('jump heights and durations stay at the v2 numbers', () => {
  assert.equal(JUMP.velocity, 8);
  assert.equal(JUMP.gravity, 22);
  const arc = activeArc();
  const peak = JUMP.velocity / JUMP.gravity;
  assert.ok(Math.abs(arcSample(peak, null, arc).height - JUMP.height) < 1e-12);
  assert.ok(Math.abs(arcSample(peak, null, arc).height - 64 / 44) < 1e-12);
  assert.ok(Math.abs(arcSample(JUMP.doubleDuration / 2, 0, arc).height - JUMP.doubleHeight) < 1e-12);
  assert.ok(Math.abs(kickerArc(8).doubleHeight - 96 / 44) < 1e-12);
  assert.ok(Math.abs(kickerArc(8).doubleDuration - 24 / 22) < 1e-12);
});

test('ready holds still, start accelerates, pause freezes the clock and clears input', () => {
  const { input, sim } = setup();
  advance(sim, 5);
  assert.equal(sim.state.s, 0);
  assert.equal(sim.state.time, 0);
  sim.start();
  input.press('key:ArrowLeft', 'left');
  advance(sim, 1);
  assert.ok(sim.state.s > 10);
  assert.ok(sim.state.time > 0.9);
  sim.pause();
  const snapshot = JSON.stringify(sim.state);
  advance(sim, 5);
  assert.equal(JSON.stringify(sim.state), snapshot);
  assert.equal(input.turn, 0);
  sim.resume();
  advance(sim, 0.5);
  assert.ok(sim.state.time > 1.4);
  sim.dispose();
});

test('single press jumps once and a held key cannot bunny hop', () => {
  const { input, sim } = setup();
  sim.start();
  input.press('key:Space', 'jump');
  sim.advance(1 / 120);
  assert.equal(sim.state.grounded, false);
  assert.equal(sim.state.events.filter(e => e.kind === 'jump').length, 1);
  assert.equal(sim.state.flight?.arc.velocity, JUMP.velocity);
  advance(sim, 3);
  assert.equal(sim.state.grounded, true);
  assert.equal(sim.state.events.filter(e => e.kind === 'jump').length, 1);
  input.release('key:Space');
  input.press('key:Space', 'jump');
  sim.advance(1 / 120);
  assert.equal(sim.state.events.filter(e => e.kind === 'jump').length, 2);
  sim.dispose();
});

test('double press upgrades to the exact high arc; a slow second press does not', () => {
  const quick = setup();
  quick.sim.start();
  quick.input.press('key:Space', 'jump');
  quick.sim.advance(1 / 120);
  quick.input.release('key:Space');
  quick.sim.advance(0.1);
  quick.input.press('key:Space', 'jump');
  quick.sim.advance(1 / 120);
  assert.notEqual(quick.sim.state.flight?.upgradedAt, null);
  assert.equal(quick.sim.state.flight?.arc.doubleHeight, JUMP.doubleHeight);
  assert.ok(quick.sim.state.flipProgress !== null && quick.sim.state.flipProgress < 0.2);
  quick.sim.dispose();

  const slow = setup();
  slow.sim.start();
  slow.input.press('key:Space', 'jump');
  slow.sim.advance(1 / 120);
  slow.input.release('key:Space');
  advance(slow.sim, 0.5);
  slow.input.press('key:Space', 'jump');
  slow.sim.advance(1 / 120);
  assert.equal(slow.sim.state.flight?.upgradedAt, null);
  assert.equal(slow.sim.state.flipProgress, null);
  assert.equal(slow.sim.state.notice, CONFIG.text.flipTooLate);
  slow.sim.dispose();
});

test('the double arc peaks about 2.18 m above the snow and completes before landing', () => {
  const single = setup(); single.sim.start();
  single.input.press('key:Space', 'jump'); single.sim.advance(1 / 120); single.input.release('key:Space');
  let singlePeak = 0;
  for (let i = 0; i < 120; i++) {
    single.sim.advance(1 / 120);
    singlePeak = Math.max(singlePeak, single.sim.state.y - surfaceHeight(single.sim.state.s, single.sim.state.x));
  }
  single.sim.dispose();

  const double = setup(); double.sim.start();
  double.input.press('key:Space', 'jump'); double.sim.advance(1 / 120); double.input.release('key:Space');
  double.sim.advance(0.1);
  double.input.press('key:Space', 'jump'); double.sim.advance(1 / 120);
  let doublePeak = 0;
  let completedInAir = false;
  for (let i = 0; i < 120; i++) {
    double.sim.advance(1 / 120);
    doublePeak = Math.max(doublePeak, double.sim.state.y - surfaceHeight(double.sim.state.s, double.sim.state.x));
    completedInAir ||= double.sim.state.flipProgress === 1 && !double.sim.state.grounded;
  }
  assert.ok(singlePeak > 1.3 && singlePeak < 1.6, `single peak ${singlePeak}`);
  assert.ok(doublePeak > 2 && doublePeak < 2.4, `double peak ${doublePeak}`);
  assert.ok(completedInAir);
  assert.equal(double.sim.state.flipProgress, null);
  assert.equal(double.sim.state.flipCount, 1);
  double.sim.dispose();
});

test('fixed simulation output is frame-rate independent from 15 to 120 fps', () => {
  const run = (fps: number) => {
    const { input, sim } = setup();
    sim.start();
    advance(sim, 1.2, fps);
    input.press('key:ArrowRight', 'right');
    advance(sim, 0.6, fps);
    input.release('key:ArrowRight');
    advance(sim, 2.4, fps);
    const result = { s: sim.state.s, x: sim.state.x, time: sim.state.time, speed: sim.state.speed };
    sim.dispose();
    return result;
  };
  const base = run(60);
  for (const fps of [15, 30, 120]) {
    const result = run(fps);
    assert.ok(Math.abs(result.s - base.s) < 0.05, `${fps} s ${result.s} vs ${base.s}`);
    assert.ok(Math.abs(result.x - base.x) < 0.02, `${fps} x`);
    assert.ok(Math.abs(result.time - base.time) < 0.02, `${fps} time`);
  }
});

test('eighty centimeter turn rates recover from the boundary and post a notice', () => {
  const { input, sim } = setup();
  sim.start();
  input.press('key:ArrowLeft', 'left');
  let guard = 0;
  while (!sim.state.events.some(e => e.kind === 'mistake') && guard++ < 900) sim.advance(1 / 120);
  assert.ok(sim.state.events.some(e => e.kind === 'mistake'));
  assert.equal(sim.state.notice, CONFIG.text.boundary);
  assert.ok(Math.abs(uAt(sim.state.s, sim.state.x)) <= CONFIG.course.halfWidth);
  assert.ok(sim.state.speed >= CONFIG.mistake.boundarySpeed - 1e-6, 'edge contact keeps momentum');
  input.release('key:ArrowLeft');
  advance(sim, 2.5);
  assert.ok(sim.state.speed > CONFIG.mistake.boundarySpeed);
  sim.dispose();
});

test('gates score only on a forward crossing inside the flags, once', () => {
  const state = createRun();
  const gate = GATES[0];
  state.x = centerAt(gate.s) + gate.u;
  state.s = gate.s - 0.1;
  checkGates(state, { s: gate.s - 1, x: state.x, y: 0 });
  assert.equal(state.score, 0);
  state.s = gate.s + 1;
  checkGates(state, { s: gate.s - 1, x: state.x, y: 0 });
  assert.equal(state.score, CONFIG.scoring.gate);
  assert.deepEqual(state.gates, [gate.id]);
  checkGates(state, { s: gate.s - 1, x: state.x, y: 0 });
  assert.equal(state.score, CONFIG.scoring.gate);

  const missed = createRun();
  missed.x = centerAt(gate.s) + gate.u + gate.width;
  missed.s = gate.s + 1;
  checkGates(missed, { s: gate.s - 1, x: missed.x, y: 0 });
  assert.equal(missed.score, 0);
  assert.deepEqual(missed.missed, [gate.id]);

  const reverse = createRun();
  reverse.s = gate.s - 1;
  checkGates(reverse, { s: gate.s + 1, x: centerAt(gate.s) + gate.u, y: 0 });
  assert.equal(reverse.score, 0);
});

test('gate crossing uses the interpolated position rather than the frame end', () => {
  const state = createRun();
  const gate = GATES[1];
  const center = centerAt(gate.s) + gate.u;
  state.s = gate.s + 8;
  state.x = center + 8;
  checkGates(state, { s: gate.s - 2, x: center - 2, y: 0 });
  assert.equal(state.score, CONFIG.scoring.gate);
});

test('combo multipliers raise gate value at three and six in a row', () => {
  assert.equal(multiplierFor(2), 1);
  assert.equal(multiplierFor(3), CONFIG.combo.firstMultiplier);
  assert.equal(multiplierFor(6), CONFIG.combo.secondMultiplier);
  const state = createRun();
  award(state, 'gate', 'a', 100, true);
  award(state, 'gate', 'b', 100, true);
  award(state, 'gate', 'c', 100, true);
  assert.equal(state.score, 100 + 100 + 150);
  award(state, 'gate', 'd', 100, true);
  award(state, 'gate', 'e', 100, true);
  award(state, 'gate', 'f', 100, true);
  assert.equal(multiplierFor(state.combo), 2);
});

test('every gate has one crystal exactly between its two poles', () => {
  assert.equal(CRYSTALS.length, GATES.length);
  for (const [index, gate] of GATES.entries()) {
    const crystal = CRYSTALS[index];
    assert.equal(crystal.s, gate.s);
    assert.equal(crystal.u, gate.u);
    const left = xAt(gate.s, gate.u - gate.width / 2);
    const right = xAt(gate.s, gate.u + gate.width / 2);
    assert.ok(Math.abs(xAt(crystal.s, crystal.u) - (left + right) / 2) < 1e-10);
    assert.equal(crystal.y, surfaceHeight(gate.s, xAt(gate.s, gate.u)) + 1.05);
  }
});

test('crossing each gate center collects its crystal exactly once while grounded', () => {
  for (const [index, gate] of GATES.entries()) {
    const state = createRun();
    state.s = gate.s + 1.5;
    state.x = xAt(gate.s, gate.u);
    state.y = surfaceHeight(state.s, state.x);
    const previous = { s: gate.s - 1.5, x: state.x, y: surfaceHeight(gate.s - 1.5, state.x) };
    checkGates(state, previous);
    checkCrystals(state, previous);
    checkGates(state, previous);
    checkCrystals(state, previous);
    assert.deepEqual(state.gates, [gate.id]);
    assert.deepEqual(state.crystals, [CRYSTALS[index].id]);
    assert.equal(state.score, CONFIG.scoring.gate + CONFIG.scoring.crystal);
  }
});

test('passing off-center does not collect the crystal from across the gate', () => {
  const gate = GATES[0];
  const state = createRun();
  state.s = gate.s + 1.5;
  state.x = xAt(gate.s, gate.u + gate.width * 0.4);
  state.y = surfaceHeight(state.s, state.x);
  const previous = { s: gate.s - 1.5, x: state.x, y: surfaceHeight(gate.s - 1.5, state.x) };
  checkGates(state, previous);
  checkCrystals(state, previous);
  assert.deepEqual(state.gates, [gate.id]);
  assert.deepEqual(state.crystals, []);
});

test('turtle contact costs one mistake, slows the rider and recovers', () => {
  const { sim } = setup();
  sim.start();
  const turtle = OBSTACLES[0];
  sim.warp(turtle.s - 3, turtle.u, 24);
  let guard = 0;
  while (sim.state.collisions === 0 && guard++ < 300) sim.advance(1 / 120);
  assert.equal(sim.state.collisions, 1);
  assert.ok(sim.state.missed.includes(turtle.id));
  assert.ok(sim.state.speed <= CONFIG.mistake.speed);
  advance(sim, 3);
  assert.ok(sim.state.speed > CONFIG.mistake.speed);
  sim.dispose();
});

test('jumping over a turtle scores a hop without a collision', () => {
  const { input, sim } = setup();
  sim.start();
  const turtle = OBSTACLES[0];
  sim.warp(turtle.s - 7.5, turtle.u, 24);
  input.press('key:Space', 'jump');
  sim.advance(1 / 120);
  input.release('key:Space');
  advance(sim, 0.6);
  assert.equal(sim.state.collisions, 0);
  assert.ok(sim.state.turtleHops.includes(turtle.id), JSON.stringify({ s: sim.state.s, y: sim.state.y, hop: sim.state.turtleHops }));
  assert.equal(sim.state.events.filter(e => e.kind === 'turtleHop').length, 1);
  sim.dispose();
});

test('passing a turtle far to the side never awards an airborne hop', () => {
  const { input, sim } = setup();
  sim.start();
  const turtle = OBSTACLES[0];
  sim.warp(turtle.s - 7.5, turtle.u + 9, 24);
  input.press('key:Space', 'jump');
  sim.advance(1 / 120);
  input.release('key:Space');
  advance(sim, 0.6);
  assert.equal(sim.state.collisions, 0);
  assert.deepEqual(sim.state.turtleHops, []);
  assert.equal(sim.state.events.filter(e => e.kind === 'turtleHop').length, 0);
  sim.dispose();
});

test('a snow barrier stops a grounded rider and reports the correct collision', () => {
  const { sim } = setup();
  sim.start();
  const barrier = OBSTACLES.find(obstacle => obstacle.kind === 'barrier')!;
  sim.warp(barrier.s - 3, barrier.u, 24);
  let guard = 0;
  while (sim.state.collisions === 0 && guard++ < 300) sim.advance(1 / 120);
  assert.equal(sim.state.collisions, 1);
  assert.ok(sim.state.missed.includes(barrier.id));
  assert.equal(sim.state.notice, CONFIG.text.barrierHit.replace('{points}', String(CONFIG.mistake.delta)));
  assert.ok(sim.state.speed <= CONFIG.mistake.speed);
  sim.dispose();
});

test('every snow barrier can be cleared with a timed single jump at its stage speed', () => {
  const barriers = OBSTACLES.filter(obstacle => obstacle.kind === 'barrier');
  for (const barrier of barriers) {
    const { input, sim } = setup();
    sim.start();
    const speed = CONFIG.physics.speed * CONFIG.stages[barrier.stage].multiplier;
    assert.ok(barrier.height + CONFIG.obstacleClearance < JUMP.height);
    sim.warp(barrier.s - speed * 0.36, barrier.u, speed);
    sim.state.stage = barrier.stage;
    input.press('key:Space', 'jump');
    sim.advance(1 / 120);
    input.release('key:Space');
    let guard = 0;
    while (sim.state.s < barrier.s + 2 && guard++ < 300) sim.advance(1 / 120);
    assert.equal(sim.state.collisions, 0, `${barrier.id} collided at ${speed} m/s`);
    assert.ok(sim.state.barrierClears.includes(barrier.id), `${barrier.id} was not cleared`);
    assert.equal(sim.state.events.find(event => event.kind === 'barrierClear')?.points, CONFIG.scoring.barrierClear);
    sim.dispose();
  }
});

test('crossing a kicker lip auto-launches with the kicker arc', () => {
  const { sim } = setup();
  sim.start();
  const ramp = RAMPS[0];
  sim.warp(ramp.s - 3, ramp.u, 24);
  let guard = 0;
  while (!sim.state.flight && guard++ < 300) sim.advance(1 / 120);
  const jump = sim.state.events.find(e => e.kind === 'jump');
  assert.equal(jump?.objectId, ramp.id);
  assert.equal(sim.state.flight?.kicker, true);
  assert.ok(Math.abs((sim.state.flight?.arc.velocity ?? 0) - kickerPop(sim.state.speed, false)) < 1e-9);
  sim.dispose();
});

test('two airborne taps complete a ramp flip and score the landing', () => {
  const { input, sim } = setup();
  sim.start();
  const ramp = RAMPS[0];
  sim.warp(ramp.s - 3, ramp.u, 24);
  let guard = 0;
  while (!sim.state.flight && guard++ < 300) sim.advance(1 / 120);
  assert.equal(sim.state.flight?.kicker, true);
  input.press('key:Space', 'jump'); input.release('key:Space');
  input.press('key:Space', 'jump'); sim.advance(1 / 120); input.release('key:Space');
  assert.ok(sim.state.flipProgress !== null && sim.state.flipProgress < 0.1);
  assert.ok(sim.state.flipDuration >= CONFIG.tricks.minFlipDuration);
  advance(sim, 2.5);
  assert.equal(sim.state.flipCount, 1);
  assert.equal(sim.state.grounded, true);
  assert.ok(sim.state.ramps.includes(ramp.id));
  assert.equal(sim.state.events.find(e => e.kind === 'ramp')?.points, CONFIG.scoring.rampFlip);
  sim.dispose();
});

test('a manual jump on the final ramp preserves the automatic kicker challenge', () => {
  const { input, sim } = setup();
  sim.start();
  const finalRamp = RAMPS.find(ramp => ramp.final)!;
  sim.warp(rampLip(finalRamp) - finalRamp.activeLength + 1, 0, 24);
  input.press('key:Space', 'jump');
  sim.advance(1 / 120);
  input.release('key:Space');
  assert.equal(sim.state.flight, null);
  assert.equal(sim.state.finalChallenge, 'pending');
  assert.equal(sim.state.notice, CONFIG.text.finalPrompt);
  let guard = 0;
  while (sim.state.segment !== 'finalAir' && guard++ < 300) sim.advance(1 / 120);
  assert.equal(sim.state.segment, 'finalAir');
  assert.equal((sim.state.flight as Flight | null)?.kicker, true);
  sim.dispose();
});

test('the final kicker, flip and held skim reach the far shore', () => {
  const { input, sim } = setup();
  sim.start();
  sim.warp(CONFIG.course.lipS - 8, 0, 24);
  let guard = 0;
  while (sim.state.segment !== 'finalAir' && guard++ < 500) sim.advance(1 / 120);
  assert.equal(sim.state.segment, 'finalAir');
  assert.equal(sim.state.flight?.kicker, true);
  input.press('key:Space', 'jump'); input.release('key:Space');
  input.press('key:Space', 'jump'); sim.advance(1 / 120); input.release('key:Space');
  assert.equal(sim.state.flipCompleted, false);
  assert.ok(sim.state.flipProgress !== null && sim.state.flipProgress < 0.1);
  guard = 0;
  while ((sim.state.segment as string) !== 'water' && sim.state.phase === 'running' && guard++ < 800) sim.advance(1 / 120);
  assert.equal(sim.state.segment, 'water');
  assert.equal(sim.state.flipCompleted, true);
  assert.equal(sim.state.finalChallenge, 'passed');
  assert.ok(sim.state.ramps.includes('RF'));
  assert.ok(sim.state.score >= CONFIG.scoring.finalFlip);
  input.press('key:Space', 'jump');
  guard = 0;
  while (sim.state.segment !== 'shore' && sim.state.phase === 'running' && guard++ < 1600) sim.advance(1 / 120);
  assert.equal(sim.state.segment, 'shore');
  assert.ok(sim.state.s >= CONFIG.course.poolEnd);
  assert.ok(sim.state.s < CONFIG.course.finishS);
  assert.equal(input.snapshot().holding, true);
  guard = 0;
  while (sim.state.segment === 'shore' && sim.state.phase === 'running' && guard++ < 300) sim.advance(1 / 120);
  assert.equal(sim.state.phase, 'finishing');
  assert.equal(sim.state.s, CONFIG.course.finishS);
  assert.equal(sim.state.grounded, true);
  assert.equal(sim.state.waterScored, Math.floor(sim.state.waterDistance) * CONFIG.scoring.waterMeter);
  assert.ok(sim.state.events.some(e => e.kind === 'shore'));
  assert.ok(sim.state.events.some(e => e.kind === 'finish' && e.objectId === 'shore'));
  input.release('key:Space');
  advance(sim, 2);
  assert.equal(sim.state.phase, 'results');
  assert.ok(sim.state.waterDistance > 100);
  sim.dispose();
});

test('missing the pool marks the final challenge failed instead of pending', () => {
  const { sim } = setup();
  sim.start();
  const finalRamp = RAMPS.find(ramp => ramp.final)!;
  sim.warp(rampLip(finalRamp) - 1, CONFIG.course.poolHalfWidth + 0.4, 40);
  let guard = 0;
  while (sim.state.phase === 'running' && guard++ < 1200) sim.advance(1 / 120);
  assert.equal(sim.state.segment, 'finalAir');
  assert.equal(sim.state.waterOutcome, 'missed');
  assert.equal(sim.state.finalChallenge, 'failed');
  sim.dispose();
});

test('releasing the skim drag stops the rider before the shore', () => {
  const { sim } = setup();
  sim.start();
  const raceSpeed = CONFIG.physics.speed * CONFIG.stages[2].multiplier * CONFIG.physics.diveBoost;
  sim.warp(CONFIG.course.lipS - 8, 0, raceSpeed);
  let guard = 0;
  while ((sim.state.segment as string) !== 'water' && sim.state.phase === 'running' && guard++ < 1000) sim.advance(1 / 120);
  assert.equal(sim.state.segment, 'water');
  assert.ok(sim.state.speed <= CONFIG.water.entrySpeed);
  guard = 0;
  while (sim.state.phase === 'running' && guard++ < 1200) sim.advance(1 / 120);
  assert.equal(sim.state.waterOutcome, 'tooSlow');
  assert.ok(sim.state.s < CONFIG.course.poolEnd);
  assert.equal(sim.state.finalChallenge, 'failed');
  assert.equal(sim.state.waterScored, Math.floor(sim.state.waterDistance) * CONFIG.scoring.waterMeter);
  sim.dispose();
});

test('terrain stays continuous, the final straight is truly straight and the pool is a real basin', () => {
  assert.ok(Math.abs(centerAt(CONFIG.course.lipS + 40) - centerAt(CONFIG.course.lipS)) < 1e-9);
  assert.ok(Math.abs(centerAt(CONFIG.course.lipS - 1) - centerAt(CONFIG.course.lipS)) < 0.06);
  for (let s = 0; s < CONFIG.course.length; s += 3) {
    const x = xAt(s, 0);
    assert.ok(Number.isFinite(surfaceHeight(s, x)));
    assert.ok(Number.isFinite(baseHeight(s)));
    for (const u of [-20, -10, 0, 10, 20]) assert.ok(Number.isFinite(surfaceHeight(s, xAt(s, u))));
  }
  for (let s = CONFIG.course.lipS + 2; s < CONFIG.course.poolEnd - 2; s += 7) {
    assert.equal(surfaceHeight(s, xAt(s, 0)), WATER_LEVEL);
    assert.equal(poolFloorHeight(s, xAt(s, 0)), WATER_LEVEL - CONFIG.course.poolDepth);
    assert.ok(surfaceHeight(s, xAt(s, CONFIG.course.poolHalfWidth + 8)) > WATER_LEVEL);
  }
  assert.equal(surfaceHeight(CONFIG.course.lipS + 1, xAt(CONFIG.course.lipS + 1, 0)), WATER_LEVEL);
});

test('the race line is a chain of wide turns ending in a long straight', () => {
  assert.equal(SECTIONS.length, 8);
  for (let i = 1; i < SECTIONS.length; i++) assert.ok(SECTIONS[i].s > SECTIONS[i - 1].s);
  let minX = Infinity, maxX = -Infinity, maxSlope = 0;
  for (let s = 0; s <= CONFIG.course.lipS; s += 5) {
    const x = centerAt(s);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    maxSlope = Math.max(maxSlope, Math.abs(centerAt(s + 0.5) - centerAt(s - 0.5)));
  }
  assert.ok(maxX - minX > 130, `lateral sweep ${(maxX - minX).toFixed(1)} m`);
  assert.ok(maxSlope > 0.4, `steepest racing line ${maxSlope.toFixed(2)}`);
  for (let s = 1680; s <= CONFIG.course.lipS; s += 10) {
    assert.ok(Math.abs(centerAt(s) - centerAt(1680)) < 1e-6, `straight finish at ${s}`);
  }
  for (const gate of GATES) {
    assert.ok(Math.abs(gate.u) + gate.width / 2 < CONFIG.course.halfWidth, `${gate.id} fits the piste`);
  }
});

test('carving authority keeps pace with the race line at every stage', () => {
  let maxSlope = 0;
  for (let s = 2; s <= CONFIG.course.lipS; s += 2) {
    maxSlope = Math.max(maxSlope, Math.abs(centerAt(s) - centerAt(s - 2)) / 2);
  }
  assert.ok(maxSlope > 0.4, `steepest racing line ${maxSlope.toFixed(3)}`);
  for (const stage of CONFIG.stages) {
    const cruise = CONFIG.physics.speed * stage.multiplier * CONFIG.physics.diveBoost;
    const carve = Math.min(CONFIG.physics.carveMax, cruise * CONFIG.physics.carveSlope);
    const authority = Math.max(CONFIG.physics.turnSpeed * stage.turn, carve);
    assert.ok(authority > maxSlope * cruise, `${stage.id} cannot follow the line at ${cruise.toFixed(1)} m/s`);
  }
});

test('a rider pinned on the piste edge can carve back to the line', () => {
  const { input, sim } = setup();
  sim.start();
  sim.warp(700, 0, 38);
  input.press('key:ArrowRight', 'right');
  advance(sim, 1.4);
  assert.ok(Math.abs(uAt(sim.state.s, sim.state.x)) > CONFIG.course.halfWidth - 1, 'rider reached the edge');
  assert.ok(sim.state.speed > CONFIG.mistake.boundarySpeed, 'edge contact keeps momentum');
  input.release('key:ArrowRight');
  input.press('key:ArrowLeft', 'left');
  advance(sim, 1.2);
  assert.ok(Math.abs(uAt(sim.state.s, sim.state.x)) < 10, 'rider returned to the line');
  assert.ok(sim.state.speed > 24);
  assert.equal(sim.state.events.filter(e => e.kind === 'mistake').length, 1);
  sim.dispose();
});

test('stage boundaries and speed caps follow the three published tiers', () => {
  const { sim } = setup();
  sim.start();
  sim.warp(CONFIG.stages[1].startS - 1, 0, 24);
  advance(sim, 0.1);
  assert.equal(sim.state.stage, 1);
  sim.warp(CONFIG.stages[2].startS - 1, 0, 24);
  advance(sim, 0.1);
  assert.equal(sim.state.stage, 2);
  sim.warp(CONFIG.course.diveStart + 20, 8, 24);
  advance(sim, 1.2);
  const fromDive = sim.state.speed;
  sim.warp(CONFIG.course.diveStart - 60, 8, 24);
  advance(sim, 1.2);
  assert.ok(fromDive + 0.1 >= sim.state.speed);
  assert.ok(fromDive <= CONFIG.physics.speed * CONFIG.stages[2].multiplier * CONFIG.physics.diveBoost + 1e-6);
  sim.dispose();
});

test('ramp lips and active zones are consistent for every kicker', () => {
  assert.equal(RAMPS.length, 3);
  for (const ramp of RAMPS) {
    assert.ok(rampLip(ramp) <= (ramp.final ? CONFIG.course.lipS : CONFIG.course.length));
    assert.ok(ramp.activeLength < ramp.length);
    if (ramp.final) {
      assert.equal(ramp.width, 36);
      assert.equal(ramp.u, 0);
      assert.ok(rampLip(ramp) <= CONFIG.course.lipS + 1e-9);
    }
    assert.ok(Math.abs(uAt(ramp.s, xAt(ramp.s, ramp.u)) - ramp.u) < 1e-9);
  }
});

test('a full player-controlled run can carve every stage, flip all kickers and reach the far shore', () => {
  const { input, sim } = setup();
  sim.start();
  let steering: 'left' | 'right' | null = null;
  let jumpHeld = false;
  let tappingFlight = -1;
  const steer = (direction: 'left' | 'right' | null) => {
    if (direction === steering) return;
    if (steering) input.release(`key:${steering}`);
    steering = direction;
    if (direction) input.press(`key:${direction}`, direction);
  };
  const jump = (held: boolean) => {
    if (held === jumpHeld) return;
    jumpHeld = held;
    if (held) input.press('key:Space', 'jump');
    else input.release('key:Space');
  };
  let guard = 0;
  while (sim.state.phase === 'running' && guard++ < 120 * 100) {
    const state = sim.state;
    if (state.segment === 'water') {
      jump(true);
      steer(null);
    } else {
      jump(false);
      const nextGate = GATES.find(gate => gate.s > state.s + 4 && !state.gates.includes(gate.id) && !state.missed.includes(gate.id));
      const targetU = nextGate && nextGate.s - state.s < 52 ? nextGate.u : 0;
      const error = centerAt(state.s + 16) + targetU - (state.x + state.vx * 0.2);
      steer(error > 0.5 ? 'right' : error < -0.5 ? 'left' : null);
      const age = state.flight ? state.time - state.flight.startedAt : Infinity;
      if (state.flight && state.flight.upgradedAt === null && state.flightId !== tappingFlight
        && ((state.flight.kicker && state.airTaps === 0 && age < 0.42) || (state.segment === 'finalAir' && age < 0.5))) {
        tappingFlight = state.flightId;
        jump(true); jump(false); jump(true); jump(false);
      }
      const barrier = OBSTACLES.find(item => item.kind === 'barrier' && item.s > state.s
        && !state.obstacles.includes(item.id) && !state.missed.includes(item.id));
      if (state.grounded && barrier && barrier.s - state.s < state.speed * 0.36
        && Math.abs(uAt(state.s, state.x) - barrier.u) < barrier.width / 2 + CONFIG.physics.radius + 4) {
        jump(true); jump(false);
      }
    }
    sim.advance(1 / 120);
  }
  advance(sim, 2);
  assert.equal(sim.state.phase, 'results');
  assert.equal(sim.state.waterOutcome, 'shore');
  assert.equal(sim.state.finalChallenge, 'passed');
  assert.deepEqual(sim.state.ramps, RAMPS.map(ramp => ramp.id));
  assert.equal(sim.state.barrierClears.length, OBSTACLES.filter(obstacle => obstacle.kind === 'barrier').length);
  assert.ok(sim.state.gates.length >= 20, `gates ${sim.state.gates.length}`);
  assert.ok(sim.state.waterDistance > 40, `water distance ${sim.state.waterDistance.toFixed(1)}`);
  sim.dispose();
});

test('reset clears every per-run counter and trick state', () => {
  const { input, sim } = setup();
  sim.start();
  input.press('key:Space', 'jump');
  advance(sim, 0.5);
  sim.state.gates.push('g1');
  sim.state.missed.push('O1');
  sim.state.barrierClears.push('B1');
  sim.state.collisions = 2;
  sim.state.combo = 4;
  sim.state.score = 999;
  sim.reset();
  assert.equal(sim.state.score, 0);
  assert.equal(sim.state.events.length, 0);
  assert.equal(sim.state.gates.length, 0);
  assert.equal(sim.state.missed.length, 0);
  assert.equal(sim.state.barrierClears.length, 0);
  assert.equal(sim.state.combo, 0);
  assert.equal(sim.state.collisions, 0);
  assert.equal(sim.state.flipProgress, null);
  assert.equal(sim.state.airTaps, 0);
  assert.equal(sim.state.phase, 'ready');
  assert.equal(input.turn, 0);
  sim.dispose();
});

test('obstacle density keeps seven turtles and five widely spaced jump barriers', () => {
  const turtles = OBSTACLES.filter(obstacle => obstacle.kind === 'turtle');
  const barriers = OBSTACLES.filter(obstacle => obstacle.kind === 'barrier');
  assert.equal(turtles.length, 7);
  assert.equal(barriers.length, 5);
  for (let i = 1; i < barriers.length; i++) {
    assert.ok(barriers[i].s - barriers[i - 1].s >= 180, `barriers ${barriers[i - 1].id} and ${barriers[i].id} are too close`);
  }
  assert.ok(barriers.every(barrier => barrier.width >= 8 && barrier.height > 1));
});

test('gates, turtles, ramps and crystals fill the whole course in order', () => {
  assert.equal(GATES.length, 24);
  assert.equal(CRYSTALS.length, GATES.length);
  assert.equal(OBSTACLES.length, 12);
  for (const list of [GATES, CRYSTALS, OBSTACLES, RAMPS]) {
    const sorted = [...list].map(item => item.s);
    assert.deepEqual(sorted, [...sorted].sort((a, b) => a - b));
  }
  assert.ok(GATES.at(-1)!.s < CONFIG.course.lipS);
});
