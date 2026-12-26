/**
 * Layered Cinematic Web Audio Engine
 * Original synthesized music, drone movement effects, and stereo fireworks.
 * Never autoplays before explicit user interaction.
 */

export type MusicPreset = 'cinematic' | 'ethereal' | 'triumphant' | 'off';

export interface AudioSettings {
  muted: boolean;
  master: number; // 0..1
  music: number; // 0..1
  fireworks: number; // 0..1
  sfx: number; // 0..1
  musicPreset: MusicPreset;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  muted: true, // Starts muted until user enables sound
  master: 0.78,
  music: 0.55,
  fireworks: 0.85,
  sfx: 0.6,
  musicPreset: 'cinematic',
};

const STORAGE_KEY = 'ultra-drone-audio-v1';

export function loadAudioSettings(): AudioSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AUDIO_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : true,
      master: clamp01(parsed.master, DEFAULT_AUDIO_SETTINGS.master),
      music: clamp01(parsed.music, DEFAULT_AUDIO_SETTINGS.music),
      fireworks: clamp01(parsed.fireworks, DEFAULT_AUDIO_SETTINGS.fireworks),
      sfx: clamp01(parsed.sfx, DEFAULT_AUDIO_SETTINGS.sfx),
      musicPreset: isValidMusicPreset(parsed.musicPreset)
        ? parsed.musicPreset
        : DEFAULT_AUDIO_SETTINGS.musicPreset,
    };
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}

