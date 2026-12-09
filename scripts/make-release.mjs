/*
 * `npm run make:release`: builds installers for publishing. Unlike `npm run make`, it refuses to build
 * unless this platform's signing credentials are set, and afterwards it verifies the signatures of what it
 * built (codesign and Gatekeeper on macOS, Authenticode on Windows). Publish only what it verified.
 * See README > Code signing.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const required = {
  darwin: ['APPLE_SIGN_IDENTITY', 'APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID'],
  win32: ['WINDOWS_CERTIFICATE_FILE', 'WINDOWS_CERTIFICATE_PASSWORD'],
}[process.platform];

if (!required) {
  console.error(`make:release supports macOS and Windows; this is ${process.platform}.`);
  process.exit(1);
}
const missing = required.filter((name) => !process.env[name]);
if (missing.length > 0) {
  console.error(`make:release needs signing credentials. Missing: ${missing.join(', ')}.`);
  console.error('Use `npm run make` for an unsigned local build.');
  process.exit(1);
}

const forge = process.platform === 'win32' ? 'electron-forge.cmd' : 'electron-forge';
const result = spawnSync(forge, ['make'], { stdio: 'inherit', shell: process.platform === 'win32' });
if (result.status !== 0) process.exit(result.status ?? 1);

// Check what was built, not just the inputs: every app and installer must carry a valid signature.
const run = (cmd, args) => spawnSync(cmd, args, { stdio: 'inherit' }).status === 0;
const files = (dir, test) =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true })
        .map((f) => path.join(dir, String(f)))
        .filter(test)
    : [];
let checked = 0;
let ok = true;
if (process.platform === 'darwin') {
  // Signed with the Developer ID, then accepted by Gatekeeper (which needs the notarization ticket).
  const verifyApp = (app) => {
    checked++;
    const good =
      run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app]) &&
      run('spctl', ['--assess', '--type', 'execute', '--verbose=2', app]);
    if (!good) console.error(`Not validly signed and notarized: ${app}`);
    ok = good && ok;
  };
  const appsIn = (dir) => files(dir, (f) => f.endsWith('/Markdown Lectern.app') && !f.includes('.app/'));
  // The unpacked app, then the copy inside every file that will actually be published.
  for (const app of appsIn('out').filter((f) => !f.startsWith('out/make/'))) verifyApp(app);
  const scratch = mkdtempSync(path.join(tmpdir(), 'lectern-release-'));
  try {
    for (const zip of files('out/make', (f) => f.endsWith('.zip'))) {
      const into = mkdtempSync(path.join(scratch, 'zip-'));
      if (!run('ditto', ['-x', '-k', zip, into])) ok = false;
      const apps = appsIn(into);
      if (apps.length === 0) ok = false;
      apps.forEach(verifyApp);
    }
    for (const dmg of files('out/make', (f) => f.endsWith('.dmg'))) {
      const mount = mkdtempSync(path.join(scratch, 'dmg-'));
      if (!run('hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', mount, dmg])) {
        ok = false;
        continue;
      }
      try {
        const app = path.join(mount, 'Markdown Lectern.app');
        if (existsSync(app)) verifyApp(app);
        else ok = false;
      } finally {
        run('hdiutil', ['detach', mount]);
      }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
} else {
  const exes = files(
    'out',
    (f) => f.endsWith('.exe') && (f.includes('squirrel.windows') || /Markdown Lectern\.exe$/.test(f)),
  );
  for (const exe of exes) {
    checked++;
    const ps = `if ((Get-AuthenticodeSignature -LiteralPath '${exe.replace(/'/g, "''")}').Status -ne 'Valid') { exit 1 }`;
    ok = run('powershell.exe', ['-NoProfile', '-Command', ps]) && ok;
    if (!ok) console.error(`Not validly signed: ${exe}`);
  }
}
if (checked === 0 || !ok) {
  console.error(checked === 0 ? 'make:release found nothing to verify.' : 'make:release: signature check failed.');
  console.error('Do not publish these files.');
  process.exit(1);
}
console.log(`make:release: ${checked} signed artifact(s) verified. Publish only files from out/make/.`);
