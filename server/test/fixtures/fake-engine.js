// Stands in for speech/engine.ts, without a voice model.
process.on("message", (m) => {
  if (m.type === "load") {
    // Like a graphics driver that takes the process down.
    if (m.model === "chatterbox" && !m.avoidGpu) process.exit(3);
    process.send({ type: "loaded", note: m.avoidGpu ? "processor" : "graphics card" });
  }
  else if (m.text === "crash") process.exit(3);
  else process.send({ type: "audio", id: m.id, wav: new TextEncoder().encode(String(process.pid)) });
});
process.on("disconnect", () => process.exit());
