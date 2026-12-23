import { useMemo } from "react";
import type { Used } from "../backend";
import { add, all, dayOf, formats, none } from "../format";
import { useI18n } from "../i18n";

const LEVELS = 4;

/** One square for each day, one column for each week, up to today. */
export function HeatMap({ used, weeks }: { used: Used[]; weeks: number }) {
  const { t, language } = useI18n();
  const { exact } = formats(language);
  const today = dayOf(Date.now());
  const { columns, total, active } = useMemo(() => {
    const days = new Map<number, number>();
    for (const item of used) {
      const day = dayOf(item.at * 1000);
      const sum = none();
      add(sum, item);
      days.set(day, (days.get(day) ?? 0) + all(sum));
    }
    const day = new Date(today);
    // Back to the Monday of the first week.
    day.setDate(day.getDate() - ((day.getDay() + 6) % 7) - (weeks - 1) * 7);
    const columns: { time: number; tokens: number }[][] = [];
    while (day.getTime() <= today) {
      const column: { time: number; tokens: number }[] = [];
      for (let i = 0; i < 7 && day.getTime() <= today; i++) {
        column.push({ time: day.getTime(), tokens: days.get(day.getTime()) ?? 0 });
        day.setDate(day.getDate() + 1);
      }
      columns.push(column);
    }
    const shown = columns.flat().filter(({ tokens }) => tokens > 0);
    return {
      columns,
      total: shown.reduce((sum, { tokens }) => sum + tokens, 0),
      active: shown.map(({ tokens }) => tokens).sort((a, b) => a - b),
    };
  }, [used, weeks, today]);

  // By rank, so one very busy day doesn't make all the others look the same.
  const level = (tokens: number) =>
    tokens === 0 ? 0 : 1 + Math.floor((active.indexOf(tokens) / active.length) * LEVELS);
  const month = (time: number) => new Date(time).toLocaleDateString(language, { month: "short" });
  return (
    <div
      className="heat"
      role="img"
      aria-label={t("heatSummary", { n: active.length, tokens: exact(total) })}
    >
      {columns.map((column, i) => {
        const name = month(column[0].time);
        // A name needs the width of three weeks.
        const next = columns[i + 2]?.[0];
        const label =
          (i === 0 || name !== month(columns[i - 1][0].time)) &&
          next !== undefined &&
          name === month(next.time);
        return (
          <div key={column[0].time}>
            <span>{label && name}</span>
            {column.map(({ time, tokens }) => (
              <i
                key={time}
                data-heat={level(tokens)}
                title={`${new Date(time).toLocaleDateString(language, { month: "short", day: "numeric", weekday: "short" })}: ${exact(tokens)} token`}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}