export function saveAudioSettings(settings: AudioSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

function clamp01(v: unknown, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function isValidMusicPreset(v: unknown): v is MusicPreset {
  return v === 'cinematic' || v === 'ethereal' || v === 'triumphant' || v === 'off';
}

// Musical note frequencies (Hz)
const CHORD_PROGRESSIONS: Record<Exclude<MusicPreset, 'off'>, number[][]> = {
  // Am9 - Fmaj7 - Cmaj9 - G6sus4
  cinematic: [
    [110.0, 164.81, 220.0, 261.63, 329.63, 493.88],
    [87.31, 130.81, 174.61, 220.0, 261.63, 329.63],
    [130.81, 196.0, 261.63, 329.63, 392.0, 587.33],
    [98.0, 146.83, 196.0, 246.94, 329.63, 392.0],
  ],
  // Dmaj9 - Bm11 - Gmaj7 - Aadd9
  ethereal: [
    [146.83, 220.0, 293.66, 369.99, 440.0, 659.25],
    [123.47, 185.0, 246.94, 293.66, 369.99, 493.88],
    [98.0, 146.83, 196.0, 246.94, 369.99, 440.0],
    [110.0, 164.81, 220.0, 246.94, 329.63, 440.0],
  ],
  // Cmaj - G/B - Am7 - Fmaj9
  triumphant: [
    [130.81, 196.0, 261.63, 329.63, 392.0, 523.25],
    [123.47, 196.0, 246.94, 293.66, 392.0, 493.88],
    [110.0, 164.81, 220.0, 261.63, 392.0, 523.25],
    [87.31, 130.81, 174.61, 261.63, 329.63, 392.0],
  ],
};

export class CinematicAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private fireworksGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;

  // Ambient drone motor / air shimmer bed
  private droneOsc: OscillatorNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private droneBedGain: GainNode | null = null;

  // Music scheduler state
  private musicTimer: number | null = null;
  private chordIndex = 0;
  private intensity = 0.45; // 0..1 rises toward portrait & grand finale
  private settings: AudioSettings;
  private userUnlocked = false;
  private paused = false;

  constructor(initial: AudioSettings) {
    this.settings = { ...initial };
  }

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  updateSettings(partial: Partial<AudioSettings>, fromUserGesture = false): void {
    const prevPreset = this.settings.musicPreset;
    const prevMuted = this.settings.muted;
    this.settings = { ...this.settings, ...partial };
    saveAudioSettings(this.settings);

    if (fromUserGesture) {
      this.userUnlocked = true;
    }

    if (!this.settings.muted && (fromUserGesture || this.userUnlocked)) {
      this.ensureContext();
    }

    this.applyGains();

    if (this.ctx && this.ctx.state === 'running') {
      if (this.settings.muted || this.settings.musicPreset === 'off' || this.paused) {
        this.stopMusicLoop();
      } else if (prevMuted || prevPreset !== this.settings.musicPreset || this.musicTimer === null) {
        this.startMusicLoop();
      }
    }
  }

  unlock(): void {
    this.userUnlocked = true;
    if (!this.settings.muted) {
      this.ensureContext();
      this.applyGains();
      if (this.settings.musicPreset !== 'off' && !this.paused) {
        this.startMusicLoop();
      }
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.applyGains();
    if (paused) {
      this.stopMusicLoop();
    } else if (!this.settings.muted && this.userUnlocked && this.settings.musicPreset !== 'off') {
      this.ensureContext();
      this.startMusicLoop();
    }
  }

  setIntensity(level: number): void {
    this.intensity = Math.max(0, Math.min(1, level));
    if (!this.ctx || !this.droneBedGain || !this.droneFilter) return;
    const now = this.ctx.currentTime;
    const targetBed = this.paused || this.settings.muted ? 0 : 0.012 + this.intensity * 0.025;
    this.droneBedGain.gain.setTargetAtTime(targetBed, now, 0.35);
    this.droneFilter.frequency.setTargetAtTime(140 + this.intensity * 260, now, 0.4);
  }

  destroy(): void {
    this.stopMusicLoop();
    if (this.droneOsc) {
      try {
        this.droneOsc.stop();
      } catch {
        // Ignore already stopped
      }
      this.droneOsc = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (!this.userUnlocked) return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.attack.value = 0.01;
      comp.release.value = 0.25;

      this.masterGain = ctx.createGain();
      this.musicGain = ctx.createGain();
      this.fireworksGain = ctx.createGain();
      this.sfxGain = ctx.createGain();

      // Gentle stereo-feeling echo bus for emotional piano & chimes
      this.delayNode = ctx.createDelay(1.2);
      this.delayNode.delayTime.value = 0.38;
      this.delayFeedback = ctx.createGain();
      this.delayFeedback.gain.value = 0.34;
      const delayFilter = ctx.createBiquadFilter();
      delayFilter.type = 'lowpass';
      delayFilter.frequency.value = 2100;
      this.delayNode.connect(delayFilter);
      delayFilter.connect(this.delayFeedback);
      this.delayFeedback.connect(this.delayNode);
      delayFilter.connect(this.musicGain);

      this.musicGain.connect(this.masterGain);
      this.fireworksGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.masterGain.connect(comp);
      comp.connect(ctx.destination);

      // 2-second white noise buffer shared across fireworks and wind whooshes
      const len = Math.floor(ctx.sampleRate * 2);
      this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Soft ambient drone movement bed
      const droneOsc = ctx.createOscillator();
      droneOsc.type = 'sawtooth';
      droneOsc.frequency.value = 55;
      const droneFilter = ctx.createBiquadFilter();
      droneFilter.type = 'lowpass';
      droneFilter.frequency.value = 180;
      droneFilter.Q.value = 1.2;
      const droneBedGain = ctx.createGain();
      droneBedGain.gain.value = 0;
      droneOsc.connect(droneFilter);
      droneFilter.connect(droneBedGain);
      droneBedGain.connect(this.sfxGain);
      droneOsc.start();
      this.droneOsc = droneOsc;
      this.droneFilter = droneFilter;
      this.droneBedGain = droneBedGain;

      // Start with smooth fade-in
      this.masterGain.gain.value = 0.0001;
      this.applyGains();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private applyGains(): void {
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.fireworksGain || !this.sfxGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const active = !this.settings.muted && !this.paused;
    this.masterGain.gain.setTargetAtTime(active ? this.settings.master * 0.72 : 0, now, 0.14);
    this.musicGain.gain.setTargetAtTime(
      this.settings.musicPreset === 'off' ? 0 : this.settings.music * 0.65,
      now,
      0.18
    );
    this.fireworksGain.gain.setTargetAtTime(this.settings.fireworks, now, 0.08);
    this.sfxGain.gain.setTargetAtTime(this.settings.sfx, now, 0.1);
  }

  private makePanner(ctx: AudioContext, dest: AudioNode, xNorm: number): AudioNode {
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, xNorm * 2 - 1));
      p.connect(dest);
      return p;
    }
    return dest;
  }

  // ---------- A. Background Music Scheduler ----------
  private startMusicLoop(): void {
    if (this.musicTimer !== null) return;
    if (this.settings.muted || this.settings.musicPreset === 'off' || this.paused) return;
    this.triggerMusicBar();
    this.musicTimer = window.setInterval(() => {
      if (this.settings.muted || this.settings.musicPreset === 'off' || this.paused) {
        this.stopMusicLoop();
        return;
      }
      this.triggerMusicBar();
    }, 4400);
  }

  private stopMusicLoop(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private triggerMusicBar(): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain || !this.delayNode || ctx.state !== 'running') return;
    const preset = this.settings.musicPreset;
    if (preset === 'off') return;

    const prog = CHORD_PROGRESSIONS[preset];
    const chord = prog[this.chordIndex % prog.length];
    this.chordIndex++;

    const now = ctx.currentTime;
    const barDur = 4.9;
    const swell = 0.6 + this.intensity * 0.65;

    // Deep cinematic sub bass
    const bass = ctx.createOscillator();
    bass.type = preset === 'triumphant' ? 'triangle' : 'sine';
    bass.frequency.setValueAtTime(chord[0] * 0.5, now);
    const bassG = ctx.createGain();
    bassG.gain.setValueAtTime(0.0001, now);
    bassG.gain.linearRampToValueAtTime(0.22 * swell, now + 0.9);
    bassG.gain.exponentialRampToValueAtTime(0.0008, now + barDur);
    bass.connect(bassG);
    bassG.connect(this.musicGain);
    bass.start(now);
    bass.stop(now + barDur + 0.1);

    // Warm atmospheric orchestral pad (slightly detuned voices)
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(preset === 'ethereal' ? 1400 : 880, now);
    padFilter.frequency.linearRampToValueAtTime(
      preset === 'triumphant' ? 1600 + this.intensity * 900 : 1200 + this.intensity * 700,
      now + barDur * 0.55
    );
    padFilter.connect(this.musicGain);

    for (let i = 1; i <= 3; i++) {
      const freq = chord[i];
      for (const detune of [-7, 7]) {
        const osc = ctx.createOscillator();
        osc.type = preset === 'triumphant' ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        osc.detune.value = detune;
        const g = ctx.createGain();
        const peak = (preset === 'triumphant' ? 0.036 : 0.048) * swell;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak, now + 1.4);
        g.gain.setValueAtTime(peak * 0.9, now + 3.0);
        g.gain.exponentialRampToValueAtTime(0.0005, now + barDur + 0.4);
        osc.connect(g);
        g.connect(padFilter);
        osc.start(now);
        osc.stop(now + barDur + 0.5);
      }
    }

    // Emotional piano / celesta melodic droplets
    const noteOffsets = preset === 'ethereal' ? [0.15, 0.95, 1.85, 2.75, 3.6] : [0.3, 1.65, 2.85];
    const noteChoices = [chord[3], chord[4], chord[5], chord[4] * 2];
    for (let i = 0; i < noteOffsets.length; i++) {
      const nt = now + noteOffsets[i];
      const nf = noteChoices[(i + this.chordIndex) % noteChoices.length];
      this.playPianoNote(nt, nf, (preset === 'ethereal' ? 0.065 : 0.08) * swell, 2.8);
    }
  }

  private playPianoNote(t0: number, freq: number, peak: number, dur: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain || !this.delayNode) return;

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, t0);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, t0);

    const overG = ctx.createGain();
    overG.gain.value = 0.18;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(peak, t0 + 0.025);
    env.gain.exponentialRampToValueAtTime(peak * 0.35, t0 + 0.35);
    env.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);

    osc1.connect(env);
    osc2.connect(overG);
    overG.connect(env);
    env.connect(this.musicGain);
    env.connect(this.delayNode);

    osc1.start(t0);
    osc2.start(t0);
    osc1.stop(t0 + dur + 0.1);
    osc2.stop(t0 + dur + 0.1);
  }

  // ---------- B. Drone Formation Effects ----------
  playTransitionWhoosh(duration = 2.2): void {
    if (this.settings.muted || this.paused) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain || !this.noiseBuffer || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.9;
    filter.frequency.setValueAtTime(220, now);
    filter.frequency.exponentialRampToValueAtTime(1400, now + duration * 0.45);
    filter.frequency.exponentialRampToValueAtTime(260, now + duration);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(0.085, now + duration * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0005, now + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    src.start(now, Math.random());
    src.stop(now + duration + 0.05);

    // Subtle futuristic harmonic shimmer glide
    const chime = ctx.createOscillator();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(220, now);
    chime.frequency.exponentialRampToValueAtTime(440, now + duration * 0.65);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.0004, now);
    cg.gain.linearRampToValueAtTime(0.025, now + duration * 0.3);
    cg.gain.exponentialRampToValueAtTime(0.0004, now + duration);
    chime.connect(cg);
    cg.connect(this.sfxGain);
    chime.start(now);
    chime.stop(now + duration + 0.05);
  }

  playFinaleChord(): void {
    if (this.settings.muted || this.paused) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.musicGain || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const notes = [130.81, 196.0, 261.63, 329.63, 392.0, 523.25, 659.25];
    notes.forEach((f, idx) => {
      this.playPianoNote(now + idx * 0.06, f, 0.075, 4.2);
    });
  }

  // ---------- C. Fireworks ----------
  playLaunch(xNorm: number, duration: number): void {
    if (this.settings.muted || this.paused) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.fireworksGain || !this.noiseBuffer || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const out = this.makePanner(ctx, this.fireworksGain, xNorm);

    if (Math.random() < 0.55) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const f0 = 700 + Math.random() * 300;
      const f1 = 1800 + Math.random() * 900;
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(f1, now + duration);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.035, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0008, now + duration);

      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(2500, now);
    filter.frequency.exponentialRampToValueAtTime(5000, now + duration);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.05, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(out);
    src.start(now, Math.random() * 1.5);
    src.stop(now + duration + 0.03);
  }

  playBurst(xNorm: number, yNorm: number, isWillow: boolean): void {
    if (this.settings.muted || this.paused) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.fireworksGain || !this.noiseBuffer || ctx.state !== 'running') return;

    const dist = Math.max(0, Math.min(1, Math.abs(xNorm - 0.5) * 0.9 + (1 - yNorm) * 0.5));
    const delay = 0.04 + dist * 0.18;
    const vol = 1.0 + (0.55 - 1.0) * dist;
    const t0 = ctx.currentTime + delay;
    const out = this.makePanner(ctx, this.fireworksGain, xNorm);

    // Deep boom thump 95 -> 38 Hz over 0.45s
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(95, t0);
    thump.frequency.exponentialRampToValueAtTime(38, t0 + 0.45);
    const thumpG = ctx.createGain();
    thumpG.gain.setValueAtTime(0.45 * vol, t0);
    thumpG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.45);
    thump.connect(thumpG);
    thumpG.connect(out);
    thump.start(t0);
    thump.stop(t0 + 0.48);

    // Low-pass noise rumble 1200 -> 160 Hz
    const rumbleDur = 1.2 + Math.random() * 0.8;
    const rumble = ctx.createBufferSource();
    rumble.buffer = this.noiseBuffer;
    const rFilter = ctx.createBiquadFilter();
    rFilter.type = 'lowpass';
    rFilter.frequency.setValueAtTime(1200, t0);
    rFilter.frequency.exponentialRampToValueAtTime(160, t0 + rumbleDur);
    const rGain = ctx.createGain();
    rGain.gain.setValueAtTime(0.32 * vol, t0);
    rGain.gain.exponentialRampToValueAtTime(0.001, t0 + rumbleDur);
    rumble.connect(rFilter);
    rFilter.connect(rGain);
    rGain.connect(out);
    rumble.start(t0, Math.random() * 0.5);
    rumble.stop(t0 + rumbleDur + 0.05);

    // Crisp crack
    const crack = ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const cFilter = ctx.createBiquadFilter();
    cFilter.type = 'highpass';
    cFilter.frequency.value = 1800;
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.28 * vol, t0);
    cGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);
    crack.connect(cFilter);
    cFilter.connect(cGain);
    cGain.connect(out);
    crack.start(t0, Math.random());
    crack.stop(t0 + 0.14);

    // Sparkling crackle tails
    if (isWillow || Math.random() < 0.35) {
      const count = 26 + Math.floor(Math.random() * 31);
      const startOffset = isWillow ? 1.4 : 0.8;
      for (let i = 0; i < count; i++) {
        const pt = t0 + startOffset + Math.random() * 1.1;
        const popDur = 0.012 + Math.random() * 0.02;
        const pop = ctx.createBufferSource();
        pop.buffer = this.noiseBuffer;
        const pFilter = ctx.createBiquadFilter();
        pFilter.type = 'highpass';
        pFilter.frequency.value = 2600 + Math.random() * 2400;
        const pGain = ctx.createGain();
        const peak = (0.045 + Math.random() * 0.055) * vol;
        pGain.gain.setValueAtTime(peak, pt);
        pGain.gain.exponentialRampToValueAtTime(0.001, pt + popDur);
        pop.connect(pFilter);
        pFilter.connect(pGain);
        pGain.connect(out);
        pop.start(pt, Math.random() * 1.8);
        pop.stop(pt + popDur + 0.01);
      }
    }
  }
}
