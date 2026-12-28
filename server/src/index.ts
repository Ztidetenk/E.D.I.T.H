import { loadConfig } from "./config.ts";
import { modules } from "./modules.ts";
import { startServer } from "./server.ts";

const config = loadConfig();
const server = await startServer(config, modules);
console.log(`E.D.I.T.H. server on http://127.0.0.1:${config.port}, working in ${config.workdir}`);
console.log(`HUD: http://127.0.0.1:${config.clientPort}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void server.close().then(() => process.exit(0)));
}
