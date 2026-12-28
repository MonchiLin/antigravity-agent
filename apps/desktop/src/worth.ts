import type { Account, QuotaPoint, Used } from "./backend";
import { all } from "./format";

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

/** Use the total allowance spent as the weight. A week with 5% spent should have
 * less influence on the estimate than one with 80% spent. */
export function tokensLeft(weeks: Week[], remaining: number): number | null {
  let tokens = 0;
  let spent = 0;
  for (const week of weeks) {
    if (week.little) continue;
    const count = week.used.reduce((sum, item) => sum + all(item), 0);
    if (!count) continue;
    tokens += count;
    spent += week.part;
  }
  return spent > 0 ? Math.round((tokens / spent) * remaining) : null;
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
