import type { Point } from "@antigravity-agent/ui";
import type { Account, Bucket, QuotaPoint } from "./backend";
import type { Translate } from "./i18n";
import { isBlocked, percent, wasReset } from "./quota";

const DAY = 86_400_000;

/** The limits the user looks at first: those of the first group of models. */
export const mainLimits = ({ quota }: Account) => {
  const group = quota?.groups[0];
  const find = (window: string) => group?.buckets.find((bucket) => bucket.window === window);
  return { week: find("weekly"), short: find("5h") };
};

/** What the other models have left in a week. */
export const otherWeek = ({ quota }: Account) =>
  quota?.groups[1]?.buckets.find((bucket) => bucket.window === "weekly");

type Group = NonNullable<Account["quota"]>["groups"][number];

export const limitName = (t: Translate, group: Group, { window, name }: Bucket) =>
  `${group.name.split(" ")[0]}${t("comma")}${window === "weekly" ? t("weekly") : window === "5h" ? t("fiveHour") : name}`;

export const resetTime = (bucket: Bucket) =>
  bucket.resetsAt !== null && !wasReset(bucket) ? Date.parse(bucket.resetsAt) : null;

/** The first limit of an account that will be used up before it resets. */
export function endOf({ quota }: Account, now: number): number | null {
  const times = (quota?.groups ?? [])
    .flatMap((group) => group.buckets)
    .filter((bucket) => !isBlocked(quota, bucket))
    .flatMap(({ runsOut }) => (runsOut && runsOut * 1000 > now ? [runsOut * 1000] : []));
  return times.length > 0 ? Math.min(...times) : null;
}

/** The checks of one limit, with the present at the end. */
export function pastOf(points: QuotaPoint[], bucket: Bucket, start: number, now: number): Point[] {
  const list = points.flatMap(({ at, limits }): Point[] => {
    const limit = limits[bucket.id];
    return limit && at * 1000 >= start && at * 1000 < now ? [{ at: at * 1000, left: limit.left }] : [];
  });
  return [...list, { at: now, left: bucket.remaining }];
}

/** The lowest of each day. A limit of a few hours comes back so often that all its checks
 * over several days would only be a grey area. */
export function lowestDaily(points: Point[]): Point[] {
  const days = new Map<number, Point>();
  for (const point of points) {
    const day = new Date(point.at).setHours(0, 0, 0, 0);
    const lowest = days.get(day);
    if (!lowest || point.left < lowest.left) days.set(day, point);
  }
  return [...days.values()];
}

const WEEK = 7 * DAY;

/** What would be left of a weekly limit at a time if all of it were used evenly. Nothing
 * outside of its week. */
export function evenAt(bucket: Bucket, at: number): number | null {
  const reset = bucket.window === "weekly" ? resetTime(bucket) : null;
  if (reset === null || at > reset || at < reset - WEEK) return null;
  return (reset - at) / WEEK;
}

export type DailyAllowance = {
  /** Floored remaining percentage points (0..100). */
  remainingPercent: number;
  /** Suggested percentage points per day (or for the remaining window on the final day). */
  perDayPercent: number;
  /** Remaining days until reset. */
  remainingDays: number;
  /** True when at most 24 hours remain: report only the remaining window without extrapolating. */
  lastDay: boolean;
  remainingMs: number;
};

/** Splits a weekly quota's remaining share evenly across remaining days until reset.
 * Separate from 5-hour limits; returns null when the reset time is unknown or has passed. */
export function dailyAllowance(bucket: Bucket, now: number): DailyAllowance | null {
  if (bucket.window !== "weekly") return null;
  const reset = resetTime(bucket);
  if (reset === null) return null;
  const remainingMs = reset - now;
  if (remainingMs <= 0) return null;
  const remainingPercent = percent(bucket.remaining);
  const remainingDays = remainingMs / DAY;
  const lastDay = remainingMs <= DAY;
  const perDayPercent = lastDay ? remainingPercent : remainingPercent / remainingDays;
  return { remainingPercent, perDayPercent, remainingDays, lastDay, remainingMs };
}

/** The line of even use, as far as it is between these times. */
export function evenLine(bucket: Bucket, start: number, end: number): Point[] {
  const reset = resetTime(bucket);
  if (reset === null) return [];
  return [Math.max(start, reset - WEEK), Math.min(end, reset)].flatMap((at) => {
    const left = evenAt(bucket, at);
    return left === null ? [] : [{ at, left }];
  });
}

/** What will be left at the recent pace, until `end`. Nothing while the pace isn't known. */
export function aheadOf(bucket: Bucket, now: number, end: number): Point[] {
  if (bucket.pace === null || bucket.pace === undefined) return [];
  const reset = resetTime(bucket);
  const left = bucket.remaining;
  const pace = bucket.pace / DAY;
  const until = Math.min(end, reset ?? end);
  const empty = bucket.runsOut ? bucket.runsOut * 1000 : Infinity;
  const list: Point[] =
    empty < until
      ? [{ at: empty, left: 0 }, { at: until, left: 0 }]
      : [{ at: until, left: Math.max(0, left - pace * (until - now)) }];
  if (reset === null || reset >= end) return list;
  return [...list, { at: reset + 1, left: 1 }, { at: end, left: Math.max(0, 1 - pace * (end - reset)) }];
}
