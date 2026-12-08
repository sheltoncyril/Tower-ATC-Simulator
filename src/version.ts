/**
 * Game version, injected at build time by vite.config.ts from package.json (semver) and the git
 * commit. Releases are tagged vX.Y.Z on master; see docs/RELEASING.md.
 */
declare const __APP_VERSION__: string | undefined;
declare const __APP_COMMIT__: string | undefined;

export const VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0-dev';
export const COMMIT: string = typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__ : '';

/** "v0.2.0" or "v0.2.0 (abc1234)". */
export function versionLabel(withCommit = false): string {
  return `v${VERSION}${withCommit && COMMIT ? ` (${COMMIT})` : ''}`;
}

/** Same major.minor: the simulation and network protocol are compatible. */
export function compatibleVersions(a: string, b: string): boolean {
  const mm = (v: string) => v.replace(/^v/, '').split('.').slice(0, 2).join('.');
  return mm(a) === mm(b);
}
