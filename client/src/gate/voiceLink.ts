/** Connects the gate to the voice panel, which lives elsewhere in the HUD. */
export const gateVoiceLink = {
  /** Set by voice. Must resolve when the audio has ended. Without it, the question is only shown. */
  speak: async (_text: string): Promise<unknown> => undefined,
  /** Set by voice: the key to hold for an answer, or null when this browser cannot listen. */
  talkKey: null as string | null,
  /** Set by the gate. Voice passes everything that was said here first; true means it was used. */
  onSentence: (_sentence: string): boolean => false,
};
