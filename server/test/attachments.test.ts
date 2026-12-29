import { existsSync, mkdtempSync, readFileSync, utimesSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test } from "vitest";
import { WebSocket } from "ws";
import { attachmentsModule } from "../src/attachments/index.ts";
import { readLines } from "../src/attachments/lines.ts";
import { Listener, windows } from "../src/attachments/listener.ts";
import { AttachmentStore, safeName } from "../src/attachments/store.ts";
import { type RunningServer, startServer } from "../src/server.ts";

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const RATE = 16_000;
const port = 18791;
const clientPort = 15177;
const origin = `http://127.0.0.1:${clientPort}`;

let dir: string;
let listener: Listener;
let server: RunningServer | null = null;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "edith-files-"));
  listener = new Listener(path.join(dir, "listening"), fixture("fake-listener.js"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  listener.stop();
  delete process.env.FAKE_CLAUDE_LOG;
  await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const texts = (store: AttachmentStore, ids: string[]) => store.blocks(ids).map((b) => (b.type === "text" ? b.text : `<${b.source.data}>`));

test("shows Claude the pictures of a video with their times, and what is said in it", async () => {
  const store = new AttachmentStore(path.join(dir, "store"));
  const id = await store.add("trip.mp4", "video", 75, Readable.from([Buffer.from("video")]));
  store.addView(id, 0, Buffer.from("one"));
  store.addView(id, 61.2, Buffer.from("two"));
  store.setSpeech(id, [{ at: 3.4, text: "Look at that." }], 30);
  const [intro, ...rest] = texts(store, [id]);
  expect(intro).toContain('the video "trip.mp4", 1:15 long. You see 2 still pictures');
  expect(rest.slice(0, 4)).toEqual(["0:00", `<${btoa("one")}>`, "1:01", `<${btoa("two")}>`]);
  expect(rest[4]).toContain("the first 0:30 only");
  expect(rest[4]).toContain("\n[0:03] Look at that.");
});

test("says what could not be seen or heard", async () => {
  const store = new AttachmentStore(path.join(dir, "store"));
  const add = (name: string, kind: "video" | "image" | "file") => store.add(name, kind, 5, Readable.from([Buffer.from("x")]));
  const video = await add("a.mp4", "video");
  expect(texts(store, [video]).join()).toMatch(/you have not seen it.*could not be turned into text/s);
  store.setSpeech(video, [], 5);
  expect(texts(store, [video]).join()).toContain("No speech was found");
  expect(texts(store, [await add("a.heic", "image")]).join()).toContain("could not show you");
  expect(texts(store, [await add("a.pdf", "file")]).join()).toContain("Open it before you answer");
});

test("keeps files for three days and refuses ones that are gone or too large", async () => {
  const store = new AttachmentStore(path.join(dir, "store"));
  const id = await store.add("a.txt", "file", 0, Readable.from([Buffer.from("x")]));
  store.prune();
  expect(store.has(id)).toBe(true);
  const past = Date.now() / 1000 - 3 * 86_400 - 60;
  utimesSync(path.join(store.dir, id), past, past);
  store.prune();
  expect(existsSync(path.join(store.dir, id))).toBe(false);
  expect(() => store.blocks([id])).toThrow("Attach it again");
  await expect(store.add("b", "file", 0, Readable.from([Buffer.alloc(9)]), 8)).rejects.toThrow("too large");
});

test("makes names safe for Windows, folders and quotes", () => {
  expect(safeName('../../a"b\n.txt')).toBe("_.._a_b_.txt");
  expect(safeName("CON.txt")).toBe("_CON.txt");
  expect(safeName("..")).toBe("file");
  expect(safeName("Urlaub 2026 – Zürich.mp4")).toBe("Urlaub 2026 – Zürich.mp4");
  expect(safeName(`${"a".repeat(300)}.mp4`)).toBe(`${"a".repeat(100)}.mp4`);
});

test("cuts long sound at a pause", () => {
  const sound = new Float32Array(40 * RATE).fill(0.5);
  sound.fill(0, 27 * RATE, 27.5 * RATE);
  const [first, second, ...more] = [...windows(sound)];
  expect(first![1] / RATE).toBeGreaterThan(27);
  expect(first![1] / RATE).toBeLessThan(27.5);
  expect(second).toEqual([first![1], sound.length]);
  expect(more).toEqual([]);
  expect([...windows(new Float32Array(0))]).toEqual([]);
});

test("drops noise and loops from the transcript", () => {
  const words: Record<number, string> = { 1: " Hello", 2: " there.", 3: " [Music]", 4: " Again." };
  const decode = (ids: number[]) => ids.map((id) => words[id]).join("");
  expect(readLines([100, 1, 2, 200, 200, 3, 300, 300, 4, 400, 400, 4, 500], 100, decode)).toEqual([
    { at: 0, text: "Hello there." },
    { at: 4, text: "Again." },
  ]);
});

test("listens part by part, keeps the language, skips silence and survives a crash", async () => {
  const never = new AbortController().signal;
  const sound = new Float32Array(70 * RATE).fill(0.1);
  sound.fill(0, 30 * RATE, 60 * RATE);
  const lines = await listener.transcribe(sound, never, () => {});
  expect(lines[0]).toMatchObject({ at: 1, text: expect.stringContaining("null") });
  expect(lines.at(-1)!.at).toBeGreaterThan(50);
  expect(lines.at(-1)!.text).toContain("hi");
  await expect(listener.transcribe(new Float32Array(RATE).fill(0.9), never, () => {})).rejects.toThrow("stopped");
  await expect(listener.transcribe(new Float32Array(RATE).fill(0.1), never, () => {})).resolves.toHaveLength(1);
});

test("takes a file from the HUD and sends it with the prompt", async () => {
  process.env.FAKE_CLAUDE_LOG = path.join(dir, "log");
  server = await startServer(
    { port, clientPort, operatorName: "Peter", workdir: dir, conversationFile: path.join(dir, "conversation.json"), claudeBin: fixture("fake-claude.js"), vaultPath: dir, protocolsFile: path.join(dir, "protocols.json") },
    [attachmentsModule(path.join(dir, "home"), listener)],
  );
  const post = (url: string, body: BodyInit, type: string, from = origin) =>
    fetch(`http://127.0.0.1:${port}/api/attachments${url}`, { method: "POST", body, headers: { origin: from, "content-type": type } });
  expect((await post("?name=a.png&kind=image", "x", "image/png", "http://evil.example")).status).toBe(403);
  expect((await post("?name=a.png&kind=nonsense", "x", "image/png")).status).toBe(400);

  const upload = await post("?name=cat.mp4&kind=video&duration=2", "the video", "video/mp4");
  expect(upload.status).toBe(201);
  const { id } = (await upload.json()) as { id: string };
  expect((await post(`/${id}/views?at=1`, "jpeg", "image/jpeg")).status).toBe(204);
  const pcm = new Int16Array(2 * RATE).fill(3000);
  expect(await (await post(`/${id}/sound`, pcm, "application/octet-stream")).json()).toEqual({ lines: 1 });
  expect((await post("/nope/views", "jpeg", "image/jpeg")).status).toBe(404);

  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin });
  const received: { type: string; message?: string }[] = [];
  ws.on("message", (data) => received.push(JSON.parse(data.toString())));
  await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));
  ws.send(JSON.stringify({ type: "brain.prompt", requestId: "r1", text: "what is this", attachments: [id] }));
  await expect.poll(() => received.some((m) => m.type === "brain.result"), { timeout: 5000 }).toBe(true);
  expect(received.find((m) => m.type === "brain.route")).toMatchObject({ tier: "HEAVY" });

  const { args, content } = JSON.parse(readFileSync(process.env.FAKE_CLAUDE_LOG, "utf8").trim().split("\n").at(-1)!);
  expect(args[args.indexOf("--add-dir") + 1]).toBe(path.join(dir, "home", "attachments"));
  expect(content.find((block: { type: string }) => block.type === "image").source.data).toBe(btoa("jpeg"));
  expect(content.at(-1).text).toMatch(/what is this$/);

  ws.send(JSON.stringify({ type: "brain.prompt", requestId: "r2", text: "and this", attachments: ["gone"] }));
  await expect.poll(() => received.find((m) => m.type === "brain.error")?.message, { timeout: 5000 }).toContain("Attach it again");
  ws.close();
}, 15_000);
