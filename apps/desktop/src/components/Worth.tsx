import type { Account, QuotaPoint } from "../backend";
import { formats, price } from "../format";
import { useI18n } from "../i18n";
import { usePrices } from "../prices";
import { useShell } from "../shell";
import { useUsed } from "../used";
import { isGemini, weeksOf } from "../worth";

/** How much work each percent of the weekly quota was good for, week by week. */
export function Worth({ account, points }: { account: Account; points: QuotaPoint[] }) {
  const { t, language } = useI18n();
  const { state } = useShell();
  const prices = usePrices();
  const used = useUsed();
  const { money } = formats(language, state.settings.yuan ? prices.yuan : null);
  const percent = new Intl.NumberFormat(language, { style: "percent", maximumFractionDigits: 0 });
  const day = new Intl.DateTimeFormat(language, { month: "short", day: "numeric" });
  const groups = (account.quota?.groups ?? []).flatMap((group) => {
    const bucket = group.buckets.find(({ window }) => window === "weekly");
    if (!bucket) return [];
    const weeks = weeksOf(points, used, account.id, bucket.id, isGemini(group.name));
    // A single week, or only small ones, has nothing to compare.
    return weeks.some((week) => !week.little && week.used.length > 0) ? [{ name: group.name, weeks }] : [];
  });
  if (groups.length === 0) return null;
  return (
    <section className="worth" aria-label={t("worth")}>
      <h3>{t("worth")}</h3>
      {groups.map(({ name, weeks }) => (
        <table key={name} className="ui-table">
          <caption>{name}</caption>
          <thead>
            <tr>
              <th scope="col">{t("worthWeek")}</th>
              <th scope="col">{t("worthUsed")}</th>
              <th scope="col">{t("cost")}</th>
              <th scope="col">{t("worthEach")}</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => {
              const { value, partly } = price(prices, week.used);
              const known = !week.little && value > 0;
              return (
                <tr key={week.from}>
                  <td>{day.formatRange(week.from * 1000, week.to * 1000)}</td>
                  <td>{percent.format(week.part)}</td>
                  <td title={partly ? t("costPart") : undefined}>
                    {money(value)}
                    {partly && "*"}
                  </td>
                  <td>{known ? money(value / (week.part * 100)) : <span title={t("worthLittle")}>–</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ))}
      <p className="details-note">{t("worthHint")}</p>
    </section>
  );
}
