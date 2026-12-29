import { Curve, levelOf, type Point } from "@antigravity-agent/ui";
import { useEffect, useState } from "react";
import { type Account, backend, type Bucket, type Problem, type QuotaPoint, toProblem } from "../backend";
import { ago, duration, moment, useI18n } from "../i18n";
import { aheadOf, dailyAllowance, evenAt, evenLine, lowestDaily, pastOf, resetTime } from "../limits";
import { isBlocked, percent, wasReset } from "../quota";
import { useShell } from "../shell";

const DAY = 86_400_000;
/** Without a check for this long the app wasn't running, so the line stops. */
const GAP = DAY / 4;

/** Google's numbers jump a little, so a smaller difference says nothing. In percent. */
const NEAR = 3;

/** What was recorded about an account, again after each check. */
export function useHistory(account: Account) {
  const [points, setPoints] = useState<QuotaPoint[] | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const checked = account.quota?.updatedAt;
  // biome-ignore lint: each check adds a point
  useEffect(() => {
    let current = true;
    backend.quotaHistory(account.id).then(
      (list) => {
        if (!current) return;
        setPoints(list);
        setProblem(null);
      },
      (error) => current && setProblem(toProblem(error)),
    );
    return () => {
      current = false;
    };
  }, [account.id, checked]);
  return { points, problem };
}

/** What is left of a limit, how it came to that, and how it will go on. */
export function LimitCurve({ account, bucket, points, days = 7, small, past: over, name }: {
  account: Account;
  bucket: Bucket;
  points: QuotaPoint[];
  /** How far back it goes. */
  days?: number;
  /** One of several, so its name is above it. */
  small?: boolean;
  /** Only what was recorded, because the present isn't known. */
  past?: boolean;
  name: string;
}) {
  const { t, language } = useI18n();
  const { now } = useShell();
  const [seen, setSeen] = useState<{ point: Point; forecast: boolean } | null>(null);

  const reset = over || wasReset(bucket);
  const blocked = !reset && isBlocked(account.quota, bucket);
  if (reset && !small) return <p className="details-note">{t("weekReset")}</p>;
  const weekly = bucket.window === "weekly";
  const start = now - days * DAY;
  const end = now + Math.ceil(days / 2) * DAY;
  // A limit of a few hours comes back too often for a line into the next days.
  const ahead = weekly && !reset ? aheadOf(bucket, now, end) : [];
  // The small ones have no room to say what the line is.
  const even = weekly && !small && !reset && !blocked ? evenAt(bucket, now) : null;
  const allowance = weekly && !reset && !blocked ? dailyAllowance(bucket, now) : null;
  const allowanceText = allowance
    ? (() => {
        const num = new Intl.NumberFormat(language, {
          maximumFractionDigits: allowance.perDayPercent < 10 ? 1 : 0,
        }).format(allowance.perDayPercent);
        return allowance.lastDay
          ? t("dailyAllowanceLastDay", { n: num, time: duration(language, allowance.remainingMs) })
          : t("dailyAllowancePerDay", { n: num });
      })()
    : null;
  // Rounded like the numbers that are shown, so they add up.
  const more = even === null ? 0 : percent(bucket.remaining) - percent(even);
  const checks = pastOf(points, bucket, start, now);
  const daily = !weekly && days > 1;
  // The present stays, whatever the lowest of today was.
  const past = daily ? [...lowestDaily(checks.slice(0, -1)), ...checks.slice(-1)] : checks;
  const at = resetTime(bucket);
  const runsOut = bucket.runsOut && bucket.runsOut * 1000 > now ? bucket.runsOut * 1000 : null;
  const about = seen
    ? moment(language, seen.point.at, now)
    : reset
      ? over ? t("lastKnown") : t("resetNow")
      : blocked
        ? t("weekUsedUp")
        : [
          at && t("resetsAt", { at: moment(language, at, now) }),
          runsOut
            ? t("lastsFor", { time: duration(language, runsOut - now) })
            : // Nothing lasts once it is used up.
              ahead.length > 0 && percent(bucket.remaining) > 0 && t("lastsWeek"),
        ]
          .filter(Boolean)
          .join(t("comma"));
  const left = seen?.point.left ?? bucket.remaining;
  const from = days === 1 ? moment(language, start, now) : t(daily ? "lowestSince" : "daysAgo", { n: days });
  const to = days === 1 ? moment(language, end, now) : t("inDays", { n: Math.ceil(days / 2) });
  const curve = (
    <Curve
      name={name}
      past={reset ? past.slice(0, -1) : past}
      ahead={ahead}
      start={start}
      end={ahead.length > 0 ? end : now}
      now={now}
      even={even === null ? undefined : evenLine(bucket, start, ahead.length > 0 ? end : now)}
      gap={daily ? 2 * DAY : GAP}
      ends={ahead.length > 0 ? [from, t("now"), to] : [from, t("now")]}
      describe={({ at, left }, forecast) =>
        `${moment(language, at, now)}: ${t("left", { percent: percent(left) })}${forecast ? ` (${t("expected")})` : ""}`
      }
      onLook={(point, forecast) => setSeen(point && { point, forecast })}
    />
  );
  if (small)
    return (
      <section className="limit-small" aria-label={name}>
        <header>
          <h3 title={name}>{name}</h3>
          <b className="value" data-level={(reset || blocked) && !seen ? undefined : levelOf(left)}>
            {(reset || blocked) && !seen ? "–" : percent(left)}
          </b>
        </header>
        <small>{about}</small>
        {allowanceText && (
          <small className="daily-allowance" title={t("dailyAllowanceHint")}>
            {allowanceText}
          </small>
        )}
        {curve}
      </section>
    );
  return (
    <section className="week" aria-label={name}>
      <div className="week-now">
        <strong>
          {percent(left)}
          <i>%</i>
        </strong>
        <p>
          <span>{seen ? t(seen.forecast ? "leftThen" : "leftWas") : t("leftWeek")}</span>
          <small>{about}</small>
        </p>
      </div>
      {curve}
      <p className="week-checked">
        {account.quota && t("updated", { time: ago(language, account.quota.updatedAt, now) })}
        {even !== null && (
          <span title={t("evenHint")}>
            <i className="even-line" />
            {Math.abs(more) < NEAR ? t("evenAsMuch") : t(more > 0 ? "evenMore" : "evenLess", { n: Math.abs(more) })}
          </span>
        )}
      </p>
      {allowanceText && (
        <p className="daily-allowance" title={t("dailyAllowanceHint")}>
          {allowanceText}
        </p>
      )}
    </section>
  );
}
