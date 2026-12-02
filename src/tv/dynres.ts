// Automatic render resolution: measures the frame rate and adjusts the pixel ratio so the game
// runs smoothly on weak TV hardware (Chromecast) and as sharp as possible on strong hardware.
// Pure logic without the DOM/WebGL: the caller applies the returned scale to the renderer.

export interface DynResOptions {
  min: number;
  max: number;
  start: number;
  /** Below this frame rate, lower the resolution */
  lowFps?: number;
  /** Above this frame rate (headroom), raise it carefully */
  highFps?: number;
  /** Measurement window in seconds */
  window?: number;
}

export class DynamicResolution {
  scale: number;
  private min: number;
  private max: number;
  private lowFps: number;
  private highFps: number;
  private window: number;
  private acc = 0;
  private frames = 0;
  private goodWindows = 0;
  /** Scale at which it last got too slow: don't climb back above it right away (no oscillation) */
  private ceiling: number;
  private sinceDrop = 99;
  /** Last measured frame rate (for the debug display) */
  fps = 0;

  constructor(o: DynResOptions) {
    this.min = o.min;
    this.max = o.max;
    this.scale = clamp(o.start, o.min, o.max);
    this.lowFps = o.lowFps ?? 40;
    this.highFps = o.highFps ?? 55;
    this.window = o.window ?? 1.5;
    this.ceiling = o.max;
  }

  /** Call once per frame. Returns the new scale when it changes, otherwise null. */
  update(dt: number): number | null {
    // Ignore hiccups (tab switch, loading): they say nothing about render load
    if (dt > 0.5) return null;
    this.acc += dt;
    this.frames++;
    if (this.acc < this.window) return null;

    this.fps = this.frames / this.acc;
    this.acc = 0;
    this.frames = 0;
    this.sinceDrop += this.window;
    // The ceiling slowly lifts again (e.g. after a short, demanding scene)
    this.ceiling = Math.min(this.max, this.ceiling + 0.02);

    if (this.fps < this.lowFps && this.scale > this.min) {
      // Proportional to the shortfall, at most -25 % per step
      const factor = Math.max(0.75, Math.sqrt(this.fps / ((this.lowFps + this.highFps) / 2)));
      this.ceiling = this.scale * 0.95;
      this.goodWindows = 0;
      this.sinceDrop = 0;
      return this.set(this.scale * factor);
    }

    if (this.fps > this.highFps) this.goodWindows++;
    else this.goodWindows = 0;

    // Only raise after 2 good windows in a row, not right after lowering, and only up to the ceiling
    if (this.goodWindows >= 2 && this.sinceDrop > 5 && this.scale < Math.min(this.max, this.ceiling)) {
      this.goodWindows = 0;
      return this.set(Math.min(this.scale * 1.12, this.ceiling, this.max));
    }
    return null;
  }

  private set(s: number): number | null {
    const next = Math.round(clamp(s, this.min, this.max) * 100) / 100;
    if (Math.abs(next - this.scale) < 0.01) return null;
    this.scale = next;
    return next;
  }
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
