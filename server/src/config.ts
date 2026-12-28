import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export interface Config {
  port: number;
  clientPort: number;
  operatorName: string;
  workdir: string;
  claudeBin: string | null;
}

export function loadConfig(): Config {
  const envFile = path.join(repoRoot, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const env = process.env;
  const workdir = path.resolve(env.EDITH_WORKDIR || repoRoot);
  if (!existsSync(workdir)) throw new Error(`EDITH_WORKDIR does not exist: ${workdir}`);
  return {
    port: port("EDITH_PORT", 8787),
    clientPort: port("EDITH_CLIENT_PORT", 5173),
    operatorName: env.OPERATOR_NAME?.trim() || "Operator",
    workdir,
    claudeBin: env.CLAUDE_BIN?.trim() || null,
  };
}

function port(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) throw new Error(`${name} is not a port: ${raw}`);
  return value;
}
