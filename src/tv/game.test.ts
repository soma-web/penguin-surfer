import { describe, expect, it } from 'vitest';
import { CFG, DIFFICULTIES, Game, HoldDetector, rng, starsFor, type Entity, type GameEvent } from './game';

const DT = 1 / 60;
function simulate(g: Game, seconds: number, steer: number | ((g: Game) => number) = 0) {
  const events: GameEvent[] = [];
  for (let t = 0; t < seconds; t += DT) events.push(...g.update(DT, typeof steer === 'function' ? steer(g) : steer));
  return events;
}

describe('rng', () => {
  it('is deterministic per seed', () => {
    const a = rng(42), b = rng(42), c = rng(43);
    const sa = [a(), a(), a()], sb = [b(), b(), b()];
    expect(sa).toEqual(sb);
    expect(c()).not.toBe(sa[0]);
    for (const v of sa) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  });
});

describe('Game', () => {
  it('steering moves left/right and stays within the lane', () => {
    const g = new Game(1);
    simulate(g, 1, 1);
    expect(g.x).toBeGreaterThan(3);
    simulate(g, 5, 1);
    expect(g.x).toBe(CFG.halfWidth);
    simulate(g, 5, -1);
    expect(g.x).toBe(-CFG.halfWidth);
  });

  it('countdown -> playing -> over after the round time', () => {
    const g = new Game(1);
    g.start();
    expect(g.phase).toBe('countdown');
    const ev1 = simulate(g, CFG.countdown + 0.1);
    expect(g.phase).toBe('playing');
    expect(ev1.some((e) => e.type === 'go')).toBe(true);
    const ev2 = simulate(g, CFG.roundTime + 0.1);
    expect(g.phase).toBe('over');
    expect(ev2.filter((e) => e.type === 'over')).toHaveLength(1);
  });

  it('nothing spawns before the start, then continuously during play', () => {
    const g = new Game(7);
    simulate(g, 5);
    expect(g.entities).toHaveLength(0);
    g.start();
    simulate(g, CFG.countdown + 10);
    expect(g.entities.length).toBeGreaterThan(3);
    expect(g.entities.every((e) => Math.abs(e.x) <= CFG.halfWidth)).toBe(true);
  });

  it('speed increases over the round', () => {
    const g = new Game(3);
    g.start();
    simulate(g, CFG.countdown + 5);
    const early = g.speed;
    simulate(g, CFG.roundTime - 10);
    expect(g.speed).toBeGreaterThan(early + 2);
  });

  it('collecting a fish gives points', () => {
    const g = new Game(1);
    g.start();
    simulate(g, CFG.countdown + 0.1);
    g.entities = [{ id: 999, kind: 'fish', x: g.x, d: g.d + 2, alive: true }];
    const ev = simulate(g, 0.5);
    expect(ev.some((e) => e.type === 'collect')).toBe(true);
    expect(g.score).toBe(1);
    expect(g.cheerTimer).toBeGreaterThan(0);
  });

  it('obstacle (normal mode): penalty, slowdown, and brief invulnerability, never negative points', () => {
    const g = new Game(1, DIFFICULTIES.normal);
    g.start();
    simulate(g, CFG.countdown + 2);
    const speedBefore = g.speed;
    g.hitTimer = 0;
    g.score = 1;
    g.entities = [
      { id: 1, kind: 'rock', x: g.x, d: g.d + 1, alive: true },
      { id: 2, kind: 'buoy', x: g.x, d: g.d + 2.5, alive: true },
    ];
    const first = g.update(DT, 0);
    expect(first.some((e) => e.type === 'hit')).toBe(true);
    expect(g.speed).toBeLessThan(speedBefore * (g.diff.hitSlowdown + 0.05));
    const ev = simulate(g, 0.4);
    expect(ev.filter((e) => e.type === 'hit')).toHaveLength(0); // second one during invulnerability
    expect(g.score).toBe(0);
  });

  it('an attentive bot collects more than one that does not steer', () => {
    const play = (bot: boolean) => {
      const g = new Game(11);
      g.start();
      simulate(g, CFG.countdown + CFG.roundTime, (gg) => {
        if (!bot) return 0;
        const ahead = gg.entities.filter((e) => e.d > gg.d && e.d < gg.d + 25).sort((a, b) => a.d - b.d);
        const danger = ahead.find((e) => e.kind !== 'fish' && Math.abs(e.x - gg.x) < 2.2 && e.d < gg.d + 10);
        if (danger) return gg.x > danger.x ? 1 : -1;
        const fish = ahead.find((e) => e.kind === 'fish');
        return fish ? Math.max(-1, Math.min(1, (fish.x - gg.x) * 0.6)) : 0;
      });
      return g;
    };
    const smart = play(true);
    const idle = play(false);
    expect(smart.fishCollected).toBeGreaterThan(idle.fishCollected);
    expect(smart.fishCollected).toBeGreaterThan(20);
  });
});

