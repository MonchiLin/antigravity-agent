import type { Account, Bucket } from "./backend";
import { isBlocked, needsUser } from "./quota";

export type ScheduleWindow = "all" | "5h" | "weekly";
export type PendingReason = "expired" | "missing" | "unchecked";

export type ScheduleRow = {
  id: string;
  account: Account;
  group: string | null;
  window: string | null;
  bucket: Bucket | null;
  /** Local timestamp in ms when the bucket resets, if known and in the future. */
  resetsAt: number | null;
  /** True when a 5-hour limit resets sooner while the same group's weekly limit is used up. */
  blockedByWeekly: boolean;
  /** Future reset timestamp in ms of the blocking weekly bucket, if known. */
  weeklyResetsAt: number | null;
  pendingReason: PendingReason | null;
  remaining: number | null;
};

const PENDING_ORDER: Record<PendingReason, number> = {
  expired: 0,
  missing: 1,
  unchecked: 2,
};

function parseFuture(iso: string | null, now: number): { at: number | null; expired: boolean } {
  if (iso === null) return { at: null, expired: false };
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return { at: null, expired: false };
  if (ms <= now) return { at: null, expired: true };
  return { at: ms, expired: false };
}

/** Collects active accounts' 5-hour and weekly quota reset times sorted chronologically. */
export function buildResetSchedule(
  accounts: Account[],
  now: number,
  windowFilter: ScheduleWindow = "all",
): { upcoming: ScheduleRow[]; pending: ScheduleRow[]; hasBothWindows: boolean } {
  const upcoming: ScheduleRow[] = [];
  const pending: ScheduleRow[] = [];
  let hasFiveHour = false;
  let hasWeekly = false;

  for (const account of accounts) {
    if (account.paused || needsUser(account)) continue;
    if (!account.quota) {
      pending.push({
        id: `${account.id}:unchecked`,
        account,
        group: null,
        window: null,
        bucket: null,
        resetsAt: null,
        blockedByWeekly: false,
        weeklyResetsAt: null,
        pendingReason: "unchecked",
        remaining: null,
      });
      continue;
    }

    for (const group of account.quota.groups) {
      const weeklyBucket = group.buckets.find((b) => b.window === "weekly") ?? null;
      const weeklyParsed = weeklyBucket ? parseFuture(weeklyBucket.resetsAt, now) : { at: null, expired: false };

      for (const bucket of group.buckets) {
        if (bucket.window === "5h") hasFiveHour = true;
        if (bucket.window === "weekly") hasWeekly = true;
        if (windowFilter !== "all" && bucket.window !== windowFilter) continue;

        const parsed = parseFuture(bucket.resetsAt, now);
        if (parsed.at === null) {
          pending.push({
            id: `${account.id}:${group.name}:${bucket.id}`,
            account,
            group: group.name,
            window: bucket.window,
            bucket,
            resetsAt: null,
            blockedByWeekly: false,
            weeklyResetsAt: null,
            pendingReason: parsed.expired ? "expired" : "missing",
            remaining: bucket.remaining,
          });
          continue;
        }

        const blockedByWeekly = bucket.window !== "weekly" && isBlocked(account.quota, bucket);
        upcoming.push({
          id: `${account.id}:${group.name}:${bucket.id}`,
          account,
          group: group.name,
          window: bucket.window,
          bucket,
          resetsAt: parsed.at,
          blockedByWeekly,
          weeklyResetsAt: blockedByWeekly ? weeklyParsed.at : null,
          pendingReason: null,
          remaining: bucket.remaining,
        });
      }
    }
  }

  upcoming.sort((a, b) => {
    const timeDiff = (a.resetsAt ?? Number.MAX_SAFE_INTEGER) - (b.resetsAt ?? Number.MAX_SAFE_INTEGER);
    if (timeDiff !== 0) return timeDiff;
    const blockDiff = Number(a.blockedByWeekly) - Number(b.blockedByWeekly);
    if (blockDiff !== 0) return blockDiff;
    return a.account.name.localeCompare(b.account.name);
  });

  pending.sort((a, b) => {
    const reasonDiff =
      (a.pendingReason ? PENDING_ORDER[a.pendingReason] : 9) -
      (b.pendingReason ? PENDING_ORDER[b.pendingReason] : 9);
    if (reasonDiff !== 0) return reasonDiff;
    return a.account.name.localeCompare(b.account.name);
  });

  return { upcoming, pending, hasBothWindows: hasFiveHour && hasWeekly };
}
