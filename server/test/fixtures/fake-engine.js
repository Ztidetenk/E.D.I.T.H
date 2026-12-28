// Stands in for speech/engine.ts, without a voice model.
process.on("message", (m) => {
  if (m.type === "load") process.send({ type: "loaded" });
  else if (m.text === "crash") process.exit(3);
  else process.send({ type: "audio", id: m.id, wav: new TextEncoder().encode(String(process.pid)) });
});
process.on("disconnect", () => process.exit());
