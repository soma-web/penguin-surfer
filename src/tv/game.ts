// Pure game logic, without Three.js: easy to test, and the renderer only reads the state.
// Coordinates: x = left/right (meters), d = distance traveled forward (meters). In the 3D world z = -d.

export type EntityKind = 'fish' | 'buoy' | 'rock' | 'ramp';
/** y: height above the water (fish in the air above a ramp), otherwise 0/undefined */
export interface Entity { id: number; kind: EntityKind; x: number; d: number; alive: boolean; y?: number }
export type GameEvent =
  | { type: 'collect'; entity: Entity }
  | { type: 'hit'; entity: Entity }
  | { type: 'praise'; combo: number }
  | { type: 'jump' }
  | { type: 'land' }
  | { type: 'go' }
  | { type: 'over' };

export type Phase = 'idle' | 'countdown' | 'playing' | 'over';

/** Fixed values, the same for all difficulty levels */
export const CFG = {
  roundTime: 90,
  countdown: 3,
  halfWidth: 7,
  idleSpeed: 4,
  spawnAhead: 80,
  despawnBehind: 12,
  hitInvulnerable: 1.4,
  playerRadius: 0.55,
  /** Combo breaks after this many seconds without a fish */
  comboWindow: 4,
  /** Praise every N fish in a row */
  praiseEvery: 5,
  jumpDuration: 1.2,
  jumpHeight: 2.6,
};

/** Selectable round lengths (parent settings) */
export const ROUND_TIMES = [60, 90, 120] as const;

/** 1-3 stars from the share of offered fish that were caught. Always at least one star. */
export function starsFor(collected: number, offered: number): 1 | 2 | 3 {
  const ratio = offered > 0 ? collected / offered : 0;
  if (ratio >= 0.55) return 3;
  if (ratio >= 0.3) return 2;
  return 1;
}

/** Adjustable difficulty values */
export interface Difficulty {
  name: string;
  speedStart: number;
  speedEnd: number;
  maxLateral: number;
  lateralResponse: number;
  /** Hitboxes: smaller than the visual for obstacles = forgiving */
  radius: Record<EntityKind, number>;
  /** Fish within this radius swim toward the penguin (0 = off) */
  magnetRadius: number;
  magnetStrength: number;
  hitPenalty: number;
  hitSlowdown: number;
  /** Pattern weights: fish line, fish slalom, gate, scattered obstacles, ramp with fish arc */
  patterns: [number, number, number, number, number];
  gateWidth: number;
  /** Max. number of scattered obstacles at full difficulty */
  maxScatter: number;
  /** Gap between patterns in meters */
  patternGap: number;
}

export const DIFFICULTIES: Record<'easy' | 'normal', Difficulty> = {
  easy: {
    name: 'easy',
    speedStart: 6.5,
    speedEnd: 9,
    maxLateral: 10,
    lateralResponse: 9,
    radius: { fish: 1.2, buoy: 0.6, rock: 0.95, ramp: 2.2 },
    magnetRadius: 2.4,
    magnetStrength: 2.5,
    // no point penalty for kids: a collision only costs a bit of speed and the combo
    hitPenalty: 0,
    hitSlowdown: 0.7,
    patterns: [0.32, 0.37, 0.13, 0.08, 0.1],
    gateWidth: 7,
    maxScatter: 1,
    patternGap: 14,
  },
  normal: {
    name: 'normal',
    speedStart: 11,
    speedEnd: 19,
    maxLateral: 9,
    lateralResponse: 6,
    radius: { fish: 1.0, buoy: 0.9, rock: 1.35, ramp: 1.2 },
    magnetRadius: 0,
    magnetStrength: 0,
    hitPenalty: 3,
    hitSlowdown: 0.45,
    patterns: [0.28, 0.22, 0.22, 0.18, 0.1],
    gateWidth: 5,
    maxScatter: 3.5,
    patternGap: 10,
  },
};

