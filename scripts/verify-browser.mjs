import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { connect } from './cdp.mjs';
import { CONFIG, GATES, OBSTACLES, RAMPS, centerAt } from '../src/config.ts';

const port = Number(process.env.CDP_PORT || 9230);
const url = process.env.TEST_URL || 'http://127.0.0.1:5193/?diagnostics';
const output = resolve(process.env.TEST_OUTPUT || 'screenshots');
const mode = process.argv[2] || 'desktop';
const c = await connect(port);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const reports = { mode, url, capturedAt: new Date().toISOString(), checks: [], runs: [] };
const check = (name, condition = true) => { assert.ok(condition, name); reports.checks.push(name); console.log('PASS', name); };
const shot = name => c.screenshot(resolve(output, `${name}.png`));
const state = () => c.evaluate('window.__snowline.state()');
const read = () => c.evaluate('window.__snowline.read()');
async function checkLayout(name, selectors) {
  const layout = await c.evaluate(`(() => {
    const elements = [...document.querySelectorAll(${JSON.stringify(selectors)})];
    const boxes = elements.map(e => {
      const r = e.getBoundingClientRect();
      return { name: e.className || e.getAttribute('aria-label'), left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    }).filter(r => r.width && r.height);
    return { width: innerWidth, height: innerHeight, boxes };
  })()`);
  for (const r of layout.boxes) {
    assert.ok(r.left >= -1 && r.top >= -1 && r.right <= layout.width + 1 && r.bottom <= layout.height + 1, `${name}: ${r.name} escapes viewport ${JSON.stringify(r)}`);
  }
  for (let i = 0; i < layout.boxes.length; i++) {
    for (const b of layout.boxes.slice(i + 1)) {
      const a = layout.boxes[i];
      const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      assert.ok(width <= 1 || height <= 1, `${name}: ${a.name} overlaps ${b.name}`);
    }
  }
  reports.layouts ??= [];
  reports.layouts.push({ name, ...layout });
  check(`${name} panels fit without overlapping`);
}
const checkRunningLayout = name => checkLayout(name, '.brand, .settings, .hud-left, .hud-right, .live-feedback, .progress-wrap, .speedometer, .run-help, .final-card, .water-panel, .touch-controls button');
async function checkCoverContent() {
  const cover = await c.evaluate(`(() => {
    const button = document.querySelector('.start-button');
    const subtitle = document.querySelector('.intro-subtitle');
    const details = document.querySelector('.intro-details');
    const coarse = matchMedia('(pointer: coarse)').matches;
    const help = details.querySelector(coarse ? '.mobile-help' : '.desktop-help');
    const style = getComputedStyle(details);
    const brand = document.querySelector('.brand');
    const brandStyle = getComputedStyle(brand);
    const range = document.createRange();
    range.selectNodeContents(subtitle);
    return {
      logoClear: brandStyle.backgroundImage === 'none' && brandStyle.backgroundColor === 'rgba(0, 0, 0, 0)' && brandStyle.borderWidth === '0px' && brandStyle.boxShadow === 'none' && brandStyle.backdropFilter === 'none',
      logoText: brand.querySelector('small').textContent, logoTitleVisible: brand.querySelector('small').getBoundingClientRect().height > 0,
      start: [...button.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join('').trim(),
      decorativeSticker: button.children.length === 1 && button.firstElementChild.matches('.start-sticker[aria-hidden="true"]'),
      fontSize: parseFloat(getComputedStyle(button).fontSize),
      subtitle: subtitle.textContent, subtitleChildren: subtitle.children.length, subtitleLines: range.getClientRects().length,
      stats: [...details.querySelectorAll('.trail-stats strong')].map(e => e.textContent),
      background: style.backgroundImage, color: style.backgroundColor, border: style.borderWidth, shadow: style.boxShadow, blur: style.backdropFilter,
      helpVisible: help.getBoundingClientRect().height > 0,
      helpOnRight: help.getBoundingClientRect().right > innerWidth / 2 && Math.abs(help.getBoundingClientRect().right - details.getBoundingClientRect().right) < 1,
      rightColumn: innerWidth <= 760 && innerHeight > innerWidth || details.getBoundingClientRect().left >= innerWidth / 2,
      removed: !document.querySelector('.intro-eyebrow, .trail-card, .trail-profile, .trail-topline, .trail-bottom, .intro-footer .desktop-help, .intro-footer .mobile-help'),
      removedCopy: !/A LITTLE WILD|THE PLAYGROUND|KITZBÜHEL|GO WITH THE FLOW|LET’S DROP IN/.test(document.body.innerText)
    };
  })()`);
  check('brand logo has no UI backplate and retains its Chinese title', cover.logoClear && cover.logoTitleVisible && cover.logoText === CONFIG.brand.title);
  check('start button is enlarged Chinese only', cover.start === CONFIG.text.start && cover.decorativeSticker && cover.fontSize >= 20);
  check('subtitle is one uniform sentence on one line', cover.subtitle === CONFIG.brand.subtitle && cover.subtitleChildren === 0 && cover.subtitleLines === 1);
  check('only the three trail figures remain', JSON.stringify(cover.stats) === JSON.stringify([(CONFIG.course.length / 1000).toFixed(2), `${GATES.length}`, `${RAMPS.length}`]));
  check('trail details have no backplate', cover.background === 'none' && cover.color === 'rgba(0, 0, 0, 0)' && cover.border === '0px' && cover.shadow === 'none' && cover.blur === 'none');
  check('visible gameplay help is in the right-side details', cover.helpVisible && cover.helpOnRight && cover.rightColumn);
  check('removed homepage content stays removed', cover.removed && cover.removedCopy);
}
const ready = async () => {
  await c.send('Page.navigate', { url });
  await c.until('!!window.__snowline', 30000);
  await c.until('window.__snowline.state().phase==="ready"', 30000);
  await c.evaluate('document.fonts.ready');
};
const pause = async () => { await c.key('Escape'); await c.key('Escape', false); };
function performanceStats(frames) {
  const sorted = [...frames].sort((a, b) => a - b);
  return {
    frames: frames.length,
    meanFps: 1000 / (frames.reduce((a, b) => a + b, 0) / frames.length),
    medianMs: sorted[Math.floor(sorted.length * 0.5)],
    p95Ms: sorted[Math.floor(sorted.length * 0.95)],
    maxMs: sorted.at(-1),
    gapsOver250ms: frames.filter(x => x > 250).length,
  };
}
function ledger(s) {
  const unique = kind => {
    const ids = s.events.filter(e => e.kind === kind).map(e => e.objectId);
    assert.equal(ids.length, new Set(ids).size, `${kind} duplicated`);
  };
  unique('gate'); unique('ramp'); unique('crystal'); unique('turtleHop'); unique('barrierClear');
  assert.equal(s.events.filter(e => e.kind === 'finish').length, 1);
  assert.equal(s.collisions, s.events.filter(e => e.kind === 'mistake').length);
  assert.ok(s.score >= 0);
}
async function saveRun(name) {
  await c.until('!!document.querySelector(".result-card")', 200000);
  const value = await read();
  ledger(value.state);
  reports.runs.push({ name, ...value, performance: performanceStats(value.frameTimes) });
  console.log(name, JSON.stringify({
    time: value.state.time, score: value.state.score, gates: value.state.gates.length,
    ramps: value.state.ramps, barriers: value.state.barrierClears.length, collisions: value.state.collisions,
    outcome: value.state.waterOutcome, distance: Math.round(value.state.waterDistance),
    performance: performanceStats(value.frameTimes),
  }));
  return value;
}
let currentKey = null;
const contacts = new Map();
async function touchContact(id, selector, down) {
  if (down) {
    const point = await c.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    contacts.set(id, { ...point, id, radiusX: 8, radiusY: 8, force: 1 });
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [...contacts.values()] });
  } else {
    const released = contacts.get(id);
    contacts.delete(id);
    // CDP touchEnd lists released contacts, not the fingers still on screen.
    await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [released] });
  }
}
async function steer(key) {
  if (key === currentKey) return;
  if (mode === 'mobile') {
    if (currentKey) await touchContact(1, '', false);
    if (key) await touchContact(1, key === 'ArrowLeft' ? '[aria-label="向左转"]' : '[aria-label="向右转"]', true);
  } else {
    if (currentKey) await c.key(currentKey, false);
    if (key) await c.key(key);
  }
  currentKey = key;
}
async function holdJump(down) {
  if (mode === 'mobile') await touchContact(2, '.jump-button', down);
  else await c.key('Space', down);
}
async function tapJump() { await holdJump(true); await holdJump(false); }
async function doubleTap() { await tapJump(); await wait(35); await tapJump(); }
async function follow({ capture = false, timeout = 200000 } = {}) {
  const start = Date.now();
  const captured = new Set();
  let tappingFlight = -1;
  let waterHeld = false;
  try {
    while (Date.now() - start < timeout) {
      const s = await state();
      if (s.phase === 'results') { await steer(null); return s; }
      if (s.phase === 'paused') { await c.click('.pause-card .primary'); continue; }
      const age = s.flight ? s.time - s.flight.startedAt : Infinity;
      const aerialFlip = s.flight && s.flight.upgradedAt === null && s.flightId !== tappingFlight
        && ((s.flight.kicker && s.airTaps === 0 && age < 0.42) || (s.segment === 'finalAir' && age < 0.5));
      if (aerialFlip) { tappingFlight = s.flightId; await doubleTap(); }
      const barrier = OBSTACLES.find(item => item.kind === 'barrier' && item.s > s.s
        && !s.obstacles.includes(item.id) && !s.missed.includes(item.id));
      if (s.grounded && barrier && barrier.s - s.s < s.speed * 0.36
        && Math.abs(centerAt(s.s) + barrier.u - s.x) < barrier.width / 2 + 4.5) {
        await tapJump();
      }
      if (s.segment === 'water' && !waterHeld) { await holdJump(true); waterHeld = true; }
      if (s.segment !== 'water' && waterHeld) { await holdJump(false); waterHeld = false; }
      const water = s.segment === 'water';
      const nextGate = GATES.find(g => g.s > s.s + 4 && !s.gates.includes(g.id) && !s.missed.includes(g.id));
      const targetU = !water && nextGate && nextGate.s - s.s < 52 ? nextGate.u : 0;
      const targetX = centerAt(s.s + 16) + targetU;
      const error = targetX - (s.x + s.vx * 0.2);
      await steer(error > 0.5 ? 'ArrowRight' : error < -0.5 ? 'ArrowLeft' : null);
      for (const [distance, name] of [[58, 'early'], [480, 'forest'], [1200, 'middle'], [1700, 'final-approach'], [1760, 'final-prompt']]) {
        if (capture && s.s > distance && !captured.has(name)) {
          captured.add(name);
          await checkRunningLayout(`${mode} ${name}`);
          await shot(`${mode}-${name}`);
        }
      }
      if (capture && s.s > 340 && !captured.has('air') && !s.grounded && s.segment === 'snow') {
        captured.add('air'); await shot(`${mode}-ramp-air`);
      }
      if (capture && s.segment === 'water' && !captured.has('water')) {
        captured.add('water');
        await checkRunningLayout(`${mode} water`);
        await shot(`${mode}-water`);
      }
      await wait(85 + Math.random() * 65);
    }
  } finally {
    await steer(null);
    if (waterHeld) await holdJump(false);
  }
  throw Error('physical finish timeout');
}

