import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sound, type SpeechSynthesisLike, clampVolume, loudness } from '../src/ui/audio';
import { digitByDigit, groupForm, pilotVoice, radioText, usableVoices, type VoiceLike } from '../src/ui/radio-voice';

describe('flight numbers are read the way pilots say them', () => {
  it('group form in the US (FAA JO 7110.65 2-4-20, examples in 2-4-17)', () => {
    expect(groupForm('52')).toBe('fifty-two');
    expect(groupForm('7')).toBe('seven');
    expect(groupForm('100')).toBe('one hundred');
    expect(groupForm('110')).toBe('one ten');
    expect(groupForm('877')).toBe('eight seventy-seven');
    expect(groupForm('405')).toBe('four zero five');
    expect(groupForm('1234')).toBe('twelve thirty-four');
    expect(groupForm('1200')).toBe('twelve hundred');
    expect(groupForm('3015')).toBe('thirty fifteen');
    expect(groupForm('1008')).toBe('ten zero eight');
    expect(groupForm('2000')).toBe('two thousand');
  });

  it('digit by digit under ICAO, with "niner"', () => {
    expect(digitByDigit('1972')).toBe('one niner seven two');
  });

  it('uses the right form for the airport', () => {
    expect(radioText('Cleared to land runway 27, Southwest 1234.', { icao: false, callsign: 'SWA1234' })).toBe(
      'Cleared to land runway two seven, Southwest twelve thirty-four.',
    );
    expect(radioText('Cleared to land runway 27L, Speedbird 256 heavy.', { icao: true, callsign: 'BAW256' })).toBe(
      'Cleared to land runway two seven left, Speedbird two five six heavy.',
    );
  });

  it('leaves a gate, a distance or a type with the same number alone', () => {
    expect(radioText('Qantas 6, 6 mile final runway 25L.', { icao: false, callsign: 'QFA6' })).toBe('Qantas six, 6 mile final runway two five left.');
    expect(radioText('Emirates 24, on the gate at Gate 24.', { icao: false, callsign: 'UAE24' })).toBe('Emirates twenty-four, on the gate at Gate 24.');
    expect(radioText('Giving way to the Airbus 321, Delta 321.', { icao: false, callsign: 'DAL321' })).toBe('Giving way to the Airbus three twenty-one, Delta three twenty-one.');
  });
});

describe('radio words', () => {
  const t = (s: string) => radioText(s, { icao: true });
  it('runways digit by digit with left, right and center', () => {
    expect(t('Cross runway 25C.')).toBe('Cross runway two five center.');
    expect(t('Clear of runway 09.')).toBe('Clear of runway zero niner.');
    expect(t('Unable the tailwind on 27, request runway 09.')).toBe('Unable the tailwind on two seven, request runway zero niner.');
  });

  it('taxiways and holding points in the spelling alphabet', () => {
    expect(t('Taxi to holding point runway 27L via B, E, C1, QNH 1005.')).toBe('Taxi to holding point runway two seven left via Bravo, Echo, Charlie one, QNH one zero zero five.');
    expect(t('Clear of runway 26L at HR.')).toBe('Clear of runway two six left at Hotel Romeo.');
    expect(t('Holding short at M19.')).toBe('Holding short at Mike one niner.');
  });

  it('gates and stands keep natural numbers, and words with accents are untouched', () => {
    expect(t('Taxi to Gate B15 via K12.')).toBe('Taxi to Gate Bravo fifteen via Kilo one two.');
    expect(t('Pushing back from Stand K02.')).toBe('Pushing back from Stand Kilo zero two.');
    expect(t('München Tower, established ILS runway 26R.')).toBe('München Tower, established ILS runway two six right.');
  });

  it('aircraft types and distress words', () => {
    expect(t('Behind the Boeing 737 and the CRJ 900.')).toBe('Behind the Boeing seven thirty-seven and the C R J nine hundred.');
    expect(t('PAN PAN, PAN PAN, PAN PAN, cleared for take-off')).toBe('pan-pan, pan-pan, pan-pan, cleared for takeoff');
  });
});

const v = (name: string, lang: string): VoiceLike => ({ name, lang });

