import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { childEnv } from "../src/childEnv.ts";
import { findClaude, readLink } from "../src/claudeCli.ts";

let dir: string;
beforeEach(() => void (dir = mkdtempSync(path.join(tmpdir(), "edith-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const output = (stdout: string) => ({ stdout, stderr: "", failed: false });
const link = (auth: object) => readLink(output("2.1.358 (Claude Code)"), output(JSON.stringify(auth))).state;

test("only a claude.ai login counts as ready", () => {
  expect(link({ loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty" })).toBe("ready");
  expect(link({ loggedIn: false, authMethod: "none" })).toBe("logged_out");
  expect(link({ loggedIn: true, authMethod: "api_key", apiProvider: "firstParty" })).toBe("wrong_auth");
  expect(link({ loggedIn: true, authMethod: "api_key_helper", apiProvider: "firstParty" })).toBe("wrong_auth");
  expect(link({ loggedIn: true, authMethod: "third_party", apiProvider: "bedrock" })).toBe("wrong_auth");
  expect(readLink(output("2.1.358"), output("unknown command")).state).toBe("cli_error");
});

test("strips every credential that outranks the login, whatever the case", () => {
  const env = childEnv(
    { ANTHROPIC_AUTH_TOKEN: "x", GATE: "1" },
    {
      Path: "bin",
      Anthropic_Api_Key: "x",
      ANTHROPIC_BASE_URL: "x",
      ANTHROPIC_PROFILE: "x",
      CLAUDE_CODE_USE_VERTEX: "1",
      CLAUDE_CODE_OAUTH_TOKEN: "x",
      CLAUDE_CODE_SIMPLE: "1",
      CLAUDE_CONFIG_DIR: "kept",
    },
  );
  expect(env).toEqual({ Path: "bin", CLAUDE_CONFIG_DIR: "kept", GATE: "1" });
});

test.runIf(process.platform !== "win32")("looks behind npm's claude.cmd on Windows", () => {
  writeFileSync(path.join(dir, "claude.cmd"), "");
  expect(findClaude(null, { Path: dir }, "win32")).toBeNull();
  const bin = path.join(dir, "node_modules", "@anthropic-ai", "claude-code", "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(bin, "claude.exe"), "");
  expect(findClaude(null, { Path: dir }, "win32")).toEqual({ command: path.join(bin, "claude.exe"), prefix: [] });
});
