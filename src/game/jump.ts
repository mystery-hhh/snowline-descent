/** The jump numbers are carried over from v2 unchanged. */
export const JUMP = {
  velocity: 8,
  gravity: 22,
  duration: 16 / 22,
  height: 64 / 44,
  doubleDuration: 24 / 22,
  doubleHeight: 96 / 44,
};

export type Arc = { velocity: number; doubleHeight: number; doubleDuration: number };

export const activeArc = (): Arc => ({
  velocity: JUMP.velocity,
  doubleHeight: JUMP.doubleHeight,
  doubleDuration: JUMP.doubleDuration,
});

/** Kicker arcs keep the same curve family but scale with the launch pop. */
export const kickerArc = (pop: number): Arc => {
  const single = (pop * pop) / (2 * JUMP.gravity);
  return { velocity: pop, doubleHeight: single * 1.5, doubleDuration: (3 * pop) / JUMP.gravity };
};

export function arcSample(age: number, upgradedAt: number | null, arc: Arc) {
  const { velocity, doubleDuration, doubleHeight } = arc;
  const gravity = JUMP.gravity;
  if (upgradedAt === null || age <= upgradedAt) {
    return { height: velocity * age - gravity * age * age / 2, velocity: velocity - gravity * age };
  }
  const peakAt = doubleDuration / 2;
  if (age < peakAt) {
    const span = peakAt - upgradedAt;
    const u = (age - upgradedAt) / span;
    const h = velocity * upgradedAt - gravity * upgradedAt * upgradedAt / 2;
    const v = velocity - gravity * upgradedAt;
    const height = (2 * u ** 3 - 3 * u ** 2 + 1) * h
      + (u ** 3 - 2 * u ** 2 + u) * span * v
      + (-2 * u ** 3 + 3 * u ** 2) * doubleHeight;
    const speed = (6 * u ** 2 - 6 * u) * (h - doubleHeight) / span
      + (3 * u ** 2 - 4 * u + 1) * v;
    return { height, velocity: speed };
  }
  if (age <= doubleDuration) {
    const down = age - peakAt;
    const acceleration = 2 * doubleHeight / (peakAt * peakAt);
    return { height: doubleHeight - acceleration * down * down / 2, velocity: -acceleration * down };
  }
  const extra = age - doubleDuration;
  return { height: -velocity * extra - gravity * extra * extra / 2, velocity: -velocity - gravity * extra };
}

export type Flight = {
  startedAt: number;
  originS: number;
  originY: number;
  slope: number;
  upgradedAt: number | null;
  kicker: boolean;
  arc: Arc;
};

export function flightSample(flight: Flight, time: number, s: number, forward: number) {
  const age = Math.max(0, time - flight.startedAt);
  const arc = arcSample(age, flight.upgradedAt, flight.arc);
  return {
    y: flight.originY + flight.slope * (s - flight.originS) + arc.height,
    vy: flight.slope * forward + arc.velocity,
    height: arc.height,
    age,
  };
}