try {
  reports.browser = await c.send('Browser.getVersion');
  await c.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: 0, right: 0, bottom: 0 } });
  if (mode === 'desktop') {
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await ready();
    await wait(900);
    reports.environment = await c.evaluate('({ua:navigator.userAgent,screen:[innerWidth,innerHeight],dpr:devicePixelRatio,cores:navigator.hardwareConcurrency})');
    const initial = await read();
    await wait(350);
    const frozen = await state();
    check('ready keeps position and timer frozen', JSON.stringify(initial.state) === JSON.stringify(frozen) && frozen.time === 0 && frozen.s === 0);
    check('audio is not created before the first gesture', initial.audio.state === 'not-created');
    check('intro and trail data are visible', await c.evaluate('!!document.querySelector(".intro") && !!document.querySelector(".intro-details") && !!document.querySelector(".start-button")'));
    check('local display font is loaded', await c.evaluate('document.fonts.check(\'100px "Lilita One"\')'));
    await checkCoverContent();
    await checkLayout('desktop cover', '.brand, .settings, .intro, .intro-details, .intro-footer');
    check('course scene is substantial', initial.graphics.triangles > 60000 && initial.graphics.calls > 8, JSON.stringify({ triangles: initial.graphics.triangles, calls: initial.graphics.calls }));
    check('all configured gates, turtles, barriers and jumps are present', initial.graphics.course.gates === GATES.length
      && initial.graphics.course.turtles === OBSTACLES.filter(obstacle => obstacle.kind === 'turtle').length
      && initial.graphics.course.barriers === OBSTACLES.filter(obstacle => obstacle.kind === 'barrier').length
      && initial.graphics.course.ramps === RAMPS.length);
    check('desktop uses real sun shadows and the reference exposure', initial.graphics.lighting.shadows && initial.graphics.lighting.exposure === CONFIG.lighting.exposure);
    await shot('desktop-cover');
    await c.click('[aria-label="关闭声音"]');
    check('glass audio control toggles mute', await c.evaluate('document.querySelector(\'[aria-label="开启声音"]\').getAttribute("aria-pressed")==="true"'));
    await c.click('[aria-label="开启声音"]');

    await c.click('.start-button');
    await c.until('window.__snowline.state().phase==="running"', 10000);
    await c.until('window.__snowline.state().s>8', 10000);
    check('start button starts the timer', (await state()).time > 0);
    const running = await read();
    check('audio unlocks after a real gesture', running.audio.state === 'running' && running.audio.active);
    await shot('desktop-running');

    await c.key('Space');
    await c.until('!window.__snowline.state().grounded', 3000);
    await c.key('Space', false);
    const jumped = await state();
    check('real Space launches a single jump', jumped.events.filter(e => e.kind === 'jump').length === 1);
    await shot('desktop-air');
    await c.until('window.__snowline.state().grounded', 4000);

    const steerOrigin = (await state()).x;
    const leftGoal = steerOrigin - 2;
    const rightGoal = steerOrigin - 0.3;
    await c.key('ArrowLeft');
    await c.until(`window.__snowline.state().x < ${leftGoal}`, 5000);
    await c.key('ArrowLeft', false);
    await c.key('ArrowRight');
    await c.until(`window.__snowline.state().x > ${rightGoal}`, 5000);
    await c.key('ArrowRight', false);
    check('real arrow keys steer both ways', true);

    await pause();
    const paused = await state();
    await wait(450);
    check('pause freezes physics and timer', JSON.stringify(paused) === JSON.stringify(await state()));
    check('pause silences audio and clears held keys', !(await read()).audio.active && (await read()).physics.input.held.length === 0);
    await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    check('pause dialog keeps keyboard focus on resume', await c.evaluate('document.activeElement===document.querySelector(".pause-card .primary")'));
    await checkLayout('desktop pause', '.pause-card');
    await shot('desktop-paused');
    await c.click('.pause-card .primary');
    await c.until('window.__snowline.state().phase==="running"', 5000);

    await c.click('[aria-label="减弱动态"]');
    check('reduced motion toggle is applied', await c.evaluate('document.querySelector("main").classList.contains("reduced-motion")'));
    await c.click('[aria-label="恢复标准动态"]');

    const finished = await follow({ capture: true });
    check('the physical run crosses the checkered finish after reaching shore', finished.s >= CONFIG.course.finishS - 0.01);
    check('the final challenge was completed', finished.finalChallenge === 'passed' && finished.flipCompleted);
    check('the rider skimmed the pool and made the far shore', finished.waterOutcome === 'shore' && finished.waterDistance > 40);
    check('final big kicker was scored once', finished.ramps.filter(id => id === 'RF').length === 1);
    check('autopilot followed the race line through the gates', finished.gates.length >= 12, `gates ${finished.gates.length}`);
    check('ramps were launched and scored', finished.ramps.length >= 2, `ramps ${finished.ramps.join(',')}`);
    check('no duplicate scoring events', true);

    await c.until('window.__snowline.state().phase==="results"', 5000);
    const run = await saveRun('full keyboard run');
    reports.result = { time: run.state.time, score: run.state.score, gates: run.state.gates.length, ramps: run.state.ramps, water: run.state.waterOutcome, distance: run.state.waterDistance };
    check('results card shows time, score and stats', await c.evaluate('!!document.querySelector(".result-card .result-main") && document.querySelectorAll(".result-stats div").length===6'));
    await checkLayout('desktop results', '.brand, .settings, .result-card');
    await shot('desktop-results');

    await c.click('.result-card .primary');
    await c.until('window.__snowline.state().phase==="running"', 5000);
    const replay = await state();
    check('replay clears all run state and restarts', replay.time < 0.5 && replay.score === 0 && replay.gates.length === 0 && replay.ramps.length === 0 && replay.events.length === 0);
    await pause();

    await c.click('.pause-card .primary');
    await c.until('window.__snowline.state().phase==="running"', 5000);
    await c.evaluate('window.__snowline.warp(381.36, -3, 24)');
    await c.key('Space');
    await c.until('!window.__snowline.state().grounded', 3000);
    await c.key('Space', false);
    await c.until('window.__snowline.state().s > 384 && !window.__snowline.state().grounded', 3000);
    await shot('desktop-barrier-air');
    await c.until('window.__snowline.state().barrierClears.includes("B1")', 3000);
    check('a real timed jump clears a snow barrier without collision', (await state()).collisions === 0);
    await pause();

    reports.exceptions = c.events.filter(e => e.method === 'Runtime.exceptionThrown');
    reports.networkFailures = c.events.filter(e => e.method === 'Network.loadingFailed' || e.method === 'Network.responseReceived' && e.params.response.status >= 400);
    reports.console = c.events.filter(e => e.method === 'Runtime.consoleAPICalled').map(e => ({ type: e.params.type, args: e.params.args.map(a => a.value ?? a.description) }));
    check('no uncaught browser exceptions', reports.exceptions.length === 0, JSON.stringify(reports.exceptions));
    check('no failed network requests', reports.networkFailures.length === 0, JSON.stringify(reports.networkFailures));
    check('no console errors', !reports.console.some(line => line.type === 'error'));
    reports.passed = true;
  } else if (mode === 'mobile') {
    await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await ready();
    await wait(900);
    reports.environment = await c.evaluate('({screen:[innerWidth,innerHeight],dpr:devicePixelRatio,coarse:matchMedia("(pointer:coarse)").matches})');
    const mobileLighting = (await read()).graphics.lighting;
    check('mobile retains real sun shadows at its own resolution', mobileLighting.shadows && mobileLighting.shadowMapSize[0] === CONFIG.quality.mobile.shadowSize);
    check('mobile cover fits without overflow', await c.evaluate('document.documentElement.scrollWidth===innerWidth && document.documentElement.scrollHeight===innerHeight'));
    await checkCoverContent();
    await checkLayout('mobile cover', '.brand, .settings, .intro, .intro-details, .intro-footer');
    await shot('mobile-cover');
    await c.click('.start-button');
    await c.until('window.__snowline.state().phase==="running"', 8000);
    await c.until('window.__snowline.state().s>8', 8000);
    check('touch controls appear in coarse mode', await c.evaluate('!!document.querySelector(".touch-controls") && document.querySelectorAll(".touch-controls button").length===3'));
    check('touch controls disable native selection and callouts', await c.evaluate(`(() => {
      const button = document.querySelector('.jump-button');
      const style = getComputedStyle(button);
      const label = getComputedStyle(button.querySelector('small'));
      const calloutRule = [...document.querySelectorAll('style')].some(style => style.textContent.includes('-webkit-touch-callout: none'));
      return style.touchAction === 'none' && style.userSelect === 'none'
        && style.webkitUserSelect === 'none' && label.userSelect === 'none'
        && label.webkitUserSelect === 'none' && calloutRule;
    })()`));
    check('native long-press events are suppressed before browser handling', await c.evaluate(`(() => {
      const button = document.querySelector('.jump-button');
      const touch = new Event('touchstart', { bubbles: true, cancelable: true });
      const select = new Event('selectstart', { bubbles: true, cancelable: true });
      button.dispatchEvent(touch);
      button.dispatchEvent(select);
      const range = document.createRange();
      range.selectNodeContents(button);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
      return touch.defaultPrevented && select.defaultPrevented && selection.isCollapsed;
    })()`));
    const point = async (selector, id) => ({
      ...await c.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`),
      id, radiusX: 8, radiusY: 8, force: 1,
    });
    const left = await point('[aria-label="向左转"]', 1);
    const jump = await point('.jump-button', 2);
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [left] });
    await c.until('window.__snowline.state().vx < -2', 4000);
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [left, jump] });
    await c.until('!window.__snowline.state().grounded', 3000);
    await wait(750);
    const held = await state();
    const heldInput = (await read()).physics.input;
    check('long-pressing touch controls keeps steering and the jump held without repeat', held.vx < -2 && heldInput.holding && held.events.filter(e => e.kind === 'jump').length === 1);
    await shot('mobile-playing');
    await c.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    check('touch cancel releases both contacts', await c.evaluate('(()=>{const i=window.__snowline.read().physics.input;return i.held.length===0&&i.turn===0&&!i.holding})()'));
    await c.key('Escape'); await c.key('Escape', false);
    await c.until('window.__snowline.state().phase==="paused"', 4000);
    const pausedAt = (await state()).time;
    await wait(400);
    check('mobile pause freezes the timer and silences audio', (await state()).time === pausedAt && !(await read()).audio.active);
    await checkLayout('mobile pause', '.pause-card');
    await shot('mobile-paused');
    await c.click('.pause-card .primary');
    await c.until('window.__snowline.state().phase==="running"', 4000);
    await c.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
    await wait(400);
    check('rotation clears held touch', (await read()).physics.input.held.length === 0);
    check('landscape has no page overflow', await c.evaluate('document.documentElement.scrollWidth===innerWidth&&document.documentElement.scrollHeight===innerHeight'));
    await shot('mobile-landscape');
    await c.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: 47, right: 47, bottom: 21 } });
    await wait(100);
    reports.safeArea = await c.evaluate('(()=>{const bounds=selectors=>[...document.querySelectorAll(selectors)].map(e=>e.getBoundingClientRect());const h=bounds(".brand, .settings button"),t=bounds(".touch-controls button");return {headerLeft:Math.min(...h.map(r=>r.left)),headerRight:Math.max(...h.map(r=>r.right)),controlsLeft:Math.min(...t.map(r=>r.left)),controlsRight:Math.max(...t.map(r=>r.right))}})()');
    check('notched landscape keeps controls inside safe areas', reports.safeArea.headerLeft >= 47 && reports.safeArea.headerRight <= 797 && reports.safeArea.controlsLeft >= 47 && reports.safeArea.controlsRight <= 797);
    await checkRunningLayout('mobile safe-area landscape');
    await shot('mobile-landscape-safe');
    await c.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: 0, right: 0, bottom: 0 } });
    await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await ready();
    await c.click('.start-button');
    await c.until('window.__snowline.state().phase==="running"', 8000);
    const finished = await follow({ capture: true });
    check('reactive touch steering reaches the far shore', finished.waterOutcome === 'shore' && finished.finalChallenge === 'passed');
    check('touch run collects gates and scores all three ramps', finished.gates.length >= 12 && finished.ramps.length === 3);
    const run = await saveRun('full multi-touch run with reaction jitter');
    reports.performance = performanceStats(run.frameTimes);
    await checkLayout('mobile results', '.brand, .settings, .result-card');
    await shot('mobile-results');
    reports.exceptions = c.events.filter(e => e.method === 'Runtime.exceptionThrown');
    reports.networkFailures = c.events.filter(e => e.method === 'Network.loadingFailed' || e.method === 'Network.responseReceived' && e.params.response.status >= 400);
    reports.console = c.events.filter(e => e.method === 'Runtime.consoleAPICalled').map(e => ({ type: e.params.type, args: e.params.args.map(a => a.value ?? a.description) }));
    check('mobile has no uncaught exceptions', reports.exceptions.length === 0);
    check('mobile loads every resource', reports.networkFailures.length === 0);
    check('mobile has no shader or console errors', !reports.console.some(line => line.type === 'error'));
    reports.passed = true;
  } else if (mode === 'sticker') {
    const buttonStyle = () => c.evaluate(`(() => {
      const button = document.querySelector('.start-button');
      const sticker = button.querySelector('.start-sticker');
      const style = getComputedStyle(button);
      const face = getComputedStyle(sticker);
      const fold = getComputedStyle(sticker, '::after');
      return {
        color: face.backgroundColor, border: face.borderWidth, clip: face.clipPath,
        transform: face.transform, animation: face.animationName, opacity: face.opacity,
        fold: parseFloat(fold.width), outline: style.outlineWidth, baseColor: style.backgroundColor,
        buttonBounds: button.getBoundingClientRect().toJSON(), stickerBounds: sticker.getBoundingClientRect().toJSON(),
        decorative: face.pointerEvents === 'none' && fold.pointerEvents === 'none'
      };
    })()`);
    const move = async selector => {
      const point = selector
        ? await c.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`)
        : { x: 10, y: 100 };
      await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
    };
    const keyPress = async (key, code, number) => {
      for (const type of ['keyDown', 'keyUp']) {
        await c.send('Input.dispatchKeyEvent', {
          type, key, code, windowsVirtualKeyCode: number,
          ...(type === 'keyDown' && key === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : {}),
        });
      }
    };
    const settled = () => c.until('document.getAnimations().every(a => a.playState === "finished")');
    const lifting = () => c.until('document.querySelector(".start-sticker").getAnimations().some(a => a.animationName === "sticker-peel-away" && a.playState === "running")');
    const peelTime = time => c.until(`document.querySelector('.start-sticker').getAnimations().some(a => a.animationName === 'sticker-peel-away' && a.currentTime >= ${time})`);
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await move();
    await ready();
    await settled();
    await checkCoverContent();
    reports.normal = await buttonStyle();
    check('start sticker has an opaque orange face and cream edge', reports.normal.color === 'rgb(255, 132, 69)' && reports.normal.border === '3px');
    check('decorative sticker layers cannot intercept input', reports.normal.decorative);
    const accessibility = await c.send('Accessibility.getFullAXTree');
    check('assistive technology reads the Chinese title once', accessibility.nodes.filter(n => n.role?.value === 'button' && n.name?.value === CONFIG.text.start).length === 1 && !accessibility.nodes.some(n => n.name?.value === CONFIG.text.start.repeat(2)));
    check('sticker rests flat with its fold hidden', reports.normal.fold === 0 && reports.normal.transform === 'none' && reports.normal.opacity === '1');
    await shot('orange-sticker-normal');
    await move('.start-button');
    await lifting();
    check('real mouse hover starts the peel-away animation');
    await peelTime(320);
    reports.peeling = await buttonStyle();
    check('peeling bends the sheet and reveals its paper underside', reports.peeling.fold > 30 && reports.peeling.clip !== reports.normal.clip && reports.peeling.transform.startsWith('matrix3d'));
    await shot('orange-sticker-peeling');
    await peelTime(820);
    reports.falling = await buttonStyle();
    check('detached sticker falls below its original position', reports.falling.stickerBounds.top > reports.normal.stickerBounds.top + 20);
    await shot('orange-sticker-falling');
    await settled();
    reports.hover = await buttonStyle();
    check('the entire sticker disappears after falling', reports.hover.opacity === '0');
    check('the underlying orange button never moves', JSON.stringify(reports.hover.buttonBounds) === JSON.stringify(reports.normal.buttonBounds) && reports.hover.baseColor === 'rgb(255, 232, 214)');
    await checkLayout('peeled sticker button', '.intro-subtitle, .start-button, .intro-details, .intro-footer');
    await shot('orange-sticker-removed');
    await move();
    await settled();
    const reset = await buttonStyle();
    check('leaving hover restores the full orange sticker', reset.fold === 0 && reset.transform === 'none' && reset.clip === reports.normal.clip && reset.opacity === '1');
    await move('.start-button');
    await peelTime(250);
    await move();
    await settled();
    check('leaving mid-peel also restores the sticker', (await buttonStyle()).opacity === '1' && (await buttonStyle()).transform === 'none');
    await move('.start-button');
    await lifting();
    await settled();
    await c.click('.start-button');
    await c.until('window.__snowline.state().phase === "running" && window.__snowline.state().s > 3');
    check('the exposed button starts the game after its sticker falls away');
    await pause();
    await c.until('window.__snowline.state().phase === "paused"');
    check('resume button retains its glass material and arrow', await c.evaluate('(() => { const b = document.querySelector(".pause-card .primary"), s = getComputedStyle(b); return s.backgroundImage.includes("linear-gradient") && s.backdropFilter.includes("blur") && getComputedStyle(b, "::after").content === "none" && !!b.querySelector("span"); })()'));
    await c.click('.pause-card .primary');
    await c.until('window.__snowline.state().phase === "running"');
    await move();
    await ready();
    await settled();
    await move('.start-button');
    await lifting();
    await c.click('.start-button');
    await c.until('window.__snowline.state().phase === "running"');
    check('clicking mid-peel also starts the game');
    await move();
    await ready();
    await settled();
    for (let i = 0; i < 4 && !await c.evaluate('document.activeElement?.matches(".start-button")'); i++) await keyPress('Tab', 'Tab', 9);
    check('keyboard Tab reaches the start button', await c.evaluate('document.activeElement?.matches(".start-button:focus-visible")'));
    await settled();
    const focused = await buttonStyle();
    check('keyboard focus keeps the orange sticker intact with a visible outline', focused.opacity === '1' && focused.animation === 'none' && parseFloat(focused.outline) >= 3);
    await shot('orange-sticker-keyboard');
    await keyPress('Enter', 'Enter', 13);
    await c.until('window.__snowline.state().phase === "running"');
    check('Enter activates the focused sticker button');
    await ready();
    await settled();
    await c.click('.motion-button');
    await move('.start-button');
    const reduced = await buttonStyle();
    check('in-game reduced motion leaves the sticker intact', reduced.transform === 'none' && reduced.animation === 'none' && reduced.opacity === '1');
    await shot('orange-sticker-reduced-motion');
    await move();
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await ready();
    await settled();
    await move('.start-button');
    const systemReduced = await buttonStyle();
    check('system reduced motion leaves the sticker intact', systemReduced.transform === 'none' && systemReduced.animation === 'none' && systemReduced.opacity === '1');
    await c.click('.motion-button');
    await move('.start-button');
    await settled();
    const systemOnly = await buttonStyle();
    check('CSS respects system reduced motion even with app motion enabled', systemOnly.transform === 'none' && systemOnly.animation === 'none' && systemOnly.opacity === '1');
    await move();
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await ready();
    await settled();
    check('touch layout does not enable the hover animation', await c.evaluate('matchMedia("(pointer: coarse)").matches && !matchMedia("(hover: hover) and (pointer: fine)").matches'));
    await shot('orange-sticker-mobile');
    await touchContact(3, '.start-button', true);
    const touched = await buttonStyle();
    check('touch press keeps the sticker intact without hover effects', touched.fold === 0 && touched.animation === 'none' && touched.opacity === '1');
    await touchContact(3, '', false);
    await c.until('window.__snowline.state().phase === "running" && window.__snowline.state().s > 3');
    check('real touch activates the colored start button');
    await touchContact(2, '.jump-button', true);
    await c.until('!window.__snowline.state().grounded');
    await touchContact(2, '', false);
    check('touch jump remains functional after starting');
    await pause();
    await c.until('window.__snowline.state().phase === "paused"');
    reports.exceptions = c.events.filter(e => e.method === 'Runtime.exceptionThrown');
    reports.networkFailures = c.events.filter(e => e.method === 'Network.loadingFailed' || e.method === 'Network.responseReceived' && e.params.response.status >= 400);
    reports.console = c.events.filter(e => e.method === 'Runtime.consoleAPICalled').map(e => ({ type: e.params.type, args: e.params.args.map(a => a.value ?? a.description) }));
    check('sticker interactions have no browser exceptions', reports.exceptions.length === 0);
    check('sticker interactions load every resource', reports.networkFailures.length === 0);
    check('sticker interactions have no console errors', !reports.console.some(line => line.type === 'error'));
    reports.passed = true;
  } else if (mode === 'cover') {
    await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    for (const [name, width, height, mobile, insets] of [
      ['desktop', 1440, 900, false, {}],
      ['reference', 1150, 633, false, {}],
      ['compact', 1000, 700, false, {}],
      ['tablet', 768, 1024, true, {}],
      ['mobile', 390, 844, true, {}],
      ['small', 320, 568, true, {}],
      ['portrait-safe', 390, 844, true, { top: 47, bottom: 34 }],
      ['short-landscape', 700, 550, true, {}],
      ['landscape-breakpoint', 740, 521, true, {}],
      ['landscape-safe', 844, 390, true, { left: 47, right: 47, bottom: 21 }],
      ['small-landscape', 568, 320, true, {}],
    ]) {
      await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
      await c.send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 5 });
      await c.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: 0, right: 0, bottom: 0, ...insets } });
      await ready();
      await c.until('document.getAnimations().every(a => a.playState === "finished")');
      await checkCoverContent();
      await checkLayout(`${name} cover`, '.brand, .settings, .intro, .intro-details, .intro-footer');
      await checkLayout(`${name} cover elements`, '.intro-display, .intro-subtitle, .start-button, .trail-stats, .desktop-help, .mobile-help');
      const safe = await c.evaluate(`(() => {
        const boxes = [...document.querySelectorAll('.brand, .settings, .intro, .intro-details')].map(e => e.getBoundingClientRect());
        return boxes.every(r => r.left >= ${insets.left || 0} && r.right <= innerWidth - ${insets.right || 0} && r.top >= ${insets.top || 0} && r.bottom <= innerHeight - ${insets.bottom || 0});
      })()`);
      check(`${name} cover respects safe areas`, safe);
      await shot(`cover-${name}`);
      if (mobile) {
        await touchContact(3, '.start-button', true);
        await touchContact(3, '', false);
      } else await c.click('.start-button');
      await c.until('window.__snowline.state().phase === "running" && window.__snowline.state().s > 3', 10000);
      if (mobile) await touchContact(2, '.jump-button', true);
      else await c.key('Space');
      await c.until('!window.__snowline.state().grounded', 3000);
      if (mobile) await touchContact(2, '', false);
      else await c.key('Space', false);
      check(`${name} real start and jump work`, (await state()).events.some(e => e.kind === 'jump'));
      await checkLayout(`${name} playing header`, '.brand, .settings');
      await c.click('[aria-label="暂停比赛"]');
      await c.until('window.__snowline.state().phase === "paused"');
      const paused = await state();
      await c.until('document.activeElement === document.querySelector(".pause-card .primary")');
      check(`${name} pause keeps state frozen`, JSON.stringify(paused) === JSON.stringify(await state()));
      await c.click('.pause-card .primary');
      await c.until('window.__snowline.state().phase === "running"');
      check(`${name} resume works`);
    }
    reports.exceptions = c.events.filter(e => e.method === 'Runtime.exceptionThrown');
    reports.networkFailures = c.events.filter(e => e.method === 'Network.loadingFailed' || e.method === 'Network.responseReceived' && e.params.response.status >= 400);
    reports.console = c.events.filter(e => e.method === 'Runtime.consoleAPICalled').map(e => ({ type: e.params.type, args: e.params.args.map(a => a.value ?? a.description) }));
    check('cover variants have no uncaught exceptions', reports.exceptions.length === 0);
    check('cover variants load every resource', reports.networkFailures.length === 0);
    check('cover variants have no console errors', !reports.console.some(line => line.type === 'error'));
    reports.passed = true;
  } else throw Error(`unknown mode ${mode}`);
} catch (error) {
  reports.passed = false;
  reports.error = String(error?.stack || error);
  try {
    reports.lastState = await state();
    reports.lastScene = await c.evaluate('window.__snowline.scene()');
    reports.lastAudio = await c.evaluate('window.__snowline.audio()');
    await shot(`${mode}-failure`);
  } catch {}
  console.error(error);
  process.exitCode = 1;
} finally {
  await writeFile(resolve(output, `${mode}-verification.json`), JSON.stringify(reports, null, 2));
  c.close();
}
