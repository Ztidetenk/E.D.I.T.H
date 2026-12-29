/** Turns speech into text, in a process of its own: the model blocks the thread it runs on. */

import { type Line, readLines } from "./lines.ts";

export type ListenRequest =
  | { type: "load"; dir: string }
  /** At most 30 seconds of sound. Without a language, the model works out which one it is. */
  | { type: "hear"; id: number; sound: Float32Array; language: string | null };
export type ListenReply =
  | { type: "percent"; percent: number }
  | { type: "loaded" }
  | { type: "loadFailed"; message: string }
  | { type: "heard"; id: number; lines: Line[]; language: string }
  | { type: "hearFailed"; id: number; message: string };

/** OpenAI's Whisper, Apache 2.0, about 250 MB. It knows about 100 languages. */
const MODEL = "onnx-community/whisper-small";
const MAX_TOKENS = 440;

type Hear = (sound: Float32Array, language: string | null) => Promise<{ lines: Line[]; language: string }>;

async function load(dir: string, onPercent: (percent: number) => void): Promise<Hear> {
  const { env, AutoProcessor, AutoTokenizer, Tensor, WhisperForConditionalGeneration } = await import("@huggingface/transformers");
  env.cacheDir = dir;
  const files = new Map<string, { loaded: number; total: number }>();
  const [processor, tokenizer, model] = await Promise.all([
    AutoProcessor.from_pretrained(MODEL),
    AutoTokenizer.from_pretrained(MODEL),
    WhisperForConditionalGeneration.from_pretrained(MODEL, {
      dtype: "q8",
      device: "cpu",
      progress_callback: (p) => {
        if (p.status !== "progress" || !p.file.endsWith(".onnx")) return;
        files.set(p.file, p);
        // Until both parts have begun, the total is not known.
        if (files.size < 2) return;
        const sum = (key: "loaded" | "total") => [...files.values()].reduce((all, file) => all + file[key], 0);
        onPercent(Math.floor((100 * sum("loaded")) / sum("total")));
      },
    }),
  ]);
  const settings = model.generation_config as unknown as {
    decoder_start_token_id: number;
    no_timestamps_token_id: number;
    lang_to_id: Record<string, number>;
  };

  /** transformers.js takes English for granted, so ask the model which language token it would write first. */
  async function detect(input_features: unknown): Promise<string> {
    const start = new Tensor("int64", BigInt64Array.of(BigInt(settings.decoder_start_token_id)), [1, 1]);
    const { logits } = (await model({ input_features, decoder_input_ids: start })) as { logits: { data: Float32Array } };
    const [best] = Object.entries(settings.lang_to_id).reduce((a, b) => (logits.data[b[1]]! > logits.data[a[1]]! ? b : a));
    return best.replace(/[<|>]/g, "");
  }

  return async (sound, known) => {
    const { input_features } = (await processor(sound)) as { input_features: unknown };
    const language = known ?? (await detect(input_features));
    const output = (await model.generate({
      input_features,
      language,
      task: "transcribe",
      return_timestamps: true,
      max_new_tokens: MAX_TOKENS,
    } as never)) as unknown as { data: BigInt64Array };
    const lines = readLines(Array.from(output.data, Number), settings.no_timestamps_token_id + 1, (ids) =>
      tokenizer.decode(ids, { skip_special_tokens: true }),
    );
    return { lines, language };
  };
}

const send = (message: ListenReply) => void process.send?.(message);
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
let hear: Hear | null = null;

process.on("message", async (request: ListenRequest) => {
  if (request.type === "load") {
    try {
      hear = await load(request.dir, (percent) => send({ type: "percent", percent }));
      send({ type: "loaded" });
    } catch (error) {
      send({ type: "loadFailed", message: reason(error) });
    }
    return;
  }
  try {
    send({ type: "heard", id: request.id, ...(await hear!(request.sound, request.language)) });
  } catch (error) {
    send({ type: "hearFailed", id: request.id, message: reason(error) });
  }
});
process.on("disconnect", () => process.exit());
