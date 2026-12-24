import type { Account, Bucket, Quota } from "./backend";

/** The same limit as for the first notification. */
export const LOW = 0.25;

/** After its reset the old number says nothing any more. */
export const wasReset = (bucket: Bucket) =>
  bucket.resetsAt !== null && Date.parse(bucket.resetsAt) <= Date.now();

/** Whether a limit can't be used, whatever is left of it, because the weekly one of the
 * same models is used up. The same rule as in the core. */
export const isBlocked = (quota: Quota | null, bucket: Bucket) =>
  bucket.window !== "weekly" &&
  !!quota?.groups
    .find(({ buckets }) => buckets.includes(bucket))
    ?.buckets.some((week) => week.window === "weekly" && percent(week.remaining) < 1 && !wasReset(week));

/** Only the quota the user wants to see. An account that has no other models keeps
 * what it has. */
export function visibleQuota({ quota }: Account, hiddenModels: string[]): Quota | null {
  const groups = quota?.groups.filter(({ name }) => !hiddenModels.includes(name));
  return quota && groups?.length ? { ...quota, groups } : quota;
}

/** The tightest limit decides whether the account can still be used. */
export function tightest(quota: Quota | null) {
  return quota?.groups
    .flatMap((group) => group.buckets.map((bucket) => ({ group: group.name, bucket })))
    .filter(({ bucket }) => !wasReset(bucket))
    .reduce<{ group: string; bucket: Bucket } | undefined>(
      (low, next) => (low && low.bucket.remaining <= next.bucket.remaining ? low : next),
      undefined,
    );
}

/** A connection that is down says nothing about the account. */
export const needsUser = ({ problem }: Account) =>
  problem !== null && !["network", "proxy", "timeout"].includes(problem.code);

export type Health = "ready" | "low" | "attention";

export function health(account: Account): Health {
  if (needsUser(account)) return "attention";
  const lowest = tightest(account.quota)?.bucket.remaining;
  return lowest !== undefined && lowest < LOW ? "low" : "ready";
}

/** What an account can still do. Accounts that can't be used come last. */
export const left = (account: Account) =>
  account.problem || account.paused ? -2 : (tightest(account.quota)?.bucket.remaining ?? -1);

/** Rounded down, so an account never looks fuller than it is. */
export const percent = (remaining: number) => Math.floor(remaining * 100);

export const level = (remaining: number) =>
  remaining < 0.1 ? "low" : remaining < 0.3 ? "medium" : "high";

/** Two checks in a row are missing. Without automatic checks an hour is worth a
 * mention, but nothing is wrong. */
export const isStale = (quota: Quota, refreshMinutes: number, now: number) =>
  now / 1000 - quota.updatedAt > (refreshMinutes > 0 ? 2 * refreshMinutes + 5 : 60) * 60;
