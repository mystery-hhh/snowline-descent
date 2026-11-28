import {
  CONFIG, RAMPS, clamp, diveDrop, groundHeight, isPool, kickerPop, obstacleBand, poolFloorHeight,
  rampActiveZone, rampAt, rampLip, slopeAt, smoothstep, stageAt, stageMultiplier, stageTurn, surfaceHeight,
  uAt, xAt, WATER_LEVEL, OBSTACLES, type Ramp,
} from '../config';
import { activeArc, flightSample, kickerArc, type Arc, type Flight } from './jump';
import { Input } from './input';
import {
  award, beginIncident, checkCrystals, checkGates, createRun, notice, pointsText, pushEvent,
  type Position, type RunState, type WaterOutcome,
} from './rules';

export class Simulation {
  state = createRun();
  previous: Position = { x: 0, y: 0, s: 0 };
  private accumulator = 0;
  private disposed = false;

  constructor(readonly input: Input) { this.reset(); }

  reset() {
    this.state = createRun();
    this.state.x = xAt(0, 0);
    this.state.y = surfaceHeight(0, this.state.x);
    this.previous = { x: this.state.x, y: this.state.y, s: 0 };
    this.accumulator = 0;
    this.input.clear();
  }

  start() {
    if (this.state.phase !== 'ready') return;
    this.state.phase = 'running';
    this.state.speed = CONFIG.physics.startSpeed;
  }

  pause() {
    if (this.state.phase !== 'running') return;
    this.state.phase = 'paused';
    this.input.clear();
    this.accumulator = 0;
  }

  resume() {
    if (this.state.phase !== 'paused') return;
    this.input.clear();
    this.state.phase = 'running';
  }

  advance(delta: number) {
    if (this.disposed) return;
    const clamped = Math.min(Math.max(0, delta), CONFIG.physics.maxFrameDelta);
    if (this.state.phase === 'finishing') {
      this.state.segmentTimer += clamped;
      if (this.state.segmentTimer > CONFIG.water.shoreTime) this.state.phase = 'results';
      return;
    }
    if (this.state.phase !== 'running') return;
    this.accumulator += clamped;
    const step = CONFIG.physics.step;
    while (this.accumulator + 1e-10 >= step && this.state.phase === 'running') {
      this.step(step);
      this.accumulator -= step;
    }
  }

  get alpha() {
    return this.state.phase === 'running' ? this.accumulator / CONFIG.physics.step : 1;
  }

  private step(dt: number) {
    this.previous = { x: this.state.x, y: this.state.y, s: this.state.s };
    switch (this.state.segment) {
      case 'snow': this.stepSnow(dt); break;
      case 'finalAir': this.stepFinalAir(dt); break;
      case 'water': this.stepWater(dt); break;
      case 'shore': this.stepShore(dt); break;
    }
  }

  private advanceStage() {
    const state = this.state;
    const next = stageAt(state.s);
    if (next <= state.stage) return;
    state.stage = next;
    pushEvent(state, 'stage', CONFIG.stages[next].id, 0, `stage:${next}`);
    notice(state, next === 1 ? CONFIG.text.stageMid : CONFIG.text.stageHigh);
  }

  private snowSpeed(dt: number) {
    const p = CONFIG.physics, state = this.state;
    const diving = state.s >= CONFIG.course.diveStart && state.s < CONFIG.course.diveEnd;
    const cap = p.speed * stageMultiplier(state.stage) * (diving ? p.diveBoost : 1);
    if (state.recovering && state.speed >= CONFIG.mistake.recoveryTarget) state.recovering = false;
    const accel = state.recovering && state.speed < CONFIG.mistake.recoveryTarget
      ? CONFIG.mistake.recoveryAccel
      : diving ? p.diveAccel : p.acceleration * stageMultiplier(state.stage);
    if (state.speed < cap) state.speed = Math.min(cap, state.speed + accel * dt);
    else state.speed = Math.max(cap, state.speed - 6 * dt);
  }

