import { describe, expect, it } from 'vitest';
import { MUSIC, Sound, type AudioCtxLike, type SoundName } from './sound';

/** Fake AudioContext: records created and started nodes */
function fakeCtx(state: AudioContextState = 'running') {
  const log = { oscillators: [] as any[], sources: [] as any[], resumed: 0, connections: 0 };
  const param = (v = 0) => ({
    value: v,
    events: [] as [string, number, number][],
    setValueAtTime(x: number, t: number) { this.events.push(['set', x, t]); return this; },
    exponentialRampToValueAtTime(x: number, t: number) {
      if (x <= 0) throw new RangeError('exp ramp to <= 0'); // like the real API
      this.events.push(['exp', x, t]); return this;
    },
    setTargetAtTime(x: number, t: number) { this.events.push(['target', x, t]); return this; },
  });
  const node = (extra: object = {}) => ({ connect() { log.connections++; }, ...extra });
  const ctx = {
    currentTime: 1,
    sampleRate: 8000,
    state,
    destination: node(),
    resume() { log.resumed++; ctx.state = 'running'; return Promise.resolve(); },
    createOscillator() {
      const o = node({ type: 'sine', frequency: param(440), started: -1, stopped: -1,
        start(t = 0) { o.started = t; }, stop(t = 0) { o.stopped = t; } }) as any;
      log.oscillators.push(o);
      return o;
    },
    createGain() { return node({ gain: param(1) }); },
    createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350) }); },
    createBuffer(_c: number, len: number) { const d = new Float32Array(len); return { getChannelData: () => d, length: len }; },
    createBufferSource() {
      const s = node({ buffer: null, loop: false, started: false, start() { s.started = true; }, stop() {} }) as any;
      log.sources.push(s);
      return s;
    },
  };
  return { ctx: ctx as unknown as AudioCtxLike & { state: AudioContextState }, log };
}

const ALL: SoundName[] = ['collect', 'hit', 'tick', 'go', 'over', 'calibStep', 'calibDone', 'connect', 'holdTick', 'praise', 'jump', 'land', 'star', 'pause', 'resume'];

describe('Sound', () => {
  it('nothing happens without unlock (no AudioContext before interaction)', () => {
    let created = 0;
    const s = new Sound(() => { created++; return fakeCtx().ctx; });
    s.play('collect');
    expect(created).toBe(0);
    expect(s.ready).toBe(false);
  });

  it('unlock creates the context once, starts the ocean noise, and resumes a suspended one', () => {
    const { ctx, log } = fakeCtx('suspended');
    let created = 0;
    const s = new Sound(() => { created++; return ctx; });
    s.unlock();
    s.unlock();
    expect(created).toBe(1);
    expect(log.resumed).toBeGreaterThan(0);
    expect(log.sources.some((x) => x.loop && x.started)).toBe(true);
    expect(s.ready).toBe(true);
  });

  it.each(ALL)('"%s" plays without errors and schedules start and stop', (name) => {
    const { ctx, log } = fakeCtx();
    const s = new Sound(() => ctx);
    s.unlock();
    const before = log.oscillators.length;
    s.play(name);
    const created = log.oscillators.slice(before);
    expect(created.length).toBeGreaterThan(0);
    for (const o of created) {
      expect(o.started).toBeGreaterThanOrEqual(ctx.currentTime);
      expect(o.stopped).toBeGreaterThan(o.started);
      expect(o.stopped - o.started).toBeLessThan(2); // short effects, nothing left hanging
    }
  });

  it('quick fish in a row get higher pitched (combo)', () => {
    const { ctx, log } = fakeCtx();
    const s = new Sound(() => ctx);
    s.unlock();
    const freq = () => log.oscillators[log.oscillators.length - 2].frequency.events[0][1];
    s.play('collect');
    const f1 = freq();
    (ctx as any).currentTime += 0.3;
    s.play('collect');
    const f2 = freq();
    expect(f2).toBeGreaterThan(f1);
    (ctx as any).currentTime += 5; // pause -> combo resets
    s.play('collect');
    expect(freq()).toBeCloseTo(f1);
  });

  it('mute suppresses effects', () => {
    const { ctx, log } = fakeCtx();
    const s = new Sound(() => ctx);
    s.unlock();
    s.setMuted(true);
    const n = log.oscillators.length;
    s.play('hit');
    expect(log.oscillators.length).toBe(n);
  });

  it('without WebAudio support (old TV browser) nothing crashes', () => {
    const s = new Sound(() => null);
    expect(() => { s.unlock(); s.play('go'); s.setOceanIntensity(1); }).not.toThrow();
    expect(s.ready).toBe(false);
  });

  it('sound effects can be switched off separately', () => {
    const { ctx, log } = fakeCtx();
    const s = new Sound(() => ctx);
    s.unlock();
    s.setSfx(false);
    const before = log.oscillators.length;
    s.play('collect');
    expect(log.oscillators.length).toBe(before);
  });

  it('music schedules notes ahead without catching up after a gap', () => {
    const { ctx, log } = fakeCtx();
    const s = new Sound(() => ctx);
    s.unlock();
    const base = log.oscillators.length;
    s.updateMusic();
    const first = log.oscillators.length - base;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(6);
    // all scheduled notes lie in the near future
    for (const o of log.oscillators.slice(base)) expect(o.started).toBeLessThan((ctx as any).currentTime + 0.4);
    // 10 s later (e.g. tab was hidden): no burst of old notes
    (ctx as any).currentTime += 10;
    const mid = log.oscillators.length;
    s.updateMusic();
    expect(log.oscillators.length - mid).toBeLessThan(6);
  });

  it('music off: no notes; chord pattern stays in range', () => {
    const { ctx, log } = fakeCtx();
    const s = new Sound(() => ctx);
    s.setMusic(false);
    s.unlock();
    const base = log.oscillators.length;
    s.updateMusic();
    expect(log.oscillators.length).toBe(base);
    for (const i of MUSIC.pattern) for (const c of MUSIC.chords) expect(c[i]).toBeGreaterThan(0);
  });
});
