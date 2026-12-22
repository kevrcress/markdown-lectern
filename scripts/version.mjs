/*
 * Versioning helpers. Every change that ships in the app gets a new version and a release-notes entry, so the
 * start screen's "What's new" panel can tell people what changed. See README > Versioning.
 *
 *   npm run version:bump -- patch|minor|major
 *       Raise the version in package.json and package-lock.json and add an empty entry for it at the top of
 *       src/renderer/release-notes.ts. Fill in its `changes`: `npm test` fails while the list is empty.
 *
 *   npm run version:check [-- <base>]
 *       Fail when this branch changes the app (compared with <base>, default origin/main) without raising the
 *       version, or when the newest release-notes entry is not for the current version. CI runs it on every
 *       pull request.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOTES = 'src/renderer/release-notes.ts';
const LIST_START = 'export const RELEASE_NOTES: readonly ReleaseNote[] = [\n';

/** Files that end up in the built app. Tests, docs, fixtures, CI and scripts do not need a new version. */
export function shipsInApp(file) {
  if (/\.test\.ts$|__snapshots__\//.test(file)) return false;
  return (
    /^src\//.test(file) ||
    /^packages\/[^/]+\/src\//.test(file) ||
    /^build\//.test(file) ||
    /^(index\.html|forge\.config\.mts|vite\.[a-z]+\.config\.mts|svelte\.config\.mjs|package\.json|package-lock\.json)$/.test(
      file,
    ) ||
    /^packages\/[^/]+\/package\.json$/.test(file)
  );
}

/** -1, 0 or 1. Versions are MAJOR.MINOR.PATCH; anything after the patch number (a pre-release tag) is ignored. */
export function compareVersions(a, b) {
  const parts = (v) => v.split(/[-+]/)[0].split('.').map(Number);
  const [pa, pb] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return Math.sign(d);
  }
  return 0;
}

export function nextVersion(version, kind) {
  const [major, minor, patch] = version.split(/[-+]/)[0].split('.').map(Number);
  if (kind === 'major') return `${major + 1}.0.0`;
  if (kind === 'minor') return `${major}.${minor + 1}.0`;
  if (kind === 'patch') return `${major}.${minor}.${patch + 1}`;
  throw new Error(`Unknown bump "${kind}": use patch, minor or major.`);
}

/** The version of the newest entry in the release notes source. */
export function newestNotesVersion(source) {
  const at = source.indexOf(LIST_START);
  if (at < 0) return null;
  return /version:\s*'([^']+)'/.exec(source.slice(at))?.[1] ?? null;
}

function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

function bump(kind) {
  const pkg = JSON.parse(read('package.json'));
  const version = nextVersion(pkg.version, kind);
  pkg.version = version;
  writeFileSync(path.join(ROOT, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  const lock = JSON.parse(read('package-lock.json'));
  lock.version = version;
  if (lock.packages?.['']) lock.packages[''].version = version;
  writeFileSync(path.join(ROOT, 'package-lock.json'), JSON.stringify(lock, null, 2) + '\n');

  const notes = read(NOTES);
  if (!notes.includes(LIST_START)) throw new Error(`Cannot find the RELEASE_NOTES list in ${NOTES}.`);
  const entry = `  {\n    version: '${version}',\n    date: '${today()}',\n    changes: [],\n  },\n`;
  writeFileSync(path.join(ROOT, NOTES), notes.replace(LIST_START, LIST_START + entry));

  console.log(`Version ${version}. Now list what changed in the new entry at the top of ${NOTES}.`);
}

function check(base) {
  const errors = [];
  const pkg = JSON.parse(read('package.json'));
  const notesVersion = newestNotesVersion(read(NOTES));
  if (notesVersion !== pkg.version) {
    errors.push(
      `The newest entry in ${NOTES} is for ${notesVersion ?? 'no version'}, but package.json says ${pkg.version}.`,
    );
  }

  let mergeBase;
  try {
    mergeBase = git('merge-base', base, 'HEAD');
  } catch {
    console.error(`version:check cannot find ${base}. Fetch it first (git fetch origin main).`);
    process.exit(2);
  }
  // Committed and uncommitted changes since the branch left the base, plus new files.
  const changed = [
    ...git('diff', '--name-only', mergeBase).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ].filter(Boolean);
  const shipping = changed.filter(shipsInApp);
  const baseVersion = JSON.parse(git('show', `${mergeBase}:package.json`)).version;
  if (shipping.length > 0 && compareVersions(pkg.version, baseVersion) <= 0) {
    errors.push(
      `This branch changes the app but keeps version ${pkg.version} (${base} has ${baseVersion}).\n` +
        `  Run: npm run version:bump -- patch   (or minor for a new feature, major for a breaking change)\n` +
        `  Changed: ${shipping.slice(0, 8).join(', ')}${shipping.length > 8 ? ', …' : ''}`,
    );
  }

  if (errors.length > 0) {
    for (const e of errors) console.error(`✗ ${e}`);
    process.exit(1);
  }
  console.log(
    shipping.length > 0
      ? `✓ Version ${pkg.version} (was ${baseVersion}), with release notes.`
      : `✓ No app changes since ${base}; version ${pkg.version} can stay.`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, arg] = process.argv.slice(2);
  if (command === 'bump') {
    bump(arg);
    // Keep the edited files in the project's format.
    spawnSync('npx', ['prettier', '--write', 'package.json', 'package-lock.json', NOTES], {
      cwd: ROOT,
      stdio: 'ignore',
      shell: process.platform === 'win32',
    });
  } else if (command === 'check') {
    check(arg ?? 'origin/main');
  } else {
    console.error('Usage: node scripts/version.mjs bump <patch|minor|major> | check [base]');
    process.exit(2);
  }
}