/** Game in the playing phase with a fixed set of entities */
function playing(entities: Omit<Entity, 'id' | 'alive'>[] = [], seed = 1) {
  const g = new Game(seed);
  g.start();
  simulate(g, CFG.countdown + 0.1);
  g.entities = entities.map((e, i) => ({ id: 1000 + i, alive: true, ...e }));
  return g;
}

describe('kid-friendly rules', () => {
  it('easy mode: a collision costs no points, only the combo', () => {
    const g = playing();
    g.score = 5; g.combo = 3;
    g.entities = [{ id: 1, kind: 'rock', x: g.x, d: g.d + 1, alive: true }];
    const ev = g.update(DT, 0);
    expect(ev.some((e) => e.type === 'hit')).toBe(true);
    expect(g.score).toBe(5);
    expect(g.combo).toBe(0);
  });

  it('praise every 5 fish in a row', () => {
    const g = playing(Array.from({ length: 10 }, (_, i) => ({ kind: 'fish' as const, x: 0, d: 0 })));
    const all: GameEvent[] = [];
    g.entities.forEach((e, i) => { e.d = g.d + 1.5 + i * 1.2; e.x = g.x; });
    all.push(...simulate(g, 2.5));
    const praise = all.filter((e) => e.type === 'praise');
    expect(praise.map((p) => (p as { combo: number }).combo)).toEqual([5, 10]);
    expect(g.bestCombo).toBe(10);
  });

  it('combo breaks after a while without fish', () => {
    const g = playing([{ kind: 'fish', x: 0, d: 0 }]);
    g.entities[0].x = g.x; g.entities[0].d = g.d + 1;
    simulate(g, 0.3);
    expect(g.combo).toBe(1);
    simulate(g, CFG.comboWindow + 0.2);
    expect(g.combo).toBe(0);
  });

  it('stars: always at least one, three for most fish', () => {
    expect(starsFor(0, 0)).toBe(1);
    expect(starsFor(0, 40)).toBe(1);
    expect(starsFor(14, 40)).toBe(2);
    expect(starsFor(30, 40)).toBe(3);
  });

  it('stars only count fish the penguin could have reached', () => {
    const g = new Game(5);
    g.setRoundTime(20);
    g.start();
    simulate(g, CFG.countdown + 20.1);
    expect(g.phase).toBe('over');
    expect(g.fishOffered).toBeLessThan(g.fishSpawned);
    expect(g.fishOffered).toBeGreaterThan(0);
  });

  it('round length is adjustable', () => {
    const g = new Game(1);
    g.setRoundTime(60);
    g.start();
    expect(g.timeLeft).toBe(60);
    simulate(g, CFG.countdown + 60.1);
    expect(g.phase).toBe('over');
  });

  it('pause freezes time, movement and the world', () => {
    const g = playing();
    g.setPaused(true);
    const before = { t: g.timeLeft, d: g.d, x: g.x };
    expect(simulate(g, 3, 1)).toHaveLength(0);
    expect({ t: g.timeLeft, d: g.d, x: g.x }).toEqual(before);
    g.setPaused(false);
    simulate(g, 0.5, 1);
    expect(g.timeLeft).toBeLessThan(before.t);
  });

  it('pause is ignored outside a round', () => {
    const g = new Game(1);
    g.setPaused(true);
    expect(g.paused).toBe(false);
  });
});

describe('ramps', () => {
  it('a ramp launches a jump, obstacles are harmless in the air, then the penguin lands', () => {
    const g = playing([{ kind: 'ramp', x: 0, d: 0 }, { kind: 'rock', x: 0, d: 0 }]);
    g.entities[0].x = g.x; g.entities[0].d = g.d + 1;
    g.entities[1].d = g.d + 100; // parked far ahead for now
    const ev = simulate(g, 0.3);
    expect(ev.some((e) => e.type === 'jump')).toBe(true);
    expect(g.airHeight).toBeGreaterThan(0.5);
    g.entities[1].x = g.x; g.entities[1].d = g.d + 0.5;
    const mid = simulate(g, 0.3);
    expect(mid.some((e) => e.type === 'hit')).toBe(false);
    const end = simulate(g, CFG.jumpDuration);
    expect(end.some((e) => e.type === 'land')).toBe(true);
    expect(g.airHeight).toBe(0);
  });

  it('fish in the air can only be caught while jumping', () => {
    const g = playing([{ kind: 'fish', x: 0, d: 0, y: 2 }]);
    const fish = g.entities[0];
    fish.x = g.x; fish.d = g.d + 1;
    simulate(g, 0.5);
    expect(fish.alive).toBe(true); // swam underneath
    g.jumpT = 0.4;
    fish.d = g.d + 0.5; fish.x = g.x;
    const ev = simulate(g, 0.2);
    expect(ev.some((e) => e.type === 'collect')).toBe(true);
  });

  it('ramps appear in a round, followed by an arc of fish in the air', () => {
    const g = new Game(21);
    g.start();
    let sawRamp = false;
    for (let t = 0; t < 60 && !sawRamp; t += DT) {
      g.update(DT, 0);
      sawRamp = g.entities.some((e) => e.kind === 'ramp');
    }
    expect(sawRamp).toBe(true);
    const ramp = g.entities.find((e) => e.kind === 'ramp')!;
    const arc = g.entities.filter((e) => e.kind === 'fish' && e.y && e.d > ramp.d && e.d < ramp.d + 20);
    expect(arc.length).toBe(5);
  });
});

