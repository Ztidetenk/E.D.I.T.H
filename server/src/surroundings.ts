import type { Body } from "@edith/shared/protocol";
import type { TelemetryMessage } from "@edith/shared/telemetry";

/** From this load on, in percent, she always knows about it. */
const HEAVY_LOAD = 85;
/** Told more often than this, she would bring it up all the time. */
const CHANCE = 0.25;

const FORM: Record<Body, string> = {
  core: "on the screen you are a glowing core of particles right now",
  avatar: "on the screen you wear the animated character that the operator picked for you",
};

/**
 * True facts about where she is, so that her remarks about the time, the hardware and her own body are never made up.
 * Readings that the machine cannot give are left out.
 */
export function surroundings(
  reading: TelemetryMessage | null,
  body: Body | undefined,
  now = new Date(),
  random: () => number = Math.random,
): string {
  const day = now.toLocaleDateString("en-US", { weekday: "long" });
  const facts = [`it is ${day}, ${now.toTimeString().slice(0, 5)} for the operator`];
  const loads = [
    ["processor", reading?.cpu],
    ["graphics card", reading?.gpu],
    ["memory", reading?.ram],
  ].filter((load): load is [string, number] => typeof load[1] === "number");
  if (loads.length && (loads.some(([, load]) => load >= HEAVY_LOAD) || random() < CHANCE)) {
    facts.push(`the computer you live on is using ${loads.map(([name, load]) => `${Math.round(load)}% of its ${name}`).join(", ")}`);
  }
  if (body && random() < CHANCE) facts.push(FORM[body]);
  return `Facts you may be witty about, if one really fits: ${facts.join("; ")}. Claim nothing else about the machine or your body.`;
}
