/** The part of `speechSynthesis` that `Sound` uses (a fake in tests). */
export interface SpeechSynthesisLike {
  speak(u: SpeechSynthesisUtterance): void;
  cancel(): void;
}

/** Most pilot calls queued for speech at once. */
export const MAX_SPEECH_BACKLOG = 2;

/** Tiny WebAudio sound effects and optional browser text-to-speech for pilot calls. */
export class Sound {
  private ctx: AudioContext | null = null;
  muted = false;
  voices = false;

  private ac(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.05): void {
    const ctx = this.ac();
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    const t0 = ctx.currentTime + start;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  call(): void {
    this.tone(880, 0, 0.08, 'sine', 0.03);
  }
  click(): void {
    this.tone(1200, 0, 0.04, 'square', 0.015);
  }
  good(): void {
    this.tone(660, 0, 0.1, 'sine', 0.04);
    this.tone(990, 0.08, 0.14, 'sine', 0.04);
  }
  bad(): void {
    this.tone(220, 0, 0.25, 'sawtooth', 0.04);
  }
  emergency(): void {
    for (let i = 0; i < 3; i++) {
      this.tone(950, i * 0.3, 0.14, 'square', 0.035);
      this.tone(700, i * 0.3 + 0.15, 0.14, 'square', 0.035);
    }
  }
  crash(): void {
    this.tone(120, 0, 1.2, 'sawtooth', 0.08);
    this.tone(90, 0.1, 1.4, 'square', 0.05);
  }

  /** Utterances handed to the speech engine that have not finished yet. */
  private speaking = 0;
  /** Bumped on every cancel, so late end events from cancelled calls do not count. */
  private generation = 0;

  private cancelSpeech(synth: SpeechSynthesisLike | null): void {
    this.generation++;
    this.speaking = 0;
    synth?.cancel();
  }

  /**
   * Speaks a pilot call. The speech engine plays calls one after another, so at 2x to 8x, or after
   * a long MAYDAY / PAN PAN call, an unbounded queue would leave the voices minutes behind the
   * radio log. Keep at most `MAX_SPEECH_BACKLOG` calls queued: drop routine calls beyond that, and
   * let an urgent call cut the backlog so it is heard now.
   */
  say(text: string, urgent = false, synth: SpeechSynthesisLike | null = 'speechSynthesis' in globalThis ? (globalThis.speechSynthesis as SpeechSynthesisLike) : null): void {
    if (!this.voices || this.muted || !synth) return;
    if (urgent && this.speaking > 0) this.cancelSpeech(synth);
    else if (this.speaking >= MAX_SPEECH_BACKLOG) return;
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.15;
    u.pitch = 0.9 + Math.random() * 0.3;
    this.speaking++;
    const gen = this.generation;
    u.onend = u.onerror = () => {
      if (gen === this.generation) this.speaking = Math.max(0, this.speaking - 1);
    };
    synth.speak(u);
  }

  /** Stops speech and forgets the queue (leaving a shift). */
  hush(synth: SpeechSynthesisLike | null = 'speechSynthesis' in globalThis ? (globalThis.speechSynthesis as SpeechSynthesisLike) : null): void {
    this.cancelSpeech(synth);
  }
}
