import { defineConfig, loadEnv } from "vite";

const env = loadEnv("development", "..", ["EDITH_", "PORT"]);
const serverPort = Number(env.PORT || 3001);
const clientPort = Number(env.EDITH_CLIENT_PORT || 5173);
const target = `http://127.0.0.1:${serverPort}`;

export default defineConfig({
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
