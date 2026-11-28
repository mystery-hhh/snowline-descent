import { useEffect, useRef, useState } from 'react';
import {
  CONFIG, CRYSTALS, GATES, RAMPS, sectionAt, stageAt,
} from '../config';
import { Input, bindKeyboard, type Action } from '../game/input';
import { createRun, multiplierFor, type RunState } from '../game/rules';
import type { Simulation } from '../game/simulation';
import type { SnowScene } from '../scene/scene';
import { GameAudio } from '../game/audio';

const t = CONFIG.text;

export const formatTime = (time: number) => `${Math.floor(time / 60).toString().padStart(2, '0')}:${(time % 60).toFixed(2).padStart(5, '0')}`;

function MountainMark() {
  return (
    <svg viewBox="0 0 52 44" fill="none" aria-hidden="true">
      <path d="M2 35 21 3l12 21 6-10 12 21H2Z" fill="currentColor" />
      <path d="m14 19 7-12 9 16-8-5-4 5-4-4Zm21 5 4-7 5 9-5-3-4 1Z" fill="var(--paper)" />
      <path d="M5 40c17 0 25-9 43-11" stroke="var(--accent)" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

function Icon({ name }: { name: 'sound' | 'mute' | 'pause' | 'motion' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {name === 'pause' ? <><path d="M8 5v14M16 5v14" /></>
        : name === 'motion' ? <><path d="M3 8h13a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h6" /></>
          : <><path d="m11 4-6 5H2v6h3l6 5V4Z" />{name === 'sound' ? <><path d="M15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14" /></> : <path d="m16 9 6 6m0-6-6 6" />}</>}
    </svg>
  );
}

type Runtime = { sim: Simulation; scene: SnowScene };
type Diagnostics = {
  read: () => unknown; state: () => RunState; scene: () => unknown; audio: () => unknown;
  warp: (s: number, u: number, speed?: number) => void;
};
declare global { interface Window { __snowline?: Diagnostics } }

const modeLabel = (run: RunState) => {
  if (run.segment === 'shore') return run.grounded ? '上岸' : '出水';
  if (run.segment === 'water') return '滑水';
  if (run.segment === 'finalAir') return run.flipProgress !== null ? '空翻' : '腾空';
  if (!run.grounded) return run.flipProgress !== null && run.flipProgress < 1 ? '空翻' : run.grab > 0.8 ? '抓板' : '腾空';
  if (run.recovering) return '调整';
  return '贴雪';
};

const liveClass = (notice: string) => {
  if (/撞|偏出|失败|停|没/.test(notice)) return 'bad';
  if (/漂亮|完成|越过|滑上|稳稳|入水/.test(notice)) return 'good';
  return '';
};

type Status = 'loading' | 'ready' | 'error';

export function App() {
  const root = useRef<HTMLElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const pauseCard = useRef<HTMLElement>(null);
  const runtime = useRef<Runtime | null>(null);
  const input = useRef(new Input());
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState('');
  const [run, setRun] = useState<RunState>(createRun);
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(muted); mutedRef.current = muted;
  const audio = useRef<GameAudio | null>(null);
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const reducedRef = useRef(reduced); reducedRef.current = reduced;
  const [attempt, setAttempt] = useState(0);
  const [coarse, setCoarse] = useState(() => matchMedia('(pointer: coarse)').matches);
  const runRef = useRef(run); runRef.current = run;

  const pauseToggle = () => {
    const sim = runtime.current?.sim;
    if (!sim) return;
    if (sim.state.phase === 'running') {
      sim.pause();
      audio.current?.silence();
    } else if (sim.state.phase === 'paused') {
      void audio.current?.unlock();
      sim.resume();
    }
    setRun({ ...sim.state });
  };

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const suppress = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest('.touch-controls')) event.preventDefault();
    };
    const clearSelection = () => {
      const selection = window.getSelection();
      const controls = element.querySelector('.touch-controls');
      if (selection && !selection.isCollapsed && controls && selection.anchorNode
        && controls.contains(selection.anchorNode)) selection.removeAllRanges();
    };
    const options: AddEventListenerOptions = { capture: true, passive: false };
    for (const type of ['touchstart', 'touchmove', 'contextmenu', 'selectstart', 'dragstart', 'copy', 'cut']) {
      element.addEventListener(type, suppress, options);
    }
    document.addEventListener('selectionchange', clearSelection);
    return () => {
      for (const type of ['touchstart', 'touchmove', 'contextmenu', 'selectstart', 'dragstart', 'copy', 'cut']) {
        element.removeEventListener(type, suppress, options);
      }
      document.removeEventListener('selectionchange', clearSelection);
    };
  }, []);

  useEffect(() => {
    if (run.phase !== 'paused' || status !== 'ready') return;
    const previous = document.activeElement;
    const resume = pauseCard.current?.querySelector('button');
    resume?.focus();
    const keepFocus = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      event.preventDefault();
      resume?.focus();
    };
    document.addEventListener('keydown', keepFocus);
    return () => {
      document.removeEventListener('keydown', keepFocus);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [run.phase, status]);

  useEffect(() => {
    let cancelled = false;
    let failed = false;
    let frame = 0;
    let last = performance.now();
    let lastUI = 0;
    const frameTimes: number[] = [];
    const sound = new GameAudio();
    audio.current = sound;
    let created: Runtime | null = null;

    const fail = (message: string) => {
      if (cancelled || failed) return;
      failed = true;
      runtime.current?.sim.pause();
      input.current.clear();
      sound.silence();
      cancelAnimationFrame(frame);
      created?.scene.dispose();
      created?.sim.dispose();
      runtime.current = null;
      delete window.__snowline;
      setError(message);
      setStatus('error');
    };

    setStatus('loading');
    setError('');
    const unbind = bindKeyboard(input.current, pauseToggle, () => runtime.current?.sim.state.phase === 'running');
    const background = () => {
      if (document.hidden || !document.hasFocus()) {
        runtime.current?.sim.pause();
        input.current.clear();
        sound.silence();
        if (runtime.current) setRun({ ...runtime.current.sim.state });
      }
    };
    const clearInput = () => input.current.clear();
    const onResize = () => { setCoarse(matchMedia('(pointer: coarse)').matches); clearInput(); };
    document.addEventListener('visibilitychange', background);
    window.addEventListener('blur', background);
    window.addEventListener('resize', onResize);
    const loadTimeout = window.setTimeout(() => fail(t.loadError), 30000);

    Promise.all([import('../game/simulation'), import('../scene/scene')]).then(([physics, graphics]) => {
      if (cancelled || failed) return;
      const sim = new physics.Simulation(input.current);
      let scene: SnowScene;
      try {
        scene = new graphics.SnowScene(host.current!, fail);
      } catch (e) {
        sim.dispose();
        throw e;
      }
      if (cancelled) { sim.dispose(); scene.dispose(); return; }
      created = { sim, scene };
      runtime.current = created;
      scene.reset(sim);
      scene.render(sim, 1 / 60);
      clearTimeout(loadTimeout);
      setRun({ ...sim.state });
      setStatus('ready');

      const loop = (now: number) => {
        const dt = Math.max(0, (now - last) / 1000);
        last = now;
        if (sim.state.phase === 'running') {
          frameTimes.push(dt * 1000);
          if (frameTimes.length > 12000) frameTimes.shift();
        }
        sim.advance(dt);
        sound.update(sim.state, mutedRef.current);
        scene.reducedMotion = reducedRef.current;
        scene.render(sim, Math.min(dt, 0.1));
        if (now - lastUI > 80) { setRun({ ...sim.state }); lastUI = now; }
        frame = requestAnimationFrame(loop);
      };
      last = performance.now();
      frame = requestAnimationFrame(loop);

      if (import.meta.env.DEV || new URLSearchParams(location.search).has('diagnostics')) {
        window.__snowline = {
          read: () => ({
            state: structuredClone(sim.state),
            physics: sim.diagnostics(),
            graphics: scene.diagnostics(),
            audio: sound.diagnostics(),
            frameTimes: [...frameTimes],
          }),
          state: () => structuredClone(sim.state),
          scene: () => scene.diagnostics(),
          audio: () => sound.diagnostics(),
          warp: (s: number, u: number, speed?: number) => {
            sim.warp(s, u, speed);
            scene.reset(sim);
            setRun({ ...sim.state });
          },
        };
      }
    }).catch(e => {
      clearTimeout(loadTimeout);
      fail(e instanceof Error ? `${t.loadError} ${e.message}` : t.loadError);
    });

    return () => {
      cancelled = true;
      clearTimeout(loadTimeout);
      cancelAnimationFrame(frame);
      unbind();
      sound.dispose();
      document.removeEventListener('visibilitychange', background);
      window.removeEventListener('blur', background);
      window.removeEventListener('resize', onResize);
      created?.scene.dispose();
      created?.sim.dispose();
      runtime.current = null;
      audio.current = null;
      delete window.__snowline;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const start = () => {
    const current = runtime.current;
    if (!current || status !== 'ready' || document.hidden) return;
    void audio.current?.unlock();
    input.current.clear();
    current.sim.start();
    setRun({ ...current.sim.state });
  };

  const replay = () => {
    const current = runtime.current;
    if (!current) return;
    audio.current?.reset();
    void audio.current?.unlock();
    current.sim.reset();
    current.scene.reset(current.sim);
    current.sim.start();
    setRun({ ...current.sim.state });
  };

  const touch = (action: Action) => ({
    draggable: false,
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      if (runRef.current.phase !== 'running' || (event.pointerType === 'mouse' && event.button !== 0)) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      input.current.press(`touch:${event.pointerId}`, action);
    },
    onPointerUp: (event: React.PointerEvent<HTMLButtonElement>) => { input.current.release(`touch:${event.pointerId}`); },
    onPointerCancel: (event: React.PointerEvent<HTMLButtonElement>) => { input.current.cancel(`touch:${event.pointerId}`); },
    onLostPointerCapture: (event: React.PointerEvent<HTMLButtonElement>) => { input.current.cancel(`touch:${event.pointerId}`); },
    onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
    onSelectStart: (event: React.SyntheticEvent) => event.preventDefault(),
    onDragStart: (event: React.DragEvent) => event.preventDefault(),
    onCopy: (event: React.ClipboardEvent) => event.preventDefault(),
    onCut: (event: React.ClipboardEvent) => event.preventDefault(),
  });

  const ready = run.phase === 'ready';
  const running = run.phase === 'running';
  const progress = Math.min(100, (run.s / CONFIG.course.finishS) * 100);
  const stage = stageAt(run.s);
  const stageInfo = CONFIG.stages[stage];
  const section = sectionAt(run.s);
  const nextGate = GATES.find(gate => gate.s > run.s && !run.gates.includes(gate.id) && !run.missed.includes(gate.id));
  const gateDistance = nextGate ? Math.max(0, Math.round(nextGate.s - run.s)) : 0;
  const speedKmh = Math.round(run.speed * 3.6);
  const maxKmh = Math.round(CONFIG.physics.speed * CONFIG.stages[2].multiplier * CONFIG.physics.diveBoost * 3.6);
  const speedRatio = Math.min(1, speedKmh / maxKmh);
  const comboMultiplier = multiplierFor(run.combo);
  const showFinalCard = running && run.s > CONFIG.course.diveStart - 20 && (run.segment === 'snow' || run.segment === 'finalAir');
  const water = run.segment === 'water';
  const shore = run.segment === 'shore';
  const flipDone = run.flipCompleted || run.finalChallenge === 'passed';
  const finalValid = run.finalChallenge === 'passed';
  const controlKey = coarse ? '起跳键' : '空格';
  const grade = run.score >= 6000 ? 'S' : run.score >= 4500 ? 'A' : run.score >= 3000 ? 'B' : 'C';
  const outcomeTitle = run.waterOutcome === 'shore' ? CONFIG.text.result
    : run.waterOutcome === 'missed' ? '这一趟，止于跳台。'
      : run.waterOutcome === 'side' ? '水花惊险，擦着池边。'
        : '速度耗尽，停在水面。';
  const outcomeNote = run.waterOutcome === 'shore'
    ? `滑水 ${Math.floor(run.waterDistance)} m，顺利上岸。`
    : run.waterOutcome === 'missed'
      ? '大跳台没有落进水池，下一趟把空翻留到最高点。'
      : run.waterOutcome === 'side'
        ? '落水后没能压住线路，下一次早点按住空格。'
        : '落水后没有持续按住空格，滑水距离被拖慢。';

  return (
    <main
      ref={root}
      className={`game phase-${run.phase} ${reduced ? 'reduced-motion' : ''} ${coarse ? 'coarse' : ''} stage-${stage}`}
      style={{
        '--teal': CONFIG.colors.gateAlt,
        '--water': CONFIG.colors.water,
        '--speed': `${speedRatio * 100}`,
      } as React.CSSProperties}
    >
      <div className="scene" ref={host} />
      <div className="vignette" />
      <div className="grain" />

      <header className="header">
        <div className="brand"><MountainMark /><span>{CONFIG.brand.name}<small>{CONFIG.brand.title}</small></span></div>
        <nav className="settings" aria-label="比赛设置">
          <button className="icon-button motion-button" onClick={() => setReduced(!reduced)} aria-label={reduced ? t.motionOff : t.motion} aria-pressed={reduced} title={reduced ? t.motionOff : t.motion}><Icon name="motion" /></button>
          <button className="icon-button" onClick={() => { mutedRef.current = !muted; if (!muted) audio.current?.silence(); setMuted(!muted); }} aria-label={muted ? t.unmute : t.mute} aria-pressed={muted} title={muted ? t.unmute : t.mute}><Icon name={muted ? 'mute' : 'sound'} /></button>
          {(running || run.phase === 'paused') && <button className="icon-button" onClick={pauseToggle} aria-label={run.phase === 'paused' ? t.resume : t.pause} title={t.pause}><Icon name="pause" /></button>}
        </nav>
      </header>

      {status === 'loading' && (
        <div className="modal-layer"><section className="small-card"><span className="loader" /><p>{t.loading}</p><small>{t.preparing}</small></section></div>
      )}
      {status === 'error' && (
        <div className="modal-layer"><section className="small-card" role="alert"><h2>{t.error}</h2><p>{error}</p><button className="primary" onClick={() => setAttempt(n => n + 1)}>{t.retry}<span>↗</span></button></section></div>
      )}

      {status === 'ready' && ready && (
        <>
          <section className="intro">
            <div className="title-lockup">
              <h1 className="intro-display"><span>{CONFIG.brand.headline[0]}</span><span>{CONFIG.brand.headline[1]}</span></h1>
              <div className="rider-stamp" aria-hidden="true">
                <span>CAT CREW</span>
                <svg viewBox="0 0 64 52" fill="none">
                  <path d="m10 26 1-21 16 10h10L53 5l1 21c7 28-51 28-44 0Z" stroke="currentColor" strokeWidth="3.5" strokeLinejoin="round" />
                  <path d="m20 28 6 2m12 0 6-2M27 37l5 3 5-3M32 17v5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <b>生来爱撒野</b>
              </div>
            </div>
            <p className="intro-subtitle">{CONFIG.brand.subtitle}</p>
            <button className="primary start-button" onClick={start}>
              {t.start}<span className="start-sticker" aria-hidden="true">{t.start}</span>
            </button>
          </section>
          <aside className="intro-details" aria-label="赛道数据与玩法">
            <div className="trail-stats">
              <span><strong>{(CONFIG.course.length / 1000).toFixed(2)}</strong> km</span>
              <span><strong>{GATES.length}</strong> 旗门</span>
              <span><strong>{RAMPS.length}</strong> 跳台</span>
            </div>
            <div className="desktop-help">
              <div><span className="help-keys"><kbd>←</kbd><kbd>→</kbd></span><span>转向</span></div>
              <div><span className="help-keys"><kbd className="space-key">SPACE</kbd></span><span>起跳 · 双击空翻</span></div>
            </div>
            <p className="mobile-help">{t.mobileHelp}</p>
          </aside>
          <footer className="intro-footer">
            <span className="footer-edition"><i /> FRESH TRACKS. HAPPY CAT.<b>SNOWLINE / 04</b></span>
          </footer>
        </>
      )}

      {status === 'ready' && !ready && (
        <>
          <section className="hud-left">
            <div className="hud-time"><span className="tiny-label">{t.time}</span><strong>{formatTime(run.time)}</strong></div>
            <div className="stage-strip">
              <span className="stage-id">0{stage + 1}</span>
              <div className="stage-meta">
                <b>{stageInfo.name}</b>
                <small>{section.zh} · {section.en}</small>
              </div>
              <div className="stage-bars">
                {CONFIG.stages.map((item, index) => (
                  <i key={item.id} className={index < stage ? 'done' : index === stage ? 'now' : ''} />
                ))}
              </div>
            </div>
          </section>

          <section className="hud-right">
            <div className="hud-score"><span className="tiny-label">{t.score}</span><strong>{run.score.toString().padStart(4, '0')}</strong></div>
            {run.combo >= CONFIG.combo.firstTier && (
              <div className={`combo-chip ${comboMultiplier > 1.5 ? 'hot' : ''}`}><b>×{comboMultiplier}</b><span>{run.combo} 连击</span></div>
            )}
            <div className="run-counters">
              <span><b>{run.gates.length}</b>/{GATES.length} 门</span>
              <span><b>{run.crystals.length}</b>/{CRYSTALS.length} 冰晶</span>
              <span><b>{run.flipCount}</b> 空翻</span>
            </div>
          </section>

          <div className={`live-feedback ${liveClass(run.notice)}`} aria-live="polite">
            {run.noticeUntil > run.time && <span key={run.notice + run.noticeUntil}>{run.notice.replaceAll('空格', controlKey)}</span>}
          </div>

          <div className="progress-wrap">
            <div className="progress-labels"><span>{t.startMarker}</span><span className="progress-distance">{Math.max(0, CONFIG.course.finishS - run.s).toFixed(0)} M TO FINISH</span><span>{t.finishMarker}</span></div>
            <div className="course-progress">
              <div className="stage-bands">
                {CONFIG.stages.map((item, index) => (
                  <i key={item.id} style={{ width: `${((index === 2 ? CONFIG.course.finishS : CONFIG.stages[index + 1].startS) - item.startS) / CONFIG.course.finishS * 100}%` }} className={index <= stage ? 'lit' : ''} />
                ))}
              </div>
              <div className="gate-ticks">
                {GATES.map(gate => (
                  <b key={gate.id} className={run.gates.includes(gate.id) ? 'passed' : run.missed.includes(gate.id) ? 'missed' : ''} style={{ left: `${(gate.s / CONFIG.course.finishS) * 100}%` }} />
                ))}
              </div>
              <div className="water-zone" style={{ left: `${(CONFIG.course.lipS / CONFIG.course.finishS) * 100}%`, width: `${((CONFIG.course.poolEnd - CONFIG.course.lipS) / CONFIG.course.finishS) * 100}%` }} />
              <span className="rider-marker" style={{ left: `${progress}%` }} />
            </div>
            <div className="next-gate">
              {nextGate ? <>下一旗门 <b>{nextGate.id.slice(1).padStart(2, '0')}</b><i />{gateDistance} M</> : <>{water ? t.waterHint : shore ? '滑过终点线' : '冲向大跳台'}</>}
            </div>
          </div>

          <div className={`speedometer ${water ? 'water' : ''}`}>
            <svg viewBox="0 0 120 72" aria-hidden="true">
              <path className="gauge-track" d="M12 62 A48 48 0 0 1 108 62" pathLength={100} />
              <path className="gauge-fill" d="M12 62 A48 48 0 0 1 108 62" pathLength={100} strokeDasharray={`${speedRatio * 100} 100`} />
            </svg>
            <strong>{speedKmh}</strong>
            <span>KM/H</span>
            <small>{modeLabel(run)}</small>
          </div>

          {!coarse && (
            <div className="run-help">
              <span><kbd>←</kbd><kbd>→</kbd> 转向</span>
              <span><kbd>SPACE</kbd> 起跳</span>
              <span><kbd>SPACE</kbd><kbd>SPACE</kbd> 空翻</span>
              {run.segment === 'water' && <span className="hold"><kbd>SPACE</kbd> 按住滑水</span>}
            </div>
          )}

          {coarse && running && (
            <div className="touch-controls" aria-label="触控操作">
              <div className="steering">
                <button {...touch('left')} aria-label="向左转">←</button>
                <button {...touch('right')} aria-label="向右转">→</button>
              </div>
              <button className="jump-button" {...touch('jump')} aria-label={water ? '滑水' : '起跳'}>
                <span>↑</span>{water ? '滑水' : '起跳'}<small>{water ? '按住' : '双击空翻'}</small>
              </button>
            </div>
          )}

          {showFinalCard && (
            <aside className={`final-card ${finalValid ? 'passed' : ''} ${flipDone ? 'flip' : ''}`}>
              <span className="tiny-label">FINAL JUMP / 大跳台</span>
              <strong>{finalValid ? t.finalPassed.replace('{points}', '+500') : flipDone ? '空翻完成 · 准备入水' : t.finalPrompt.replaceAll('空格', controlKey)}</strong>
              <ol>
                <li className={run.s >= CONFIG.course.diveStart ? 'on' : ''}><i>01</i>俯冲加速</li>
                <li className={run.flipProgress !== null || flipDone ? 'on' : ''}><i>02</i>双击{controlKey} · 空翻</li>
                <li className={water ? 'on' : ''}><i>03</i>按住{controlKey} · 滑水</li>
              </ol>
            </aside>
          )}

          {water && (
            <div className="water-panel">
              <div className="water-head"><span className="tiny-label">SKIM / 滑水</span><strong>{Math.floor(run.waterDistance)} m</strong></div>
              <div className="water-meter">
                <i style={{ width: `${Math.min(100, (run.s - CONFIG.course.lipS) / (CONFIG.course.poolEnd - CONFIG.course.lipS) * 100)}%` }} />
              </div>
              <div className="water-foot"><span>按住{coarse ? '滑水键' : '空格'}保持速度</span><b>{Math.round(run.speed)} m/s</b></div>
            </div>
          )}

          {run.phase === 'finishing' && <div className="finish-toast">{t.finish}<small>{t.resultSubtitle}</small></div>}

          {run.phase === 'paused' && (
            <div className="modal-layer">
              <section ref={pauseCard} className="small-card pause-card" role="dialog" aria-modal="true" aria-labelledby="pause-title">
                <span className="tiny-label">{t.pauseLabel} / 暂停一下</span>
                <div className="card-display" aria-hidden="true">PAUSED.</div>
                <h2 id="pause-title">{t.paused}</h2>
                <p>{t.pausedHint}</p>
                <button className="primary" onClick={pauseToggle}>{t.resume}<span aria-hidden="true">↗</span></button>
                <small>{coarse ? t.mobileHelp : t.desktopHelp}</small>
              </section>
            </div>
          )}

          {run.phase === 'results' && (
            <div className="results-layer">
              <section className="result-card">
                <div className="result-top">
                  <div className="result-brand"><MountainMark /><span>{t.resultLabel}</span></div>
                  <span className={`grade grade-${grade.toLowerCase()}`}>{grade}</span>
                </div>
                <div className="card-display" aria-hidden="true">{run.waterOutcome === 'shore' ? 'NICE RUN!' : 'ONCE MORE.'}</div>
                <h2>{outcomeTitle}</h2>
                <p>{outcomeNote.replaceAll('空格', coarse ? '滑水键' : '空格')}</p>
                <div className="result-main">
                  <div><span>{t.time}</span><strong>{formatTime(run.time)}</strong></div>
                  <div><span>{t.score}</span><strong>{run.score}</strong></div>
                </div>
                <div className="result-stats">
                  <div><strong>{run.gates.length}<small>/{GATES.length}</small></strong><span>{t.gates}</span></div>
                  <div><strong>{run.ramps.length}<small>/{RAMPS.length}</small></strong><span>{t.ramps}</span></div>
                  <div><strong>{run.crystals.length}<small>/{CRYSTALS.length}</small></strong><span>{t.crystals}</span></div>
                  <div><strong>{Math.round(run.topSpeed * 3.6)}<small>km/h</small></strong><span>{t.topSpeed}</span></div>
                  <div><strong>{run.flipCount}</strong><span>{t.tricks}</span></div>
                  <div><strong>{run.mistakes}</strong><span>{t.collisions}</span></div>
                </div>
                <div className={`result-challenge ${finalValid ? 'passed' : 'failed'}`}>
                  <span className="tiny-label">BIG AIR / 大跳台</span>
                  <strong>{finalValid ? `空翻入水 +${CONFIG.scoring.finalFlip}` : run.finalChallenge === 'failed' ? run.waterOutcome === 'missed' ? '大跳台落空' : '入水 · 空翻未完成' : '未能起跳'}</strong>
                  <small>{run.waterOutcome === 'shore' ? `滑水 ${Math.floor(run.waterDistance)} m · 上岸 +${CONFIG.scoring.shore}` : `滑水 ${Math.floor(run.waterDistance)} m`}</small>
                </div>
                <button className="primary" onClick={replay}>{t.replay}<span>↗</span></button>
                <small className="result-foot">{CONFIG.brand.trailName} · {CONFIG.course.length} M · {CONFIG.brand.name}</small>
              </section>
            </div>
          )}
        </>
      )}
    </main>
  );
}
