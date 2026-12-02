import { describe, expect, it } from 'vitest';
import { WAVES, waveHeight, waveNormal } from './ocean';

describe('waves', () => {
  it('height stays within the sum of amplitudes', () => {
    const max = WAVES.reduce((s, w) => s + w.amp, 0);
    for (let i = 0; i < 500; i++) {
      const h = waveHeight(Math.random() * 200 - 100, Math.random() * 200 - 100, Math.random() * 100);
      expect(Math.abs(h)).toBeLessThanOrEqual(max + 1e-9);
    }
  });

  it('normal matches the numerical derivative of the height', () => {
    const x = 3.7, z = -12.2, t = 4.1, e = 1e-4;
    const dx = (waveHeight(x + e, z, t) - waveHeight(x - e, z, t)) / (2 * e);
    const dz = (waveHeight(x, z + e, t) - waveHeight(x, z - e, t)) / (2 * e);
    const n = waveNormal(x, z, t);
    const l = Math.hypot(dx, 1, dz);
    expect(n.x).toBeCloseTo(-dx / l, 4);
    expect(n.y).toBeCloseTo(1 / l, 4);
    expect(n.z).toBeCloseTo(-dz / l, 4);
  });
});
