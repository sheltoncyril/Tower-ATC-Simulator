import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMMAND_LABELS, type CommandKind, Game } from '../src/sim/game';
import { tutorialSteps } from '../src/sim/tutorial';
import { COMMAND_HELP, GLOSSARY, GUIDE_TABS, STATUS_CODES, commandTitle, decodeMetar, guideHtml } from '../src/ui/guide';
import { LEVELS } from './helpers';

describe("beginner's guide", () => {
  it('explains every instruction in plain words', () => {
    for (const k of Object.keys(COMMAND_LABELS) as CommandKind[]) {
      expect(COMMAND_HELP[k]?.length, k).toBeGreaterThan(30);
      expect(commandTitle(k)).toContain(COMMAND_LABELS[k]);
    }
  });

  it('explains every status word a strip or data tag can show', () => {
    // The literal words shortStatus and pushLabel return (template parts reduced to their fixed prefix).
    const src = readFileSync(join(__dirname, '..', 'src', 'ui', 'renderer.ts'), 'utf8');
    const body = src.slice(src.indexOf('function pushLabel'));
    const words = new Set<string>();
    for (const m of body.matchAll(/return\s+[`']([A-Z][A-Z /-]*[A-Z])/g)) words.add(m[1].trim());
    for (const m of body.matchAll(/\? [`']([A-Z][A-Z /-]*[A-Z])/g)) words.add(m[1].trim());
    expect(words.size).toBeGreaterThan(15);
    const codes = STATUS_CODES.map((s) => s.code);
    for (const w of words) expect(codes.some((c) => c === w || c.startsWith(`${w} `) || w.startsWith(c)), w).toBe(true);
  });

  it('decodes the METAR of every shift, group by group', () => {
    for (const level of LEVELS) {
      const g = new Game(level);
      for (const part of decodeMetar(g.metar)) expect(part.meaning, `${level.id}: ${part.code} in ${g.metar}`).not.toBe('');
    }
  });

  it('decodes low visibility, fractions, runway visual range, gusts and weather', () => {
    const us = decodeMetar('KSFO 081400Z VRB02KT 1 1/2SM R28L/2400FT -RA OVC004 M02/M03 A2992');
    expect(us.map((p) => p.code)).toEqual(['KSFO', '081400Z', 'VRB02KT', '1 1/2SM', 'R28L/2400FT', '-RA', 'OVC004', 'M02/M03', 'A2992']);
    expect(us[3].meaning).toContain('1.5 statute miles');
    expect(us[4].meaning).toContain('2400 feet');
    expect(us[5].meaning).toBe('Light rain.');
    expect(us[6].meaning).toContain('400 ft');
    expect(us[7].meaning).toContain('-2 °C');
    expect(us[7].meaning).toContain('fog or mist likely');
    const eu = decodeMetar('EGLL 081400Z 22018G32KT 0800 R27L/0550 +TSRA SCT040CB 14/12 Q1008');
    expect(eu[2].meaning).toContain('gusting to 32');
    expect(eu[2].meaning).toContain('south-west');
    expect(eu[3].meaning).toBe('Visibility 800 metres.');
    expect(eu[4].meaning).toContain('550 metres');
    expect(eu[5].meaning).toBe('Heavy thunderstorm with rain.');
    expect(eu[6].meaning).toContain('thunderstorm clouds');
    expect(eu[8].meaning).toContain('1008 hectopascals');
    for (const p of decodeMetar('OMDB 081400Z 00000KT 1/4SM BLSA NSC 38/05 Q1002')) expect(p.meaning, p.code).not.toBe('');
  });

  it('has every page, and uses the region’s instruction set', () => {
    const faa = guideHtml({ icao: false, arr: '27', dep: '27', metar: 'KSAN 081400Z 27008KT 10SM CLR 19/12 A2985' }, 'map');
    for (const t of GUIDE_TABS) expect(faa).toContain(`id="gp-${t.id}"`);
    expect(faa).toContain('aria-selected="true" tabindex="0" data-gtab="map"');
    expect(faa).toContain(COMMAND_LABELS.behind);
    expect(faa).not.toContain(COMMAND_LABELS.giveWay);
    expect(faa).toContain('Visibility 10 statute miles');
    const icao = guideHtml({ icao: true, arr: '27L', dep: '27R' });
    expect(icao).toContain(COMMAND_LABELS.giveWay);
    expect(icao).not.toContain(`<th scope="row">${COMMAND_LABELS.behind}</th>`);
    expect(GLOSSARY.length).toBeGreaterThan(25);
  });

  it('the tutorial links each reading step to a guide page that exists', () => {
    const ids = new Set(GUIDE_TABS.map((t) => t.id as string));
    for (const s of tutorialSteps()) if (s.guide) expect(ids.has(s.guide), s.guide).toBe(true);
  });
});
