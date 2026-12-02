import { describe, expect, it } from 'vitest';
import { DynamicResolution } from './dynres';

/** Simple GPU model: frame time = fixed cost + cost proportional to pixel count, limited to 60 Hz */
const gpu = (fixedMs: number, perScale2Ms: number) => (scale: number) =>
  Math.max(1000 / 60, fixedMs + perScale2Ms * scale * scale) / 1000;

/** Simulates `seconds` and returns scale history and change count */
function run(dr: DynamicResolution, frameTime: (s: number) => number, seconds: number) {
  let t = 0, changes = 0;
  const history: number[] = [];
  while (t < seconds) {
    const dt = frameTime(dr.scale);
    t += dt;
    if (dr.update(dt) != null) { changes++; history.push(dr.scale); }
  }
  return { changes, history, fps: 1 / frameTime(dr.scale) };
}

describe('DynamicResolution', () => {
  // Calibrated to the Chromecast measurement: scale 2 (1920x1080) ~ 26 fps
  const chromecast = gpu(8, 7.5);

  it('Chromecast: lowers from 1920x1080 to a smooth resolution', () => {
    expect(1 / chromecast(2)).toBeLessThan(28);
    const dr = new DynamicResolution({ min: 0.5, max: 2, start: 2 });
    const r = run(dr, chromecast, 20);
    expect(dr.scale).toBeLessThan(1.6);
    expect(dr.scale).toBeGreaterThan(0.9); // not unnecessarily blurry
    expect(r.fps).toBeGreaterThanOrEqual(40);
  });

  it('does not oscillate after settling', () => {
    const dr = new DynamicResolution({ min: 0.5, max: 2, start: 2 });
    run(dr, chromecast, 20);
    const after = run(dr, chromecast, 120);
    expect(after.changes).toBeLessThanOrEqual(2);
  });

  it('strong device: rises to the maximum', () => {
    const dr = new DynamicResolution({ min: 0.5, max: 2, start: 1 });
    run(dr, gpu(2, 1), 30);
    expect(dr.scale).toBe(2);
  });

  it('very weak device: never below the minimum', () => {
    const dr = new DynamicResolution({ min: 0.5, max: 2, start: 1.5 });
    run(dr, gpu(60, 10), 30);
    expect(dr.scale).toBe(0.5);
  });

  it('a single hiccup (dt > 0.5 s) does not trigger a drop', () => {
    const dr = new DynamicResolution({ min: 0.5, max: 2, start: 1.5 });
    for (let i = 0; i < 200; i++) dr.update(1 / 60);
    const before = dr.scale;
    expect(dr.update(2)).toBeNull();
    for (let i = 0; i < 200; i++) dr.update(1 / 60);
    expect(dr.scale).toBeGreaterThanOrEqual(before); // at most it climbs (60 fps), never drops
  });

  it('recovers when the load drops again (e.g. start screen -> round -> start screen)', () => {
    const dr = new DynamicResolution({ min: 0.5, max: 2, start: 2 });
    run(dr, chromecast, 20);
    const low = dr.scale;
    run(dr, gpu(2, 2), 60); // lighter scene
    expect(dr.scale).toBeGreaterThan(low);
  });
});