  private processTaps(forward: number) {
    const state = this.state;
    while (this.input.takeTap()) {
      if (state.grounded) {
        const ramp = rampAt(state.s, state.x);
        const zone = ramp ? rampActiveZone(ramp) : null;
        const qualified = Boolean(ramp && zone && state.s >= zone.start && state.s <= zone.end
          && Math.abs(uAt(state.s, state.x) - ramp.u) <= ramp.width / 2 - CONFIG.physics.radius);
        if (ramp?.final && qualified) {
          notice(state, CONFIG.text.finalPrompt);
          return;
        }
        this.launch('input', forward, qualified ? ramp! : null);
        return;
      }
      if (state.flight && state.flight.upgradedAt === null) {
        state.airTaps += 1;
        if (state.airTaps < 2) continue;
        const age = state.time - state.flight.startedAt;
        const window = state.flight.kicker ? CONFIG.kicker.upgradeWindow : CONFIG.tricks.doubleTapWindow;
        if (age <= window + CONFIG.physics.step) this.upgrade(forward);
        else notice(state, CONFIG.text.flipTooLate);
        return;
      }
    }
  }

  private launch(source: 'input' | 'kicker', forward: number, ramp: Ramp | null) {
    const state = this.state;
    const arc: Arc = ramp ? kickerArc(kickerPop(state.speed, ramp.final)) : activeArc();
    state.flight = {
      startedAt: state.time,
      originS: state.s,
      originY: surfaceHeight(state.s, state.x),
      slope: slopeAt(state.s),
      upgradedAt: null,
      kicker: source === 'kicker',
      arc,
    };
    state.grounded = false;
    state.vy = arc.velocity;
    state.flightId += 1;
    state.flipProgress = null;
    state.flipDuration = 0;
    state.flipCompleted = false;
    state.airTaps = source === 'kicker' ? 0 : 1;
    state.activeRampId = ramp ? ramp.id : null;
    state.takeoffQualified = Boolean(ramp);
    state.grab = 0;
    pushEvent(state, 'jump', ramp?.id ?? null, 0, `jump:${state.flightId}`);
    void forward;
  }

  private kick(ramp: Ramp) {
    const state = this.state;
    const lip = rampLip(ramp);
    const arc = kickerArc(kickerPop(state.speed, ramp.final));
    state.flight = {
      startedAt: state.time,
      originS: lip,
      originY: surfaceHeight(lip - 0.01, xAt(lip, ramp.u)),
      slope: slopeAt(lip - 0.5),
      upgradedAt: null,
      kicker: true,
      arc,
    };
    state.flightId += 1;
    state.grounded = false;
    state.vy = arc.velocity;
    state.activeRampId = ramp.id;
    state.takeoffQualified = true;
    state.flipProgress = null;
    state.flipDuration = 0;
    state.flipCompleted = false;
    state.airTaps = 0;
    state.grab = 0;
    pushEvent(state, 'jump', ramp.id, 0, `jump:${state.flightId}`);
    notice(state, ramp.final ? CONFIG.text.finalPrompt : CONFIG.text.rampKick);
  }

  private upgrade(forward: number) {
    const state = this.state, flight = state.flight;
    if (!flight || flight.upgradedAt !== null || state.grounded) return;
    const age = Math.max(0, state.time - flight.startedAt);
    const touchdown = this.predictTouchdown(forward)?.t ?? flight.arc.doubleDuration - age;
    const remaining = touchdown - age;
    if (age >= flight.arc.doubleDuration / 2 || remaining < CONFIG.tricks.minFlipDuration + CONFIG.tricks.landingMargin) {
      notice(state, CONFIG.text.flipTooLate);
      return;
    }
    flight.upgradedAt = age;
    state.flipDuration = Math.max(CONFIG.tricks.minFlipDuration,
      Math.min(CONFIG.tricks.flipDuration, remaining - CONFIG.tricks.landingMargin));
    state.flipProgress = 0;
    state.flipCompleted = false;
    pushEvent(state, 'flip', state.activeRampId, 0, `flipStart:${state.flightId}`);
    const final = CONFIG.course.lipS - state.s < 120;
    notice(state, final ? CONFIG.text.finalPrompt : CONFIG.text.flipHint);
  }

