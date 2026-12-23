import { useEffect, useMemo, useState } from "react";
import { type Account, backend, type Problem, toProblem, type Used } from "../backend";
import { useI18n } from "../i18n";
import { Dialog, ProblemNote } from "./ui";

const RANGES = [7, 30, null];
/** With more days than this the bars get too thin, so they are months. */
const MOST_DAYS = 62;

type Sum = { input: number; cached: number; output: number };
const none = (): Sum => ({ input: 0, cached: 0, output: 0 });
const add = (sum: Sum, used: Sum) => {
  sum.input += used.input;
  sum.cached += used.cached;
  sum.output += used.output;
};
const all = (sum: Sum) => sum.input + sum.cached + sum.output;

/** The top of the scale: 1, 2 or 5 with zeros behind it. */
function roundUp(value: number): number {
  const ten = 10 ** Math.floor(Math.log10(Math.max(value, 1)));
  return ([1, 2, 5].find((n) => n * ten >= value) ?? 10) * ten;
}

/** How many tokens the accounts used, by day, account and model. */
export function UsageDialog({ accounts, onClose }: { accounts: Account[]; onClose: () => void }) {
  const { t, language } = useI18n();
  const [used, setUsed] = useState<Used[] | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [range, setRange] = useState<number | null>(30);
  const [pointed, setPointed] = useState<number | null>(null);

  useEffect(() => {
    backend.tokenUsage().then(setUsed, (error) => setProblem(toProblem(error)));
  }, []);

  const { bars, rows, total, monthly } = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const first = new Date(today);
    if (range) first.setDate(first.getDate() - range + 1);
    else first.setTime(Math.min(today.getTime(), ...(used ?? []).slice(0, 1).map((u) => u.at * 1000)));
    first.setHours(0, 0, 0, 0);
    const monthly = (today.getTime() - first.getTime()) / 86_400_000 > MOST_DAYS;
    if (monthly) first.setDate(1);

    // Every day gets a bar, also those without any use.
    const bars = new Map<number, Sum>();
    for (const day = new Date(first); day <= today; ) {
      bars.set(day.getTime(), none());
      if (monthly) day.setMonth(day.getMonth() + 1);
      else day.setDate(day.getDate() + 1);
    }
    const rows = new Map<string, { account: string; model: string; sum: Sum }>();
    const total = none();
    for (const item of used ?? []) {
      const day = new Date(item.at * 1000);
      day.setHours(0, 0, 0, 0);
      if (monthly) day.setDate(1);
      const bar = bars.get(day.getTime());
      if (!bar) continue;
      add(bar, item);
      add(total, item);
      const key = `${item.accountId} ${item.model}`;
      const row = rows.get(key) ?? { account: item.accountId, model: item.model, sum: none() };
      add(row.sum, item);
      rows.set(key, row);
    }
    return {
      bars: [...bars],
      rows: [...rows.values()].sort((a, b) => all(b.sum) - all(a.sum)),
      total,
      monthly,
    };
  }, [used, range]);

  const short = new Intl.NumberFormat(language, { notation: "compact", maximumFractionDigits: 1 });
  const exact = new Intl.NumberFormat(language);
  const dayText = (time: number) =>
    new Date(time).toLocaleDateString(
      language,
      monthly ? { year: "numeric", month: "short" } : { month: "short", day: "numeric" },
    );
  const top = roundUp(Math.max(...bars.map(([, sum]) => all(sum))));
  const kinds = [
    ["tokensInput", "input"],
    ["tokensCached", "cached"],
    ["tokensOutput", "output"],
  ] as const;
  const shown = pointed === null ? null : bars[pointed];

  return (
    <Dialog title={t("usage")} onClose={onClose}>
      {problem && <ProblemNote problem={problem} />}
      <div className="actions" role="group" aria-label={t("period")}>
        {RANGES.map((n) => (
          <button
            key={n}
            className="button small"
            aria-pressed={range === n}
            onClick={() => {
              setRange(n);
              setPointed(null);
            }}
          >
            {n ? t("lastDays", { n }) : t("allTime")}
          </button>
        ))}
      </div>
      {!used && !problem && <p className="muted">{t("loading")}</p>}
      {used && all(total) === 0 && <p>{t("usageNone")}</p>}
      {used && all(total) > 0 && (
        <div className="usage">
          <dl className="totals">
            <div>
              <dt>{t("tokensAll")}</dt>
              <dd title={exact.format(all(total))}>{short.format(all(total))}</dd>
            </div>
            {kinds.map(([label, key]) => (
              <div key={key}>
                <dt>{t(label)}</dt>
                <dd title={exact.format(total[key])}>{short.format(total[key])}</dd>
              </div>
            ))}
          </dl>

          <h3>{t(monthly ? "perMonth" : "perDay")}</h3>
          <div className="chart" onPointerLeave={() => setPointed(null)}>
            <div className="scale">
              <span>{short.format(top)}</span>
            </div>
            <div className="scale half">
              <span>{short.format(top / 2)}</span>
            </div>
            <ol>
              {bars.map(([time, sum], i) => (
                <li
                  key={time}
                  // One stop for the whole chart; the arrow keys go from bar to bar.
                  tabIndex={i === (pointed ?? bars.length - 1) ? 0 : -1}
                  aria-label={`${dayText(time)}: ${exact.format(all(sum))}`}
                  data-pointed={i === pointed || undefined}
                  onPointerEnter={() => setPointed(i)}
                  onFocus={() => setPointed(i)}
                  onBlur={() => setPointed(null)}
                  onKeyDown={(event) => {
                    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
                    const next = step && event.currentTarget.parentElement?.children[i + step];
                    if (next instanceof HTMLElement) next.focus();
                  }}
                >
                  <span style={{ height: `${(all(sum) / top) * 100}%` }} />
                </li>
              ))}
            </ol>
            {shown && pointed !== null && (
              <div
                className="tip"
                style={
                  pointed < bars.length / 2
                    ? { left: `${Math.min((pointed + 1) / bars.length, 0.5) * 100}%` }
                    : { right: `${Math.min(1 - pointed / bars.length, 0.5) * 100}%` }
                }
              >
                <strong>{exact.format(all(shown[1]))}</strong> {dayText(shown[0])}
                {kinds.map(([label, key]) => (
                  <div key={key}>
                    <b>{exact.format(shown[1][key])}</b> {t(label)}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="ends" aria-hidden="true">
            <span>{dayText(bars[0][0])}</span>
            <span>{dayText(bars[bars.length - 1][0])}</span>
          </div>
          <details>
            <summary>{t("asTable")}</summary>
            <table>
              <thead>
                <tr>
                  <th>{t("date")}</th>
                  {kinds.map(([label, key]) => (
                    <th key={key}>{t(label)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {bars
                  .filter(([, sum]) => all(sum) > 0)
                  .map(([time, sum]) => (
                    <tr key={time}>
                      <th>{dayText(time)}</th>
                      {kinds.map(([, key]) => (
                        <td key={key}>{exact.format(sum[key])}</td>
                      ))}
                    </tr>
                  ))}
              </tbody>
            </table>
          </details>

          <h3>{t("perModel")}</h3>
          <table>
            <thead>
              <tr>
                <th />
                {kinds.map(([label, key]) => (
                  <th key={key}>{t(label)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ account: id, model, sum }) => {
                const account = accounts.find((a) => a.id === id);
                return (
                  <tr key={`${id} ${model}`}>
                    <th data-color={account?.color}>
                      <i className="dot" />
                      {account?.name}
                      <small>{model || t("modelUnknown")}</small>
                    </th>
                    {kinds.map(([, key]) => (
                      <td key={key} title={exact.format(sum[key])}>
                        {short.format(sum[key])}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <small>{t("usageHint")}</small>
    </Dialog>
  );
}
