import { pilotVoice, radioText, usableVoices } from './radio-voice';

/** The part of `speechSynthesis` that `Sound` uses (a fake in tests). */
export interface SpeechSynthesisLike {
  speak(u: SpeechSynthesisUtterance): void;
  cancel(): void;
  getVoices?(): SpeechSynthesisVoice[];
}

/** Who is talking, so each aircraft keeps its own voice and reads numbers the local way. */
export interface SpeakerInfo {
  callsign?: string;
  /** ICAO phraseology (flight numbers digit by digit); false for the FAA (group form). */
  icao?: boolean;
}

const defaultSynth = (): SpeechSynthesisLike | null => ('speechSynthesis' in globalThis ? (globalThis.speechSynthesis as SpeechSynthesisLike) : null);

/** `Sound.pilotVoice`: each aircraft gets its own voice. */
export const VARIED = '';
/** `Sound.pilotVoice`: the browser's default voice for every pilot. */
export const DEVICE_DEFAULT = '__default__';

/**
 * Firefox (and Firefox-based browsers such as Zen) hands speech to the operating system's own engine,
 * where the voices picked for variety gave a loud pop at the end of every call. There the default is
 * the device's default voice, driven the way it was before v0.14.0; elsewhere it is varied voices.
 */
export function defaultPilotVoice(ua: string = globalThis.navigator?.userAgent ?? ''): string {
  return /firefox\//i.test(ua) ? DEVICE_DEFAULT : VARIED;
}

/** Most pilot calls queued for speech at once. */
export const MAX_SPEECH_BACKLOG = 2;

/** Volume slider steps (0 to 1). */
export const VOLUME_STEP = 0.1;

/** Clamps a stored or typed volume to 0..1, rounded to whole per cent. */
export function clampVolume(v: unknown, fallback = 1): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
}

/**
 * Loudness for a slider position. Hearing is roughly logarithmic, so a straight line makes the top
 * half of the slider sound the same; squaring it spreads the change over the whole travel.
 */
export const loudness = (volume: number): number => clampVolume(volume) ** 2;

/** Tiny WebAudio sound effects and optional browser text-to-speech for pilot calls. */
export class Sound {
  private ctx: AudioContext | null = null;
  /** Every effect goes through this gain, so the volume slider changes them all at once. */
  private out: GainNode | null = null;
  /** Master mute: no effects and no pilot voices. */
  muted = false;
  voices = false;
  /**
   * Which voice pilots use: `VARIED` (each aircraft its own, picked from the device's best voices),
   * `DEVICE_DEFAULT` (the browser's default voice, as before v0.14.0), or one voice by name. Some voices
   * pop or click when they finish speaking, so the player can pick one that does not.
   */
  pilotVoice: string = defaultPilotVoice();
  private vol = 1;

  /** Master volume, 0 to 1 (the slider position). Pilot voices and effects follow it. */
  get volume(): number {
    return this.vol;
  }
  set volume(v: number) {
    this.vol = clampVolume(v, this.vol);
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(loudness(this.vol), this.ctx.currentTime, 0.02);
  }

  /** True when nothing would be heard (muted or turned right down). */
  get silent(): boolean {
    return this.muted || this.vol <= 0;
  }

