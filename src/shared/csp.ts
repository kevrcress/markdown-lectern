/**
 * Content-Security-Policy for the app's own page. Scripts are strictly first-party: no inline script and
 * no eval. Inline styles are allowed because Mermaid writes `<style>` into its SVG output and Vite injects
 * styles in development. Images may be local assets, data URIs or https; remote images are also blocked in
 * the main process unless the user turns them on.
 *
 * Used for the `<meta>` tag Vite injects into index.html and the header the `lectern://` scheme sends.
 */
export function contentSecurityPolicy(dev: boolean): string {
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    // Remote images (http and https) are off by default; the main process blocks them until the user allows.
    "img-src 'self' data: blob: lectern-asset: http: https:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? ' ws://localhost:* http://localhost:*' : ''}`,
    "worker-src 'self' blob:",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
    "frame-src 'none'",
  ].join('; ');
}