describe('HoldDetector', () => {
  it('triggers once after holding long enough', () => {
    const h = new HoldDetector(1, 0.5);
    let fired = 0;
    for (let t = 0; t < 1.5; t += DT) if (h.update(DT, 0.8)) fired++;
    expect(fired).toBe(1);
  });
  it('does not trigger with a short tilt, and progress drops again', () => {
    const h = new HoldDetector(1, 0.5);
    for (let t = 0; t < 0.5; t += DT) h.update(DT, 0.8);
    const p = h.progress;
    for (let t = 0; t < 0.2; t += DT) h.update(DT, 0);
    expect(h.progress).toBeLessThan(p);
  });
  it('wrong direction does not count', () => {
    const h = new HoldDetector(1, 0.5);
    for (let t = 0; t < 2; t += DT) expect(h.update(DT, -0.9, 1)).toBe(false);
  });
});

describe('difficulty levels', () => {
  /** Plays a round with a fixed steering function and returns the game */
  const round = (diff: typeof DIFFICULTIES.easy, steer: (g: Game) => number, seed = 21) => {
    const g = new Game(seed, diff);
    g.start();
    simulate(g, CFG.countdown + CFG.roundTime, steer);
    return g;
  };
  // "child" that wiggles slowly back and forth without aiming
  const wiggle = (g: Game) => Math.sin(g.d * 0.08);

  it('default is "easy"', () => expect(new Game(1).diff.name).toBe('easy'));

  it('easy is noticeably easier than normal for a kid who does not aim', () => {
    const seeds = [1, 2, 3, 4, 5];
    const avg = (diff: typeof DIFFICULTIES.easy, f: (g: Game) => number) =>
      seeds.reduce((s, seed) => s + f(round(diff, wiggle, seed)), 0) / seeds.length;
    const scoreEasy = avg(DIFFICULTIES.easy, (g) => g.score);
    const scoreNormal = avg(DIFFICULTIES.normal, (g) => g.score);
    const hitsEasy = avg(DIFFICULTIES.easy, (g) => g.hits);
    const hitsNormal = avg(DIFFICULTIES.normal, (g) => g.hits);
    expect(scoreEasy).toBeGreaterThan(scoreNormal);
    expect(hitsEasy).toBeLessThan(hitsNormal / 3);
  });

  it('movement game: aiming pays off clearly more than standing still', () => {
    const aim = (g: Game) => {
      const f = g.entities.filter((e) => e.kind === 'fish' && e.d > g.d).sort((a, b) => a.d - b.d)[0];
      return f ? Math.max(-1, Math.min(1, (f.x - g.x) * 0.5)) : 0;
    };
    const aimed = round(DIFFICULTIES.easy, aim);
    const still = round(DIFFICULTIES.easy, () => 0);
    expect(aimed.fishCollected).toBeGreaterThan(still.fishCollected * 1.5);
  });

  it('easy: even without aiming, a kid collects a good number of fish (sense of achievement)', () => {
    const g = round(DIFFICULTIES.easy, wiggle);
    expect(g.fishCollected).toBeGreaterThanOrEqual(15);
    expect(g.score).toBeGreaterThanOrEqual(10);
  });

  it('fish magnet pulls nearby fish toward the penguin', () => {
    const g = new Game(1, DIFFICULTIES.easy);
    g.start();
    simulate(g, CFG.countdown + 0.1);
    // within the magnet radius, but not yet touching
    g.entities = [{ id: 1, kind: 'fish', x: g.x + 1.9, d: g.d + 1.2, alive: true }];
    g.update(DT, 0);
    expect(g.entities[0].x).toBeLessThan(g.x + 1.9);
    const far = new Game(1, DIFFICULTIES.normal);
    far.start();
    simulate(far, CFG.countdown + 0.1);
    far.entities = [{ id: 1, kind: 'fish', x: far.x + 2.5, d: far.d + 5, alive: true }];
    far.update(DT, 0);
    expect(far.entities[0].x).toBeCloseTo(far.x + 2.5);
  });

});
