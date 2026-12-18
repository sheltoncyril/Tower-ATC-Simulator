// Turns soak results (tests/soak/soak.soak.ts, one JSON line per shift) into a Markdown report.
// Usage: node scripts/soak-report.mjs [results.jsonl] [report.md]. Exit code 1 if any shift was not won.
import { readFileSync, writeFileSync } from 'node:fs';

const file = process.argv[2] ?? 'soak-results/results.jsonl';
const out = process.argv[3] ?? 'soak-results/report.md';
const rows = readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const levels = new Map();
for (const r of rows) {
  if (!levels.has(r.level)) levels.set(r.level, []);
  levels.get(r.level).push(r);
}
const avg = (rs, f) => Math.round(rs.reduce((a, r) => a + f(r), 0) / rs.length);
const lines = [];
const won = rows.filter((r) => r.outcome === 'won').length;
lines.push(`# Soak report`, '', `${won} of ${rows.length} shifts won (${levels.size} levels).`, '');
lines.push('| Level | Won | Stars (3/2/1/0) | Avg score | Avg penalties | Avg delay | Avg length |', '| --- | --- | --- | --- | --- | --- | --- |');
for (const [id, rs] of levels) {
  const w = rs.filter((r) => r.outcome === 'won');
  const stars = [3, 2, 1, 0].map((s) => w.filter((r) => r.stars === s).length).join('/');
  lines.push(`| ${id} | ${w.length}/${rs.length} | ${stars} | ${avg(rs, (r) => r.score)} / ${rs[0].maxScore} | ${avg(rs, (r) => r.penaltyPoints)} | ${avg(rs, (r) => r.delayPoints)} | ${Math.round(avg(rs, (r) => r.t) / 60)} min |`);
}
const pens = {};
for (const r of rows) for (const [k, v] of Object.entries(r.penalties)) pens[k] = (pens[k] ?? 0) + v;
const penList = Object.entries(pens).sort((a, b) => b[1] - a[1]);
lines.push('', '## Penalties', '', penList.length ? penList.map(([k, v]) => `- ${k}: ${v}`).join('\n') : 'None.');
const examples = rows.flatMap((r) => r.penaltyLog.map((p) => `- ${r.level} seed ${r.seed}, ${p}`));
if (examples.length) lines.push('', '<details><summary>Every penalty</summary>', '', ...examples.slice(0, 200), '', '</details>');
const failed = rows.filter((r) => r.outcome !== 'won');
lines.push('', '## Shifts not won', '');
if (!failed.length) lines.push('None.');
for (const r of failed) {
  lines.push(`- **${r.level}**, seed ${r.seed}: ${r.outcome === 'over' ? `${r.reason}. ${r.detail}` : `never ended (${r.completed}/${r.goal} flights after ${Math.round(r.t / 60)} min)`}`);
  for (const s of r.stuck ?? []) lines.push(`  - ${s}`);
  lines.push(`  - Replay: \`LEVEL=${r.level} SEED=${r.seed} npx vitest run -c tests/soak/vitest.config.ts watch\``);
}
const radio = [...new Set(rows.flatMap((r) => r.radioErrors))];
lines.push('', '## Radio', '', radio.length ? radio.map((e) => `- ${e}`).join('\n') : 'Every transmission was understood as meant.');
const text = `${lines.join('\n')}\n`;
writeFileSync(out, text);
console.log(text);
process.exit(failed.length || radio.length ? 1 : 0);
