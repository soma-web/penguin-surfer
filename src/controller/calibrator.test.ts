import { describe, expect, it } from 'vitest';
import { Calibrator, CALIB } from './calibrator';
import { boardAngles, type Vec3 } from './gyro';

const DT = 16; // ~60 Hz sensor rate

/** Gravity of a phone lying flat on the board, rolled by `deg` around the y axis */
const rolled = (deg: number): Vec3 => {
  const r = (deg * Math.PI) / 180;
  return [Math.sin(r), 0, Math.cos(r)];
};
const jitter = (v: Vec3, amp: number): Vec3 => v.map((x) => x + (Math.random() - 0.5) * amp) as Vec3;

/** Feeds samples for `ms` milliseconds and returns the last update */
function run(c: Calibrator, clock: { t: number }, ms: number, sample: () => Vec3) {
  let last = null;
  for (let end = clock.t + ms; clock.t < end; clock.t += DT) last = c.feed(sample(), clock.t) ?? last;
  return last;
}

describe('Calibrator', () => {
  it('runs through level -> tilt -> done, and the result steers correctly', () => {
    const c = new Calibrator();
    const clock = { t: 0 };
    c.start(clock.t, 0);
    run(c, clock, CALIB.levelWindowMs + 200, () => jitter(rolled(0), 0.002));
    expect(c.step).toBe('tilt');
    run(c, clock, 300, () => rolled(4)); // not enough yet
    expect(c.step).toBe('tilt');
    run(c, clock, CALIB.tiltWindowMs + 300, () => jitter(rolled(10), 0.002));
    expect(c.step).toBe('done');
    const roll = boardAngles(rolled(8), c.result!).roll;
    expect(roll).toBeGreaterThan(7);
    expect(roll).toBeLessThan(9);
  });

  it('waits for the delay before measuring', () => {
    const c = new Calibrator();
    const clock = { t: 0 };
    c.start(0, 5000);
    const u = run(c, clock, 4100, () => rolled(0));
    expect(u!.hint).toMatch(/Leg das Handy aufs Brett.*1/);
    expect(u!.count).toBe(1);
    expect(c.step).toBe('level');
  });

  it('fails if there is too much wobbling', () => {
    const c = new Calibrator();
    const clock = { t: 0 };
    c.start(0, 0);
    let i = 0;
    run(c, clock, CALIB.levelTimeoutMs + 500, () => rolled(Math.sin(i++ * 0.3) * 8));
    expect(c.step).toBe('failed');
  });

  it('fails if never tilted', () => {
    const c = new Calibrator();
    const clock = { t: 0 };
    c.start(0, 0);
    run(c, clock, CALIB.levelWindowMs + 200, () => rolled(0));
    run(c, clock, CALIB.tiltTimeoutMs + 500, () => rolled(2));
    expect(c.step).toBe('failed');
  });

  it('progress rises monotonically to 1 in the tilt phase', () => {
    const c = new Calibrator();
    const clock = { t: 0 };
    c.start(0, 0);
    run(c, clock, CALIB.levelWindowMs + 200, () => rolled(0));
    const p1 = c.feed(rolled(2), (clock.t += DT))!.progress;
    const p2 = c.feed(rolled(5), (clock.t += DT))!.progress;
    expect(p2).toBeGreaterThan(p1);
    expect(p1).toBeGreaterThanOrEqual(0.5);
  });

  it('inactive calibrator ignores samples', () => {
    expect(new Calibrator().feed(rolled(0), 0)).toBeNull();
  });
});
