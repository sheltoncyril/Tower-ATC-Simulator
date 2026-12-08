import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without type declarations
import { releaseNotes } from '../scripts/release-notes.mjs';
import { VERSION, compatibleVersions, versionLabel } from '../src/version';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');

describe('versioning and releases', () => {
  it('package.json holds a semantic version', () => {
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('the changelog has notes for the current version (the release workflow publishes them)', () => {
    const notes = releaseNotes(changelog, pkg.version) as string | null;
    expect(notes).toBeTruthy();
    expect(notes).not.toContain('## [');
  });

  it('release notes stop at the next version heading', () => {
    const md = '# C\n\n## [Unreleased]\n\n## [1.1.0] - x\n\n- new\n\n## [1.0.0] - y\n\n- old\n';
    expect(releaseNotes(md, 'v1.1.0')).toBe('- new');
    expect(releaseNotes(md, '1.0.0')).toBe('- old');
    expect(releaseNotes(md, '2.0.0')).toBeNull();
  });

  it('the build injects the package version', () => {
    expect(VERSION).toBe(pkg.version);
    expect(versionLabel()).toBe(`v${pkg.version}`);
  });

  it('multiplayer peers are compatible on the same major.minor', () => {
    expect(compatibleVersions('0.1.0', '0.1.3')).toBe(true);
    expect(compatibleVersions('v0.1.0', '0.1.0')).toBe(true);
    expect(compatibleVersions('0.1.0', '0.2.0')).toBe(false);
    expect(compatibleVersions('1.0.0', '2.0.0')).toBe(false);
  });
});