  private advanceFlip(dt: number) {
    const state = this.state;
    if (state.flipProgress === null) return;
    const before = state.flipProgress;
    state.flipProgress = Math.min(1, state.flipProgress + dt / state.flipDuration);
    if (before < 1 && state.flipProgress === 1) {
      state.flipCompleted = true;
      state.flipCount += 1;
    }
  }

  private predictTouchdown(forward: number, limit = 6) {
    const state = this.state, flight = state.flight;
    if (!flight) return null;
    const sample = (t: number) => {
      const s = state.s + forward * t;
      const x = state.x + state.vx * t;
      return { t, s, x, gap: flightSample(flight, state.time + t, s, forward).y - surfaceHeight(s, x) };
    };
    for (let t = CONFIG.physics.step; t <= limit + 1e-9; t += CONFIG.physics.step) {
      if (sample(t).gap > 0) continue;
      let low = Math.max(0, t - CONFIG.physics.step), high = t;
      for (let i = 0; i < 10; i++) {
        const mid = (low + high) / 2;
        if (sample(mid).gap > 0) low = mid;
        else high = mid;
      }
      return sample(high);
    }
    return null;
  }

  private land(reason: string) {
    const state = this.state;
    pushEvent(state, 'land', state.activeRampId, 0, `land:${state.flightId}:${reason}`);
    state.flight = null;
    state.grounded = true;
    state.vy = 0;
    state.landing = 1;
    state.flipProgress = null;
    state.flipDuration = 0;
    state.flipCompleted = false;
    state.airTaps = 0;
    state.activeRampId = null;
    state.takeoffQualified = false;
  }

  private completeRamp() {
    const state = this.state, id = state.activeRampId;
    if (!id || !state.takeoffQualified) return;
    const ramp = RAMPS.find(r => r.id === id);
    if (!ramp || ramp.final || state.ramps.includes(id)) return;
    if (state.s <= rampLip(ramp) + 1 || Math.abs(uAt(state.s, state.x) - ramp.u) > ramp.width * 0.75) {
      notice(state, CONFIG.text.rampMiss);
      return;
    }
    if (!state.flipCompleted) {
      notice(state, CONFIG.text.rampMiss);
      return;
    }
    state.ramps.push(id);
    const points = award(state, 'ramp', id, CONFIG.scoring.rampFlip, true, `ramp:${id}`);
    notice(state, pointsText(CONFIG.text.ramp, points));
  }

  private flatFlip() {
    const state = this.state;
    if (!state.flipCompleted || state.activeRampId) return;
    const points = award(state, 'flip', null, CONFIG.scoring.flip, false, `flatFlip:${state.flightId}`);
    notice(state, pointsText(CONFIG.text.flip, points));
  }

