import type { Move } from "./acting";

/** The move that the operator picked and that she has yet to begin. Read every frame, so it lives outside React state. */
export const stage: { ask: Move | null } = { ask: null };
