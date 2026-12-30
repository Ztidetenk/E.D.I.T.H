// Stands in for the real CLI in tests. The messages copy the shape that
// Claude Code 2.1.358 prints. FAKE_CLAUDE picks a scenario.
import { appendFileSync, readFileSync } from "node:fs";

const args = process.argv.slice(2);
const scenario = process.env.FAKE_CLAUDE ?? "ok";
const print = (value) => process.stdout.write(JSON.stringify(value) + "\n");

if (args[0] === "--version") {
  console.log("2.1.358 (Claude Code)");
} else if (args[0] === "--help") {
  console.log(scenario === "no-bare" ? "  --bare   Minimal mode\n  --no-bare   Full mode" : "  --bare   Minimal mode\n  --system-prompt-snapshot <on|off>   Record");
} else if (args[0] === "auth") {
  const loggedIn = scenario !== "logged-out";
  print({ loggedIn, authMethod: loggedIn ? "claude.ai" : "none", apiProvider: "firstParty" });
  process.exitCode = loggedIn ? 0 : 1;
} else if (args.includes("--no-session-persistence")) {
  // The model router asking Haiku for a tier.
  const answer = process.env.FAKE_CLASSIFIER ?? "SEARCH";
  if (answer === "hang") setInterval(() => {}, 1000);
  else print({ type: "result", subtype: "success", is_error: false, result: answer });
} else {
  // Claude Code looks for the session before it reads a prompt.
  if (scenario === "lost-session" && args.includes("--resume")) {
    console.error("No conversation found with session ID: x");
    process.exit(1);
  }
  const input = readFileSync(0, "utf8");
  // A spare that was never used.
  if (!input) process.exit();
  const { content } = JSON.parse(input).message;
  // With attachments, the prompt is the last of several parts.
  const prompt = typeof content === "string" ? content : content.at(-1).text;
  const asked = prompt.replace(/^\[(?:Mood|Persona) [\s\S]*?\]\n\n/, "");
  if (process.env.FAKE_CLAUDE_LOG) {
    appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ args, prompt, content, env: process.env }) + "\n");
  }
  const resume = args.indexOf("--resume");
  const session_id = resume === -1 ? "11111111-1111-4111-8111-111111111111" : args[resume + 1];
  const apiKeySource = scenario === "api-key" ? "ANTHROPIC_API_KEY" : "none";
  print({ type: "system", subtype: "init", session_id, model: "claude-test", apiKeySource });
  if (scenario === "tool-hang") {
    print({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "sleep" } }] } });
  }
  if (scenario === "hang" || scenario === "tool-hang" || scenario === "api-key") {
    setInterval(() => {}, 1000);
  } else if (scenario === "rejected") {
    const text = "Not logged in · Please run /login";
    print({ type: "assistant", error: "authentication_failed", parent_tool_use_id: null, message: { content: [{ type: "text", text }] } });
    print({ type: "result", subtype: "success", is_error: true, session_id, result: text });
    process.exitCode = 1;
  } else {
    const delta = (text) =>
      print({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
    print({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "a.txt" } }] } });
    print({ type: "user", parent_tool_use_id: null, message: { content: [{ type: "tool_result", tool_use_id: "t1" }] } });
    delta("<hud>Scan ");
    delta("complete.</hud>\n");
    const thought = asked === "muse" ? "<thought>He'd be lost.</thought>\n" : "";
    if (thought) delta(thought);
    const memory = asked === "I like tea" ? "\n<remember>Likes tea</remember>" : "";
    delta(`You said ${asked}${memory}`);
    print({ type: "result", subtype: "success", is_error: false, session_id, duration_ms: 5, result: `<hud>Scan complete.</hud>\n${thought}You said ${asked}${memory}` });
  }
}
