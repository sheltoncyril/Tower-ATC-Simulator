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

  say(text: string): void {
    if (!this.voices || this.muted || !('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.15;
    u.pitch = 0.9 + Math.random() * 0.3;
    window.speechSynthesis.speak(u);
  }
}
