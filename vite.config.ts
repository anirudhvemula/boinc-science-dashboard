import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { env } from "node:process";

export default defineConfig(({ mode }) => {
  const tauriDebug = env.TAURI_ENV_DEBUG === "true" || loadEnv(mode, ".", "TAURI_ENV_").TAURI_ENV_DEBUG === "true";
  return {
    plugins: [react()],
    publicDir: false,
    clearScreen: false,
    build: {
      target: tauriDebug ? "esnext" : "es2022",
      sourcemap: tauriDebug,
    },
    server: {
      host: "127.0.0.1",
      port: 1420,
      strictPort: true,
      watch: {
        ignored: ["**/src-tauri/**"],
      },
    },
  };
});
