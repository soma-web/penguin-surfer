// Sound effects, synthesized live with WebAudio: no audio files, tiny, and light on the CPU.
// Browsers only allow audio after a user interaction (key/click); unlock() takes care of that.

export type SoundName =
  | 'collect' | 'hit' | 'tick' | 'go' | 'over' | 'calibStep' | 'calibDone' | 'connect' | 'holdTick'
  | 'praise' | 'jump' | 'land' | 'star' | 'pause' | 'resume';

/** Background music: a cheerful, quiet ukulele-like loop (C - G - Am - F), eighth notes */
export const MUSIC = {
  bpm: 104,
  volume: 0.07,
  /** Chord tones (Hz) per bar: root, third, fifth, octave */
  chords: [
    [261.6, 329.6, 392.0, 523.3], // C
    [196.0, 246.9, 293.7, 392.0], // G
    [220.0, 261.6, 329.6, 440.0], // Am
    [174.6, 220.0, 261.6, 349.2], // F
  ],
  /** Which chord tone plays on each eighth of a bar */
  pattern: [0, 2, 1, 2, 3, 2, 1, 2],
};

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
  private musicGain: GainNode | null = null;
  private nextNote = 0;
  private step = 0;
  private collectStreak = 0;
  private lastCollectAt = -10;
  muted = false;
  /** Parent settings: sound effects (incl. ocean) and music can be switched separately */
  sfx = true;
  music = true;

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
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.music ? MUSIC.volume : 0;
      this.musicGain.connect(this.master);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  setSfx(on: boolean) { this.sfx = on; }

  setMusic(on: boolean) {
    this.music = on;
    if (this.musicGain && this.ctx) this.musicGain.gain.setTargetAtTime(on ? MUSIC.volume : 0, this.ctx.currentTime, 0.2);
  }

  /** Ocean noise: louder at higher speed (0..1) */
  setOceanIntensity(v: number) {
    if (!this.oceanGain || !this.ctx) return;
    const level = this.sfx ? 0.05 + 0.12 * Math.max(0, Math.min(1, v)) : 0;
    this.oceanGain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.3);
  }

  /** Call every frame: schedules the next music notes a little ahead of time */
  updateMusic() {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain || ctx.state !== 'running') return;
    const eighth = 60 / MUSIC.bpm / 2;
    // after a pause (tab hidden, music off) don't catch up on missed notes
    if (!this.music || this.muted || this.nextNote < ctx.currentTime - 0.1) {
      this.nextNote = ctx.currentTime + 0.05;
      if (!this.music || this.muted) return;
    }
    while (this.nextNote < ctx.currentTime + 0.25) {
      const bar = Math.floor(this.step / 8) % MUSIC.chords.length;
      const chord = MUSIC.chords[bar];
      const i = this.step % 8;
      // plucked arpeggio
      this.tone('triangle', chord[MUSIC.pattern[i]], chord[MUSIC.pattern[i]], this.nextNote, eighth * 1.6, 0.5, 2400, this.musicGain);
      // soft bass on beats 1 and 3
      if (i === 0 || i === 4) this.tone('sine', chord[0] / 2, chord[0] / 2, this.nextNote, eighth * 3, 0.9, undefined, this.musicGain);
      this.nextNote += eighth;
      this.step++;
    }
  }

  /** n: e.g. which star (0, 1, 2), rises in pitch */
  play(name: SoundName, n = 0) {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted || !this.sfx) return;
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
      case 'praise':
        // quick happy run up: G C E G C'
        [392, 523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, t + i * 0.06, i === 4 ? 0.35 : 0.1, 0.3));
        break;
      case 'jump':
        // "whoosh" upward
        this.tone('sine', 300, 900, t, 0.35, 0.3);
        this.splash(t, 0.25, 0.2);
        break;
      case 'land':
        this.splash(t, 0.45, 0.4);
        this.tone('sine', 180, 120, t, 0.15, 0.2);
        break;
      case 'star': {
        const f = [784, 988, 1175][Math.min(2, n)];
        this.tone('triangle', f, f, t, 0.4, 0.35);
        this.tone('sine', f * 2, f * 2, t + 0.03, 0.3, 0.12);
        break;
      }
      case 'pause':
        this.tone('sine', 660, 440, t, 0.2, 0.25);
        break;
      case 'resume':
        this.tone('sine', 440, 660, t, 0.2, 0.25);
        break;
    }
  }

  // ---------- building blocks ----------

  private tone(type: OscillatorType, f0: number, f1: number, t: number, dur: number, vol: number, lowpass?: number, dest?: AudioNode) {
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
    g.connect(dest ?? this.master!);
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
