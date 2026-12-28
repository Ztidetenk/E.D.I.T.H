/** Connects the gate to the voice panel, which lives elsewhere in the HUD. */
export const gateVoiceLink = {
  /** Set by voice. Must resolve when the audio has ended. Without it, the question is only shown. */
  speak: async (_text: string): Promise<unknown> => undefined,
  /** Set by the gate. Voice passes every finished sentence here first; true means it was used. */
  onSentence: (_sentence: string): boolean => false,
};
