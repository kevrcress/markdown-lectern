# Markdown Lectern

## Versioning

Every pull request that changes the app needs a new version and a release note. CI's **Version** check fails without them.

- Run `npm run version:bump -- patch|minor|major` once per pull request: `patch` for fixes, `minor` for new features, `major` for breaking changes.
- Fill in the new entry at the top of `RELEASE_NOTES` in `src/renderer/release-notes.ts`: one line per change, in plain words for people using the app, not developers.
- `npm run version:check` runs the same check as CI. Changes to only tests, docs, fixtures, CI or scripts need no bump.

See README > Versioning.
