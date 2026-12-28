/** The model router: which Claude model and effort answers a prompt. */

export type Tier = "FAST" | "SEARCH" | "HEAVY";

export interface TierModel {
  model: string;
  effort: "low" | "medium" | "high";
  /** On the HUD's selector. */
  pick: string;
  /** On the badge next to the reticle. */
  badge: string;
}

export const TIERS: Record<Tier, TierModel> = {
  FAST: { model: "claude-haiku-5-5", effort: "low", pick: "HAIKU", badge: "HAIKU 5.5 [FAST]" },
  SEARCH: { model: "claude-sonnet-5-6", effort: "medium", pick: "SONNET", badge: "SONNET 5.6 [SEARCH]" },
  HEAVY: { model: "claude-opus-5-6", effort: "high", pick: "OPUS 5.6 HIGH", badge: "OPUS 5.6 [HIGH]" },
};

export const isTier = (value: unknown): value is Tier => typeof value === "string" && Object.hasOwn(TIERS, value);