  private stepSnow(dt: number) {
    const p = CONFIG.physics, state = this.state, previous = this.previous;
    state.time += dt;
    state.landing = Math.max(0, state.landing - dt * 3);
    this.advanceStage();

    const turn = this.input.turn;
    const grip = p.turnSpeed * stageTurn(state.stage);
    const airborne = state.flight !== null;
    // Carving authority grows with forward speed: the race line can run diagonally
    // at up to ~0.56 lateral per forward metre, so a flat m/s cap loses the line at speed.
    const carve = Math.min(p.carveMax, state.speed * p.carveSlope);
    const maxLateral = airborne ? grip * p.airTurnRatio : Math.max(grip, carve);
    const response = airborne ? p.airTurnResponse : turn !== 0 ? p.turnResponse : p.turnRelease;
    const blend = 1 - Math.exp(-response * dt);
    const accelStep = (airborne ? p.carveAccel * 2 : p.carveAccel) * dt;
    const delta = (turn * maxLateral - state.vx) * blend;
    state.vx += Math.max(-accelStep, Math.min(accelStep, delta));
    this.snowSpeed(dt);
    const forward = state.speed * (1 - p.turnDrag * Math.min(1, Math.abs(state.vx / maxLateral)));

    this.processTaps(forward);

    const rampBefore = rampAt(previous.s, previous.x);
    let x = state.x + state.vx * dt;
    let s = state.s + forward * dt;
    let y = state.y;

    if (state.grounded && rampBefore && previous.s < rampLip(rampBefore) && s >= rampLip(rampBefore)
      && Math.abs(uAt(previous.s, previous.x) - rampBefore.u) <= rampBefore.width / 2 - p.radius) {
      this.kick(rampBefore);
    }

    const edge = CONFIG.course.halfWidth - 0.6;
    const u = uAt(s, x);
    if (Math.abs(u) > edge) {
      const side = Math.sign(u);
      x = xAt(s, side * edge);
      if (state.vx * side > 0) state.vx = 0;
      state.flight = null;
      state.activeRampId = null;
      state.takeoffQualified = false;
      state.flipProgress = null;
      y = surfaceHeight(s, x);
      state.grounded = true;
      if (!state.boundaryEpisode) {
        state.boundaryEpisode = true;
        state.speed = Math.min(state.speed, Math.max(CONFIG.mistake.boundarySpeed, state.speed * 0.62));
        if (beginIncident(state, 'boundary')) notice(state, CONFIG.text.boundary);
      }
    } else if (state.boundaryEpisode && Math.abs(u) < CONFIG.course.halfWidth - 4) {
      state.boundaryEpisode = false;
    }

    const floor = surfaceHeight(s, x);
    if (state.flight) {
      const motion = flightSample(state.flight, state.time, s, forward);
      y = motion.y;
      state.vy = motion.vy;
      this.advanceFlip(dt);
      if (state.time - state.flight.startedAt > CONFIG.physics.step * 0.5 && y <= floor) {
        y = floor;
        this.completeRamp();
        this.flatFlip();
        this.land('snow');
      }
    } else {
      y = floor;
      state.vy = 0;
      state.grounded = true;
      state.flipProgress = null;
    }

    state.x = x;
    state.s = s;
    state.y = y;
    state.topSpeed = Math.max(state.topSpeed, state.speed);
    this.scanObstacles(previous);
    checkCrystals(state, previous);
    checkGates(state, previous);

    if (state.s >= CONFIG.course.lipS) {
      if (state.grounded) this.kick(RAMPS.find(r => r.final) ?? RAMPS[RAMPS.length - 1]);
      state.segment = 'finalAir';
      state.grab = 0;
      return;
    }
    this.updateGrab(dt);
  }