/** Small seeded random generator (mulberry32) for reproducible levels */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Game {
  phase: Phase = 'idle';
  /** Length of a round (s), adjustable by parents */
  roundTime = CFG.roundTime;
  /** Time remaining in the round (s) */
  timeLeft = CFG.roundTime;
  paused = false;
  /** Fish in a row (breaks on a collision or after comboWindow without a fish) */
  combo = 0;
  bestCombo = 0;
  private comboTimer = 0;
  /** Fish that were placed this round (for the stars) */
  fishSpawned = 0;
  /** Fish that the penguin could have reached by the end of the round */
  fishOffered = 0;
  /** Jump progress 0..1, -1 = on the water */
  jumpT = -1;
  countdown = 0;
  x = 0;
  vx = 0;
  d = 0;
  speed = CFG.idleSpeed;
  score = 0;
  fishCollected = 0;
  hits = 0;
  hitTimer = 0;
  cheerTimer = 0;
  entities: Entity[] = [];
  private nextId = 1;
  private nextSpawnD = 0;
  private rand: () => number;

  constructor(seed = Date.now(), public diff: Difficulty = DIFFICULTIES.easy) {
    this.rand = rng(seed);
  }

  /** Difficulty 0..1 across the round */
  get difficulty() {
    return this.phase === 'playing' ? 1 - this.timeLeft / this.roundTime : 0;
  }

  /** Height above the water while jumping (0 on the water) */
  get airHeight() {
    return this.jumpT < 0 ? 0 : Math.sin(Math.PI * this.jumpT) * CFG.jumpHeight;
  }

  get stars() { return starsFor(this.fishCollected, this.fishOffered); }

  setRoundTime(seconds: number) {
    this.roundTime = Math.max(10, seconds);
    if (this.phase !== 'playing') this.timeLeft = this.roundTime;
  }

  start() {
    this.phase = 'countdown';
    this.paused = false;
    this.countdown = CFG.countdown;
    this.timeLeft = this.roundTime;
    this.score = 0;
    this.fishCollected = 0;
    this.fishSpawned = 0;
    this.fishOffered = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.comboTimer = 0;
    this.hits = 0;
    this.hitTimer = 0;
    this.jumpT = -1;
    this.entities = [];
    this.nextSpawnD = this.d + 30;
  }

  /** Pause only makes sense during a round */
  setPaused(p: boolean) {
    this.paused = p && (this.phase === 'playing' || this.phase === 'countdown');
  }

  /** steer -1..1 */
  update(dt: number, steer: number): GameEvent[] {
    const ev: GameEvent[] = [];
    if (this.paused) return ev;
    steer = Math.max(-1, Math.min(1, steer || 0));

    // Steering is active in every phase (also for warming up in the menu)
    const targetVx = steer * this.diff.maxLateral;
    this.vx += (targetVx - this.vx) * (1 - Math.exp(-dt * this.diff.lateralResponse));
    this.x += this.vx * dt;
    if (Math.abs(this.x) > CFG.halfWidth) { this.x = Math.sign(this.x) * CFG.halfWidth; this.vx = 0; }

    let targetSpeed = CFG.idleSpeed;
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) { this.phase = 'playing'; ev.push({ type: 'go' }); }
    } else if (this.phase === 'playing') {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      targetSpeed = this.diff.speedStart + (this.diff.speedEnd - this.diff.speedStart) * this.difficulty;
      if (this.timeLeft <= 0) {
        this.phase = 'over';
        // fish still ahead could not be reached anymore
        this.fishOffered = this.fishSpawned - this.entities.filter((e) => e.kind === 'fish' && e.alive && e.d > this.d).length;
        ev.push({ type: 'over' });
      }
    }
    this.speed += (targetSpeed - this.speed) * (1 - Math.exp(-dt * 1.5));
    this.d += this.speed * dt;
    this.hitTimer = Math.max(0, this.hitTimer - dt);
    this.cheerTimer = Math.max(0, this.cheerTimer - dt);
    if (this.combo > 0 && (this.comboTimer -= dt) <= 0) this.combo = 0;
    if (this.jumpT >= 0) {
      this.jumpT += dt / CFG.jumpDuration;
      if (this.jumpT >= 1) { this.jumpT = -1; ev.push({ type: 'land' }); }
    }

    if (this.phase === 'playing') {
      while (this.nextSpawnD < this.d + CFG.spawnAhead) this.spawnPattern();
      this.magnet(dt);
      this.collide(ev);
    }
    this.entities = this.entities.filter((e) => e.alive && e.d > this.d - CFG.despawnBehind);
    return ev;
  }

  /** Fish close ahead of the penguin swim toward it (helps kids aim) */
  private magnet(dt: number) {
    const { magnetRadius, magnetStrength } = this.diff;
    if (magnetRadius <= 0) return;
    const k = 1 - Math.exp(-dt * magnetStrength);
    for (const e of this.entities) {
      if (e.kind !== 'fish' || !e.alive) continue;
      const dd = e.d - this.d;
      if (dd < -1 || Math.hypot(dd, e.x - this.x) > magnetRadius) continue;
      e.x += (this.x - e.x) * k;
    }
  }

  private collide(ev: GameEvent[]) {
    const air = this.airHeight;
    for (const e of this.entities) {
      if (!e.alive) continue;
      const r = this.diff.radius[e.kind] + CFG.playerRadius;
      if (Math.abs(e.d - this.d) > r || Math.abs(e.x - this.x) > r) continue;
      if (Math.hypot(e.d - this.d, e.x - this.x) > r) continue;
      if (e.kind === 'fish') {
        // fish in the air only while jumping, fish on the water not from high up
        if (e.y ? air < 0.4 : air > 1.2) continue;
        e.alive = false;
        this.score += 1;
        this.fishCollected += 1;
        this.cheerTimer = 0.6;
        this.combo += 1;
        this.comboTimer = CFG.comboWindow;
        this.bestCombo = Math.max(this.bestCombo, this.combo);
        ev.push({ type: 'collect', entity: e });
        if (this.combo % CFG.praiseEvery === 0) ev.push({ type: 'praise', combo: this.combo });
      } else if (e.kind === 'ramp') {
        if (this.jumpT < 0) {
          this.jumpT = 0;
          this.cheerTimer = CFG.jumpDuration;
          ev.push({ type: 'jump' });
        }
      } else if (this.hitTimer <= 0 && air < 0.3) {
        this.hitTimer = CFG.hitInvulnerable;
        this.hits += 1;
        this.combo = 0;
        this.score = Math.max(0, this.score - this.diff.hitPenalty);
        this.speed *= this.diff.hitSlowdown;
        ev.push({ type: 'hit', entity: e });
      }
    }
  }

  private add(kind: EntityKind, x: number, d: number, y = 0) {
    const clamped = Math.max(-CFG.halfWidth + 0.5, Math.min(CFG.halfWidth - 0.5, x));
    const e: Entity = { id: this.nextId++, kind, x: clamped, d, alive: true };
    if (y) e.y = y;
    this.entities.push(e);
    if (kind === 'fish') this.fishSpawned++;
  }

  /** Places the next pattern at nextSpawnD and moves it forward */
  private spawnPattern() {
    const r = this.rand;
    const d0 = this.nextSpawnD;
    const W = CFG.halfWidth - 1;
    const diff = this.difficulty;
    const w = this.diff.patterns;
    const total = w[0] + w[1] + w[2] + w[3] + w[4];
    const pick = r() * total;
    const obstacle = (): EntityKind => (r() < 0.5 ? 'buoy' : 'rock');
    let length: number;

    if (pick < w[0]) {
      // straight fish line
      const x = (r() * 2 - 1) * W;
      for (let i = 0; i < 5; i++) this.add('fish', x, d0 + i * 3);
      length = 15;
    } else if (pick < w[0] + w[1]) {
      // fish slalom (sine curve): encourages swinging left/right
      // center shifted randomly to the side, so driving straight isn't enough
      const amp = W * (0.3 + 0.3 * r());
      const cx = (r() * 2 - 1) * (W - amp);
      const phase = r() * Math.PI * 2;
      for (let i = 0; i < 8; i++) this.add('fish', cx + Math.sin(phase + i * 0.55) * amp, d0 + i * 3.5);
      length = 28;
    } else if (pick < w[0] + w[1] + w[2]) {
      // gate: two obstacles, fish in the gap
      const gap = (r() * 2 - 1) * (W - 2);
      const gapWidth = this.diff.gateWidth - diff * 1.5;
      this.add(obstacle(), gap - gapWidth / 2 - 0.8, d0);
      this.add(obstacle(), gap + gapWidth / 2 + 0.8, d0);
      this.add('fish', gap, d0);
      this.add('fish', gap, d0 - 3);
      length = 14;
    } else if (pick >= w[0] + w[1] + w[2] + w[3]) {
      // ramp: jump over it, with an arc of fish in the air
      const x = (r() * 2 - 1) * (W - 1);
      this.add('ramp', x, d0);
      // expected speed when the penguin gets there -> arc length of the jump
      const speed = this.diff.speedStart + (this.diff.speedEnd - this.diff.speedStart) * diff;
      const arc = speed * CFG.jumpDuration;
      for (let i = 0; i < 5; i++) {
        const f = (i + 0.5) / 5;
        this.add('fish', x, d0 + 1 + f * arc, Math.sin(Math.PI * f) * CFG.jumpHeight);
      }
      length = arc + 6;
    } else {
      // scattered obstacles (more with higher difficulty)
      const n = 1 + Math.floor(r() * (1 + diff * (this.diff.maxScatter - 1)));
      for (let i = 0; i < n; i++) this.add(obstacle(), (r() * 2 - 1) * W, d0 + i * 6);
      this.add('fish', (r() * 2 - 1) * W, d0 + n * 6);
      length = n * 6 + 4;
    }
    this.nextSpawnD = d0 + length + this.diff.patternGap - diff * 4;
  }
}

/** "Tilt and hold" as a button replacement: returns 0..1, triggers once at 1. */
export class HoldDetector {
  progress = 0;
  constructor(private holdSeconds = 1.5, private threshold = 0.55) {}
  /** value: steering, direction: +1 right / -1 left. Returns true exactly once on completion. */
  update(dt: number, value: number, direction = 1): boolean {
    if (value * direction > this.threshold) this.progress += dt / this.holdSeconds;
    else this.progress = Math.max(0, this.progress - dt * 2);
    if (this.progress >= 1) { this.progress = 0; return true; }
    return false;
  }
  reset() { this.progress = 0; }
}
