import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Connect, type Plugin } from 'vite';

import { place } from '../server/src/development-place.ts';
import { sharedModules } from './shared-modules.ts';
import { sure } from './src/sure.ts';

// The server that `pnpm dev` starts next to this one.
const server = `http://127.0.0.1:${place.serverPort}`;

/** Vite serves the screens here, so ask the server first: for a redirect or a landing page. */
const redirects: Plugin = {
  name: 'vocator-redirects',
  configureServer({ middlewares }) {
    const redirect: Connect.NextHandleFunction = (request, response, next) => {
      void answer().catch(next);
      /** Sends on what the server answers, or leaves the page to Vite. */
      async function answer() {
        const { accept, cookie = '', 'accept-language': language = '' } = request.headers;
        // Who asks decides whether it counts as a view of a landing page.
        const { 'user-agent': browser = '', 'sec-purpose': purpose = '' } = request.headers;
        if (request.method !== 'GET' || !accept?.includes('text/html')) {
          return next();
        }
        // Asking first would count as the click of a program.
        if (request.url?.startsWith('/r/')) {
          return next();
        }
        // A picture or PDF is not text.
        if (request.url?.startsWith('/media/')) {
          return next();
        }
        const ask = (method: string) =>
          fetch(server + request.url, {
            method,
            headers: {
              ...{ accept, cookie, 'accept-language': language },
              ...{ 'user-agent': browser, 'sec-purpose': String(purpose) },
            },
            redirect: 'manual',
          });
        const answer = await ask('HEAD').catch(() => undefined);
        const cookies = answer?.headers.getSetCookie() ?? [];
        if (cookies.length) {
          response.setHeader('Set-Cookie', cookies);
        }
        // The page for an IP address that may not open Vocator.
        if (answer?.status === 403) {
          response.writeHead(403, { 'content-type': 'text/html' });
          return response.end(await (await ask('GET')).text());
        }
        const policy = answer?.headers.get('content-security-policy');
        // A landing page or an email, or the page for an address without one or for when something is
        // broken. The screens of Vocator have another policy, and those are here.
        if (
          [200, 404, 500].includes(answer?.status ?? 0) &&
          policy?.startsWith("default-src 'none'")
        ) {
          const page = await ask('GET');
          response.writeHead(page.status, Object.fromEntries(page.headers));
          return response.end(await page.text());
        }
        if (answer?.status === 404) {
          return response.writeHead(404).end('There is nothing here.');
        }
        if (answer?.status !== 302 && answer?.status !== 301) {
          return next();
        }
        const location = sure(answer.headers.get('location'));
        response.writeHead(answer.status, { location, 'cache-control': 'no-store' }).end();
      }
    };
    middlewares.use(redirect);
  },
};

export default defineConfig(({ command }) => ({
  // True for `pnpm dev`, and never for a build, whatever NODE_ENV is.
  define: { 'import.meta.env.VITE_DEV_TOOLS': JSON.stringify(command === 'serve') },
  plugins: [redirects, react(), tailwindcss(), sharedModules()],
  // Fonts stay files, so a page can refuse everything that does not come from Vocator itself.
  // For older browsers, `light-dark()` would be rewritten in a way that breaks the colours on wine.
  build: {
    assetsDir: 'assets/build',
    assetsInlineLimit: 0,
    cssTarget: ['chrome123', 'firefox120', 'safari17.5'],
    // The licences of the packages in the build, which they ask to pass on.
    license: { fileName: 'licenses.md' },
  },
  server: {
    port: place.port,
    strictPort: true,
    // The server decides which websites may load something, such as a form.
    cors: false,
    proxy: {
      ...{ '/api': server, '/auth/api': server, '/auth/plugin-files': server, '/media': server },
      ...{ '/assets/plugins': server, '/robots.txt': server, '/sitemap.xml': server },
      // The forms for websites. `/e` alone would also match `/emails`.
      '^/e/': server,
      '^/unsubscribe/': server,
      '^/r/': server,
      '^/vo\\.js': server,
      '^/webhooks/': server,
      '/.well-known': server,
      // The developer tools only answer on this computer, so tell the server who asks.
      '/dev-tools': { target: server, xfwd: true },
    },
  },
}));
