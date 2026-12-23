import type { Point } from "@antigravity-agent/ui";
import type { Account, Bucket, QuotaPoint } from "./backend";
import { wasReset } from "./quota";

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

export const resetTime = (bucket: Bucket) =>
  bucket.resetsAt !== null && !wasReset(bucket) ? Date.parse(bucket.resetsAt) : null;

/** The first limit of an account that will be used up before it resets. */
export function endOf({ quota }: Account, now: number): number | null {
  const times = (quota?.groups ?? [])
    .flatMap((group) => group.buckets)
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
