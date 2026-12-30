import type { LinkStatus } from "@edith/shared/protocol";
import { printOptions, checkLink, type ClaudeCommand, findClaude } from "./claudeCli.ts";

const READY_INTERVAL = 5 * 60_000;
const OFFLINE_INTERVAL = 15_000;

/** Knows whether prompts can run, and notices when that changes. */
export class LinkMonitor {
  claude: ClaudeCommand | null = null;
  /** Extra arguments that every `claude -p` needs on the installed version. */
  printArgs: string[] = [];
  status: LinkStatus = {
    state: "cli_error",
    cliVersion: null,
    authMethod: null,
    banner: "E.D.I.T.H. — ESTABLISHING LINK",
    detail: "Checking Claude Code.",
  };
  #override: string | null;
  #cwd: string;
  #onChange: (status: LinkStatus) => void;
  #timer: NodeJS.Timeout | undefined;
  #pending: Promise<LinkStatus> | null = null;
  #checkedVersion: string | null = null;
  #stopped = false;

  constructor(override: string | null, cwd: string, onChange: (status: LinkStatus) => void) {
    this.#override = override;
    this.#cwd = cwd;
    this.#onChange = onChange;
  }

  refresh(): Promise<LinkStatus> {
    this.#pending ??= this.#check().finally(() => (this.#pending = null));
    return this.#pending;
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#timer);
  }

  async #check(): Promise<LinkStatus> {
    clearTimeout(this.#timer);
    this.claude = findClaude(this.#override);
    const status = await checkLink(this.claude, this.#cwd);
    if (this.claude && status.cliVersion && status.cliVersion !== this.#checkedVersion) {
      this.printArgs = await printOptions(this.claude, this.#cwd);
      this.#checkedVersion = status.cliVersion;
    }
    const changed = JSON.stringify(status) !== JSON.stringify(this.status);
    this.status = status;
    if (changed) this.#onChange(status);
    if (!this.#stopped) {
      const wait = status.state === "ready" ? READY_INTERVAL : OFFLINE_INTERVAL;
      this.#timer = setTimeout(() => void this.refresh(), wait);
      this.#timer.unref();
    }
    return status;
  }
}
