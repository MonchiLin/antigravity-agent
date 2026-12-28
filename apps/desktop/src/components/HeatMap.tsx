import { HeatMap as Squares } from "@antigravity-agent/ui";
import { useMemo } from "react";
import type { Used } from "../backend";
import { add, all, dayOf, formats, later, none } from "../format";
import { useI18n } from "../i18n";

/** The tokens of each day, up to today. */
export function HeatMap({ used, weeks }: { used: Used[]; weeks: number }) {
  const { t, language } = useI18n();
  const { exact } = formats(language);
  const today = dayOf(Date.now());
  const { days, total, active } = useMemo(() => {
    const byDay = new Map<number, number>();
    for (const item of used) {
      const day = dayOf(item.at * 1000);
      const sum = none();
      add(sum, item);
      byDay.set(day, (byDay.get(day) ?? 0) + all(sum));
    }
    const days: { at: number; value: number }[] = [];
    // From the Monday of the first week.
    const first = later(today, -((new Date(today).getDay() + 6) % 7) - (weeks - 1) * 7);
    for (let at = first; at <= today; at = later(at, 1)) days.push({ at, value: byDay.get(at) ?? 0 });
    const active = days.filter(({ value }) => value > 0);
    return { days, active: active.length, total: active.reduce((sum, { value }) => sum + value, 0) };
  }, [used, weeks, today]);
  return (
    <Squares
      name={t("heatSummary", { n: active, tokens: exact(total) })}
      days={days}
      month={(at) => new Date(at).toLocaleDateString(language, { month: "short" })}
      describe={({ at, value }) =>
        t("dayTokens", {
          date: new Date(at).toLocaleDateString(language, { month: "short", day: "numeric", weekday: "short" }),
          tokens: exact(value),
        })
      }
    />
  );
}
