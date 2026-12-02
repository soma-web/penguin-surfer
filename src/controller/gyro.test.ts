import { describe, expect, it } from 'vitest';
import {
  angleBetween, average, boardAngles, buildCalibration, DEFAULT_TUNING, gravityFromEuler, shape, spread, type Vec3,
} from './gyro';

const close = (a: Vec3, b: Vec3, eps = 1e-6) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 5 + 0 * eps));

/** Rotates vector v around axis (unit vector) by deg degrees (Rodrigues) */
function rotate(v: Vec3, axis: Vec3, deg: number): Vec3 {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const d = axis[0] * v[0] + axis[1] * v[1] + axis[2] * v[2];
  const cr: Vec3 = [axis[1] * v[2] - axis[2] * v[1], axis[2] * v[0] - axis[0] * v[2], axis[0] * v[1] - axis[1] * v[0]];
  return [0, 1, 2].map((i) => v[i] * c + cr[i] * s + axis[i] * d * (1 - c)) as Vec3;
}

describe('gravityFromEuler', () => {
  it('phone flat on the table: up = +z', () => close(gravityFromEuler(0, 0), [0, 0, 1]));
  it('phone upright (beta 90): up = +y', () => close(gravityFromEuler(90, 0), [0, 1, 0]));
  it('phone tilted 90° to the right (gamma 90): up = -x', () => close(gravityFromEuler(0, 90), [-1, 0, 0]));
  it('is continuous at the gamma wrap-around (±90°)', () => {
    const a = gravityFromEuler(30, 89.9);
    const b = gravityFromEuler(150, -89.9);
    expect(angleBetween(a, b)).toBeLessThan(0.5);
  });
});

describe('calibration', () => {
  // Different mounting positions on the board: phone flat, rotated, upside down
  const mounts: { name: string; level: Vec3; rollAxis: Vec3 }[] = [
    { name: 'flat, lengthwise', level: [0, 0, 1], rollAxis: [0, 1, 0] },
    { name: 'flat, crosswise', level: [0, 0, 1], rollAxis: [1, 0, 0] },
    { name: 'display facing down', level: [0, 0, -1], rollAxis: [0, 1, 0] },
    { name: 'tilted (board crooked)', level: gravityFromEuler(12, -7), rollAxis: [0.6, 0.8, 0] },
  ];

  for (const m of mounts) {
    it(`detects left/right correctly: ${m.name}`, () => {
      // physical tilt axis lies in the board plane, i.e. perpendicular to gravity
      const l = m.level, a = m.rollAxis, d = a[0] * l[0] + a[1] * l[1] + a[2] * l[2];
      const p: Vec3 = [a[0] - d * l[0], a[1] - d * l[1], a[2] - d * l[2]];
      const n = Math.hypot(...p);
      const axis: Vec3 = [p[0] / n, p[1] / n, p[2] / n];
      const right = rotate(m.level, axis, 10);
      const cal = buildCalibration(m.level, right)!;
      expect(cal).not.toBeNull();

      expect(boardAngles(m.level, cal).roll).toBeCloseTo(0, 4);
      expect(boardAngles(rotate(m.level, axis, 10), cal).roll).toBeCloseTo(10, 1);
      expect(boardAngles(rotate(m.level, axis, -6), cal).roll).toBeCloseTo(-6, 1);
      expect(boardAngles(rotate(m.level, axis, 20), cal).roll).toBeCloseTo(20, 1);
    });
  }

  it('pitch tilt barely affects roll', () => {
    const level: Vec3 = [0, 0, 1];
    const cal = buildCalibration(level, rotate(level, [0, 1, 0], 10))!;
    const pitched = rotate(level, [1, 0, 0], 12);
    expect(Math.abs(boardAngles(pitched, cal).roll)).toBeLessThan(0.5);
    expect(Math.abs(boardAngles(pitched, cal).pitch)).toBeCloseTo(12, 0);
  });

  it('rejects a tilt that is too small', () => {
    const level: Vec3 = [0, 0, 1];
    expect(buildCalibration(level, rotate(level, [0, 1, 0], 2))).toBeNull();
  });
});

describe('average/spread', () => {
  it('spread is ~0 for identical samples and grows with scatter', () => {
    const v: Vec3 = [0, 0, 1];
    expect(spread([v, v, v])).toBeLessThan(1e-3);
    const s = spread([rotate(v, [1, 0, 0], 3), rotate(v, [1, 0, 0], -3)]);
    expect(s).toBeCloseTo(3, 1);
    close(average([rotate(v, [1, 0, 0], 3), rotate(v, [1, 0, 0], -3)]), v);
  });
});

describe('shape (dead zone, sensitivity)', () => {
  const t = { ...DEFAULT_TUNING, maxAngle: 12, deadzone: 2 };
  it('0 inside the dead zone', () => expect(shape(1.5, t)).toBe(0));
  it('linear between the dead zone and maxAngle', () => expect(shape(7, t)).toBeCloseTo(0.5));
  it('clamped to ±1', () => {
    expect(shape(40, t)).toBe(1);
    expect(shape(-40, t)).toBe(-1);
  });
  it('invert reverses the direction', () => expect(shape(7, { ...t, invert: true })).toBeCloseTo(-0.5));
});
