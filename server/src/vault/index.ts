import { readFileSync } from "node:fs";
import path from "node:path";
import { parseVaultToggle, type VaultServerMessage, type VaultUpdate } from "@edith/shared/vault";
import { watchFiles } from "../files/watchFiles.ts";
import type { ServerModule } from "../modules.ts";
import { parseDirectives, parseSchedule, revisionOf, toggleDirective } from "./directives.ts";

const DIRECTIVES = "directives.md";
const SCHEDULE = "schedule.md";

export function readVault(vaultPath: string): VaultUpdate {
  const update: VaultUpdate = { type: "vault.update", vaultPath, rev: "", directives: [], schedule: [], problem: null };
  try {
    const file = readFileSync(path.join(vaultPath, DIRECTIVES));
    update.rev = revisionOf(file);
    update.directives = parseDirectives(file);
  } catch (error) {
    update.problem = isMissing(error)
      ? `There is no ${DIRECTIVES} in ${vaultPath}.`
      : `Could not read ${DIRECTIVES}: ${messageOf(error)}`;
  }
  try {
    update.schedule = parseSchedule(readFileSync(path.join(vaultPath, SCHEDULE)));
  } catch (error) {
    // The schedule is optional.
    if (!isMissing(error)) console.error("[vault]", messageOf(error));
  }
  return update;
}

/** Keeps the Directives panel and directives.md in step, in both directions. */
export const vault: ServerModule = ({ hub, config }) => {
  const { vaultPath } = config;
  let shown = "";
  const publish = () => {
    const update = readVault(vaultPath);
    const next = JSON.stringify(update);
    if (next === shown) return;
    shown = next;
    hub.broadcast(update);
  };

  hub.onConnect((client) => {
    publish();
    client.send(readVault(vaultPath));
  });
  hub.handle("vault", (message, client) => {
    const request = parseVaultToggle(message);
    if (!request) throw new Error(`Malformed message: ${message.type}`);
    try {
      toggleDirective(path.join(vaultPath, DIRECTIVES), request);
    } catch (error) {
      const refusal: VaultServerMessage = { type: "vault.error", message: messageOf(error) };
      client.send(refusal);
    }
    publish();
  });
  return watchFiles(vaultPath, [DIRECTIVES, SCHEDULE], publish);
};

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
