import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guards for the UI design system in src/styles: colours and sizes come from
// tokens.css, every token used exists, and the UI uses icons rather than emoji.
const STYLES = join(__dirname, '..', 'src', 'styles');
const files = readdirSync(STYLES).filter((f) => f.endsWith('.css'));
const read = (f: string) => readFileSync(f, 'utf8');
const tokens = read(join(STYLES, 'tokens.css'));
const defined = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
const app = read(join(__dirname, '..', 'src', 'ui', 'app.ts'));

describe('design system', () => {
  it('style.css imports every stylesheet, tokens first', () => {
    const entry = read(join(__dirname, '..', 'src', 'style.css'));
    const imports = [...entry.matchAll(/@import '\.\/styles\/([\w-]+\.css)'/g)].map((m) => m[1]);
    expect(imports[0]).toBe('tokens.css');
    expect([...imports].sort()).toEqual([...files].sort());
  });

  // Token files: the default tokens and the optional 8-bit style's token overrides.
  it.each(files.filter((f) => !['tokens.css', 'pixel.css'].includes(f)))('%s uses tokens, not raw hex colours', (f) => {
    const hex = read(join(STYLES, f)).match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
    expect(hex).toEqual([]);
  });

  it('every custom property used is defined (no typos)', () => {
    // Properties set locally on a component, e.g. a strip's --kind or a command's --intent.
    const local = new Set<string>();
    for (const f of files) for (const m of read(join(STYLES, f)).matchAll(/(--[\w-]+)\s*:/g)) local.add(m[1]);
    const used = new Set<string>();
    for (const src of [...files.map((f) => read(join(STYLES, f))), app, read(join(__dirname, '..', 'src', 'ui', 'guide.ts'))]) for (const m of src.matchAll(/var\((--[\w-]+)/g)) used.add(m[1]);
    const missing = [...used].filter((v) => !defined.has(v) && !local.has(v));
    expect(missing).toEqual([]);
  });

  it('the palette has no purple, indigo or violet', () => {
    const hues: string[] = [];
    const css = [...files.map((f) => read(join(STYLES, f))), read(join(__dirname, '..', 'src', 'ui', 'renderer.ts')), read(join(__dirname, '..', 'src', 'ui', 'guide.ts'))].join('\n');
    const rgbs = [
      ...[...css.matchAll(/#([0-9a-fA-F]{6})\b/g)].map((m) => [0, 2, 4].map((i) => Number.parseInt(m[1].slice(i, i + 2), 16))),
      ...[...css.matchAll(/rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/g)].map((m) => [m[1], m[2], m[3]].map(Number)),
    ];
    for (const [r, g, b] of rgbs) {
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max ? (max - min) / max : 0;
      if (sat < 0.25 || max === min) continue;
      const h = max === r ? ((g - b) / (max - min)) * 60 : max === g ? (2 + (b - r) / (max - min)) * 60 : (4 + (r - g) / (max - min)) * 60;
      const hue = (h + 360) % 360;
      if (hue >= 245 && hue <= 330) hues.push(`rgb(${r} ${g} ${b})`);
    }
    expect(hues).toEqual([]);
  });

  it('every text colour meets WCAG AA contrast (4.5:1) on every surface, in both display styles', () => {
    const lum = (hex: string) => {
      const c = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const ratio = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    const tokensOf = (css: string) => Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [m[1], m[2]]));
    const modern = tokensOf(tokens);
    const pixel = { ...modern, ...tokensOf(read(join(STYLES, 'pixel.css'))) };
    const fails: string[] = [];
    for (const [name, t] of Object.entries({ modern, pixel })) {
      for (const fg of ['--text-1', '--text-2', '--text-3', '--arr', '--dep', '--em', '--ok', '--warn', '--info']) {
        for (const bg of ['--surface-0', '--surface-1', '--surface-2', '--surface-3']) {
          const r = ratio(t[fg], t[bg]);
          if (r < 4.5) fails.push(`${name}: ${fg} on ${bg} = ${r.toFixed(2)}`);
        }
      }
    }
    expect(fails).toEqual([]);
  });

  it('the UI uses SVG icons, not emoji', () => {
    expect(app.match(/\p{Extended_Pictographic}/gu) ?? []).toEqual([]);
  });
});
