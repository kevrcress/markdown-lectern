import type { ForgeConfig } from '@electron-forge/shared-types';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { MakerDMG } from '@electron-forge/maker-dmg';
import { MakerSquirrel } from '@electron-forge/maker-squirrel';
import { MakerZIP } from '@electron-forge/maker-zip';
import { VitePlugin } from '@electron-forge/plugin-vite';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { FuseV1Options, FuseVersion } from '@electron/fuses';

/*
 * Code signing is off until certificates exist. Each block below switches on by itself when its
 * environment variables are set, so unsigned local builds keep working. See README > Code signing.
 *
 *   macOS signing      APPLE_SIGN_IDENTITY   e.g. "Developer ID Application: Your Name (TEAMID)"
 *   macOS notarizing   APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID
 *   Windows signing    WINDOWS_CERTIFICATE_FILE (.pfx), WINDOWS_CERTIFICATE_PASSWORD
 */
const env = process.env;

const macSign = env['APPLE_SIGN_IDENTITY']
  ? {
      osxSign: {
        identity: env['APPLE_SIGN_IDENTITY'],
        optionsForFile: () => ({ hardenedRuntime: true, entitlements: 'build/entitlements.mac.plist' }),
      },
    }
  : {};

const macNotarize =
  env['APPLE_SIGN_IDENTITY'] && env['APPLE_ID'] && env['APPLE_APP_SPECIFIC_PASSWORD'] && env['APPLE_TEAM_ID']
    ? {
        osxNotarize: {
          appleId: env['APPLE_ID'],
          appleIdPassword: env['APPLE_APP_SPECIFIC_PASSWORD'],
          teamId: env['APPLE_TEAM_ID'],
        },
      }
    : {};

const windowsSign = env['WINDOWS_CERTIFICATE_FILE']
  ? {
      windowsSign: {
        certificateFile: env['WINDOWS_CERTIFICATE_FILE'],
        ...(env['WINDOWS_CERTIFICATE_PASSWORD'] ? { certificatePassword: env['WINDOWS_CERTIFICATE_PASSWORD'] } : {}),
      },
    }
  : {};

const config: ForgeConfig = {
  packagerConfig: {
    asar: true,
    name: 'Markdown Lectern',
    executableName: 'markdown-lectern',
    appBundleId: 'com.kevrcress.markdown-lectern',
    appCategoryType: 'public.app-category.productivity',
    appCopyright: 'Copyright © 2026 Kevin Cress',
    // build/icon.icns (macOS) and build/icon.ico (Windows), generated from build/icon.svg by `npm run icons`.
    icon: 'build/icon',
    // macOS file associations. "Alternate" rank: listed under Open With, never taking over the default
    // app for Markdown unless the user chooses it.
    extendInfo: {
      CFBundleDocumentTypes: [
        {
          CFBundleTypeName: 'Markdown document',
          CFBundleTypeRole: 'Viewer',
          LSHandlerRank: 'Alternate',
          LSItemContentTypes: ['net.daringfireball.markdown'],
          CFBundleTypeExtensions: ['md', 'markdown', 'mdown', 'mkd'],
        },
      ],
      UTImportedTypeDeclarations: [
        {
          UTTypeIdentifier: 'net.daringfireball.markdown',
          UTTypeDescription: 'Markdown document',
          UTTypeConformsTo: ['public.plain-text'],
          UTTypeTagSpecification: { 'public.filename-extension': ['md', 'markdown', 'mdown', 'mkd'] },
        },
      ],
    },
    // The `lectern` terminal command (macOS). Windows writes its own lectern.cmd at install (src/main/squirrel.ts).
    ...(process.platform === 'darwin' ? { extraResource: ['build/cli/lectern'] } : {}),
    ...macSign,
    ...macNotarize,
    ...windowsSign,
  },
  rebuildConfig: {},
  hooks: {
    // Without a signing identity, the packager leaves Electron's original ad-hoc signature in place, and
    // editing Info.plist (file associations) invalidates it. macOS then refuses a downloaded copy as
    // "damaged". Re-sign ad-hoc so unsigned builds still have a valid signature.
    postPackage: async (_config, result) => {
      if (result.platform !== 'darwin' || env['APPLE_SIGN_IDENTITY']) return;
      for (const dir of result.outputPaths) {
        const app = path.join(dir, 'Markdown Lectern.app');
        execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
        execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
      }
    },
  },
  makers: [
    // Windows installer. File associations are registered by the app's Squirrel hooks (src/main/squirrel.ts).
    new MakerSquirrel({
      name: 'MarkdownLectern',
      setupExe: 'Markdown-Lectern-Setup.exe',
      setupIcon: 'build/icon.ico',
      noMsi: true,
      ...windowsSign,
    }),
    // macOS: a drag-to-Applications disk image, plus a zip (used by auto-update tooling if added later).
    new MakerDMG({ name: 'Markdown Lectern', format: 'ULFO', icon: 'build/icon.icns' }, ['darwin']),
    new MakerZIP({}, ['darwin']),
  ],
  plugins: [
    new VitePlugin({
      build: [
        { entry: 'src/main/main.ts', config: 'vite.main.config.mts', target: 'main' },
        { entry: 'src/preload/preload.ts', config: 'vite.preload.config.mts', target: 'preload' },
      ],
      renderer: [{ name: 'main_window', config: 'vite.renderer.config.mts' }],
    }),
    // Fuses are flipped at package time, before code signing.
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
      [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
    }),
  ],
};

export default config;
