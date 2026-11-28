import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

const apiTarget = `http://127.0.0.1:${process.env.PORT ?? 8787}`;

export default defineConfig({
  root: "web",
  plugins: [react()],
  resolve: { alias: { "@shared": path.resolve(import.meta.dirname, "shared") } },
  server: {
    port: 5173,
    host: true,
    proxy: { "/api": { target: apiTarget, changeOrigin: false } },
  },
  build: { outDir: "../dist/web", emptyOutDir: true, sourcemap: false },
});
