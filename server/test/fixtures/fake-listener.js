// Stands in for attachments/listenEngine.ts, without a speech model. It answers with what it was sent.
process.on("message", (m) => {
  if (m.type === "load") process.send({ type: "loaded" });
  else if (m.sound[0] > 0.8) process.exit(3);
  else process.send({ type: "heard", id: m.id, language: "hi", lines: [{ at: 1, text: `${m.sound.length} ${m.language}` }] });
});
process.on("disconnect", () => process.exit());