  private scanObstacles(previous: Position) {
    const state = this.state, p = CONFIG.physics;
    const distance = state.s - previous.s;
    if (distance <= 0 || state.s >= CONFIG.course.lipS) return;
    for (const obstacle of OBSTACLES) {
      if (state.obstacles.includes(obstacle.id) || state.missed.includes(obstacle.id)) continue;
      const band = obstacleBand(obstacle);
      if (previous.s >= band.end || state.s < band.start) continue;
      const start = Math.max(0, (band.start - previous.s) / distance);
      const end = Math.min(1, (band.end - previous.s) / distance);
      const point = (t: number) => {
        const s = previous.s + distance * t;
        const x = previous.x + (state.x - previous.x) * t;
        return { u: uAt(s, x) - obstacle.u, y: previous.y + (state.y - previous.y) * t };
      };
      const a = point(start), b = point(end), half = obstacle.width / 2 + p.radius;
      let overlap = Math.min(a.u, b.u) <= half && Math.max(a.u, b.u) >= -half;
      let from = start, to = end;
      if (overlap && Math.abs(b.u - a.u) > 1e-9) {
        const left = start + (-half - a.u) / (b.u - a.u) * (end - start);
        const right = start + (half - a.u) / (b.u - a.u) * (end - start);
        from = Math.max(from, Math.min(left, right));
        to = Math.min(to, Math.max(left, right));
        overlap = to >= from - 1e-9;
      }
      const top = groundHeight(obstacle.s, xAt(obstacle.s, obstacle.u)) + obstacle.height + CONFIG.obstacleClearance;
      const low = overlap ? Math.min(point(from).y, point(to).y) : Infinity;
      if (overlap && low < top) {
        this.hitObstacle(obstacle.id);
        return;
      }
      if (state.s >= band.end) {
        state.obstacles.push(obstacle.id);
        if (state.flight && overlap && low >= top) {
          if (obstacle.kind === 'barrier') {
            state.barrierClears.push(obstacle.id);
            const points = award(state, 'barrierClear', obstacle.id, CONFIG.scoring.barrierClear, false, `barrier:${obstacle.id}`);
            notice(state, pointsText(CONFIG.text.barrierClear, points));
          } else {
            state.turtleHops.push(obstacle.id);
            const points = award(state, 'turtleHop', obstacle.id, CONFIG.scoring.turtleHop, false, `hop:${obstacle.id}`);
            notice(state, pointsText(CONFIG.text.turtleHop, points));
          }
        }
      }
    }
  }

  private hitObstacle(id: string) {
    const state = this.state;
    const obstacle = OBSTACLES.find(item => item.id === id);
    const message = obstacle?.kind === 'barrier' ? CONFIG.text.barrierHit : CONFIG.text.obstacleHit;
    state.missed.push(id);
    if (beginIncident(state, id)) notice(state, message.replace('{points}', String(CONFIG.mistake.delta)));
    state.speed = Math.min(state.speed, CONFIG.mistake.speed);
    state.recovering = true;
    state.y = surfaceHeight(state.s, state.x);
    state.flight = null;
    state.grounded = true;
    state.vy = 0;
    state.flipProgress = null;
    state.airTaps = 0;
    state.activeRampId = null;
    state.takeoffQualified = false;
  }

  private stepFinalAir(dt: number) {
    const p = CONFIG.physics, state = this.state;
    state.time += dt;
    state.landing = Math.max(0, state.landing - dt * 3);
    const turnSpeed = p.turnSpeed * stageTurn(state.stage);
    state.vx += (this.input.turn * turnSpeed * 0.55 - state.vx) * (1 - Math.exp(-8 * dt));
    const forward = state.speed * (1 - 0.04 * Math.abs(state.vx / turnSpeed));
    state.speed = Math.max(0, state.speed - 0.35 * dt);

    while (this.input.takeTap()) {
      state.airTaps += 1;
      if (state.flight && state.flight.upgradedAt === null && state.airTaps >= 2
        && state.time - state.flight.startedAt <= CONFIG.kicker.upgradeWindow + p.step) {
        this.upgrade(forward);
      }
    }

    state.x += state.vx * dt;
    state.s += forward * dt;
    state.topSpeed = Math.max(state.topSpeed, state.speed);
    if (state.flight) {
      const motion = flightSample(state.flight, state.time, state.s, forward);
      state.y = motion.y;
      state.vy = motion.vy;
    }
    this.advanceFlip(dt);
    this.updateGrab(dt);

    if (state.s >= CONFIG.course.poolEnd) {
      this.endRun('missed');
      return;
    }
    const floor = surfaceHeight(state.s, state.x);
    if (state.y <= floor) {
      if (isPool(state.s, state.x) && state.vy <= 0) this.enterWater(forward);
      else {
        if (state.finalChallenge === 'pending') state.finalChallenge = 'failed';
        this.endRun('missed');
      }
      return;
    }
    if (state.y - WATER_LEVEL < 2 && state.vy < 0 && !state.notice.includes('入水')) {
      notice(state, CONFIG.text.finalPrepare);
    }
  }

