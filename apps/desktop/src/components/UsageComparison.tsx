import { Table } from "@antigravity-agent/ui";
import { ChevronRight } from "lucide-react";
import { useMemo } from "react";
import type { Used } from "../backend";
import { add, all, formats, later, none } from "../format";
import { daysTo, useI18n } from "../i18n";
import { QUARTER } from "../worth";

/** Shift by calendar days so both periods end at the same local time across clock changes. */
function compare(used: Used[], from: number, to: number, at: number) {
  const days = daysTo(to, from) + 1;
  const start = later(from, -days);
  const end = later(to, 1);
  // The current quarter is incomplete. Use the time we read the records, not a moving clock.
  const until = Math.min(end, at - (at % (QUARTER * 1000)));
  if (until <= from) return null;
  const last = new Date(until);
  const previousEnd = until === end ? from : last.setDate(last.getDate() - days);
  const previous = none();
  const current = none();
  for (const item of used) {
    const time = item.at * 1000;
    if (time >= from && time < until) add(current, item);
    else if (time >= start && time < previousEnd) add(previous, item);
  }
  return { current, previous, start, cutoff: until < end ? until : null };
}

export function UsageComparison({ used, from, to, at }: {
  /** After filtering by account, project, and model, before filtering by date. */
  used: Used[];
  from: number;
  to: number;
  at: number;
}) {
  const { t, language } = useI18n();
  const result = useMemo(() => compare(used, from, to, at), [used, from, to, at]);
  if (!result) return null;
  const { current, previous, start, cutoff } = result;
  const before = all(previous);
  const after = all(current);
  if (!before && !after) return null;

  const date = new Intl.DateTimeFormat(language, {
    year: new Date(start).getFullYear() === new Date(at).getFullYear() ? undefined : "numeric",
    month: "short",
    day: "numeric",
  });
  const earlier = date.formatRange(start, later(from, -1));
  const cutoffText = cutoff === null ? null : t("compareUntil", {
    time: new Date(cutoff).toLocaleTimeString(language, { hour: "numeric", minute: "2-digit" }),
  });
  if (!before) {
    return <p className="usage-missing">{t("compareEmpty", { dates: earlier })} {cutoffText}</p>;
  }

  const { short, exact } = formats(language);
  const signed = new Intl.NumberFormat(language, { signDisplay: "exceptZero" });
  const change = new Intl.NumberFormat(language, {
    style: "percent",
    signDisplay: "exceptZero",
    maximumSignificantDigits: 3,
  });
  const delta = after - before;
  const label = delta === 0
    ? t("compareSame", { dates: earlier })
    : t(delta > 0 ? "compareMore" : "compareLess", { n: short(Math.abs(delta)), dates: earlier });
  const parts = [
    ["tokensAll", after, before],
    ["tokensInput", current.input, previous.input],
    ["tokensCached", current.cached, previous.cached],
    ["tokensOutput", current.output, previous.output],
  ] as const;
  return (
    <details className="fold usage-compare">
      <summary>
        <ChevronRight aria-hidden />
        {label}
        {delta !== 0 && <strong>{change.format(delta / before)}</strong>}
        {cutoffText && <small>{cutoffText}</small>}
      </summary>
      <Table
        label={label}
        head={[t("tokens"), date.formatRange(from, to), earlier, t("compareChange")]}
        rows={parts.map(([id, value, past]) => ({
          id,
          cells: [t(id), exact(value), exact(past), signed.format(value - past)],
        }))}
      />
    </details>
  );
}
