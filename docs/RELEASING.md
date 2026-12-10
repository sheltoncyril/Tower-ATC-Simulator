# Releasing

The game uses [semantic versions](https://semver.org/) in `package.json`, `vX.Y.Z` git tags on
`master`, and a GitHub Release for each tag. The version is built into the game (`src/version.ts`,
injected by `vite.config.ts`) and shown at the bottom of the menu with the commit, linking to the
releases page. Multiplayer guests are warned when the host runs a different MAJOR.MINOR.

| Bump | When |
| --- | --- |
| PATCH (0.1.**1**) | Fixes only. Host and guest still play together. |
| MINOR (0.**2**.0) | New features, rule changes, anything that changes the simulation or the network messages. |
| MAJOR (**1**.0.0) | Saved settings or multiplayer no longer compatible in a way players must notice. `1.0.0` marks the first version considered complete. |

## Steps

Every pull request with player-visible changes bumps the version:

1. Move the `## [Unreleased]` notes in `CHANGELOG.md` under a new `## [X.Y.Z] - YYYY-MM-DD` heading.
2. Set `"version"` in `package.json` (and the lock file) to `X.Y.Z`: `npm version X.Y.Z --no-git-tag-version`.
3. Merge that to `master` through a pull request as usual.

That is all: the **Release** workflow runs on every push to `master` and, when `package.json`'s version
has no `vX.Y.Z` tag yet, tags that commit and publishes the release. Pushes that keep the version do nothing.
It can still be run by hand (Actions > Release > Run workflow, with a tag) or by pushing a tag.

The **Release** workflow (`.github/workflows/release.yml`) then checks that the tag matches
`package.json`, runs lint, typecheck and tests, builds the one-file game, and publishes the release
with the changelog section as notes and `tower-atc-simulator-vX.Y.Z.html` attached. To redo a
release (for example after editing its notes), run the workflow by hand with the tag.

The live site (https://twr.h0ld.me, deployed by Cloudflare Workers Builds) always follows `master`; releases are the named, downloadable snapshots.

`tests/release.test.ts` fails if `package.json`'s version has no changelog section.
