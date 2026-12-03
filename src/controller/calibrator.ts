import type { CalibStep } from '../shared/protocol';
import { angleBetween, average, buildCalibration, spread, type Calibration, type Vec3 } from './gyro';

/** count: seconds left before measuring starts (time to put the phone down) */
export interface CalibUpdate { step: CalibStep; progress: number; hint: string; count?: number }

export const CALIB = {
  levelWindowMs: 1500,
  levelMaxSpread: 1.5,
  levelTimeoutMs: 15000,
  tiltWindowMs: 900,
  tiltMinAngle: 7,
  tiltMaxSpread: 2.5,
  tiltTimeoutMs: 20000,
};

/**
 * Two-step calibration as a pure state machine (time is passed in -> testable):
 * 1. "level": board level and still for levelWindowMs -> reference gravity
 * 2. "tilt":  tilt the board to the right (>= tiltMinAngle) and hold -> tilt direction
 */
export class Calibrator {
  step: CalibStep = 'idle';
  result: Calibration | null = null;
  private startedAt = 0;
  private delayUntil = 0;
  private window: { t: number; g: Vec3 }[] = [];
  private level: Vec3 | null = null;

  get active() { return this.step === 'level' || this.step === 'tilt'; }

  start(now: number, delayMs: number): CalibUpdate {
    this.step = 'level';
    this.startedAt = now;
    this.delayUntil = now + delayMs;
    this.window = [];
    this.level = null;
    this.result = null;
    return { step: 'level', progress: 0, hint: 'Halte das Brett gerade und steh ganz still …' };
  }

  /** Feed a new sensor value; returns the current status (or null if inactive). */
  feed(g: Vec3, now: number): CalibUpdate | null {
    if (!this.active) return null;

    if (now < this.delayUntil) {
      const s = Math.ceil((this.delayUntil - now) / 1000);
      this.startedAt = now; // timeout only counts after the delay
      return { step: 'level', progress: 0, hint: `Leg das Handy aufs Brett … ${s}`, count: s };
    }

    const span = this.step === 'level' ? CALIB.levelWindowMs : CALIB.tiltWindowMs;
    this.window.push({ t: now, g });
    while (this.window.length && now - this.window[0].t > span) this.window.shift();
    const samples = this.window.map((w) => w.g);
    const filled = (now - this.window[0].t) / span;
    const full = this.window.length > 5 && filled >= 0.9;
    const sp = samples.length > 2 ? spread(samples) : 99;

    if (this.step === 'level') {
      if (full && sp < CALIB.levelMaxSpread) {
        this.level = average(samples);
        this.step = 'tilt';
        this.window = [];
        this.startedAt = now;
        return { step: 'tilt', progress: 0.5, hint: 'Jetzt das Brett nach RECHTS kippen ➡️ und festhalten' };
      }
      if (now - this.startedAt > CALIB.levelTimeoutMs) return this.fail('Das hat zu sehr gewackelt. Steh ganz still und probier es nochmal.');
      const progress = full ? Math.max(0, Math.min(1, 1 - (sp - CALIB.levelMaxSpread) / 4)) : filled;
      return { step: 'level', progress: progress * 0.5, hint: 'Halte das Brett gerade und steh ganz still …' };
    }

    // tilt
    const angle = angleBetween(g, this.level!);
    if (full && angle > CALIB.tiltMinAngle && sp < CALIB.tiltMaxSpread) {
      const c = buildCalibration(this.level!, average(samples));
      if (c) {
        this.result = c;
        this.step = 'done';
        return { step: 'done', progress: 1, hint: 'Fertig! 🎉' };
      }
    }
    if (now - this.startedAt > CALIB.tiltTimeoutMs) return this.fail('Ich habe kein Kippen gemerkt. Kipp das Brett weiter nach rechts.');
    return {
      step: 'tilt',
      progress: 0.5 + 0.5 * Math.min(1, angle / CALIB.tiltMinAngle),
      hint: angle < CALIB.tiltMinAngle ? 'Kipp das Brett nach RECHTS ➡️' : 'Super, genau so festhalten …',
    };
  }

  private fail(hint: string): CalibUpdate {
    this.step = 'failed';
    return { step: 'failed', progress: 0, hint };
  }
}
