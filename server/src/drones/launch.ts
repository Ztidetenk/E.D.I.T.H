import { accessSync, constants, existsSync } from "node:fs";
import path from "node:path";
import type { DroneKind } from "@edith/shared/drones";
import { findClaude } from "../claudeCli.ts";

export interface LaunchCommand {
  file: string;
  args: string[];
}

/** What a drone runs: the interactive `claude`, or the machine's own shell. */
export function launchCommand(
  kind: DroneKind,
  env: NodeJS.ProcessEnv,
  claudeBin: string | null = null,
  platform: NodeJS.Platform = process.platform,
): LaunchCommand {
  if (kind === "claude") {
    const claude = findClaude(claudeBin, env, platform);
    if (!claude) throw new Error("The claude command was not found. Install Claude Code, then restart E.D.I.T.H.");
    return { file: claude.command, args: claude.prefix };
  }
  if (platform === "win32") {
    // PowerShell 7 when it is installed, otherwise the one that comes with Windows.
    const searchPath = Object.entries(env).find(([name]) => name.toUpperCase() === "PATH")?.[1] ?? "";
    const modern = searchPath.split(";").some((dir) => dir && existsSync(path.win32.join(dir, "pwsh.exe")));
    return { file: modern ? "pwsh.exe" : "powershell.exe", args: ["-NoLogo"] };
  }
  const candidates = [env.SHELL, platform === "darwin" ? "/bin/zsh" : "/bin/bash", "/bin/sh"];
  for (const file of candidates) {
    if (!file) continue;
    try {
      accessSync(file, constants.X_OK);
      return { file, args: [] };
    } catch {
      // Try the next one.
    }
  }
  throw new Error("No shell was found on this machine.");
}
