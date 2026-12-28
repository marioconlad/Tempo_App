// Tempo UI sounds: a soft wooden "toc" (like a bamboo knock), made with the Web Audio API.
// No sound files needed. Each sound is built from a short knock: a woody tone that drops in pitch
// plus a tiny click of filtered noise for the "attack" of the stick.

class SoundManager {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;

  private initCtx() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private noiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (!this.noise) {
      const len = Math.floor(this.ctx.sampleRate * 0.03);
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    return this.noise;
  }

  /** One wooden knock. pitch ~ 600-1400 Hz, volume 0-1. */
  private toc(start: number, pitch: number, volume: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const out = ctx.createGain();
    out.gain.value = volume;
    out.connect(ctx.destination);

    // Body: hollow wooden tone, falls slightly in pitch, dies in ~90 ms
    [
      { f: pitch, type: 'sine' as OscillatorType, g: 0.55, d: 0.09 },
      { f: pitch * 2.76, type: 'sine' as OscillatorType, g: 0.18, d: 0.04 }, // inharmonic overtone = "wood"
    ].forEach(({ f, type, g, d }) => {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f * 1.08, start);
      osc.frequency.exponentialRampToValueAtTime(f, start + 0.02);
      env.gain.setValueAtTime(0.0001, start);
      env.gain.exponentialRampToValueAtTime(g, start + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, start + d);
      osc.connect(env);
      env.connect(out);
      osc.start(start);
      osc.stop(start + d + 0.02);
    });

    // Attack: a very short filtered click
    const buf = this.noiseBuffer();
    if (buf) {
      const src = ctx.createBufferSource();
      const bp = ctx.createBiquadFilter();
      const env = ctx.createGain();
      src.buffer = buf;
      bp.type = 'bandpass';
      bp.frequency.value = pitch * 3;
      bp.Q.value = 1.2;
      env.gain.setValueAtTime(0.25, start);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 0.015);
      src.connect(bp);
      bp.connect(env);
      env.connect(out);
      src.start(start);
      src.stop(start + 0.03);
    }
  }

  // Task ticked off: a single soft toc
  playCheck() {
    try {
      this.initCtx();
      if (!this.ctx) return;
      this.toc(this.ctx.currentTime, 880, 0.35);
    } catch {
      // Audio might be blocked by autoplay policy
    }
  }

  // Milestone / import done: toc-toc, second one a little higher
  playCelebration() {
    try {
      this.initCtx();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      this.toc(now, 784, 0.3);
      this.toc(now + 0.11, 1047, 0.3);
    } catch {
      // Audio blocked or unavailable
    }
  }

  // Notification: bamboo-style double knock, high then low
  playNotification() {
    try {
      this.initCtx();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      this.toc(now, 1175, 0.35);
      this.toc(now + 0.13, 880, 0.35);
    } catch {
      // Ignore
    }
  }
}

export const sounds = new SoundManager();