  private enterWater(forward: number) {
    const state = this.state, flight = state.flight;
    const finalRamp = RAMPS.find(r => r.final)!;
    const valid = Boolean(flight && flight.kicker && state.activeRampId === finalRamp.id
      && state.takeoffQualified && flight.upgradedAt !== null && state.flipCompleted);
    state.finalChallenge = valid ? 'passed' : 'failed';
    state.y = WATER_LEVEL;
    state.vy = 0;
    state.grounded = false;
    state.speed = clamp(state.speed, CONFIG.water.minSpeed + 2, CONFIG.water.entrySpeed);
    state.vx = Math.min(CONFIG.water.turnSpeed, Math.max(-CONFIG.water.turnSpeed, state.vx));
    state.waterDistance = 0;
    state.waterScored = 0;
    state.waterStabilized = false;
    state.waterEntryGrace = CONFIG.water.entryGrace;
    state.waterWarned = false;
    state.flight = null;
    state.flipProgress = null;
    state.flipDuration = 0;
    state.airTaps = 0;
    state.grab = 0;
    state.landing = 0;
    state.activeRampId = finalRamp.id;
    state.segment = 'water';
    this.input.clearTaps();
    pushEvent(state, 'water', finalRamp.id, 0, `water:${state.flightId}`);
    if (valid) {
      pushEvent(state, 'ramp', finalRamp.id, CONFIG.scoring.finalFlip, `final:${finalRamp.id}`);
      state.score += CONFIG.scoring.finalFlip;
      state.ramps.push(finalRamp.id);
      notice(state, pointsText(CONFIG.text.finalPassed, CONFIG.scoring.finalFlip));
    } else {
      notice(state, CONFIG.text.finalHint);
    }
    void forward;
  }

  private stepWater(dt: number) {
    const w = CONFIG.water, state = this.state;
    state.time += dt;
    state.vx += (this.input.turn * w.turnSpeed - state.vx) * (1 - Math.exp(-w.turnResponse * dt));
    state.waterEntryGrace = Math.max(0, state.waterEntryGrace - dt);
    const holding = this.input.holding;
    const drag = holding || state.waterEntryGrace > 0 ? w.dragHold : w.dragRelease;
    state.speed = Math.max(0, state.speed - (drag + w.turnDrag * Math.abs(state.vx) / w.turnSpeed) * dt);
    const forward = state.speed;
    const travel = forward * dt;
    const previousS = state.s;
    state.s = Math.min(CONFIG.course.poolEnd, state.s + travel);
    state.x += state.vx * dt;
    const limit = CONFIG.course.poolHalfWidth - CONFIG.physics.radius;
    if (Math.abs(uAt(state.s, state.x)) > limit) {
      state.x = xAt(state.s, Math.sign(uAt(state.s, state.x)) * limit);
      this.endRun('side');
      return;
    }
    state.waterDistance += Math.max(0, state.s - previousS);
    state.y = WATER_LEVEL;
    state.grounded = false;
    state.vy = 0;
    state.topSpeed = Math.max(state.topSpeed, state.speed);
    if (state.speed > w.minSpeed * 1.4) state.waterStabilized = true;
    if (!holding && state.waterEntryGrace <= 0 && !state.waterWarned) {
      state.waterWarned = true;
      notice(state, CONFIG.text.waterHint);
    }
    if (state.speed < w.minSpeed) { this.endRun('tooSlow'); return; }
    if (state.s >= CONFIG.course.poolEnd) { this.beginShore(); return; }
  }

  private beginShore() {
    const state = this.state;
    state.segment = 'shore';
    state.segmentTimer = 0;
    state.waterOutcome = 'shore';
    state.grounded = false;
    state.activeRampId = null;
    state.grab = 0;
    this.input.clearTaps();
    notice(state, CONFIG.text.shoreApproach);
  }