  private ac(): AudioContext | null {
    if (this.silent) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
        this.out = this.ctx.createGain();
        this.out.gain.value = loudness(this.vol);
        this.out.connect(this.ctx.destination);
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  /** Where effects connect: the master volume. */
  private dest(ctx: AudioContext): AudioNode {
    return this.out ?? ctx.destination;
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
    o.connect(g).connect(this.dest(ctx));
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  call(): void {
    this.tone(880, 0, 0.08, 'sine', 0.03);
  }
  /**
   * The tick when a strip is picked or an instruction is sent. It was a 1200 Hz square wave, which carries
   * about ten times the energy of a noise burst at the same gain and was a loud click players heard
   * after every instruction. A short, soft sine now.
   */
  click(): void {
    this.tone(1000, 0, 0.03, 'sine', 0.004);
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

  /** Voices that failed (an online voice with no network): not picked again this visit. */
  private brokenVoices = new Set<string>();

  /**
   * Speaks a pilot call. The speech engine plays calls one after another, so at 2x to 8x, or after
   * a long MAYDAY / PAN PAN call, an unbounded queue would leave the voices minutes behind the
   * radio log. Keep at most `MAX_SPEECH_BACKLOG` calls queued: drop routine calls beyond that, and
   * let an urgent call cut the backlog so it is heard now.
   *
   * Each callsign keeps its own voice, pitch and pace (see radio-voice.ts), the text is read the way
   * it is said on the radio. Nothing is played around it: the squelch click and radio hiss that used
   * to frame each call were removed in v0.21.5 (players heard a loud pop at the end of every call).
   */
  say(text: string, urgent = false, synth: SpeechSynthesisLike | null = defaultSynth(), who: SpeakerInfo = {}): void {
    if (!this.voices || this.silent || !synth) return;
    this.speak(text, urgent, synth, who);
  }

  private speak(text: string, urgent: boolean, synth: SpeechSynthesisLike, who: SpeakerInfo): void {
    if (urgent && this.speaking > 0) this.cancelSpeech(synth);
    else if (this.speaking >= MAX_SPEECH_BACKLOG) return;
    const u = new SpeechSynthesisUtterance(radioText(text, { icao: !!who.icao, callsign: who.callsign }));
    const all = synth.getVoices?.() ?? [];
    const chosen = this.pilotVoice === VARIED ? undefined : this.pilotVoice === DEVICE_DEFAULT ? null : (all.find((v) => v.name === this.pilotVoice) ?? undefined);
    // A chosen voice (or the device default) still gets each aircraft's own pitch and pace.
    const p = pilotVoice(who.callsign ?? text, chosen === undefined ? usableVoices(all, this.brokenVoices) : chosen ? [chosen] : []);
    if (p.voice) {
      u.voice = p.voice as SpeechSynthesisVoice;
      u.lang = p.voice.lang;
    } else if (chosen !== null) u.lang = 'en-US';
    // A little life in every call: pace drifts a few per cent, and a pilot in trouble talks faster and higher.
    const jitter = 1 + (Math.random() - 0.5) * 0.06;
    u.rate = Math.round(p.rate * jitter * (urgent ? 1.05 : 1) * 100) / 100;
    // Leave the engine's own volume alone at full volume (as before v0.14.0); turn it down only when asked.
    const level = loudness(this.vol);
    if (level < 1) u.volume = level;
    u.pitch = Math.min(2, Math.round((p.pitch + (urgent ? 0.06 : 0)) * 100) / 100);
    this.speaking++;
    const gen = this.generation;
    u.onend = u.onerror = (e?: Event) => {
      if (e && (e as SpeechSynthesisErrorEvent).error && !/interrupted|canceled/.test((e as SpeechSynthesisErrorEvent).error) && p.voice) this.brokenVoices.add(p.voice.name);
      if (gen === this.generation) this.speaking = Math.max(0, this.speaking - 1);
    };
    synth.speak(u);
  }

  /** Plays two sample calls from different aircraft, even with pilot voices off (the settings preview). */
  preview(synth: SpeechSynthesisLike | null = defaultSynth()): void {
    if (!synth || this.silent) return;
    this.cancelSpeech(synth);
    this.speak('Southwest 1234, holding short runway 27, ready for departure.', false, synth, { callsign: 'SWA1234' });
    this.speak('Speedbird 256 heavy, cleared to land runway 27L.', false, synth, { callsign: 'BAW256', icao: true });
  }

  /** Stops speech and forgets the queue (leaving a shift). */
  hush(synth: SpeechSynthesisLike | null = defaultSynth()): void {
    this.cancelSpeech(synth);
  }
}
