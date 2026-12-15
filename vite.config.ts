import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base "/grana/": o endereço no GitHub Pages é https://vivicius.github.io/grana/
export default defineConfig(({ command, isPreview }) => ({
  base: command === "build" || isPreview ? "/grana/" : "/",
  plugins: [react()],
  server: { host: true, port: 5173 },
  build: { chunkSizeWarningLimit: 900 },
}));
