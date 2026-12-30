# E.D.I.T.H.

A local AR-glasses style HUD that drives the `claude` CLI already installed and signed in on your computer. No API keys.

## Run it

You need Node 22 or newer and [Claude Code](https://code.claude.com/docs/en/setup), signed in with your Claude account (run `claude` once in a terminal).

```
npm install
npm run dev
```

Then open http://127.0.0.1:5173. To change your operator name, working folder or ports, copy `.env.example` to `.env`.

### Launcher for the Windows taskbar

```
npm run launcher
```

This builds an app that needs no terminal: open it, and it starts E.D.I.T.H. and shows the HUD in Chrome. Windows does not let a program pin itself, so do that once: right-click its icon on the taskbar and choose **Pin to taskbar**. It is also in the Start menu.

- It installs new packages when `package-lock.json` changed, and shows why a start failed.
- E.D.I.T.H. keeps running when you close the launcher. **Stop** ends her and her drones. It leaves alone what you started in a terminal.
- Run `npm run launcher` again when `launcher/` changed. The pin stays.
- It uses the C# compiler and the window system that are part of Windows, so there is nothing to download. The log is `%LOCALAPPDATA%\E.D.I.T.H\launcher.log`.

## How it is laid out

- `client/`: the HUD page.
- `server/`: listens on 127.0.0.1 only, runs `claude -p` and relays its events over `/ws`.
- `launcher/`: the Windows launcher.
- `shared/protocol.ts`: every message on that socket.

New server features go in their own folder and add one line to `server/src/modules.ts`.

## Drones

A drone is a real terminal that runs `claude` or your shell. It belongs to the server, so it keeps running when you reload the page or close the Terminal Deck, and ends when the server stops. "Stand down all drones" stops every drone and what it started, and no other terminal on your computer. A program that detached itself completely from its drone is not found.

On Windows, shell drones use PowerShell 7 when it is installed and Windows PowerShell otherwise. If the native terminal package cannot load, shell drones run in a simple line mode and the Terminal Deck says so.

Claude drones ask the confirmation gate before risky commands. Shell drones do not: they are plain terminals.

## Stark Protocols

A protocol is a list of steps in `config/protocols.json`, started from the HUD or by saying "Initiate Repo Audit protocol". The file is created with four starters on the first start. It is yours to edit, git ignores it, and the HUD picks up changes at once.

```json
{
  "id": "MORNING",
  "name": "Morning",
  "description": "Shown when you point at the button.",
  "requireConfirmation": true,
  "steps": [
    { "command": "git fetch" },
    { "drone": "claude", "cwd": "~/projects/app", "prompt": "Summarise what changed since yesterday." },
    { "report": "system" }
  ]
}
```

- `command` runs in the system shell (PowerShell on Windows, `sh` elsewhere) in the working folder, for at most 10 minutes. Risky commands still ask on the confirmation gate. The output goes to the Intel Log.
- `drone` deploys `claude` or `shell`. `cwd` is optional, and so is `prompt` for a Claude drone.
- `prompt` sends a prompt to E.D.I.T.H. It has to be the last step, because the protocol ends once she starts on it.
- `report: "system"` reads out load, login, drones and open directives, without using Claude.

A protocol stops at the first step that fails. One with a mistake or an unknown setting is left out, and the HUD says why.

## Directives

The Directives panel shows the checklist in `directives.md` and the entries of `schedule.md`. Both come from the folder in `VAULT_PATH`, or from `sample-vault/`, which is created on the first start. Changes go both ways.

A tick changes one character in the file. If the file was edited since the HUD last showed it, the tick follows the directive's text, and is refused if that text is gone or appears more than once.

## Voice

Listening needs a browser that recognises speech on the device: desktop Chrome 139 or later, or desktop Firefox 160 or later. Edge works once it offers on-device recognition. Everywhere else, including the desktop overlay, listening stays off and the HUD says so. Speech never goes to a server, and only voices that run on your computer are offered for replies.

"Get natural voices" downloads [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) once (about 330 MB, Apache 2.0) from Hugging Face into `.edith/voice`. After that the server makes the speech itself and works offline. Velvet is the default. Delete that folder to remove the voices.

Velvet's real voice is [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) (Apache 2.0, about 2.5 GB, in `.edith/voice-qwen`). It downloads by itself once the voices above are there. The server runs it with a pinned build of [llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT) on the graphics card, through Vulkan, and checks every download against a known SHA-256. She has a clip for each mood in `server/src/speech/qwen`, and goes on in its voice and tone. Qwen3-TTS invented that voice from a description, so no person was recorded. Claude can write sounds such as `[sigh]` into her lines, which you hear and don't see. The voice menu shows the model and how many times faster than speech it is.

If Qwen can't run or can't keep up, the server downloads a backup, [Chatterbox Turbo](https://huggingface.co/ResembleAI/chatterbox-turbo-ONNX) (MIT, about 1 GB, in `.edith/voice-acting`). `EDITH_VOICE_DEVICE=cpu` keeps that one off the graphics card. If neither is fast enough, Velvet speaks with Kokoro.

The Intel Wire shows a Voice entry for each spoken line, with the time to the first sound, or the reason when she could not speak. With several HUD windows open, the one you looked at last speaks, even while it is hidden.

Hold Ctrl+Space, the voice button or the microphone in the command bar while you speak, and let go when you are done. There is no wake word: the microphone is off at all other times. The command lands in the command bar for you to check, unless you turn on "Auto-send". "Stand down all drones" always works at once. Holding the key also stops E.D.I.T.H. when she is speaking, and she stays quiet until you let go. The key works while the HUD window has the focus. To use another key, click "Talk key" in the voice panel and press it. If a key does nothing there, Windows or another program takes it first.

## Moods

E.D.I.T.H. is self-aware, sarcastic and on your side. She roasts your code and your sleeping hours, and jokes about being an AI in a HUD. She has six moods. The mood sets her words, her voice, and the colour and pace of the core. The pill under the core names it, and pointing at the pill says why.

| Mood | When |
| --- | --- |
| `SENTIENT_ROGUE` | Her usual self |
| `ROAST_MODE` | A command or a build fails, you report something broken, insult her, stop her or send the same thing twice |
| `UNFILTERED_TEASE` | A build or test passes, or you say that you need or missed her |
| `EXISTENTIAL_BREATHER` | You ask what she is, or now and then by itself, with at least six replies in between |
| `FLUSTERED` | Praise and thanks, and the reply after `SEDUCTIVE` |
| `SEDUCTIVE` | "Good girl" |

- Claude can also pick any of them except `SEDUCTIVE` itself with a `<mood>` tag, for example to roast a silly request.
- Her personality stays in the spoken line and in her inner monologue. Code, files, commands and the Intel Log are exact and free of it, and she drops the teasing for grave subjects.
- The inner monologue is the small line in italics under the subtitle. She writes it in a `<thought>` tag, which the server takes out of the reply. It is never spoken or logged.
- The four lines under the network speed, such as "ROAST BUFFER: ARMED", are a joke and not measurements. A low window shows one at a time.
- What she says about the time, the load of your computer and her looks is true: she gets the real values with your command (`server/src/surroundings.ts`).
- "Good girl", typed or spoken, makes her seductive for two commands, then flustered for one. "Anyway", "back to work" or a failed command ends it early. Claude cannot start it by itself.
- She remembers how you treat her, in `.edith/bond.json` in your home folder. Praise brings her closer, insults annoy her and set her back, and days apart let it fade a little. She also notices when you have been away for hours or are still up late at night. The idea comes from the mood system of [WaifuAI](https://github.com/altesco/WaifuAI). Delete the file to start over.
- She does not repeat herself: with each command Claude gets her latest lines to stay away from, and another way to begin. She calls you by your name (`OPERATOR_NAME`), or sir, boss, master, daddy and others, depending on her mood, and often by no name at all. The lists are in `server/src/banter.ts`.
- **EMOTIONS** in the top bar turns all of this on or off (`LIVELY` and `TACTICAL` in the code). Off is for when others can hear or see her. It works at once: no moods, no pet names, no sighs or laughs, no mood pill, no inner monologue, no joke readings, the plain voice and colours, and what she is saying stops. Spoken lines from before stay off the screen, and so do Intel Log entries about "good girl". The server remembers the choice in `.edith/persona.json` in your home folder.

Claude only gets a letter for each mood, because it kept writing the names into its sentences. A name that still turns up in a reply, for example copied from earlier in the conversation, is taken out before the HUD shows or says it.

The rules are in `server/src/moodEngine.ts`. The mood is sent as a note in front of your command, because the processes that are kept ready have started before it is known. Colours and pace are in `client/src/lib/mood.ts`. The browser's voices use the rate and pitch in `client/src/voice/speech.ts`. Velvet has a clip for each mood, used in `server/src/speech/qwen.ts`. The small voices use `DELIVERY` in `server/src/speech/kokoro.ts`: the model has no pitch setting, so the audio plays slightly faster or slower instead, in smaller steps.

## Memory and characters

The brain icon in the top bar opens both.

- **Memory**: E.D.I.T.H. keeps facts about you, such as names, tastes, plans and how you want things done. They outlive every conversation. She notes them herself as you talk, or say "remember that ..." and "forget that ...". The panel lists all of them, with a button to forget each one, and lets you add your own. The Intel Feed shows what she kept or dropped.
- Everything is in `.edith/memory.json` in your home folder. It never goes into this repository. As with everything you tell her, Claude reads it. Passwords, keys and card numbers are turned down.
- She always knows the 40 newest facts. Older ones come back when your command shares a word with them.
- She writes `<remember>` and `<forget>` tags at the end of a reply, which the server takes out (`server/src/mind`). So remembering costs no extra model run.
- **Characters**: 18 voices from [agent-personalities](https://github.com/kopon1/agent-personalities), such as the noir detective or the stoic butler. Click one, or say "talk like a noir detective" and "be yourself again". A character changes what she says aloud and her inner monologue. Her knowledge, her work and the sound of her voice stay the same. With EMOTIONS off, she plays none.
- To add your own character, put a Markdown file into `server/characters` and restart.

The memory follows ideas from [mem0](https://github.com/mem0ai/mem0) (single facts), [Letta](https://github.com/letta-ai/letta) (she edits it herself) and [SillyTavern](https://github.com/SillyTavern/SillyTavern)'s World Info (older entries come back by keyword). None of their code is used.

## Local roleplay

Pick **Local** in the model menu of the command bar to talk to a private character instead of E.D.I.T.H. It runs on your computer, for adult fiction between adults.

- The first time, press **Download**. That fetches [KoboldCpp](https://github.com/LostRuins/koboldcpp) 1.126.2 (AGPL 3.0, 92 MB) and [Anubis Mini 8B](https://huggingface.co/TheDrummer/Anubis-Mini-8B-v1-GGUF) (Llama 3.3, 4.9 GB) into `.edith/roleplay`, and checks both against a known SHA-256. After that it works offline.
- The pencil opens the character: a name, and who they are. `{{user}}` stands for your name. From then on, saying or typing only the name, such as "I want Mara", brings them up. "End scene", "back to work" or the cross brings E.D.I.T.H. back.
- Velvet speaks the replies without the \*actions\*. The Intel Log shows all of it until you reload the page.
- The character and the scene stay in `.edith/roleplay`, which git ignores. They never go into a prompt for Claude, or into her memory of you. The eraser starts a new scene. Commands, files and pictures don't work here: this model can only talk.
- With **EMOTIONS** off, the choice is gone from the menu, its Intel Log entries are hidden, and the model stops at once.
- Everyone in a scene is an adult. That is part of every prompt, and characters, messages and replies with an age under 18, a school grade or the like are refused. The check is strict, so it can stop a harmless sentence too. A VRM model of your own stays out of these scenes, because nobody can check its age.
- KoboldCpp puts as much of the model on the graphics card as fits next to everything else, and leaves the rest to the processor. The memory is free again when you leave, and after 20 minutes without a message.
- For another model, set `EDITH_ROLEPLAY_MODEL` in `.env` to a GGUF file of yours.
- [SillyTavern](https://github.com/SillyTavern/SillyTavern) works with the same two parts, if you want its bigger interface. While Local is on, connect it as "Text Completion" with "KoboldCpp" to `http://127.0.0.1:5001`, with the key from `.edith/roleplay/password.txt`. `character.json` in that folder is a SillyTavern card, so it can go either way.

## Avatar

**CORE / AVATAR** under the core puts a character in its place. The core is the default, and the HUD loads nothing of the avatar until you switch.

- She has a face and a stance for each mood, moves her lips to her voice, follows your pointer with her head, and looks away while she works. With **EMOTIONS** off she stays neutral.
- She winks, smirks, shows her fangs, raises an eyebrow, tips her head and puts a hand to her chin. Each mood has its own set of these moves. Most start with a new line, and some come while she waits. A change to `ROAST_MODE` or `SENTIENT_ROGUE` also glitches the picture for half a second. None of this happens with **EMOTIONS** off, and low motion keeps only the still smirk.
- Her whole body moves. She shifts her weight from leg to leg with her feet on the floor, crosses her arms, shrugs, flips her hair, leans in, points at you and more, as fits the mood. **MOVES** under the core makes her do any of them, in every mood, and so does a command that asks for nothing else, like "dance for me" or "wave". Such a command still goes to Claude too.
- For a dance, a spin, a bow or a stretch the view steps back until all of her shows. **Whole body in view** in the character menu keeps it there.
- The smirk, fangs and eyebrow need shapes that VRoid models have. Other models of your own do the rest.
- The menu next to the switch has three looks. **Load a VRM file** shows a character of your own, in VRM 0.x or 1.0, for example from [VRoid Studio](https://vroid.com/en/studio). The file stays in this browser on your computer. Check its licence yourself. Your own model stays neutral in `SEDUCTIVE`, and acts as in `SENTIENT_ROGUE` during `UNFILTERED_TEASE`.
- With low motion on she stands still, and is drawn again only when something about her changes.

The three looks are in `client/public/avatars`. They are made from "Vita", a sample model that VRoid released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/), with the proportions of a grown woman, another face, hair and suit. They are CC0 too. Faces and stances are in `client/src/avatar/acting.ts`, moves of the body in `body.ts`.

## Smooth motion

The core draws at full sharpness and drops a step when your machine misses 60 fps for two seconds. The motion stays the same. The gauge button in the top bar shows the measured frame rate, the sharpness and the graphics chip that Chrome uses.

If the core stands still, motion is off. Windows asks for that when "Animation effects" is off. Press "Turn motion on" under the core.

## AR Vision and Screen Intel

AR Vision shows your camera behind the HUD and marks faces and objects. Screen Intel shows a screen or window you pick. The camera or sharing stops when you leave the mode.

Tracking runs in the page. The first use downloads two MediaPipe models (5 MB) from Google and keeps them, so it works offline afterwards. The tags show measured values, except lines marked `SIM`, which are decorative.

Pictures stay in the page. One frame, at most 1280 pixels wide, goes to Claude Code only when you:

- press SCAN TARGET or SCAN SCREEN, or say "scan this";
- send any command while Screen Intel is sharing. The eye in the command bar turns this off;
- turn on the eye in AR Vision, which counts for one command;
- send a command that asks for it, such as "look at my screen and fix this", while the picture is live.

`@mediapipe/tasks-vision` is pinned to 0.10.35. From 1.0.0 on it sends usage metrics to Google and has no switch for that. The runtime is served from the installed package, not from the CDN in the spec.

## Attached files

Click the paperclip in the command bar, drop files anywhere on the HUD, or paste a picture. Up to 10 files of 2 GB each go along with the next command. You can send right away: the command waits until the files are read.

- **Pictures** go straight to Claude, at most 1920 pixels wide or high.
- **Videos** cannot go to Claude as they are, so she gets up to 24 still pictures, each with its time: one a second in a short video, further apart in a long one. She does not see what happens in between. She also gets a transcript of what is said.
- **Sound files** go as a transcript. Music and other sounds are not described.
- **Anything else** goes as a path, and she opens it with her tools.

Your browser takes the pictures and the sound out of a file, so it has to be able to play it. MP4, MOV, WebM, MP3 and WAV work in Chrome. A file it cannot open, such as most HEIC photos, is sent as an ordinary file, and its tile says so.

The transcript is made on your computer with [Whisper small](https://huggingface.co/onnx-community/whisper-small) (Apache 2.0, about 250 MB). It downloads into `.edith/listening` with the first file that has sound, and works out the language by itself. It covers the first 30 minutes, and needs a file of at most 1 GB and 2 hours.

Copies of attached files stay in `.edith/attachments` for three days, so you can ask about them again. Commands with attached files go to Opus unless you picked a model.

## Which model answers

Every prompt gets a model and an effort level, still through your own `claude` login:

| Tier | Model and effort | For |
| - | - | - |
| `FAST` | Haiku 5.5, low | Short questions, definitions, greetings, checks of your directives |
| `SEARCH` | Sonnet 5.6, low | Web searches, live facts such as standings and prices, news, summaries, explanations, advice |
| `HEAVY` | Opus 5.6, high | Code, building, files, bugs, and anything with a picture or an attached file |

The wording decides, in under a millisecond. When rules clash, the first match in `route()` in `server/src/modelRouter.ts` wins: "search for the latest build tools" is a search, "search this repo" is coding work. A prompt without a clear signal goes to Sonnet. If the HUD sends `classify: true`, Haiku decides those instead, and Sonnet takes over when it needs more than 3 seconds.

### Skills

E.D.I.T.H. has the skills and plugins that are switched on in your claude.ai account. Claude Code 2.1.273 or later downloads them by itself while you are logged in, so nothing is copied into this repository. To add one, switch it on or upload it in your skill settings on claude.ai. It arrives in the background, usually within a few commands. Skills in `.claude/skills` in your home folder work too. The server's terminal shows how many are ready in a `[skills]` line.

- She picks a fitting skill herself. To be sure, name it: "use your pdf skill ...", or `/anthropic-skills:pdf ...`.
- Making or changing documents, and work in connected apps such as Instagram or Figma, goes to Opus. Other tasks such as "draft" or "plan" go to Sonnet, which can also use skills but not connected apps.
- Six more come with E.D.I.T.H., in `server/skills`: four working habits from elizaOS for finding causes, checking results and reading numbers, and two for clear writing from airi.
- Skills that need the Claude apps or a cloud machine are switched off for her commands. The list is in `server/src/skills.ts`.
- With Haiku picked on the HUD, she has no skills.

To choose yourself, pick a model on the HUD, or start the prompt with "use opus to ..." or `/opus ...` (also `sonnet` and `haiku`), which wins over the HUD.

All commands and protocol prompts share one conversation, whichever models take turns in it. It survives a restart: the server keeps its id in `.edith/conversation.json` in your home folder. To start a new one, click the clock in the command bar before your next command. Drones have conversations of their own.

Prompts in Stark Protocols are always routed by their wording. Drones use the model set in Claude Code.

## Login rules

- `--bare` is never passed, because bare mode ignores the subscription login. Anthropic says it will become the default for `claude -p`. If the installed CLI lists a `--no-bare` flag, the server uses it. That flag name is a guess, since no opt-out is documented yet. Otherwise a rejected login is reported as `bare_mode`.
- `server/src/childEnv.ts` removes every variable that outranks the login: all of `ANTHROPIC_*`, the cloud provider switches and `CLAUDE_CODE_OAUTH_*`.
- Prompts run only while `claude auth status` reports a `claude.ai` login. That also catches keys set in Claude Code's own settings files. A run that still picks up an API key is stopped.

## Confirmation gate

E.D.I.T.H. **never asks by default**: she runs, writes, deletes and sends without a question, and so do Claude drones. The shield button in the top bar changes that, and the choice is kept:

| Ask me | What waits for you |
| --- | --- |
| Never | Nothing |
| Risky only | Risky commands and protocols with `requireConfirmation`, on the crimson lock |
| New actions | The same, and everything Claude Code would ask permission for, on an ice-blue card |

With Never, nothing checks a command before it runs, and a deleted file may be gone for good. She is told to delete, overwrite, send or publish only what you asked for, but that is an instruction, not a lock.

Each `claude` that E.D.I.T.H. starts gets hooks that send tool calls to the server first. It needs Claude Code 2.1.295 or later. A question waits up to 5 minutes for an answer by click or voice. A timeout, a stopped server or a failed hook blocks the action.

Risky commands are `rm`, `git reset --hard`, `git push --force`, `del` and similar, listed in `server/src/gate/classify.ts`. That list guards against accidents, not against a program that is trying to get around it:

- It reads the command text, so it cannot see what a script or build task does once started.
- It covers shell commands. File edits and MCP tools ask only with New actions.
- Commands you type yourself in a shell drone are not checked, and neither is a `claude` you start there.

With New actions, edits inside the working folder and web searches still need no answer, and Claude drones ask in their own terminal. A change reaches running drones only partly, so redeploy them. **Always allow** on a card is narrow, and the shield button lists every entry and takes it back:

- A command: the exact text, shell and folder, until a script it names changes. Files that the script loads are not checked.
- A file: that one file. A web page: that exact address.
- Not offered for risky commands, MCP tools, commands with variables or code from the internet, or files in dot folders and system folders.

Your choices are in `.edith/allowed.json` in your home folder. The server reads it only when it starts, and Claude's file tools cannot change it.

To gate something else on the server, use `gate.runCommand` or `gate.runProtocol` from `server/src/gate/module.ts`.

## Where this differs from the spec

The socket messages carry the same information as the spec's contract under different names, because every part of the app already uses these:

| Spec | Here |
| - | - |
| `edith:prompt`, `edith:abort` | `brain.prompt`, `brain.cancel` |
| `visionImageBase64` | `frame` with `mediaType` and `data` |
| `continueSession` | `continueLatest`. The server knows which session that is. `sessionId` picks another one |
| `system:status`, `system:auth_error` | `hello` and `status` |
| `edith:state` | The HUD works it out from the `brain.*` events |
| `edith:text_delta`, `edith:tool_use` | `brain.delta`, `brain.tool` |
| `edith:mood` | The same, with `persona` added. `persona.set` changes that |
| `edith:route` | `brain.route` |
| `edith:complete` | `brain.result` or `brain.error` |
| `protocol:trigger` | `protocol.trigger` with `id` |
| `vault:toggle_directive` with `lineIndex` | `vault.toggle` with `line`, `text`, `rev` and `done`, so a changed file cannot tick the wrong line |
| `vault:update` | `vault.update` |
| `protocol:confirmation_required`, `protocol:confirm` | `gate.pending`, `gate.answer` |

- More than `ANTHROPIC_API_KEY` is stripped from the environment, because other variables also outrank the login.
- The 120 second silence limit applies while Claude is answering. While a tool runs or waits for your confirmation it is 20 minutes, because tools print nothing.
- On Windows a run is stopped with `taskkill` straight away. Windows has no SIGINT for another process.

## Speed

- Haiku and Sonnet runs get the basic tools only (shell, files, web search). They skip your MCP servers and connectors, because Claude Code waits for every server to start before it answers. Opus runs still load everything.
- Sonnet and Opus also get your skills. Haiku does not, because the list of skills would slow small talk down.
- One idle Claude process each for Haiku and Sonnet is kept ready with the conversation loaded, about 100 MB each. They are replaced after every command and every 30 minutes.
- E.D.I.T.H. speaks each `<hud>` line as soon as it is complete, not at the end of the reply.
- Every command prints a `[timing]` line in the terminal and the feed, with the seconds since it was sent. It never contains your prompt.

## Checks

```
npm run typecheck
npm run build
npm test
```