  private stepShore(dt: number) {
    const state = this.state;
    state.time += dt;
    state.segmentTimer += dt;
    state.speed = Math.max(0, state.speed - 2.8 * dt);
    state.vx *= Math.exp(-6 * dt);
    state.s += state.speed * dt;
    state.x += state.vx * dt;
    const floor = surfaceHeight(state.s, state.x);
    const blend = smoothstep(CONFIG.course.poolEnd, CONFIG.course.poolEnd + 1.8, state.s);
    state.y = WATER_LEVEL + (floor - WATER_LEVEL) * blend;
    state.grounded = blend >= 1;
    state.vy = 0;
    state.topSpeed = Math.max(state.topSpeed, state.speed);
    if (state.s >= CONFIG.course.finishS) this.finishShore();
  }

  private scoreWaterDistance() {
    const state = this.state;
    if (state.waterScored > 0) return;
    const meters = Math.floor(state.waterDistance);
    if (meters <= 0) return;
    const points = meters * CONFIG.scoring.waterMeter;
    state.waterScored = points;
    state.score += points;
    pushEvent(state, 'water', 'meters', points, `waterMeters:${meters}`);
  }

  private finishShore() {
    const state = this.state;
    state.s = CONFIG.course.finishS;
    state.y = surfaceHeight(state.s, state.x);
    state.grounded = true;
    this.scoreWaterDistance();
    const points = award(state, 'shore', 'shore', CONFIG.scoring.shore, true, 'shore');
    notice(state, pointsText(CONFIG.text.shore, points));
    state.phase = 'finishing';
    state.segmentTimer = 0;
    state.speed = 0;
    state.vx = 0;
    this.input.clear();
    pushEvent(state, 'finish', 'shore', 0, 'finish:shore');
  }

  private endRun(outcome: WaterOutcome) {
    const state = this.state;
    if (state.phase !== 'running') return;
    state.waterOutcome = outcome;
    this.scoreWaterDistance();
    if (outcome === 'tooSlow') notice(state, CONFIG.text.waterStop);
    else if (outcome === 'side') notice(state, CONFIG.text.waterSide);
    else notice(state, CONFIG.text.waterMissed);
    state.phase = 'finishing';
    state.segmentTimer = 0;
    state.speed = 0;
    state.grab = 0;
    state.flipProgress = null;
    state.flipDuration = 0;
    state.airTaps = 0;
    state.activeRampId = null;
    this.input.clear();
    pushEvent(state, 'finish', outcome, 0, `finish:${outcome}`);
  }

  private updateGrab(dt: number) {
    const state = this.state;
    const floor = surfaceHeight(state.s, state.x);
    const grabbing = state.flight !== null && (state.vy > 0 || state.y - floor > 0.65
      || (state.flipProgress !== null && state.flipProgress < 1));
    state.grab = Math.max(0, Math.min(1, state.grab + (grabbing ? 1 : -1) * CONFIG.tricks.grabSpeed * dt));
  }

  /** Test-only placement on the published course surface. */
  warp(s: number, u: number, speed: number = CONFIG.physics.speed) {
    const state = this.state;
    state.s = s;
    state.x = xAt(s, u);
    state.y = surfaceHeight(s, state.x);
    state.vx = 0;
    state.vy = 0;
    state.speed = speed;
    state.grounded = true;
    state.flight = null;
    state.flipProgress = null;
    state.activeRampId = null;
    state.segment = 'snow';
    this.previous = { x: state.x, y: state.y, s };
  }

  diagnostics() {
    const state = this.state;
    return {
      step: CONFIG.physics.step,
      input: this.input.snapshot(),
      segment: state.segment,
      stage: state.stage,
      flightId: state.flightId,
      flight: state.flight ? { ...state.flight } : null,
      waterOutcome: state.waterOutcome,
      finalChallenge: state.finalChallenge,
      waterDistance: state.waterDistance,
      dive: diveDrop(state.s),
      poolFloor: poolFloorHeight(state.s, state.x),
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.input.clear();
  }
}
