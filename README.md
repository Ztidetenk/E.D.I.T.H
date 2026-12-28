# E.D.I.T.H.

A local AR-glasses style HUD that drives the `claude` CLI already installed and signed in on your computer. No API keys.

## Run it

You need Node 22 or newer and [Claude Code](https://code.claude.com/docs/en/setup), signed in with your Claude account (run `claude` once in a terminal).

```
npm install
npm run dev
```

Then open http://127.0.0.1:5173. To change your operator name, working folder or ports, copy `.env.example` to `.env`.

## How it is laid out

- `client/`: the HUD page.
- `server/`: listens on 127.0.0.1 only, runs `claude -p` and relays its events over `/ws`.
- `shared/protocol.ts`: every message on that socket.

New server features go in their own folder and add one line to `server/src/modules.ts`.

## Login rules

- `--bare` is never passed, because bare mode ignores the subscription login. Anthropic says it will become the default for `claude -p`. If the installed CLI lists a `--no-bare` flag, the server uses it. That flag name is a guess, since no opt-out is documented yet. Otherwise a rejected login is reported as `bare_mode`.
- `server/src/childEnv.ts` removes every variable that outranks the login: all of `ANTHROPIC_*`, the cloud provider switches and `CLAUDE_CODE_OAUTH_*`.
- Prompts run only while `claude auth status` reports a `claude.ai` login. That also catches keys set in Claude Code's own settings files. A run that still picks up an API key is stopped.

## Confirmation gate

Each `claude` that E.D.I.T.H. starts gets a hook that sends every shell command to the server before it runs. Risky ones (`rm`, `git reset --hard`, `git push --force`, `del` and similar, listed in `server/src/gate/classify.ts`) wait up to 5 minutes for CONFIRM or ABORT on the HUD. A timeout, a stopped server or a failed hook blocks the command. It needs Claude Code 2.1.295 or later.

It guards against accidents, not against a program that is trying to get around it:

- It reads the command text, so it cannot see what a script or build task does once started.
- It covers shell commands. File edits and MCP tools follow Claude Code's own permissions.
- Commands you type yourself in a shell drone are not checked, and neither is a `claude` you start there.

To gate something else on the server, use `gate.runCommand` or `gate.runProtocol` from `server/src/gate/module.ts`.

## Where this differs from the spec

The socket messages carry the same information as the spec's contract under different names, because every part of the app already uses these:

| Spec | Here |
| - | - |
| `edith:prompt`, `edith:abort` | `brain.prompt`, `brain.cancel` |
| `visionImageBase64` | `frame` with `mediaType` and `data` |
| `continueSession` | `sessionId`, or `continueLatest` when the HUD has none yet |
| `system:status`, `system:auth_error` | `hello` and `status` |
| `edith:state` | The HUD works it out from the `brain.*` events |
| `edith:text_delta`, `edith:tool_use` | `brain.delta`, `brain.tool` |
| `edith:complete` | `brain.result` or `brain.error` |
| `protocol:confirmation_required`, `protocol:confirm` | `gate.pending`, `gate.answer` |

- More than `ANTHROPIC_API_KEY` is stripped from the environment, because other variables also outrank the login.
- The 120 second silence limit applies while Claude is answering. While a tool runs or waits for your confirmation it is 20 minutes, because tools print nothing.
- On Windows a run is stopped with `taskkill` straight away. Windows has no SIGINT for another process.

## Checks

```
npm run typecheck
npm test
```
