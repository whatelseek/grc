/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const demo = process.env.VITE_DEMO === "1";

export default defineConfig({
  // The offline demo is opened as a folder of files, so its URLs stay relative.
  // The nginx build is served at the site root; absolute URLs keep /surveys/:id
  // and /clients/:id working after a refresh.
  base: demo ? "./" : "/",
  plugins: [react()],
  // The preview build is published as a static artifact, so its file names must be stable.
  build: demo
    ? {
        rollupOptions: {
          output: {
            entryFileNames: "assets/app.js",
            chunkFileNames: "assets/[name].js",
            assetFileNames: "assets/[name][extname]",
          },
        },
      }
    : {},
  server: {
    host: "0.0.0.0",
    port: 5173,
    // In dev the API is reached through the same origin, so no CORS juggling.
    proxy: { "/api": { target: process.env.VITE_API_PROXY ?? "http://localhost:8000", changeOrigin: true } },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    css: false,
  },
});
