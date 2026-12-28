import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export interface Config {
  port: number;
  clientPort: number;
  operatorName: string;
  workdir: string;
  claudeBin: string | null;
  /** Folder with directives.md and schedule.md. */
  vaultPath: string;
  /** The list of Stark Protocols. */
  protocolsFile: string;
  /** What the operator always allows. Defaults to .edith/allowed.json in the home folder. */
  allowedFile?: string;
  /** Which conversation to go on with. Defaults to .edith/conversation.json in the home folder. */
  conversationFile?: string;
}

export function loadConfig(): Config {
  const envFile = path.join(repoRoot, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const env = process.env;
  const workdir = path.resolve(env.WORKSPACE_DIR || repoRoot);
  if (!existsSync(workdir)) throw new Error(`WORKSPACE_DIR does not exist: ${workdir}`);
  return {
    port: port("PORT", 3001),
    clientPort: port("EDITH_CLIENT_PORT", 5173),
    operatorName: env.OPERATOR_NAME?.trim() || "Operator",
    workdir,
    claudeBin: env.CLAUDE_BIN?.trim() || null,
    vaultPath: env.VAULT_PATH?.trim() ? path.resolve(repoRoot, expandHome(env.VAULT_PATH.trim())) : sampleVault(),
    protocolsFile: seed("protocols.json", path.join(repoRoot, "config", "protocols.json")),
  };
}

function expandHome(value: string): string {
  return value.replace(/^~(?=$|[\\/])/, os.homedir());
}

/** Copies a starter file from server/seed, unless the operator already has one. */
function seed(name: string, target: string): string {
  if (!existsSync(target)) {
    mkdirSync(path.dirname(target), { recursive: true });
    copyFileSync(path.join(repoRoot, "server", "seed", name), target);
  }
  return target;
}

function sampleVault(): string {
  const vault = path.join(repoRoot, "sample-vault");
  for (const name of ["directives.md", "schedule.md"]) seed(path.join("vault", name), path.join(vault, name));
  return vault;
}

function port(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) throw new Error(`${name} is not a port: ${raw}`);
  return value;
}
