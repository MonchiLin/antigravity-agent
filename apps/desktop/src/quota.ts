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

export type QuotaWindow = "both" | "5h" | "weekly";

/** A view for the Accounts list only. Keep the weekly limit if it blocks a five-hour
 * allowance. The list, the sort order and the recommendation must agree. */
export function comparedQuota(quota: Quota | null, model: string, period: QuotaWindow): Quota | null {
  if (!quota) return null;
  const groups = quota.groups.filter((g) => !model || g.name === model);
  if (period === "both") return { ...quota, groups };
  const matching = groups.flatMap((group) => {
    const bucket = group.buckets.find((b) => b.window === period);
    if (!bucket) return [];
    return [isBlocked(quota, bucket) ? group : { ...group, buckets: [bucket] }];
  });
  // For all models, show which model sets the limit in the selected window.
  const lowest = tightest({ ...quota, groups: matching });
  return { ...quota, groups: lowest ? matching.filter((g) => g.name === lowest.group) : matching };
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

/** Signing in again is what solves it: agy is signed out, or signed in as somebody else. The
 * same as in the core. */
export const needsSignIn = ({ problem }: Account) =>
  problem !== null && ["signed_out", "wrong_account"].includes(problem.code);

export type Health = "ready" | "low" | "attention";

export function health(account: Account): Health {
  if (needsUser(account)) return "attention";
  const lowest = tightest(account.quota)?.bucket.remaining;
  return lowest !== undefined && lowest < LOW ? "low" : "ready";
}

/** What an account had left at the last check, or nothing when it can't be used or all its
 * limits were reset since then. */
export const left = (account: Account): number | null =>
  needsUser(account) || account.paused ? null : (tightest(account.quota)?.bucket.remaining ?? null);

/** Rounded down, so an account never looks fuller than it is. */
export const percent = (remaining: number) => Math.floor(remaining * 100);

/** Whether it shows 0. A little less than 1% is no reason to choose an account. */
export const isUsedUp = (remaining: number) => percent(remaining) < 1;

/** When all limits that are used up will have been reset, or nothing while one doesn't
 * say. */
export function backAt({ quota }: Account): number | null {
  const times = (quota?.groups ?? [])
    .flatMap((group) => group.buckets)
    .filter((bucket) => isUsedUp(bucket.remaining) && !wasReset(bucket))
    .map(({ resetsAt }) => (resetsAt === null ? Number.NaN : Date.parse(resetsAt)));
  const last = Math.max(...times);
  return Number.isFinite(last) ? last : null;
}

/** The account with the most left first, which after a reset is everything. Those that are
 * used up follow in the order in which they can be used again, and those that can't be used
 * or were never checked come last. */
export function byQuota(a: Account, b: Account): number {
  const rest = (account: Account) =>
    needsUser(account) || account.paused || !account.quota ? -1 : (left(account) ?? 1);
  const [first, second] = [rest(a), rest(b)];
  if (first < 0 || second < 0 || !isUsedUp(first) || !isUsedUp(second)) return second - first;
  return (backAt(a) ?? Number.MAX_VALUE) - (backAt(b) ?? Number.MAX_VALUE);
}

export const level = (remaining: number) =>
  remaining < 0.1 ? "low" : remaining < 0.3 ? "medium" : "high";

/** Whether an account could not be reached twice in a row, so its numbers can be wrong.
 * Without automatic checks the user knows that they are old. */
export const isOld = (account: Account, refreshMinutes: number, now: number) =>
  !!account.quota &&
  !!account.problem &&
  !needsUser(account) &&
  !account.paused &&
  refreshMinutes > 0 &&
  now / 1000 - account.quota.updatedAt > (2 * refreshMinutes + 5) * 60;
