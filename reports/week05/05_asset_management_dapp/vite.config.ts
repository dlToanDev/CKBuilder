import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Strict CSP for the production build (dev mode needs Vite's inline preamble).
// frame-ancestors is not honoured in a <meta> CSP, so anti-framing is sent as
// real HTTP headers by the dev and preview servers (SECURITY_HEADERS below).
const CSP =
  "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; " +
  "script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'";
const SECURITY_HEADERS = {
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
const cspPlugin = (): Plugin => ({
  name: "inject-csp",
  apply: "build",
  transformIndexHtml: html =>
    html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
});
// Vite's preview SPA fallback for "/" skips `preview.headers`, so set the
// security headers on every response with a middleware in both servers.
const securityHeadersPlugin = (): Plugin => {
  // Must return void: a returned function is treated by Vite as a post-middleware hook.
  const apply = (server: { middlewares: { use: (fn: (req: unknown, res: { setHeader: (k: string, v: string) => void }, next: () => void) => void) => unknown } }): void => {
    server.middlewares.use((_req, res, next) => {
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
      next();
    });
  };
  return { name: "security-headers", configureServer: apply, configurePreviewServer: apply };
};

// The browser talks only to the Vite origin. /rpc is proxied to the local
// Devnet node and /devwallet to the local dev-wallet signer (keys stay there).
export default defineConfig({
  plugins: [react(), cspPlugin(), securityHeadersPlugin()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/rpc": { target: "http://127.0.0.1:8114", rewrite: () => "/", changeOrigin: true },
      "/devwallet": { target: "http://127.0.0.1:5174", changeOrigin: false },
    },
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    strictPort: true,
    proxy: {
      "/rpc": { target: "http://127.0.0.1:8114", rewrite: () => "/", changeOrigin: true },
      "/devwallet": { target: "http://127.0.0.1:5174", changeOrigin: false },
    },
  },
  build: { sourcemap: false, chunkSizeWarningLimit: 1500 },
});
