// Tilt math for the phone taped to the balance board.
// We only use the gravity direction in the device coordinate system. That makes the yaw angle (alpha,
// compass/drift) irrelevant, and the phone's mounting orientation on the board no longer matters.

export type Vec3 = [number, number, number];

const DEG = Math.PI / 180;

/** World "up" in device coordinates, from deviceorientation (W3C Z-X'-Y'' convention). */
export function gravityFromEuler(betaDeg: number, gammaDeg: number): Vec3 {
  const b = betaDeg * DEG, g = gammaDeg * DEG;
  return [-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)];
}

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: Vec3): Vec3 => { const l = len(a) || 1; return scale(a, 1 / l); };
export const angleBetween = (a: Vec3, b: Vec3) => Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b))))) / DEG;

/** Average of several gravity vectors (normalized). */
export function average(samples: Vec3[]): Vec3 {
  const s: Vec3 = [0, 0, 0];
  for (const v of samples) { s[0] += v[0]; s[1] += v[1]; s[2] += v[2]; }
  return norm(s);
}

/** Largest angle deviation of the samples from their mean in degrees (stillness check). */
export function spread(samples: Vec3[]): number {
  const m = average(samples);
  let max = 0;
  for (const v of samples) max = Math.max(max, angleBetween(v, m));
  return max;
}

export interface Calibration {
  /** Gravity with the board level */
  g0: Vec3;
  /** Unit vector: direction in which gravity moves when tilting "right" (orthogonal to g0) */
  right: Vec3;
}

/** Builds the calibration from "level" and "tilted right". Returns null if the tilt was too small. */
export function buildCalibration(level: Vec3, tiltedRight: Vec3): Calibration | null {
  const g0 = norm(level);
  const d = sub(norm(tiltedRight), scale(g0, dot(tiltedRight, g0)));
  if (len(d) < Math.sin(4 * DEG)) return null;
  return { g0, right: norm(d) };
}

/** Board tilt angles in degrees: roll (right +) and pitch (forward/back, sign depends on mounting). */
export function boardAngles(g: Vec3, c: Calibration): { roll: number; pitch: number } {
  const forward = cross(c.g0, c.right);
  const up = dot(g, c.g0);
  return {
    roll: Math.atan2(dot(g, c.right), up) / DEG,
    pitch: Math.atan2(dot(g, forward), up) / DEG,
  };
}

export interface Tuning {
  /** Angle in degrees at which full steering is reached */
  maxAngle: number;
  /** Dead zone in degrees */
  deadzone: number;
  invert: boolean;
}

export const DEFAULT_TUNING: Tuning = { maxAngle: 12, deadzone: 2, invert: false };

/** Angle -> steering value -1..1 with dead zone */
export function shape(angle: number, t: Tuning): number {
  const a = Math.abs(angle);
  if (a <= t.deadzone) return 0;
  const v = Math.min(1, (a - t.deadzone) / Math.max(1, t.maxAngle - t.deadzone));
  return Math.sign(angle) * v * (t.invert ? -1 : 1);
}
