import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@sdk": fileURLToPath(new URL("../sdk/src/index.ts", import.meta.url)) },
  },
  server: { port: 5173, fs: { allow: [".."] } },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["snarkjs"] },
  build: { target: "es2022" },
  esbuild: { target: "es2022" },
});
