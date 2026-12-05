import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

const BACKEND = "http://localhost:8380";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: "@", replacement: path.resolve(import.meta.dirname, "./src") },
      // y-monaco imports monaco-editor/esm/vs/..., which monaco-editor>=0.56's
      // exports map no longer allows. Point it at the same files on disk.
      {
        find: /^monaco-editor\/esm\/vs\/(.*)$/,
        replacement: path.resolve(import.meta.dirname, "node_modules/monaco-editor/esm/vs/$1"),
      },
    ],
  },
  build: {
    outDir: "dist",
    chunkSizeWarningLimit: 8000,
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    proxy: {
      "/api": { target: BACKEND },
      "/ws": { target: BACKEND, ws: true },
      "/collab": { target: BACKEND, ws: true },
    },
  },
});
