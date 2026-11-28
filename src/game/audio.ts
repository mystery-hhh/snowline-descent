import { CONFIG } from '../config';
import type { RunState } from './rules';

type Burst = 'gate' | 'crystal' | 'ramp' | 'land' | 'mistake' | 'water' | 'shore' | 'flip' | 'turtleHop' | 'barrierClear' | 'stage';

export class GameAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private wind: GainNode | null = null;
  private turn: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private noise: AudioBuffer | null = null;
  private sources: AudioBufferSourceNode[] = [];
  private bursts = new Set<AudioScheduledSourceNode>();
  private eventCursor = 0;
  private active = false;
  private failed = false;
  private disposed = false;

  async unlock() {
    if (this.disposed || this.failed) return;
    try {
      if (!this.context) {
        if (!window.AudioContext) { this.failed = true; return; }
        const ctx = new AudioContext();
        this.context = ctx;
        this.master = ctx.createGain();
        this.master.gain.value = 0;
        this.master.connect(ctx.destination);
        this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const data = this.noise.getChannelData(0);
        let seed = 1729;
        let last = 0;
        for (let i = 0; i < data.length; i++) {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          last = (last + ((seed / 4294967296) * 2 - 1) * 0.09) / 1.04;
          data[i] = last * 3;
        }
        this.wind = ctx.createGain();
        this.wind.gain.value = 0;
        this.filter = ctx.createBiquadFilter();
        this.filter.type = 'lowpass';
        this.filter.frequency.value = 650;
        this.turn = ctx.createGain();
        this.turn.gain.value = 0;
        const turnFilter = ctx.createBiquadFilter();
        turnFilter.type = 'highpass';
        turnFilter.frequency.value = 900;
        this.filter.connect(this.wind);
        this.wind.connect(this.master);
        turnFilter.connect(this.turn);
        this.turn.connect(this.master);
        for (const node of [this.filter, turnFilter]) {
          const source = ctx.createBufferSource();
          source.buffer = this.noise;
          source.loop = true;
          source.connect(node);
          source.start();
          this.sources.push(source);
        }
      }
      if (this.context.state === 'suspended') await this.context.resume();
    } catch {
      this.failed = true;
      this.silence();
    }
  }

  private burst(kind: Burst) {
    const ctx = this.context;
    if (!ctx || !this.master || !this.noise) return;
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.connect(this.master);
    let source: AudioScheduledSourceNode;
    let duration = 0.26;
    if (kind === 'gate' || kind === 'crystal' || kind === 'barrierClear' || kind === 'stage' || kind === 'shore') {
      const oscillator = ctx.createOscillator();
      oscillator.type = kind === 'crystal' ? 'triangle' : 'sine';
      const base = kind === 'gate' ? 660 : kind === 'crystal' ? 1280 : kind === 'barrierClear' ? 740 : kind === 'stage' ? 440 : 520;
      const peak = kind === 'gate' ? 990 : kind === 'crystal' ? 1760 : kind === 'barrierClear' ? 1100 : kind === 'stage' ? 660 : 780;
      oscillator.frequency.setValueAtTime(base, now);
      oscillator.frequency.exponentialRampToValueAtTime(peak, now + 0.14);
      source = oscillator;
      gain.gain.setValueAtTime(kind === 'crystal' ? 0.04 : 0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      duration = 0.3;
      if (kind === 'stage' || kind === 'shore') {
        const second = ctx.createOscillator();
        second.type = 'sine';
        second.frequency.setValueAtTime(peak * 1.5, now + 0.08);
        const secondGain = ctx.createGain();
        secondGain.gain.setValueAtTime(0.0001, now);
        secondGain.gain.setValueAtTime(0.04, now + 0.08);
        secondGain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
        second.connect(secondGain);
        secondGain.connect(this.master);
        this.bursts.add(second);
        second.onended = () => { second.disconnect(); secondGain.disconnect(); this.bursts.delete(second); };
        second.start(now);
        second.stop(now + 0.55);
      }
    } else if (kind === 'mistake') {
      const oscillator = ctx.createOscillator();
      oscillator.type = 'square';
      oscillator.frequency.setValueAtTime(150, now);
      oscillator.frequency.exponentialRampToValueAtTime(58, now + 0.2);
      source = oscillator;
      gain.gain.setValueAtTime(CONFIG.audio.impact, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    } else {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noise;
      const band = ctx.createBiquadFilter();
      band.type = kind === 'water' ? 'lowpass' : 'highpass';
      band.frequency.value = kind === 'water' ? 1100 : kind === 'land' ? 700 : 1200;
      noise.connect(band);
      band.connect(gain);
      const volume = kind === 'land' ? 0.13 : kind === 'water' ? 0.2 : kind === 'ramp' ? 0.08 : kind === 'flip' ? 0.06 : 0.1;
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (kind === 'water' ? 0.5 : 0.24));
      source = noise;
      duration = kind === 'water' ? 0.52 : 0.26;
      this.bursts.add(source);
      source.onended = () => { source.disconnect(); band.disconnect(); gain.disconnect(); this.bursts.delete(source); };
      source.start(now);
      source.stop(now + duration);
      return;
    }
    source.connect(gain);
    this.bursts.add(source);
    source.onended = () => { source.disconnect(); gain.disconnect(); this.bursts.delete(source); };
    source.start(now);
    source.stop(now + duration);
  }

  update(state: RunState, muted: boolean) {
    if (state.events.length < this.eventCursor) this.eventCursor = 0;
    const newEvents = state.events.slice(this.eventCursor);
    this.eventCursor = state.events.length;
    if (!this.context || !this.master || !this.wind || !this.turn || !this.filter) return;
    if (!muted) {
      for (const event of newEvents) {
        if (event.kind === 'gate' || event.kind === 'crystal' || event.kind === 'ramp' || event.kind === 'land'
          || event.kind === 'mistake' || event.kind === 'water' || event.kind === 'shore' || event.kind === 'flip'
          || event.kind === 'turtleHop' || event.kind === 'barrierClear' || event.kind === 'stage') {
          this.burst(event.kind as Burst);
        }
      }
    }
    const active = (state.phase === 'running' || state.phase === 'finishing') && !muted;
    if (!active) { this.silence(); return; }
    this.active = true;
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(CONFIG.audio.volume, now, 0.05);
    const speed = Math.min(1, state.speed / 46);
    this.wind.gain.setTargetAtTime(CONFIG.audio.wind * (0.08 + speed * speed), now, 0.15);
    this.filter.frequency.setTargetAtTime(280 + speed * 1200, now, 0.15);
    const carve = state.segment === 'water' ? Math.abs(state.vx) / 3 : Math.abs(state.vx) / CONFIG.physics.turnSpeed;
    this.turn.gain.setTargetAtTime(state.grounded || state.segment === 'water' ? CONFIG.audio.turn * carve : 0, now, 0.04);
  }

  silence() {
    this.active = false;
    if (this.context && this.master) {
      this.master.gain.cancelScheduledValues(this.context.currentTime);
      this.master.gain.setValueAtTime(0, this.context.currentTime);
    }
    for (const source of this.bursts) { try { source.stop(); } catch { /* already stopped */ } }
    this.bursts.clear();
  }

  reset() { this.silence(); this.eventCursor = 0; }

  diagnostics() {
    return { state: this.context?.state ?? 'not-created', active: this.active, failed: this.failed, master: this.master?.gain.value ?? 0, bursts: this.bursts.size };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.silence();
    for (const source of this.sources) { source.stop(); source.disconnect(); }
    this.sources = [];
    void this.context?.close().catch(() => {});
    this.context = null;
    this.noise = null;
  }
}
