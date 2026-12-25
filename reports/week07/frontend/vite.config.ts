import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react(), tailwindcss()],
  server: { fs: { allow: [".."] } },
  // Inlined fonts would be data: URIs, which the Content-Security-Policy refuses.
  build: { outDir: "../dist/web", emptyOutDir: true, assetsInlineLimit: 0 },
});