describe('picking voices', () => {
  const desktop = [
    v('Albert', 'en-US'),
    v('Zarvox', 'en-US'),
    v('Alex', 'en-US'),
    v('Daniel', 'en-GB'),
    v('Karen', 'en-AU'),
    v('Rishi', 'en-IN'),
    v('Thomas', 'fr-FR'),
    v('Samantha', 'en-US'),
  ];

  it('drops novelty and non-English voices', () => {
    const names = usableVoices(desktop).map((x) => x.name);
    expect(names).not.toContain('Albert');
    expect(names).not.toContain('Zarvox');
    expect(names).not.toContain('Thomas');
    expect(names).toContain('Daniel');
  });

  it('prefers natural voices when the device has them', () => {
    const edge = [...desktop, v('Microsoft Aria Online (Natural) - English (United States)', 'en-US'), v('Microsoft Ryan Online (Natural) - English (United Kingdom)', 'en-GB')];
    expect(usableVoices(edge).every((x) => /Natural/.test(x.name))).toBe(true);
  });

  it('keeps robotic engines only as a last resort', () => {
    expect(usableVoices([v('eSpeak English', 'en'), v('Some Voice', 'en-US')]).map((x) => x.name)).toEqual(['Some Voice']);
    expect(usableVoices([v('eSpeak English', 'en')]).map((x) => x.name)).toEqual(['eSpeak English']);
  });

  it('skips voices that failed', () => {
    expect(usableVoices(desktop, new Set(['Daniel'])).map((x) => x.name)).not.toContain('Daniel');
  });

  it('gives each callsign the same voice, pitch and pace every time', () => {
    const pool = usableVoices(desktop);
    expect(pilotVoice('UAL1234', pool)).toEqual(pilotVoice('UAL1234', pool));
  });

  it('spreads aircraft over different voices and pitches', () => {
    const pool = usableVoices(desktop);
    const calls = ['UAL1', 'UAL22', 'DAL300', 'AAL4012', 'SWA877', 'JBU1073', 'SKW5558', 'ASA1162', 'DAL1659', 'UAL2238'].map((c) => pilotVoice(c, pool));
    expect(new Set(calls.map((c) => c.voice?.name)).size).toBeGreaterThan(1);
    expect(new Set(calls.map((c) => c.pitch)).size).toBeGreaterThan(5);
    for (const c of calls) {
      expect(c.pitch).toBeGreaterThanOrEqual(0.8);
      expect(c.pitch).toBeLessThanOrEqual(1.2);
      expect(c.rate).toBeGreaterThanOrEqual(0.93);
      expect(c.rate).toBeLessThanOrEqual(1.05);
    }
  });

  it('gives an airline an accent from home when the device has one', () => {
    const pool = usableVoices(desktop);
    expect(pilotVoice('BAW256', pool).voice?.lang).toBe('en-GB');
    expect(pilotVoice('QFA11', pool).voice?.lang).toBe('en-AU');
    expect(pilotVoice('AIC763', pool).voice?.lang).toBe('en-IN');
    expect(pilotVoice('SWA4580', pool).voice?.lang).toBe('en-US');
    // No Irish voice on this device: Shamrock falls back to a British one.
    expect(pilotVoice('EIN399', pool).voice?.lang).toBe('en-GB');
  });

  it('still speaks with no voice list (the engine default)', () => {
    expect(pilotVoice('UAL1', []).voice).toBeNull();
  });
});

describe('Sound.say', () => {
  class FakeUtterance {
    voice: VoiceLike | null = null;
    lang = '';
    rate = 1;
    pitch = 1;
    volume = 1;
    onstart: (() => void) | null = null;
    onend: (() => void) | null = null;
    onerror: ((e?: unknown) => void) | null = null;
    constructor(public text: string) {}
  }
  let queue: FakeUtterance[] = [];
  const voices = [v('Daniel', 'en-GB'), v('Alex', 'en-US'), v('Samantha', 'en-US')];
  const synth: SpeechSynthesisLike = {
    speak: (u) => queue.push(u as unknown as FakeUtterance),
    cancel: () => {
      queue = [];
    },
    getVoices: () => voices as SpeechSynthesisVoice[],
  };
  beforeEach(() => {
    queue = [];
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reads the call the radio way in the aircraft’s own voice', () => {
    const s = new Sound();
    s.voices = true;
    s.say('Cleared to land runway 27L, Speedbird 256.', false, synth, { callsign: 'BAW256', icao: true });
    expect(queue[0].text).toBe('Cleared to land runway two seven left, Speedbird two five six.');
    expect(queue[0].voice?.name).toBe('Daniel');
    expect(queue[0].lang).toBe('en-GB');
  });

  it('does not pick a voice again after it failed', () => {
    const s = new Sound();
    s.voices = true;
    s.say('one', false, synth, { callsign: 'BAW256', icao: true });
    queue[0].onerror?.({ error: 'network' });
    s.say('two', false, synth, { callsign: 'BAW256', icao: true });
    expect(queue[1].voice?.name).not.toBe('Daniel');
  });

  it('the settings sample plays even with pilot voices off', () => {
    const s = new Sound();
    s.preview(synth);
    expect(queue.length).toBe(2);
    expect(queue[0].voice?.name).not.toBe(queue[1].voice?.name);
  });

  it('pilot voices follow the volume slider', () => {
    const s = new Sound();
    s.voices = true;
    s.volume = 0.5;
    s.say('one', false, synth, { callsign: 'BAW256' });
    expect(queue[0].volume).toBeCloseTo(0.25);
  });

  it('nothing is spoken when muted or turned right down', () => {
    const s = new Sound();
    s.voices = true;
    s.muted = true;
    s.say('one', false, synth, { callsign: 'BAW256' });
    s.preview(synth);
    s.muted = false;
    s.volume = 0;
    s.say('two', false, synth, { callsign: 'BAW256' });
    expect(queue.length).toBe(0);
    expect(s.silent).toBe(true);
  });
});

describe('volume', () => {
  it('keeps stored values in range and falls back on junk', () => {
    expect(clampVolume(1.7)).toBe(1);
    expect(clampVolume(-0.2)).toBe(0);
    expect(clampVolume(0.333)).toBe(0.33);
    expect(clampVolume('loud', 0.8)).toBe(0.8);
    expect(clampVolume(undefined)).toBe(1);
    expect(clampVolume(Number.NaN, 0.6)).toBe(0.6);
  });

  it('a step down in volume sounds like a step at both ends of the slider', () => {
    expect(loudness(1)).toBe(1);
    expect(loudness(0)).toBe(0);
    expect(loudness(0.5)).toBeCloseTo(0.25);
  });

  it('steps by tenths and stops at the ends', () => {
    const s = new Sound();
    for (let i = 0; i < 15; i++) s.volume = s.volume + 0.1;
    expect(s.volume).toBe(1);
    for (let i = 0; i < 15; i++) s.volume = s.volume - 0.1;
    expect(s.volume).toBe(0);
  });
});

describe('pilot voice default', () => {
  it('uses the device default voice in Firefox-based browsers and varied voices elsewhere', async () => {
    const { defaultPilotVoice, DEVICE_DEFAULT, VARIED } = await import('../src/ui/audio');
    expect(defaultPilotVoice('Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0')).toBe(DEVICE_DEFAULT);
    expect(defaultPilotVoice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe(VARIED);
  });
});
