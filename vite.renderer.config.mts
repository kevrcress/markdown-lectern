import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, type Plugin } from 'vite';
import { contentSecurityPolicy } from './src/shared/csp';

/** Put the CSP in index.html as a meta tag; the dev variant also allows Vite's HMR socket. */
function cspMeta(): Plugin {
  let dev = false;
  return {
    name: 'lectern-csp-meta',
    configResolved(config) {
      dev = config.command === 'serve';
    },
    transformIndexHtml(html) {
      const tag = `<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(dev)}" />`;
      return html.replace('<!-- csp -->', tag);
    },
  };
}

// https://vitejs.dev/config
export default defineConfig({
  plugins: [svelte(), cspMeta()],
  build: {
    // Shiki grammars and Mermaid are split into lazily loaded chunks.
    chunkSizeWarningLimit: 4096,
  },
});
