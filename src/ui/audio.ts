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

/** Most pilot calls queued for speech at once. */
export const MAX_SPEECH_BACKLOG = 2;

/**
 * Peak level of the squelch click at either end of a pilot call, before the volume slider. Barely there
 * under the voice: 0.06 and then 0.015 were still too loud against browser speech.
 */
export const SQUELCH_GAIN = 0.0015;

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
   * about ten times the energy of the radio squelch at the same gain and was the loud click players heard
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
   * it is said on the radio, and the call is framed by a squelch click and a faint radio hiss.
   */
  say(text: string, urgent = false, synth: SpeechSynthesisLike | null = defaultSynth(), who: SpeakerInfo = {}): void {
    if (!this.voices || this.silent || !synth) return;
    this.speak(text, urgent, synth, who);
  }

  private speak(text: string, urgent: boolean, synth: SpeechSynthesisLike, who: SpeakerInfo): void {
    if (urgent && this.speaking > 0) this.cancelSpeech(synth);
    else if (this.speaking >= MAX_SPEECH_BACKLOG) return;
    const u = new SpeechSynthesisUtterance(radioText(text, { icao: !!who.icao, callsign: who.callsign }));
    const voices = usableVoices(synth.getVoices?.() ?? [], this.brokenVoices);
    const p = pilotVoice(who.callsign ?? text, voices);
    if (p.voice) {
      u.voice = p.voice as SpeechSynthesisVoice;
      u.lang = p.voice.lang;
    } else u.lang = 'en-US';
    // A little life in every call: pace drifts a few per cent, and a pilot in trouble talks faster and higher.
    const jitter = 1 + (Math.random() - 0.5) * 0.06;
    u.rate = Math.round(p.rate * jitter * (urgent ? 1.05 : 1) * 100) / 100;
    u.volume = loudness(this.vol);
    u.pitch = Math.min(2, Math.round((p.pitch + (urgent ? 0.06 : 0)) * 100) / 100);
    this.speaking++;
    const gen = this.generation;
    let keyed = false;
    u.onstart = () => {
      keyed = true;
      this.keyMic();
    };
    u.onend = u.onerror = (e?: Event) => {
      if (keyed) this.unkeyMic();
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

  /** White noise for the radio hiss and squelch, made once. */
  private noise: AudioBuffer | null = null;
  /** The hiss under a call while the pilot is transmitting. */
  private bed: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

  private noiseBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.noise) {
      const len = Math.floor(ctx.sampleRate * 1.5);
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return this.noise;
  }

  /** A burst of band-limited static (the squelch opening or closing). */
  private burst(ctx: AudioContext, dur: number, gain: number, freq: number): void {
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = 0.8;
    const g = ctx.createGain();
    const t0 = ctx.currentTime;
    // A few milliseconds of fade-in so the burst has no hard edge, which the ear hears as a loud pop.
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(this.dest(ctx));
    src.start(t0, Math.random());
    src.stop(t0 + dur + 0.02);
  }

  /** The pilot presses the transmit switch: a click and a faint hiss under the voice. */
  private keyMic(): void {
    const ctx = this.ac();
    if (!ctx) return;
    this.burst(ctx, 0.04, SQUELCH_GAIN * 0.8, 2500);
    this.stopBed(ctx);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx);
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    f.Q.value = 0.6;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.012, ctx.currentTime + 0.04);
    src.connect(f).connect(gain).connect(this.dest(ctx));
    src.start();
    this.bed = { src, gain };
  }

  private stopBed(ctx: AudioContext): void {
    if (!this.bed) return;
    const { src, gain } = this.bed;
    gain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
    src.stop(ctx.currentTime + 0.1);
    this.bed = null;
  }

  /** The pilot lets go of the switch: the hiss stops with a short squelch tail. */
  private unkeyMic(): void {
    const ctx = this.ac();
    if (!ctx) return;
    this.stopBed(ctx);
    this.burst(ctx, 0.08, SQUELCH_GAIN, 1400);
  }

  /** Stops speech and forgets the queue (leaving a shift). */
  hush(synth: SpeechSynthesisLike | null = defaultSynth()): void {
    this.cancelSpeech(synth);
    if (this.ctx) this.stopBed(this.ctx);
  }
}
