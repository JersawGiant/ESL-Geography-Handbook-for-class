import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));

// Multi-page build: one HTML document per route so direct links, refresh and
// Back behave normally and each route only loads its own feature entry point.
export default defineConfig({
  root,
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        home: fileURLToPath(new URL("./index.html", import.meta.url)),
        handbook: fileURLToPath(new URL("./handbook/index.html", import.meta.url)),
        challenge: fileURLToPath(new URL("./challenge/index.html", import.meta.url)),
        privacy: fileURLToPath(new URL("./privacy/index.html", import.meta.url)),
      },
    },
  },
  server: {
    port: 5173,
    strictPort: false,
  },
  preview: {
    allowedHosts: true,
  },
});
