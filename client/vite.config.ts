import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const env = loadEnv("development", "..", ["EDITH_", "PORT"]);
const serverPort = Number(env.PORT || 3001);
const clientPort = Number(env.EDITH_CLIENT_PORT || 5173);
const target = `http://127.0.0.1:${serverPort}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    host: "127.0.0.1",
    port: clientPort,
    // The server only trusts this exact port, so never drift to another one.
    strictPort: true,
    proxy: {
      "/api": { target },
      "/ws": { target, ws: true },
    },
  },
});
