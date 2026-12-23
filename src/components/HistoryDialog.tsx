import { useEffect, useState } from "react";
import {
  type Account,
  backend,
  type Bucket,
  type Problem,
  type QuotaPoint,
  toProblem,
} from "../backend";
import { duration, moment, useI18n } from "../i18n";
import { Dialog, ProblemNote } from "./ui";

const HOUR = 3600;
const RANGES = [1, 7, 30];
/** Without a check for this long the app wasn't running, so the line stops. */
const GAP = 6 * HOUR;
/** The size of the drawing; it is stretched to the width of the window. */
const WIDTH = 500;
const HEIGHT = 80;

/** How the limits of one account changed. */
export function HistoryDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const { t } = useI18n();
  const [points, setPoints] = useState<QuotaPoint[] | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [days, setDays] = useState(7);
  const checked = account.quota?.updatedAt;

  // Again after each check, which adds a point.
  useEffect(() => {
    backend.quotaHistory(account.id).then(setPoints, (error) => setProblem(toProblem(error)));
  }, [account.id, checked]);

  const end = Math.floor(Date.now() / 1000);
  const start = end - days * 24 * HOUR;
  const recent = points?.filter((p) => p.at >= start) ?? [];
  return (
    <Dialog title={t("historyOf", { name: account.name })} onClose={onClose}>
      {problem && <ProblemNote problem={problem} />}
      <div className="actions" role="group" aria-label={t("period")}>
        {RANGES.map((n) => (
          <button
            key={n}
            className="button small"
            aria-pressed={days === n}
            onClick={() => setDays(n)}
          >
            {n === 1 ? t("lastDay") : t("lastDays", { n })}
          </button>
        ))}
      </div>
      {!points && !problem && <p className="muted">{t("loading")}</p>}
      {points && recent.length === 0 && <p>{t("historyNone")}</p>}
      {recent.length > 0 && (
        <div className="usage">
          {account.quota?.groups.flatMap((group) =>
            group.buckets.map((bucket) => (
              <Lines
                key={`${bucket.id} ${days}`}
                group={group.name}
                bucket={bucket}
                points={recent.flatMap((p) =>
                  p.limits[bucket.id] ? [{ at: p.at, left: p.limits[bucket.id].left }] : [],
                )}
                start={start}
                end={end}
              />
            )),
          )}
        </div>
      )}
      <small>{t("historyHint")}</small>
    </Dialog>
  );
}

function Lines({
  group,
  bucket,
  points,
  start,
  end,
}: {
  group: string;
  bucket: Bucket;
  points: { at: number; left: number }[];
  start: number;
  end: number;
}) {
  const { t, language } = useI18n();
  const [chosen, setPointed] = useState<number | null>(null);
  if (points.length === 0) return null;
  // Old points go away while the window is open.
  const pointed = chosen === null ? null : Math.min(chosen, points.length - 1);
  const window =
    bucket.window === "weekly" ? t("weekly") : bucket.window === "5h" ? t("fiveHour") : bucket.name;
  const now = end * 1000;
  const x = (at: number) => ((at - start) / (end - start)) * WIDTH;
  const y = (left: number) => (1 - left) * HEIGHT;
  const percent = (left: number) => t("left", { percent: Math.floor(left * 100) });
  const path = points
    .map((p, i) => {
      const jump = i === 0 || p.at - points[i - 1].at > GAP;
      // A lone point becomes a dot, because the line has round ends.
      return `${jump ? "M" : "L"}${x(p.at).toFixed(1)} ${y(p.left).toFixed(1)}${jump ? "h0" : ""}`;
    })
    .join("");
  const shown = points[pointed ?? points.length - 1];
  const place = x(shown.at) / WIDTH;
  const runsOut = bucket.runsOut ? bucket.runsOut * 1000 : 0;
  return (
    <section>
      <h3>
        {group} · {window}
      </h3>
      <div
        className="chart line"
        role="slider"
        tabIndex={0}
        aria-label={`${group} · ${window}`}
        aria-valuemin={0}
        aria-valuemax={points.length - 1}
        aria-valuenow={pointed ?? points.length - 1}
        aria-valuetext={`${moment(language, shown.at * 1000, now)}: ${percent(shown.left)}`}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const at = start + ((event.clientX - box.left) / box.width) * (end - start);
          setPointed(
            points.reduce(
              (best, p, i) => (Math.abs(p.at - at) < Math.abs(points[best].at - at) ? i : best),
              0,
            ),
          );
        }}
        onPointerLeave={() => setPointed(null)}
        onFocus={() => setPointed(points.length - 1)}
        onBlur={() => setPointed(null)}
        onKeyDown={(event) => {
          const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
          if (!step) return;
          event.preventDefault();
          const from = pointed ?? points.length - 1;
          setPointed(Math.min(points.length - 1, Math.max(0, from + step)));
        }}
      >
        <div className="scale">
          <span>100%</span>
        </div>
        <div className="scale half">
          <span>50%</span>
        </div>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
          <path d={path} />
        </svg>
        {pointed !== null && (
          <>
            <i className="cross" style={{ left: `${place * 100}%` }} />
            <i className="spot" style={{ left: `${place * 100}%`, top: `${(1 - shown.left) * 100}%` }} />
            <div
              className="tip"
              style={
                place < 0.5
                  ? { left: `${place * 100}%` }
                  : { right: `${(1 - place) * 100}%` }
              }
            >
              <strong>{percent(shown.left)}</strong> {moment(language, shown.at * 1000, now)}
            </div>
          </>
        )}
      </div>
      <div className="ends" aria-hidden="true">
        <span>{moment(language, start * 1000, now)}</span>
        <span>{moment(language, now, now)}</span>
      </div>
      {runsOut > now && (
        <p className="forecast">
          {t("runsOut", {
            time: duration(language, runsOut - now),
            at: moment(language, runsOut, now),
          })}
        </p>
      )}
    </section>
  );
}
