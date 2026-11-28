export type Action = 'left' | 'right' | 'jump';

/** Input only records held axes and jump-press edges. Timing rules live in the simulation. */
export class Input {
  private held = new Map<string, Action>();
  private taps = 0;

  press(source: string, action: Action) {
    if (this.held.has(source)) return;
    const jumpWasDown = this.holding;
    this.held.set(source, action);
    if (action === 'jump' && !jumpWasDown) this.taps += 1;
  }

  release(source: string) { this.held.delete(source); }

  cancel(source: string) { this.held.delete(source); }

  clear() { this.held.clear(); this.taps = 0; }

  clearTaps() { this.taps = 0; }

  /** Presses that have not been consumed by a simulation step yet. */
  takeTap() {
    if (!this.taps) return false;
    this.taps -= 1;
    return true;
  }

  get turn() {
    const values = [...this.held.values()];
    return Number(values.includes('right')) - Number(values.includes('left'));
  }

  get holding() { return [...this.held.values()].includes('jump'); }

  snapshot() { return { turn: this.turn, held: [...this.held.values()], holding: this.holding, taps: this.taps }; }
}

export function bindKeyboard(input: Input, pause: () => void, isRunning: () => boolean) {
  const actions: Record<string, Action> = {
    ArrowLeft: 'left', ArrowRight: 'right', KeyA: 'left', KeyD: 'right', Space: 'jump',
  };
  const down = (event: KeyboardEvent) => {
    if (event.code === 'Escape' && !event.repeat) { pause(); return; }
    const action = actions[event.code];
    if (!action || !isRunning()) return;
    event.preventDefault();
    if (!event.repeat) input.press(`key:${event.code}`, action);
  };
  const up = (event: KeyboardEvent) => { input.release(`key:${event.code}`); };
  const clear = () => input.clear();
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', clear);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', clear);
    clear();
  };
}
