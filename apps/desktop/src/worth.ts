import type { Account, QuotaPoint, Used } from "./backend";
import { all } from "./format";
import { isUsedUp } from "./quota";

/** The same as in the core: a reset that moves less is the same period. */
const SAME_PERIOD = 2 * 60 * 60;
/** Google's numbers jump a little, so less than this says nothing. */
const LEAST = 0.05;
/** The core saves usage in quarters of an hour. */
export const QUARTER = 15 * 60;

export type Week = {
  /** The first and the last check in it, in seconds since 1970. */
  from: number;
  to: number;
  /** The part of the weekly quota that was used between them. */
  part: number;
  /** What was used in that time. */
  used: Used[];
  /** Too little of the quota was used to compare. */
  little: boolean;
};

export type PeriodExclusion = "tooLittle" | "noUsage";

export type PeriodBasis = {
  from: number;
  to: number;
  part: number;
  tokens: number;
  projected: number | null;
  included: boolean;
  excludedReason: PeriodExclusion | null;
};

export type TokenEstimate = {
  exhausted: boolean;
  /** Weighted estimate across qualifying periods, or 0 when exhausted. */
  weighted: number | null;
  /** Lowest projection across individual qualifying periods (set when >= 2 qualify, or 0 when exhausted). */
  min: number | null;
  /** Highest projection across individual qualifying periods (set when >= 2 qualify, or 0 when exhausted). */
  max: number | null;
  qualifyingCount: number;
  periods: PeriodBasis[];
};

/** Computes the weighted estimate, min–max historical range, and per-period basis for
 * remaining weekly tokens. Keeps `0` when exhausted even with no history. */
export function estimateTokens(weeks: Week[], remaining: number): TokenEstimate {
  const exhausted = isUsedUp(remaining);
  const periods: PeriodBasis[] = [];
  let totalTokens = 0;
  let totalSpent = 0;
  const projections: number[] = [];

  for (const week of weeks) {
    const tokens = week.used.reduce((sum, item) => sum + all(item), 0);
    if (week.little) {
      periods.push({
        from: week.from,
        to: week.to,
        part: week.part,
        tokens,
        projected: null,
        included: false,
        excludedReason: "tooLittle",
      });
      continue;
    }
    if (!tokens) {
      periods.push({
        from: week.from,
        to: week.to,
        part: week.part,
        tokens: 0,
        projected: null,
        included: false,
        excludedReason: "noUsage",
      });
      continue;
    }
    const projected = exhausted ? 0 : Math.round((tokens / week.part) * remaining);
    totalTokens += tokens;
    totalSpent += week.part;
    projections.push(projected);
    periods.push({
      from: week.from,
      to: week.to,
      part: week.part,
      tokens,
      projected,
      included: true,
      excludedReason: null,
    });
  }

  if (exhausted) {
    return {
      exhausted: true,
      weighted: 0,
      min: 0,
      max: 0,
      qualifyingCount: projections.length,
      periods,
    };
  }
  if (projections.length === 0 || totalSpent <= 0) {
    return {
      exhausted: false,
      weighted: null,
      min: null,
      max: null,
      qualifyingCount: 0,
      periods,
    };
  }
  if (projections.length === 1) {
    return {
      exhausted: false,
      weighted: projections[0],
      min: null,
      max: null,
      qualifyingCount: 1,
      periods,
    };
  }
  return {
    exhausted: false,
    weighted: Math.round((totalTokens / totalSpent) * remaining),
    min: Math.min(...projections),
    max: Math.max(...projections),
    qualifyingCount: projections.length,
    periods,
  };
}

/** Use the total allowance spent as the weight. A week with 5% spent should have
 * less influence on the estimate than one with 80% spent. */
export function tokensLeft(weeks: Week[], remaining: number): number | null {
  return estimateTokens(weeks, remaining).weighted;
}

/** Models and groups of the quota with this name belong together, and so do all others. The
 * order of the groups says nothing, because the user can hide one. */
export const isGemini = (name: string) => /^gemini/i.test(name);

const WEEK = 7 * 86_400_000;

/** When the current week of a weekly quota began, and what was left of it at the last check.
 * Google begins it with the first use and resets it seven days later, and sometimes gives
 * all of it back in between. Nothing when the account has none, or when its last check
 * says nothing about this week. */
export function currentWeek({ quota }: Account, gemini: boolean, now: number) {
  const group = quota?.groups.find(({ name }) => isGemini(name) === gemini);
  const week = group?.buckets.find(({ window }) => window === "weekly");
  if (!quota || !week) return null;
  const reset = week.resetsAt === null ? null : Date.parse(week.resetsAt);
  const over = reset !== null && reset <= now;
  // Without a reset nothing had been used of it, so it can only have begun since then.
  const start =
    reset === null ? quota.updatedAt * 1000 : over ? reset : Math.max(reset - WEEK, (week.refilled ?? 0) * 1000);
  return start > now - WEEK ? { start, left: over ? null : week.remaining } : null;
}

/** Whether it was used in a week that began at this time. */
export const isSince = (used: Used, start: number) => (used.at + QUARTER) * 1000 > start;

/** What was done with each weekly quota of an account, the latest first. Only the time
 * between two checks counts, because only then both numbers are known. */
export function weeksOf(points: QuotaPoint[], used: Used[], account: string, limit: string, gemini: boolean): Week[] {
  const weeks: { resets: number; from: number; to: number; first: number; last: number }[] = [];
  for (const { at, limits } of points) {
    const now = limits[limit];
    if (!now || now.resets === null) continue;
    const week = weeks.at(-1);
    // More left than before means that it was reset, even if the time says otherwise.
    if (week && Math.abs(week.resets - now.resets) < SAME_PERIOD && now.left <= week.last + 0.02) {
      week.to = at;
      week.last = Math.min(week.last, now.left);
    } else weeks.push({ resets: now.resets, from: at, to: at, first: now.left, last: now.left });
  }
  const mine = used.filter((u) => u.accountId === account && isGemini(u.model) === gemini);
  return weeks
    .map(({ from, to, first, last }) => ({
      from,
      to,
      part: first - last,
      used: mine.filter((u) => u.at + QUARTER > from && u.at < to),
      little: first - last < LEAST,
    }))
    .filter((week) => week.part > 0)
    .reverse();
}
