import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { nodePolyfills } from "vite-plugin-node-polyfills";

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    nodePolyfills({ include: ["buffer", "crypto", "stream", "util", "process", "events", "vm"], globals: { Buffer: true, process: true, global: true } }),
  ],
  build: { target: "es2022", chunkSizeWarningLimit: 2000 },
});
