import { describe, expect, it } from 'vitest';
import { BOARD_MAX_DEG, demoAngle } from './boardAnim';

describe('board demo animation', () => {
  it('starts level, tilts right, holds, and comes back', () => {
    expect(demoAngle(0)).toBe(0);
    expect(demoAngle(0.35)).toBeGreaterThan(0);
    expect(demoAngle(1.5)).toBe(BOARD_MAX_DEG);
    expect(demoAngle(3.0)).toBe(0);
  });

  it('loops and never tilts left', () => {
    for (let t = 0; t < 10; t += 0.05) {
      expect(demoAngle(t)).toBeCloseTo(demoAngle(t + 3.2), 6);
      expect(demoAngle(t)).toBeGreaterThanOrEqual(0);
      expect(demoAngle(t)).toBeLessThanOrEqual(BOARD_MAX_DEG);
    }
  });
});
