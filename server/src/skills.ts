import { fileURLToPath } from "node:url";

/**
 * Claude Code downloads the skills and plugins that are on in the operator's claude.ai account by itself.
 * These settings only decide how E.D.I.T.H. gets to see them.
 */

/** Skills that come with E.D.I.T.H., as a Claude Code plugin. */
export const SKILL_PACK = fileURLToPath(new URL("../skills", import.meta.url));

/**
 * They need the Claude apps, their browser or a cloud machine, so here they could only lead her astray.
 * Switched off under the full name, so that a skill the operator wrote with the same short name still works.
 */
const NOT_HERE = [
  "android-widget-builder",
  "artifact-emulator",
  "built-in-browser",
  "chrome-browser",
  "computer-use",
  "docs",
  "import-memory",
  "iphone-widget-builder",
];

export const SKILL_SETTINGS = {
  skillOverrides: Object.fromEntries(NOT_HERE.map((name) => [`anthropic-skills:${name}`, "off"])),
  // Claude reads the whole list with the first command that may use skills. Uncut, 55 skills take some 8,000 tokens.
  skillListingMaxDescChars: 250,
};
