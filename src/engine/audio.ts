// Pure Web Audio API arcade sound synthesizer — zero external audio files, zero copyright risk.

export class ArcadeAudio {
  private ctx: AudioContext | null = null;
  public enabled = true;
  public volume = 0.28;

  private ensureContext(): AudioContext | null {
    if (!this.enabled || typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      this.ctx = new AudioCtor();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(freq: number, endFreq: number, durationSec: number, type: OscillatorType, gainScale = 1): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);
    gain.gain.setValueAtTime(Math.max(0.001, this.volume * gainScale), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec);
  }

  playHit(bullseye: boolean, multiplier: number, isJet: boolean): void {
    const pitchBoost = 1 + (multiplier - 1) * 0.08;
    if (isJet) {
      this.tone(660 * pitchBoost, 1320 * pitchBoost, 0.14, "triangle", 1.1);
      setTimeout(() => this.tone(990 * pitchBoost, 1560 * pitchBoost, 0.12, "sine", 0.8), 45);
      return;
    }
    if (bullseye) {
      this.tone(740 * pitchBoost, 1180 * pitchBoost, 0.11, "triangle", 1.0);
    } else {
      this.tone(520 * pitchBoost, 680 * pitchBoost, 0.08, "sine", 0.8);
    }
  }

  playMiss(): void {
    this.tone(210, 120, 0.09, "sawtooth", 0.45);
  }

  playDecoy(): void {
    this.tone(180, 72, 0.24, "sawtooth", 0.95);
    setTimeout(() => this.tone(130, 58, 0.2, "square", 0.65), 60);
  }

  playPhaseUp(): void {
    this.tone(440, 660, 0.12, "triangle", 0.85);
    setTimeout(() => this.tone(660, 990, 0.18, "triangle", 0.9), 90);
  }

  playFinish(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      setTimeout(() => this.tone(n, n * 1.01, 0.22, "triangle", 0.9), idx * 85);
    });
  }
}
