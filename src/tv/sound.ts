// Sound effects, synthesized live with WebAudio: no audio files, tiny, and light on the CPU.
// Browsers only allow audio after a user interaction (key/click); unlock() takes care of that.

export type SoundName =
  | 'collect' | 'hit' | 'tick' | 'go' | 'over' | 'calibStep' | 'calibDone' | 'connect' | 'holdTick';

/** Minimal subset of the WebAudio API we use (makes testing with a fake possible) */
export type AudioCtxLike = Pick<
  AudioContext,
  'currentTime' | 'destination' | 'state' | 'sampleRate' | 'resume' | 'createOscillator' | 'createGain' | 'createBiquadFilter' | 'createBuffer' | 'createBufferSource'
>;

export class Sound {
  private ctx: AudioCtxLike | null = null;
  private master: GainNode | null = null;
  private oceanGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private collectStreak = 0;
  private lastCollectAt = -10;
  muted = false;

  constructor(private factory: () => AudioCtxLike | null = defaultFactory) {}

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  /** Call on user interaction (key, click). Creates/resumes the AudioContext. */
  unlock() {
    if (!this.ctx) {
      this.ctx = this.factory();
      if (!this.ctx) return;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(this.ctx.destination);
      this.noise = this.makeNoise();
      this.startOcean();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  /** Ocean noise: louder at higher speed (0..1) */
  setOceanIntensity(v: number) {
    if (!this.oceanGain || !this.ctx) return;
    this.oceanGain.gain.setTargetAtTime(0.05 + 0.12 * Math.max(0, Math.min(1, v)), this.ctx.currentTime, 0.3);
  }

  play(name: SoundName) {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted) return;
    const t = ctx.currentTime + 0.01;
    switch (name) {
      case 'collect': {
        // rising "bling", pitch climbs with quick successive fish (combo feeling)
        this.collectStreak = t - this.lastCollectAt < 1.2 ? Math.min(this.collectStreak + 1, 8) : 0;
        this.lastCollectAt = t;
        const base = 660 * Math.pow(2, this.collectStreak / 12 * 2);
        this.tone('triangle', base, base * 1.5, t, 0.12, 0.35);
        this.tone('sine', base * 2, base * 3, t + 0.05, 0.12, 0.15);
        break;
      }
      case 'hit':
        // "boing" downward + a small splash
        this.tone('square', 320, 90, t, 0.35, 0.18, 1200);
        this.splash(t, 0.35, 0.35);
        break;
      case 'tick':
        this.tone('sine', 520, 520, t, 0.12, 0.35);
        break;
      case 'go':
        this.tone('sine', 880, 880, t, 0.35, 0.4);
        this.tone('triangle', 1320, 1320, t, 0.35, 0.15);
        break;
      case 'holdTick':
        this.tone('sine', 400, 420, t, 0.05, 0.12);
        break;
      case 'calibStep':
        this.tone('sine', 600, 750, t, 0.15, 0.3);
        break;
      case 'calibDone':
      case 'connect':
        [523, 659, 784].forEach((f, i) => this.tone('triangle', f, f, t + i * 0.09, 0.18, 0.3));
        break;
      case 'over':
        // little fanfare: C E G C'
        [523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, t + i * 0.14, i === 3 ? 0.6 : 0.16, 0.35));
        [262, 392].forEach((f, i) => this.tone('sine', f, f, t + 0.42 + i * 0.001, 0.6, 0.2));
        break;
    }
  }

  // ---------- building blocks ----------

  private tone(type: OscillatorType, f0: number, f1: number, t: number, dur: number, vol: number, lowpass?: number) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let out: AudioNode = osc;
    if (lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = lowpass;
      osc.connect(f);
      out = f;
    }
    out.connect(g);
    g.connect(this.master!);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private makeNoise(): AudioBuffer {
    const ctx = this.ctx!;
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) {
      // brownish noise: softer than white noise
      b = (b + 0.04 * (Math.random() * 2 - 1)) / 1.04;
      data[i] = b * 3.5;
    }
    return buf;
  }

  private splash(t: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(1800, t);
    f.frequency.exponentialRampToValueAtTime(500, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master!);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  /** Continuous, gently swelling ocean noise */
  private startOcean() {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 600;
    // slow LFO on the filter = waves "breathing"
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.12;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 300;
    lfo.connect(lfoGain);
    lfoGain.connect(f.frequency);
    this.oceanGain = ctx.createGain();
    this.oceanGain.gain.value = 0.06;
    src.connect(f);
    f.connect(this.oceanGain);
    this.oceanGain.connect(this.master!);
    src.start();
    lfo.start();
  }
}

function defaultFactory(): AudioCtxLike | null {
  const w = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const C = w.AudioContext ?? w.webkitAudioContext;
  return C ? new C() : null;
}
