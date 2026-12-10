import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/sim/game';
import { LEVELS } from '../src/sim/levels';
import { MAX_SPEECH_BACKLOG, Sound } from '../src/ui/audio';

// Regressions for "extreme lag during a PAN PAN emergency".

describe('dialogs over the live map', () => {
  const STYLES = join(__dirname, '..', 'src', 'styles');
  const css = readdirSync(STYLES)
    .filter((f) => f.endsWith('.css'))
    .map((f) => readFileSync(join(STYLES, f), 'utf8'))
    .join('\n');

  it('the in-game overlay has no backdrop blur (a blur over a canvas redrawn every frame halves the frame rate)', () => {
    const rules = [...css.matchAll(/(^|\})\s*([^{}]*\.overlay\b[^{}]*)\{([^}]*)\}/g)].filter((m) => !/mp-dialog|data-style/.test(m[2]));
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) {
      const value = r[3].match(/backdrop-filter\s*:\s*([^;]*)/)?.[1].trim();
      if (value !== undefined) expect(value).toBe('none');
    }
  });
});

describe('pilot voices keep up with the radio', () => {
  class FakeUtterance {
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    rate = 1;
    pitch = 1;
    constructor(readonly text: string) {}
  }
  let queue: FakeUtterance[];
  const synth = {
    speak: (u: SpeechSynthesisUtterance) => queue.push(u as unknown as FakeUtterance),
    cancel: () => {
      queue = [];
    },
  };
  beforeEach(() => {
    queue = [];
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  });
  afterEach(() => vi.unstubAllGlobals());

  const voiced = () => {
    const s = new Sound();
    s.voices = true;
    return s;
  };

  it('drops routine calls once the backlog is full instead of falling minutes behind', () => {
    const s = voiced();
    for (let i = 0; i < 20; i++) s.say(`call ${i}`, false, synth);
    expect(queue.length).toBe(MAX_SPEECH_BACKLOG);
    // As calls finish, new ones are spoken again.
    queue.shift()!.onend!();
    s.say('next', false, synth);
    expect(queue.map((u) => u.text)).toContain('next');
  });

  it('a MAYDAY / PAN PAN call cuts the backlog and is heard at once', () => {
    const s = voiced();
    for (let i = 0; i < 5; i++) s.say(`call ${i}`, false, synth);
    s.say('PAN PAN, PAN PAN, PAN PAN', true, synth);
    expect(queue.map((u) => u.text)).toEqual(['pan-pan, pan-pan, pan-pan']);
  });

  it('an urgent call cuts in even behind a single unfinished call', () => {
    const s = voiced();
    s.say('long routine call', false, synth);
    s.say('MAYDAY', true, synth);
    expect(queue.map((u) => u.text)).toEqual(['MAYDAY']);
  });

  it('late end events from cancelled calls do not free room in the new queue', () => {
    const s = voiced();
    s.say('a', false, synth);
    s.say('b', false, synth);
    const [a, b] = queue;
    s.say('PAN PAN', true, synth);
    a.onend!();
    b.onerror!();
    s.say('c', false, synth);
    s.say('d', false, synth);
    expect(queue.map((u) => u.text)).toEqual(['pan-pan', 'c']);
  });

  it('says nothing with voices off', () => {
    const s = new Sound();
    s.say('hello', true, synth);
    expect(queue).toEqual([]);
  });
});

describe('emergencies stay cheap to simulate', () => {
  it('a shift with a medical and a fuel emergency runs far faster than real time', () => {
    const g = new Game(LEVELS.find((l) => l.id === 'san-marine')!);
    g.spawnArrival({ emergency: 'medical', dist: 20000 });
    const t0 = performance.now();
    for (let i = 0; i < 60 * 120 && !g.over; i++) g.step(1 / 60);
    const ms = performance.now() - t0;
    // Two minutes of sim at 60 steps a second; budget 2 ms a step even on a slow CI runner.
    expect(ms / (60 * 120)).toBeLessThan(2);
  });
});
