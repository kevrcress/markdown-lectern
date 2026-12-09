import { app, session, shell, type WebContents } from 'electron';

const EXTERNAL = new Set(['http:', 'https:']);

/** Open a URL in the default browser only if it is http or https. Returns whether it was opened. */
export async function openExternalSafely(raw: unknown): Promise<boolean> {
  if (typeof raw !== 'string' || raw.length > 4096) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (!EXTERNAL.has(url.protocol)) return false;
  try {
    await shell.openExternal(url.toString());
    return true;
  } catch (err) {
    console.error('[security] openExternal failed:', err);
    return false;
  }
}

/** True when `url` is the app's own entry page (dev server or lectern://app), e.g. a reload. */
function isAppEntry(url: string, appOrigin: string): boolean {
  try {
    const u = new URL(url);
    return u.origin === appOrigin && (u.pathname === '/' || u.pathname === '/index.html');
  } catch {
    return false;
  }
}

/**
 * Lock down every web contents the app creates: no new windows, no navigation away from the app's entry
 * page, no webviews. A navigation that slips past the renderer's link handling goes to the default browser
 * if it is http(s) and is dropped otherwise.
 */
export function hardenWebContents(appOrigin: () => string): void {
  app.on('web-contents-created', (_event, contents: WebContents) => {
    contents.setWindowOpenHandler(({ url }) => {
      void openExternalSafely(url);
      return { action: 'deny' };
    });
    const guard = (event: Electron.Event, url: string): void => {
      if (isAppEntry(url, appOrigin())) return;
      event.preventDefault();
      if (!url.startsWith(appOrigin())) void openExternalSafely(url);
    };
    contents.on('will-navigate', guard);
    contents.on('will-redirect', guard);
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });
}

/** The only permission a document viewer needs: writing text to the clipboard for code-block copy buttons. */
const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write']);

/** Deny every other permission request (camera, notifications, geolocation…). */
export function denyPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) =>
    callback(ALLOWED_PERMISSIONS.has(permission)),
  );
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission));
}

let remoteImagesEverywhere = false;
const remoteImagesFor = new Set<number>();

/** The "Load remote images" setting, for every window. */
export function setRemoteImagesAllowed(allowed: boolean): void {
  remoteImagesEverywhere = allowed;
}

/** A document's "Load images" action: allow remote images in that one window, until it closes. */
export function allowRemoteImagesFor(contents: WebContents): void {
  if (remoteImagesFor.has(contents.id)) return;
  remoteImagesFor.add(contents.id);
  contents.once('destroyed', () => remoteImagesFor.delete(contents.id));
}

/**
 * Cancel http(s) requests from the page, except images when remote images are allowed, as a second line
 * behind renderer-core's placeholder. The dev server's own requests are let through.
 */
export function blockRemoteImages(devServer: string | undefined): void {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    if (devServer && details.url.startsWith(devServer)) return callback({});
    const allowed =
      remoteImagesEverywhere || (details.webContentsId !== undefined && remoteImagesFor.has(details.webContentsId));
    if (details.resourceType === 'image' && allowed) return callback({});
    callback({ cancel: true });
  });
}
